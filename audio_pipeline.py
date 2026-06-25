#!/usr/bin/env python3
"""
audio_pipeline.py
-----------------
音频处理流水线：
  1. 使用 MSST_WebUI (MSSeparator) 进行人声提取（去除背景音乐/噪音）
  2. 使用 openai-whisper 将提取出的人声转写为中文 SRT 字幕

用法：
  # 单文件
  D:\MSST_WebUI\workenv\python.exe audio_pipeline.py --input D:\audio\input.mp3 --output D:\audio\out

  # 批量处理文件夹
  D:\MSST_WebUI\workenv\python.exe audio_pipeline.py --input D:\audio\folder --output D:\audio\out

参数：
  --input   输入音频文件路径 或 包含音频文件的目录路径（必填）
  --output  输出根目录（默认：./pipeline_output）
  --model   Whisper 模型大小（默认：turbo）
  --device  MSST 运行设备，auto/cpu/cuda/mps（默认：auto）
  --format  MSST 输出音频格式，wav/flac/mp3（默认：mp3 320k）
  --debug   开启调试模式
"""

import argparse
import os
import sys
import subprocess
import shutil
import gc
import logging
from pathlib import Path

# ─────────────────────────────────────────────────────────────
# MSST_WebUI 根目录（优先从环境变量读取，否则使用默认路径）
# ─────────────────────────────────────────────────────────────
MSST_ROOT = os.environ.get("MSST_ROOT", r"D:\MSST_WebUI")

# MSST 模型配置（mel_band_roformer，人声提取专用，target_instrument=vocals）
MSST_MODEL_TYPE   = "mel_band_roformer"
MSST_CONFIG_PATH  = "configs/vocal_models/config_melbandroformer_inst_v2.yaml"
MSST_MODEL_PATH   = "pretrain/vocal_models/melband_roformer_inst_v2.ckpt"

# 支持的音频扩展名
AUDIO_EXTENSIONS = {".wav", ".mp3", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wma"}


def setup_logging(debug: bool) -> logging.Logger:
    level = logging.DEBUG if debug else logging.INFO
    logging.basicConfig(
        level=level,
        format="[%(asctime)s] %(levelname)s  %(message)s",
        datefmt="%H:%M:%S"
    )
    return logging.getLogger("pipeline")


def bootstrap_msst():
    """切换工作目录并将 MSST 根目录注入 sys.path，使 MSST 内部的相对路径正常解析。
    同时将 ffmpeg/bin 加入 PATH，保证 mp3 输出正常工作。"""
    if not os.path.isdir(MSST_ROOT):
        raise RuntimeError(f"MSST_WebUI 目录不存在：{MSST_ROOT}")
    os.chdir(MSST_ROOT)
    if MSST_ROOT not in sys.path:
        sys.path.insert(0, MSST_ROOT)
    # 将内置 ffmpeg/bin 加入 PATH（与 WebUI setup.py 做法一致）
    ffmpeg_bin = os.path.join(MSST_ROOT, "ffmpeg", "bin")
    if os.path.isdir(ffmpeg_bin) and ffmpeg_bin not in os.environ.get("PATH", ""):
        os.environ["PATH"] = ffmpeg_bin + os.pathsep + os.environ.get("PATH", "")


def collect_audio_files(input_path: str) -> list[str]:
    """返回要处理的音频文件列表。input_path 可以是文件或目录。"""
    p = Path(input_path)
    if not p.exists():
        raise FileNotFoundError(f"输入路径不存在：{input_path}")

    if p.is_file():
        if p.suffix.lower() not in AUDIO_EXTENSIONS:
            raise ValueError(f"不支持的音频格式：{p.suffix}，支持格式：{AUDIO_EXTENSIONS}")
        return [str(p)]

    if p.is_dir():
        files = [
            str(f) for f in sorted(p.iterdir())
            if f.is_file() and f.suffix.lower() in AUDIO_EXTENSIONS
        ]
        if not files:
            raise ValueError(f"目录中未找到支持的音频文件：{input_path}")
        return files

    raise ValueError(f"输入路径既不是文件也不是目录：{input_path}")


def run_msst(
    input_files: list[str],
    audio_output_dir: str,
    device: str,
    output_format: str,
    debug: bool,
    logger: logging.Logger,
    use_tta: bool = True
) -> list[str]:
    """
    使用 MSSeparator 对 input_files 逐一进行人声提取。
    提取结果保存到 audio_output_dir，文件名与原始文件相同（去掉 _vocals 后缀）。
    返回成功生成的人声文件路径列表。
    """
    bootstrap_msst()

    import logging as _logging
    import librosa
    import numpy as np

    os.makedirs(audio_output_dir, exist_ok=True)

    # MSST 先输出到临时子目录，之后重命名去掉后缀
    msst_raw_dir = os.path.join(audio_output_dir, "_msst_raw")
    os.makedirs(msst_raw_dir, exist_ok=True)

    # 从 yaml config 预读 instruments 和 target_instrument，确保 store_dirs key 与模型一致
    # 参考 MSST 原版 audio_pipeline.py 的做法
    try:
        import yaml
        with open(os.path.join(MSST_ROOT, MSST_CONFIG_PATH), "r", encoding="utf-8") as _f:
            _cfg = yaml.safe_load(_f)
        _instruments = list(_cfg.get("training", {}).get("instruments", ["vocals"]))
        _target_inst = _cfg.get("training", {}).get("target_instrument", None)
    except Exception:
        _instruments = ["vocals"]
        _target_inst = None

    # 确定要输出的轨道：非 target_instrument 的那个（由 mix - target 计算得出）
    # 例如 inst_v2: target=other, instruments=[other,vocals] → 输出 vocals
    # 例如 denoise: target=dry, instruments=[dry] → 输出 dry
    if _target_inst and _target_inst in _instruments and len(_instruments) >= 2:
        wanted_stem = [i for i in _instruments if i != _target_inst][0]
        logger.info(f"模型 target_instrument={_target_inst}，输出互补轨道：{wanted_stem}")
    else:
        wanted_stem = _target_inst or _instruments[0]
        logger.info(f"输出目标轨道：{wanted_stem}")

    store_dirs = {wanted_stem: msst_raw_dir}

    # 修复 MSST get_logger 的 bug：
    # MSSeparator 默认参数 logger=get_logger() 在 import 时执行，
    # 若 logger 已有 handlers 则提前返回、不挂 console_handler，
    # 导致后续 set_log_level 崩溃。
    # 解决：先清空 handlers，再 import，让默认参数求值时 get_logger 完整执行。
    msst_raw_logger = _logging.getLogger("logger")
    msst_raw_logger.handlers.clear()
    if "inference.msst_infer" in sys.modules:
        del sys.modules["inference.msst_infer"]

    from inference.msst_infer import MSSeparator
    from utils.logger import get_logger as msst_get_logger
    msst_logger = msst_get_logger()

    logger.info("正在初始化 MSST MSSeparator 模型……")
    separator = MSSeparator(
        model_type=MSST_MODEL_TYPE,
        config_path=MSST_CONFIG_PATH,
        model_path=MSST_MODEL_PATH,
        device=device,
        output_format=output_format,
        use_tta=use_tta,
        store_dirs=store_dirs,
        audio_params={"wav_bit_depth": "FLOAT", "flac_bit_depth": "PCM_24", "mp3_bit_rate": "320k"},
        logger=msst_logger,
        debug=debug
    )
    logger.info(f"模型加载完成，输出轨道：{wanted_stem}")

    sample_rate = 44100
    if "sample_rate" in separator.config.audio:
        sample_rate = separator.config.audio["sample_rate"]

    success_vocals = []
    failed_files = []

    # mp3 用 lameenc 直接编码，不经过 pydub/ffmpeg
    use_lameenc = (output_format.lower() == "mp3")
    if use_lameenc:
        import lameenc as _lameenc
        logger.info("MP3 编码：lameenc 320k（无需 ffmpeg）")

    for idx, audio_path in enumerate(input_files, 1):
        file_stem = Path(audio_path).stem
        final_output = os.path.join(audio_output_dir, f"{file_stem}.{output_format}")
        logger.info(f"[{idx}/{len(input_files)}] MSST 处理：{audio_path}")

        try:
            # 先检查音频文件基本信息（解决 "Unable to set the channels" 问题）
            import soundfile as sf
            info = sf.info(audio_path)
            logger.info(f"  音频信息: 采样率={info.samplerate}Hz, 通道数={info.channels}, 格式={info.format}, 时长={info.duration:.2f}秒")
            
            # 关键修复：如果原始音频是单声道，librosa.load(mono=False) 会报错
            # 解决：先用 mono=True 加载，然后手动转换为立体声
            if info.channels == 1:
                logger.info(f"  检测到单声道，转换为立体声处理")
                mix_mono, sr = librosa.load(audio_path, sr=sample_rate, mono=True)
                mix = np.stack([mix_mono, mix_mono])  # (2, samples)
            else:
                mix, sr = librosa.load(audio_path, sr=sample_rate, mono=False)
                
            logger.info(f"  librosa 加载后: shape={mix.shape}, dtype={mix.dtype}")
            
            # 确保是 (channels, samples) 格式
            if mix.ndim == 1:
                mix = np.stack([mix, mix])
                logger.info(f"  转换为立体声: shape={mix.shape}")
            elif mix.shape[0] > 2:
                mix = mix[:2, :]
                logger.info(f"  降为立体声: shape={mix.shape}")
                
            results = separator.separate(mix)

            if wanted_stem not in results:
                logger.warning(f"  模型未返回 {wanted_stem} 轨道，跳过：{audio_path}")
                failed_files.append(audio_path)
                continue

            audio_data = results[wanted_stem]   # numpy array, float32
            logger.info(f"  MSST 分离后: shape={audio_data.shape}, dtype={audio_data.dtype}")

            # MSST 返回格式是 (samples, channels) 或 (samples,)
            # 需要统一转为 (channels, samples) 以便后续处理
            if audio_data.ndim == 1:
                # 单声道 (samples,) → 转为立体声 (2, samples)
                audio_data = np.stack([audio_data, audio_data])
                logger.info(f"  单声道转立体声: shape={audio_data.shape}")
            elif audio_data.ndim == 2:
                # (samples, channels) → (channels, samples)
                audio_data = audio_data.T
                logger.info(f"  转置为 (channels, samples): shape={audio_data.shape}")
                
                # 如果只有1个声道，复制为2个
                if audio_data.shape[0] == 1:
                    audio_data = np.vstack([audio_data, audio_data])
                    logger.info(f"  单声道转立体声: shape={audio_data.shape}")
                elif audio_data.shape[0] > 2:
                    # 多声道 → 只取前2个
                    audio_data = audio_data[:2, :]
                    logger.info(f"  降为立体声: shape={audio_data.shape}")

            if use_lameenc:
                # 现在 audio_data 是 (2, samples) 格式
                # lameenc 需要 C 连续的交错 int16：[L0,R0, L1,R1, ...]
                audio_t = np.ascontiguousarray(audio_data.T)  # (samples, 2), C-contiguous
                audio_int16 = (audio_t * 32767.0).clip(-32768, 32767).astype(np.int16)
                audio_int16 = np.ascontiguousarray(audio_int16)  # 再次确保连续

                logger.info(f"  lameenc 编码: shape={audio_int16.shape}, nbytes={audio_int16.nbytes}")

                enc = _lameenc.Encoder()
                enc.set_bit_rate(320)
                enc.set_in_sample_rate(int(sr))
                enc.set_channels(2)
                enc.set_quality(2)

                mp3_bytes = enc.encode(audio_int16.tobytes())
                mp3_bytes += enc.flush()
                logger.info(f"  mp3_bytes 大小: {len(mp3_bytes)} bytes")

                with open(final_output, "wb") as _fout:
                    _fout.write(mp3_bytes)
            else:
                # wav/flac：用 separator.save_audio 存到临时目录再移过来
                logger.info(f"  separator.save_audio: shape={audio_data.shape}")
                raw_output = os.path.join(msst_raw_dir, f"{file_stem}_{wanted_stem}.{output_format}")
                separator.save_audio(audio_data, sr, f"{file_stem}_{wanted_stem}", msst_raw_dir)
                if os.path.isfile(raw_output):
                    shutil.move(raw_output, final_output)
                else:
                    logger.warning(f"  MSST 输出文件未找到：{raw_output}")
                    failed_files.append(audio_path)
                    continue

            logger.info(f"  已保存：{final_output}")
            success_vocals.append(final_output)

            del mix, results, audio_data
            gc.collect()

        except Exception as e:
            import traceback
            logger.error(f"  MSST 处理失败：{audio_path}，错误：{e}")
            logger.error(f"  详细堆栈：\n{traceback.format_exc()}")
            failed_files.append(audio_path)
            continue

    logger.info("正在释放模型缓存……")
    separator.del_cache()

    # 清理临时子目录
    try:
        shutil.rmtree(msst_raw_dir, ignore_errors=True)
    except Exception:
        pass

    if failed_files:
        logger.warning(f"MSST 阶段失败文件（{len(failed_files)} 个）：")
        for f in failed_files:
            logger.warning(f"  - {f}")

    return success_vocals


def _write_srt(segments, srt_path: str):
    """将 whisper 返回的 segments 写成 SRT 文件。"""
    def fmt_time(seconds: float) -> str:
        h = int(seconds // 3600)
        m = int((seconds % 3600) // 60)
        s = int(seconds % 60)
        ms = int(round((seconds - int(seconds)) * 1000))
        return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

    with open(srt_path, "w", encoding="utf-8") as f:
        for i, seg in enumerate(segments, 1):
            # 优先使用词级时间戳（word-level timestamps），否则使用段级
            if "words" in seg and seg["words"]:
                # 词级时间戳：聚合词的 start 作为段 start，end 作为段 end
                words = seg["words"]
                seg_start = words[0].get("start", seg["start"])
                seg_end = words[-1].get("end", seg["end"])
                # 合并所有词的文本
                text = "".join(w.get("word", "") for w in words if "word" in w).strip()
            else:
                seg_start = seg["start"]
                seg_end = seg["end"]
                text = seg["text"].strip()
            
            f.write(f"{i}\n")
            f.write(f"{fmt_time(seg_start)} --> {fmt_time(seg_end)}\n")
            f.write(f"{text}\n\n")


def run_whisper(
    vocals_files: list[str],
    srt_output_dir: str,
    whisper_model: str,
    logger: logging.Logger
):
    """
    对 vocals_files 中的每个音频文件使用 whisper Python API 转写，输出中文 SRT 字幕。
    优先使用 Python API（不依赖 CLI），若 openai-whisper 未安装则尝试 faster-whisper。
    """
    os.makedirs(srt_output_dir, exist_ok=True)

    # ── 设置国内 HuggingFace 镜像，加速模型下载 ─────────────────
    os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
    os.environ.setdefault("HUGGINGFACE_HUB_VERBOSITY", "info")

    # ── 优先使用 faster-whisper（支持词级时间戳，时间戳精度更高）──────
    # ── 次选 openai-whisper ─────────────────────────────────────────
    use_faster = False
    try:
        from faster_whisper import WhisperModel as _WhisperModel
        use_faster = True
        # faster-whisper 模型名映射
        fw_model_map = {
            "turbo":    "deepdml/faster-whisper-large-v3-turbo-ct2",
            "large":    "Systran/faster-whisper-large-v3",
            "large-v3": "Systran/faster-whisper-large-v3",
            "large-v2": "Systran/faster-whisper-large-v2",
            "medium":   "Systran/faster-whisper-medium",
            "small":    "Systran/faster-whisper-small",
            "base":     "Systran/faster-whisper-base",
            "tiny":     "Systran/faster-whisper-tiny",
        }
        fw_model_name = fw_model_map.get(whisper_model, whisper_model)
        logger.info(f"  使用 faster-whisper，模型：{fw_model_name}")
        logger.info(f"  下载镜像：{os.environ['HF_ENDPOINT']}")
        model = _WhisperModel(
            fw_model_name,
            device="auto",
            compute_type="default",
        )
        logger.info("  faster-whisper 模型加载完成。")
    except ImportError:
        try:
            import whisper as _whisper
            logger.info(f"  使用 openai-whisper，加载模型：{whisper_model} ……")
            model = _whisper.load_model(whisper_model)
            logger.info("  Whisper 模型加载完成。")
        except ImportError:
            raise RuntimeError(
                "未找到 whisper 模块。请在当前 Python 环境中安装：\n"
                "  pip install faster-whisper\n"
                "或：\n"
                "  pip install openai-whisper"
            )

    success_srts = []
    failed_files = []

    for idx, vocals_path in enumerate(vocals_files, 1):
        logger.info(f"[{idx}/{len(vocals_files)}] Whisper 转写：{vocals_path}")
        stem = Path(vocals_path).stem
        srt_path = os.path.join(srt_output_dir, f"{stem}.srt")

        try:
            if use_faster:
                segments_iter, info = model.transcribe(
                    vocals_path,
                    language="zh",
                    beam_size=10,
                    best_of=10,
                    vad_filter=False,      # 关闭：VAD 容易误判，导致时间轴跳变
                    word_timestamps=True,
                )
                logger.info(f"  检测语言：{info.language}，置信度：{info.language_probability:.2f}")
                segments = [
                    {
                        "start": seg.start,
                        "end": seg.end,
                        "text": seg.text,
                        "words": [{"word": w.word, "start": w.start, "end": w.end}
                                  for w in (seg.words or [])]
                    }
                    for seg in segments_iter
                ]
            else:
                result = model.transcribe(
                    vocals_path,
                    language="zh",
                    initial_prompt="以下是一段中文普通话语音，请准确转写。",
                    temperature=0,
                    condition_on_previous_text=True,
                    compression_ratio_threshold=2.4,
                )
                segments = result["segments"]

            _write_srt(segments, srt_path)

            if os.path.isfile(srt_path):
                logger.info(f"  SRT 已生成：{srt_path}")
                success_srts.append(srt_path)
            else:
                logger.warning(f"  SRT 文件写入后未找到：{srt_path}")
                failed_files.append(vocals_path)

        except Exception as e:
            logger.error(f"  Whisper 转写失败：{vocals_path}，错误：{e}")
            failed_files.append(vocals_path)

    if failed_files:
        logger.warning(f"Whisper 阶段失败文件（{len(failed_files)} 个）：")
        for f in failed_files:
            logger.warning(f"  - {f}")

    return success_srts


def main():
    parser = argparse.ArgumentParser(
        description="音频降噪（MSST 人声提取） + Whisper 中文 SRT 转写流水线",
        formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument(
        "--input", "-i",
        required=True,
        help="输入音频文件路径 或 包含音频文件的目录路径"
    )
    parser.add_argument(
        "--output", "-o",
        default="./pipeline_output",
        help="输出根目录（默认：./pipeline_output）"
    )
    parser.add_argument(
        "--model", "-m",
        default="turbo",
        help="Whisper 模型大小：tiny/base/small/medium/large/turbo（默认：turbo）"
    )
    parser.add_argument(
        "--device",
        default="auto",
        choices=["auto", "cpu", "cuda", "mps"],
        help="MSST 运行设备（默认：auto，自动选择 GPU/CPU）"
    )
    parser.add_argument(
        "--format",
        default="mp3",
        choices=["wav", "flac", "mp3"],
        help="MSST 输出音频格式（默认：mp3 320k）"
    )
    parser.add_argument(
        "--debug",
        action="store_true",
        help="开启调试模式（输出更多日志）"
    )
    parser.add_argument(
        "--skip-whisper",
        action="store_true",
        help="跳过 Whisper 转写阶段，只进行 MSST 人声提取"
    )
    parser.add_argument(
        "--no-tta",
        action="store_true",
        help="关闭 TTA（测试时增强），推理速度提升约 3 倍，音质略有下降"
    )
    args = parser.parse_args()

    logger = setup_logging(args.debug)

    # ── 整理输出目录 ──────────────────────────────────────────
    output_root   = os.path.abspath(args.output)
    audio_output  = os.path.join(output_root, "audio")   # 处理后的人声音频
    srt_output    = os.path.join(output_root, "srt")     # SRT 字幕文件

    logger.info("=" * 60)
    logger.info("音频降噪 + SRT 转写流水线 启动")
    logger.info(f"  输入路径    : {args.input}")
    logger.info(f"  输出根目录  : {output_root}")
    logger.info(f"  人声音频目录: {audio_output}")
    logger.info(f"  SRT 输出目录: {srt_output}")
    logger.info(f"  Whisper 模型: {args.model}")
    logger.info(f"  MSST 设备   : {args.device}")
    logger.info(f"  TTA          : {'关' if args.no_tta else '开'}")
    logger.info("=" * 60)

    # ── 收集输入文件 ──────────────────────────────────────────
    try:
        input_files = collect_audio_files(args.input)
    except (FileNotFoundError, ValueError) as e:
        logger.error(f"输入路径错误：{e}")
        sys.exit(1)

    logger.info(f"共找到 {len(input_files)} 个音频文件待处理。")

    # ── 阶段一：MSST 人声提取 ────────────────────────────────
    logger.info("\n── 阶段一：MSST 人声提取 ──────────────────────────────")
    try:
        vocals_files = run_msst(
            input_files=input_files,
            audio_output_dir=audio_output,
            device=args.device,
            output_format=args.format,
            debug=args.debug,
            logger=logger,
            use_tta=not args.no_tta
        )
    except Exception as e:
        logger.error(f"MSST 阶段发生严重错误，流水线中止：{e}")
        sys.exit(1)

    if not vocals_files:
        logger.error("MSST 阶段未产生任何人声文件，流水线中止。")
        sys.exit(1)

    logger.info(f"MSST 阶段完成：成功提取 {len(vocals_files)} 个人声文件。")

    # ── 阶段二：Whisper 转写 SRT（可选）────────────────────────
    srt_files = []
    if args.skip_whisper:
        logger.info("\n── 跳过 Whisper 转写阶段 ─────────────────────────────")
        logger.info("根据 --skip-whisper 参数，跳过 SRT 字幕生成。")
    else:
        logger.info("\n── 阶段二：Whisper 中文 SRT 转写 ──────────────────────")
        try:
            srt_files = run_whisper(
                vocals_files=vocals_files,
                srt_output_dir=srt_output,
                whisper_model=args.model,
                logger=logger
            )
        except Exception as e:
            logger.error(f"Whisper 阶段发生错误：{e}")
            sys.exit(1)

        # 检查 SRT 生成是否全部失败
        if not srt_files and vocals_files:
            logger.error("警告：SRT 文件全部生成失败！")
            sys.exit(1)

    # ── 处理摘要 ─────────────────────────────────────────────
    logger.info("\n" + "=" * 60)
    logger.info("流水线处理完成！摘要：")
    logger.info(f"  输入文件总数    : {len(input_files)}")
    logger.info(f"  成功人声提取数  : {len(vocals_files)}")
    logger.info(f"  成功生成 SRT 数 : {len(srt_files)}")
    logger.info(f"  人声音频目录    : {audio_output}")
    logger.info(f"  SRT 输出目录    : {srt_output}")
    logger.info("=" * 60)

    if vocals_files:
        logger.info("生成的人声音频文件：")
        for f in vocals_files:
            logger.info(f"  {f}")

    if srt_files:
        logger.info("生成的 SRT 文件：")
        for f in srt_files:
            logger.info(f"  {f}")


if __name__ == "__main__":
    main()

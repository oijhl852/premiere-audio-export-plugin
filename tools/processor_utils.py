# -*- coding: utf-8 -*-
"""
processor_utils.py - 音频处理公共工具函数

被 mode_a_legacy.py, mode_b_doubao.py, mode_c_ata.py 共享
"""

import os
import sys
from typing import Optional

_script_dir = os.path.dirname(os.path.abspath(__file__))


def find_msst_root() -> Optional[str]:
    """
    自动查找 MSST_WebUI 安装目录
    优先从环境变量 MSST_ROOT 读取，否则搜索常见路径
    """
    # 1. 从环境变量读取
    env_path = os.environ.get("MSST_ROOT")
    if env_path and os.path.isdir(env_path):
        return env_path
    
    # 2. 搜索常见安装路径
    possible_paths = [
        r"D:\MSST_WebUI",
        r"D:\Tools\MSST_WebUI",
        r"D:\Program Files\MSST_WebUI",
        r"C:\MSST_WebUI",
        r"C:\Tools\MSST_WebUI",
        os.path.expanduser(r"~\MSST_WebUI"),
        os.path.expanduser(r"~\Tools\MSST_WebUI"),
    ]
    
    for path in possible_paths:
        if os.path.isdir(path):
            # 验证是否是有效的 MSST 目录（包含关键文件）
            if os.path.isfile(os.path.join(path, "audio_pipeline.py")) or \
               os.path.isdir(os.path.join(path, "workenv")):
                return path
    
    return None


def find_workenv_python() -> Optional[str]:
    """
    查找 MSST workenv 中的 Python 可执行文件
    
    Returns:
        Python 可执行文件路径，找不到返回 None
    """
    msst_root = find_msst_root()
    if not msst_root:
        return None
    
    # 可能的 Python 路径
    possible_paths = [
        os.path.join(msst_root, "workenv", "python.exe"),
        os.path.join(msst_root, "workenv", "Scripts", "python.exe"),
    ]
    
    for path in possible_paths:
        if os.path.isfile(path):
            return path
    
    return None


def ensure_dir(path: str):
    """确保目录存在"""
    os.makedirs(path, exist_ok=True)


def ms_to_time_string(ms: int = 0, seconds: float = None) -> str:
    """将毫秒数转换为SRT字幕格式的时间字符串 (HH:MM:SS,mmm)"""
    from datetime import timedelta
    
    if seconds is not None:
        td = timedelta(seconds=seconds)
    else:
        td = timedelta(milliseconds=ms)
    hours, remainder = divmod(td.seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    milliseconds = td.microseconds // 1000
    return f"{str(hours).zfill(2)}:{str(minutes).zfill(2)}:{str(seconds).zfill(2)},{str(milliseconds).zfill(3)}"


def create_srt_content(utterances: list) -> str:
    """从识别结果创建SRT字幕内容"""
    srt_lines = []
    for i, utt in enumerate(utterances, 1):
        start_ms = int(utt.get("start_time", 0))
        end_ms = int(utt.get("end_time", 0))
        text = utt.get("text", "").strip()
        
        if text:
            srt_lines.append(str(i))
            srt_lines.append(f"{ms_to_time_string(ms=start_ms)} --> {ms_to_time_string(ms=end_ms)}")
            srt_lines.append(text)
            srt_lines.append("")
    
    return "\n".join(srt_lines)


def save_srt(output_path: str, utterances: list) -> bool:
    """保存SRT字幕文件"""
    try:
        srt_content = create_srt_content(utterances)
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(srt_content)
        print(f"[INFO] SRT字幕已保存: {output_path}", flush=True)
        return True
    except Exception as e:
        print(f"[ERROR] 保存SRT失败: {e}", flush=True)
        return False


# ============================================================
# FFmpeg 路径管理
# ============================================================

def find_ffmpeg_path() -> Optional[str]:
    """
    自动查找 FFmpeg 安装目录
    优先从环境变量 FFMPEG_PATH 读取（由前端设置，指向插件内置FFmpeg），
    否则搜索常见路径
    
    Returns:
        FFmpeg 可执行文件所在目录，找不到返回 None
    """
    # 1. 从环境变量读取（前端传递的插件内置FFmpeg路径）
    env_path = os.environ.get("FFMPEG_PATH")
    if env_path:
        # 用户可能指向的是bin目录或ffmpeg.exe本身
        if os.path.isfile(env_path):
            return os.path.dirname(env_path)
        elif os.path.isdir(env_path):
            # 检查是否是bin目录
            ffmpeg_exe = os.path.join(env_path, "ffmpeg.exe")
            if os.path.isfile(ffmpeg_exe):
                return env_path
            # 检查上级目录
            parent_exe = os.path.join(os.path.dirname(env_path), "ffmpeg.exe")
            if os.path.isfile(parent_exe):
                return os.path.dirname(env_path)
    
    # 2. 搜索常见安装路径
    possible_paths = [
        # 用户提到的路径
        r"D:\MSST_WebUI\ffmpeg",
        r"D:\MSST_WebUI\ffmpeg\bin",
        # 常见安装路径
        r"D:\ffmpeg",
        r"D:\ffmpeg\bin",
        r"D:\Tools\ffmpeg",
        r"D:\Tools\ffmpeg\bin",
        r"C:\ffmpeg",
        r"C:\ffmpeg\bin",
        r"C:\Program Files\ffmpeg",
        r"C:\Program Files\ffmpeg\bin",
        r"C:\Program Files (x86)\ffmpeg",
        r"C:\Program Files (x86)\ffmpeg\bin",
        # 与MSST同目录
        os.path.join(os.path.dirname(find_msst_root()) if find_msst_root() else "", "ffmpeg"),
        os.path.join(os.path.dirname(find_msst_root()) if find_msst_root() else "", "ffmpeg", "bin"),
        # 用户目录
        os.path.expanduser(r"~\ffmpeg"),
        os.path.expanduser(r"~\ffmpeg\bin"),
        os.path.expanduser(r"~\Tools\ffmpeg"),
        os.path.expanduser(r"~\Tools\ffmpeg\bin"),
    ]
    
    for path in possible_paths:
        if path and os.path.isdir(path):
            # 检查目录中是否有ffmpeg.exe
            ffmpeg_exe = os.path.join(path, "ffmpeg.exe")
            if os.path.isfile(ffmpeg_exe):
                print(f"[INFO] 找到 FFmpeg: {path}", flush=True)
                return path
    
    return None


def setup_ffmpeg_env(env: dict = None) -> dict:
    """
    设置 FFmpeg 环境变量
    
    Args:
        env: 现有环境变量字典，为None则复制当前环境
        
    Returns:
        更新后的环境变量字典
    """
    if env is None:
        env = os.environ.copy()
    
    ffmpeg_path = find_ffmpeg_path()
    
    if ffmpeg_path:
        # 获取当前PATH
        current_path = env.get("PATH", "")
        
        # 将FFmpeg路径添加到PATH开头（优先使用）
        if ffmpeg_path not in current_path:
            env["PATH"] = ffmpeg_path + os.pathsep + current_path
            print(f"[INFO] 已将 FFmpeg 添加到 PATH: {ffmpeg_path}", flush=True)
        
        # 同时设置 FFMPEG_PATH 环境变量供其他工具使用
        env["FFMPEG_PATH"] = ffmpeg_path
    else:
        print("[WARNING] 未找到 FFmpeg，可能导致音频处理失败", flush=True)
        print("[INFO] 如需使用 FFmpeg，请将其添加到系统PATH或设置 FFMPEG_PATH 环境变量", flush=True)
    
    return env


# ============================================================
# MSST 人声提取（共享实现）
# 被 mode_b_doubao.py 和 mode_c_ata.py 共用
# ============================================================

def run_msst_only(input_path: str, output_dir: str, wait_seconds: int = 0) -> Optional[str]:
    """
    运行 MSST 人声提取（调用 MSST 内部的 audio_pipeline.py --skip-whisper），
    返回处理后的人声音频文件路径，失败返回 None。

    Args:
        input_path: 输入音频文件路径
        output_dir: 输出目录
        wait_seconds: 执行前等待秒数（用于 GPU 内存释放，默认 0）
    """
    import subprocess
    import time

    print("=" * 60, flush=True)
    print("[INFO] 步骤1: MSST人声提取", flush=True)
    print("=" * 60, flush=True)

    if wait_seconds > 0:
        print(f"[INFO] 等待 {wait_seconds} 秒（GPU 内存释放）...", flush=True)
        time.sleep(wait_seconds)

    msst_root = find_msst_root()
    if not msst_root:
        print("[ERROR] 找不到 MSST_WebUI 安装目录", flush=True)
        return None

    print(f"[INFO] 使用 MSST 目录: {msst_root}", flush=True)

    # 使用插件自带的 audio_pipeline.py（包含自定义模型配置和 --no-tta 参数）
    pipeline_path = os.path.join(_script_dir, "..", "audio_pipeline.py")
    pipeline_path = os.path.abspath(pipeline_path)
    if not os.path.isfile(pipeline_path):
        print(f"[ERROR] 找不到 pipeline 脚本: {pipeline_path}", flush=True)
        return None

    # 查找可用的 Python
    msst_python = find_workenv_python()
    use_msst_dir = False

    if msst_python and os.path.isfile(msst_python):
        python_exe = msst_python
        use_msst_dir = True
        print(f"[INFO] 使用 MSST Python: {python_exe}", flush=True)
    else:
        python_exe = sys.executable
        print(f"[WARNING] MSST workenv Python 不可用，使用当前 Python: {python_exe}", flush=True)

    if not os.path.isfile(python_exe):
        print(f"[ERROR] 找不到 Python: {python_exe}", flush=True)
        return None

    # 将相对路径转为绝对路径（工作目录是 MSST 根目录，相对路径会找不到文件）
    abs_input = os.path.abspath(input_path)
    abs_output = os.path.abspath(output_dir)

    cmd = [
        python_exe,
        pipeline_path,
        "--input", abs_input,
        "--output", abs_output,
        "--model", "turbo",
        "--device", "auto",
        "--format", "mp3",
        "--skip-whisper",
        "--no-tta"
    ]

    print(f"[INFO] 执行命令: {' '.join(cmd)}", flush=True)

    try:
        env = setup_ffmpeg_env()
        env['PYTHONIOENCODING'] = 'utf-8'

        work_dir = msst_root if use_msst_dir else os.getcwd()
        if use_msst_dir:
            print(f"[INFO] 工作目录: {work_dir} (MSST 根目录)", flush=True)

        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            cwd=work_dir
        )

        # 读取所有输出
        all_output = []
        vocals_file = None
        try:
            for line in process.stdout:
                line = line.strip()
                if line:
                    all_output.append(line)
                    print(line, flush=True)
                    # 尝试从输出中提取生成的人声音频文件路径
                    if "已保存：" in line:
                        parts = line.split("已保存：")
                        if len(parts) > 1:
                            vocals_file = parts[1].strip()
        except Exception as e:
            print(f"[WARNING] 读取输出时出错: {e}", flush=True)

        returncode = process.wait()

        # 打印完整输出日志（用于诊断）
        if returncode != 0 and all_output:
            print(f"[DEBUG] 完整输出日志 ({len(all_output)} 行):", flush=True)
            for i, line in enumerate(all_output[-20:]):
                print(f"  [{i+1}] {line}", flush=True)

        if returncode != 0:
            print(f"[WARNING] audio_pipeline.py 退出码: {returncode}，尝试查找已生成的文件", flush=True)

        # 如果没能从输出中解析到路径，则从输出目录查找
        if not vocals_file:
            audio_output_dir = os.path.join(output_dir, "audio")
            if os.path.isdir(audio_output_dir):
                input_name = os.path.splitext(os.path.basename(input_path))[0]
                for ext in ['.mp3', '.wav', '.flac']:
                    possible_file = os.path.join(audio_output_dir, f"{input_name}{ext}")
                    if os.path.isfile(possible_file):
                        vocals_file = possible_file
                        break

                # 如果按文件名找不到，取最新修改的音频文件
                if not vocals_file:
                    audio_files = []
                    for f in os.listdir(audio_output_dir):
                        if f.endswith((".mp3", ".wav", ".flac")):
                            full_path = os.path.join(audio_output_dir, f)
                            if os.path.isfile(full_path) and os.path.getsize(full_path) > 0:
                                audio_files.append(full_path)
                    if audio_files:
                        audio_files.sort(key=lambda x: os.path.getmtime(x), reverse=True)
                        vocals_file = audio_files[0]

        if vocals_file and os.path.isfile(vocals_file):
            print(f"[INFO] MSST人声提取完成: {vocals_file} ({os.path.getsize(vocals_file)/1024/1024:.2f} MB)", flush=True)
            return vocals_file
        else:
            print("[ERROR] MSST处理失败，未找到生成的音频文件", flush=True)
            return None

    except Exception as e:
        print(f"[ERROR] MSST处理时出错: {e}", flush=True)
        import traceback
        print(traceback.format_exc(), flush=True)
        return None

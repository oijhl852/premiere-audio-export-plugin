# -*- coding: utf-8 -*-
"""
mode_b_doubao.py - 模式B：豆包音视频字幕生成API

流程：
  1. MSST人声提取（复用 mode_a 方式调用 audio_pipeline.py）
  2. 豆包音视频字幕生成API识别

用法：
  python mode_b_doubao.py --input <mp3路径> --output <输出目录> --appid <appid> --token <token>
"""

from __future__ import annotations

import sys
import io

# 设置 stdout/stderr 编码为 UTF-8
if sys.platform == 'win32':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8', errors='replace')

import argparse
import os
import subprocess
import json
import time
import urllib.request
import urllib.parse
from typing import Any

# 导入公共工具（添加 tools 目录到路径以支持从 MSST 目录运行）
_script_dir = os.path.dirname(os.path.abspath(__file__))
if _script_dir not in sys.path:
    sys.path.insert(0, _script_dir)
from processor_utils import find_msst_root, find_workenv_python, ensure_dir, save_srt, run_msst_only


# ============================================================
# 步骤2: 豆包字幕生成API
# ============================================================

class DoubaoCaptionAPI:
    """豆包音视频字幕生成API封装"""
    
    def __init__(self, appid: str, token: str):
        self.appid: str = appid
        self.token: str = token
        self.base_url: str = "https://openspeech.bytedance.com/api/v1/vc"
    
    def submit_task(self, audio_path: str) -> str | None:
        """提交字幕生成任务"""
        try:
            with open(audio_path, 'rb') as f:
                audio_data = f.read()
            
            params = {
                "language": "zh-CN",
                "use_itn": "True",
                "use_capitalize": "True",
                "max_lines": "1",
                "words_per_line": "15",
            }
            
            submit_url = f"{self.base_url}/submit?{urllib.parse.urlencode(params)}"
            
            headers = {
                "Content-Type": "audio/mp3",
                "x-api-key": self.token,
            }
            
            print(f"[INFO] 提交字幕生成任务...", flush=True)
            print(f"[INFO] 音频文件: {audio_path}", flush=True)
            print(f"[INFO] 音频大小: {len(audio_data) / 1024 / 1024:.2f} MB", flush=True)
            
            req = urllib.request.Request(
                submit_url,
                data=audio_data,
                headers=headers,
                method='POST'
            )
            
            with urllib.request.urlopen(req, timeout=60) as response:
                response_data = response.read().decode('utf-8')
                result = json.loads(response_data)
                print(f"[DEBUG] 提交响应: {json.dumps(result, ensure_ascii=False)}", flush=True)
                if result.get("message") == "Success":
                    job_id = result.get("id")
                    print(f"[INFO] 任务提交成功，任务ID: {job_id}", flush=True)
                    return job_id
                else:
                    print(f"[ERROR] 任务提交失败: {result}", flush=True)
                    return None
                
        except Exception as e:
            print(f"[ERROR] 提交任务时发生异常: {e}", flush=True)
            import traceback
            print(traceback.format_exc(), flush=True)
            return None
    
    def query_result(self, job_id: str, blocking: bool = True) -> list[dict[str, Any]] | None:
        """查询字幕生成结果"""
        try:
            params = {
                "id": job_id,
            }
            
            if not blocking:
                params["blocking"] = "0"
            
            query_url = f"{self.base_url}/query?{urllib.parse.urlencode(params)}"
            
            headers = {
                "x-api-key": self.token,
            }
            
            req = urllib.request.Request(
                query_url,
                headers=headers,
                method='GET'
            )
            
            with urllib.request.urlopen(req, timeout=30) as response:
                response_data = response.read().decode('utf-8')
                result = json.loads(response_data)
                print(f"[DEBUG] 查询响应: {json.dumps(result, ensure_ascii=False)}", flush=True)
                
                if result.get("message") == "Success":
                    utterances = result.get("utterances", [])
                    return utterances
                else:
                    return None
                
        except Exception as e:
            print(f"[ERROR] 查询任务时发生异常: {e}", flush=True)
            return None
    
    def transcribe(self, audio_path: str, max_wait: int = 300) -> list[dict[str, Any]] | None:
        """执行字幕生成（提交任务并轮询结果）"""
        job_id = self.submit_task(audio_path)
        if not job_id:
            return None
        
        print("[INFO] 开始轮询识别结果...", flush=True)
        print("[INFO] 注意: 首次识别可能需要较长时间（1-5分钟）", flush=True)
        start_time = time.time()
        check_count = 0
        
        while True:
            time.sleep(2)
            check_count += 1
            
            utterances = self.query_result(job_id, blocking=False)
            
            if utterances is not None:
                print(f"[INFO] 识别完成，共 {len(utterances)} 句", flush=True)
                return utterances
            
            if check_count % 10 == 0:
                elapsed = time.time() - start_time
                print(f"[INFO] 处理中... 已等待 {elapsed:.0f} 秒", flush=True)
            
            if time.time() - start_time > max_wait:
                print("[ERROR] 查询超时", flush=True)
                return None


# ============================================================
# 主流程
# ============================================================

def run_doubao_mode(input_path: str, output_dir: str, appid: str, token: str) -> bool:
    """
    运行豆包模式：MSST降噪 + 豆包字幕生成
    """
    try:
        print("=" * 60, flush=True)
        print("[INFO] 模式B：MSST人声提取 + 豆包音视频字幕生成", flush=True)
        print("=" * 60, flush=True)
        
        # 步骤1: MSST人声提取（复用 mode_a 的方式）
        print("[INFO] 开始步骤1: MSST人声提取...", flush=True)
        vocals_path = run_msst_only(input_path, output_dir, wait_seconds=3)
        if not vocals_path:
            print("[ERROR] MSST人声提取失败", flush=True)
            return False
        print(f"[INFO] MSST人声提取完成: {vocals_path}", flush=True)
        
        # 步骤2: 豆包字幕生成
        print("=" * 60, flush=True)
        print("[INFO] 步骤2: 豆包音视频字幕生成", flush=True)
        print("=" * 60, flush=True)
        
        print("[INFO] 初始化豆包API...", flush=True)
        api = DoubaoCaptionAPI(appid, token)
        
        print("[INFO] 开始调用豆包API进行转写...", flush=True)
        utterances = api.transcribe(vocals_path)
        
        # 区分None（失败）和空列表（成功但无字幕内容）
        if utterances is None:
            print("[ERROR] 字幕生成失败 - API返回None", flush=True)
            return False
        
        print(f"[INFO] 获取到 {len(utterances)} 条字幕", flush=True)
        
        # 空列表表示API调用成功，但没有识别到语音（可能是静音片段）
        if len(utterances) == 0:
            print("[WARNING] API返回0条字幕（可能是静音或无语音片段），但仍视为成功", flush=True)
        
        # 保存SRT字幕
        print("[INFO] 正在保存SRT字幕...", flush=True)
        srt_dir = os.path.join(output_dir, "srt")
        ensure_dir(srt_dir)
        input_name = os.path.splitext(os.path.basename(input_path))[0]
        srt_path = os.path.join(srt_dir, f"{input_name}_STA.srt")
        try:
            result = save_srt(srt_path, utterances)
            if result:
                print(f"[SUCCESS] 字幕已保存: {srt_path}", flush=True)
                return True
            else:
                print("[ERROR] 保存字幕失败 (save_srt返回False)", flush=True)
                return False
        except Exception as e:
            print(f"[ERROR] 保存字幕时发生异常: {e}", flush=True)
            import traceback
            print(traceback.format_exc(), flush=True)
            return False
            
    except Exception as e:
        print(f"[ERROR] 运行豆包模式时发生异常: {e}", flush=True)
        import traceback
        print(traceback.format_exc(), flush=True)
        return False


def main():
    print(f"[INFO] Python版本: {sys.version}", flush=True)
    print(f"[INFO] 工作目录: {os.getcwd()}", flush=True)
    
    parser = argparse.ArgumentParser(
        description="模式B：MSST人声提取 + 豆包音视频字幕生成",
        formatter_class=argparse.RawDescriptionHelpFormatter
    )
    
    parser.add_argument(
        "--input", "-i",
        required=True,
        help="输入MP3文件路径"
    )
    parser.add_argument(
        "--output", "-o",
        required=True,
        help="输出目录"
    )
    parser.add_argument(
        "--appid",
        default=os.environ.get("DOUBAO_APPID", ""),
        help="豆包API的appid（可从环境变量 DOUBAO_APPID 读取）"
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("DOUBAO_TOKEN", ""),
        help="豆包API的token（可从环境变量 DOUBAO_TOKEN 读取）"
    )
    
    args = parser.parse_args()
    
    if not os.path.isfile(args.input):
        print(f"[ERROR] 输入文件不存在: {args.input}", flush=True)
        sys.exit(1)
    
    if not all([args.appid, args.token]):
        print("[ERROR] 豆包模式需要 --appid 和 --token 参数", flush=True)
        print("[ERROR] 可以通过环境变量设置: DOUBAO_APPID, DOUBAO_TOKEN", flush=True)
        sys.exit(1)
    
    ensure_dir(args.output)
    
    print("=" * 60, flush=True)
    print("[INFO] 模式B启动", flush=True)
    print("=" * 60, flush=True)
    print(f"[INFO] 输入文件: {args.input}", flush=True)
    print(f"[INFO] 输出目录: {args.output}", flush=True)
    
    success = run_doubao_mode(args.input, args.output, args.appid, args.token)
    
    if success:
        print("\n" + "=" * 60, flush=True)
        print("[SUCCESS] 模式B处理成功！", flush=True)
        print("=" * 60, flush=True)
        sys.exit(0)
    else:
        print("\n" + "=" * 60, flush=True)
        print("[ERROR] 模式B处理失败", flush=True)
        print("=" * 60, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("[WARNING] 用户中断执行", flush=True)
        sys.exit(130)
    except Exception as e:
        print(f"[ERROR] 未捕获的异常: {e}", flush=True)
        import traceback
        traceback.print_exc()
        sys.exit(1)

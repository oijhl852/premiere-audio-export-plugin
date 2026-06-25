# -*- coding: utf-8 -*-
"""
mode_a_legacy.py - 模式A：本地Whisper识别

流程：
  1. MSST人声提取
  2. 本地Whisper语音识别

用法：
  python mode_a_legacy.py --input <mp3路径> --output <输出目录>
"""

import sys
import io

# 设置 stdout/stderr 编码为 UTF-8
if sys.platform == 'win32':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8', errors='replace')

import argparse
import os
import subprocess
from pathlib import Path
from typing import Optional

# 导入公共工具（添加 tools 目录到路径以支持从 MSST 目录运行）
_script_dir = os.path.dirname(os.path.abspath(__file__))
if _script_dir not in sys.path:
    sys.path.insert(0, _script_dir)
from processor_utils import find_msst_root, find_workenv_python, ensure_dir


def run_msst_whisper(input_path: str, output_dir: str) -> bool:
    """
    运行MSST降噪 + 本地Whisper识别
    
    Args:
        input_path: 输入MP3文件路径
        output_dir: 输出目录
    
    Returns:
        是否成功
    """
    print("=" * 60, flush=True)
    print("[INFO] 模式A：MSST人声提取 + 本地Whisper识别", flush=True)
    print("=" * 60, flush=True)
    
    msst_root = find_msst_root()
    if not msst_root:
        print("[ERROR] 找不到 MSST_WebUI 安装目录", flush=True)
        print("[INFO] 请确保 MSST_WebUI 已安装，或设置环境变量 MSST_ROOT", flush=True)
        return False
    
    print(f"[INFO] 找到 MSST 目录: {msst_root}", flush=True)
    
    # 使用插件自带的 audio_pipeline.py（包含自定义模型配置和 --no-tta 参数）
    pipeline_path = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "audio_pipeline.py"))
    if not os.path.isfile(pipeline_path):
        print(f"[ERROR] 找不到 pipeline 脚本: {pipeline_path}", flush=True)
        return False
    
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
        return False
    
    # 将相对路径转为绝对路径（工作目录可能是 MSST 根目录）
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
        "--no-tta"
    ]
    
    print(f"[INFO] 执行命令: {' '.join(cmd)}", flush=True)
    
    try:
        env = os.environ.copy()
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
        
        for line in process.stdout:
            line = line.strip()
            if line:
                print(line, flush=True)
        
        process.wait()
        
        if process.returncode == 0:
            print("[SUCCESS] 模式A执行成功", flush=True)
            return True
        else:
            print(f"[ERROR] 模式A执行失败，退出码: {process.returncode}", flush=True)
            return False
            
    except Exception as e:
        print(f"[ERROR] 执行模式A时出错: {e}", flush=True)
        import traceback
        print(traceback.format_exc(), flush=True)
        return False


def main():
    print(f"[INFO] Python版本: {sys.version}", flush=True)
    print(f"[INFO] 工作目录: {os.getcwd()}", flush=True)
    
    parser = argparse.ArgumentParser(
        description="模式A：MSST人声提取 + 本地Whisper识别",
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
    
    args = parser.parse_args()
    
    if not os.path.isfile(args.input):
        print(f"[ERROR] 输入文件不存在: {args.input}", flush=True)
        sys.exit(1)
    
    ensure_dir(args.output)
    
    print("=" * 60, flush=True)
    print("[INFO] 模式A启动", flush=True)
    print("=" * 60, flush=True)
    print(f"[INFO] 输入文件: {args.input}", flush=True)
    print(f"[INFO] 输出目录: {args.output}", flush=True)
    
    success = run_msst_whisper(args.input, args.output)
    
    if success:
        print("\n" + "=" * 60, flush=True)
        print("[SUCCESS] 模式A处理成功！", flush=True)
        print("=" * 60, flush=True)
        sys.exit(0)
    else:
        print("\n" + "=" * 60, flush=True)
        print("[ERROR] 模式A处理失败", flush=True)
        print("=" * 60, flush=True)
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"[ERROR] 未捕获的异常: {e}", flush=True)
        import traceback
        traceback.print_exc()
        sys.exit(1)

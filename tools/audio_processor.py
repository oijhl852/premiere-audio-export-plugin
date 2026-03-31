# -*- coding: utf-8 -*-
"""
audio_processor.py - 音频处理主控脚本（调度器）
用于 Premiere Pro 插件 "神奇妙妙工具" 的音频导出和字幕识别

支持三种处理模式：
  模式A (legacy): MSST降噪 + 本地Whisper识别
  模式B (doubao): MSST降噪 + 豆包音视频字幕生成API
  模式C (ata):    MSST降噪 + 豆包ATA音频文本对齐

用法：
  python audio_processor.py --input <mp3路径> --output <输出目录> --mode <legacy|doubao|ata>

参数：
  --input    输入MP3文件路径（必填）
  --output   输出目录（必填）
  --mode     处理模式：legacy(默认), doubao, 或 ata
  --appid    豆包API的appid（mode=doubao/ata时必填，或设置环境变量 DOUBAO_APPID）
  --token    豆包API的token（mode=doubao/ata时必填，或设置环境变量 DOUBAO_TOKEN）
  --text     参考文本文件路径（mode=ata时必填）

注意：
  本脚本作为调度器，根据mode参数调用对应的模式脚本：
  - mode_a_legacy.py
  - mode_b_doubao.py
  - mode_c_ata.py
"""

# 先输出启动信息（不依赖任何导入）
import sys
import io

# 设置 stdout/stderr 编码为 UTF-8，避免 Windows 控制台 GBK 编码错误
if sys.platform == 'win32':
    sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding='utf-8', errors='replace')
    sys.stderr = io.TextIOWrapper(sys.stderr.buffer, encoding='utf-8', errors='replace')

print(f"[DEBUG] Python 启动: {sys.executable}", flush=True)
print(f"[DEBUG] Python 版本: {sys.version}", flush=True)
print(f"[DEBUG] 命令行参数: {sys.argv}", flush=True)

import argparse
import os
import subprocess
from pathlib import Path
from typing import Optional


# ============================================================
# 调度器：根据模式调用对应的脚本
# ============================================================

def get_script_dir() -> str:
    """获取当前脚本所在目录"""
    return os.path.dirname(os.path.abspath(__file__))


def get_msst_python_cmd() -> list[str]:
    """
    获取用于运行 MSST 相关脚本的 Python 命令
    返回命令列表，如 ['D:\\MSST_WebUI\\workenv\\python.exe'] 或 ['python']
    """
    from processor_utils import find_workenv_python
    
    # 优先使用 MSST workenv Python
    msst_python = find_workenv_python()
    if msst_python:
        print(f"[INFO] 使用 MSST Python: {msst_python}", flush=True)
        return [msst_python]
    
    # 回退到系统 Python
    print(f"[WARNING] 未找到 MSST Python，使用系统 Python", flush=True)
    return [sys.executable]


def run_mode_script(mode: str, args: argparse.Namespace) -> bool:
    """
    根据模式调用对应的模式脚本
    
    Args:
        mode: 处理模式 (legacy, doubao, ata)
        args: 命令行参数
    
    Returns:
        是否成功
    """
    script_dir = get_script_dir()
    
    # 模式脚本映射
    mode_scripts = {
        "legacy": "mode_a_legacy.py",
        "doubao": "mode_b_doubao.py",
        "ata": "mode_c_ata.py"
    }
    
    script_name = mode_scripts.get(mode)
    if not script_name:
        print(f"[ERROR] 未知的处理模式: {mode}", flush=True)
        return False
    
    script_path = os.path.join(script_dir, script_name)
    if not os.path.isfile(script_path):
        print(f"[ERROR] 找不到模式脚本: {script_path}", flush=True)
        return False
    
    # 获取 Python 命令
    python_cmd = get_msst_python_cmd()
    
    # 构建命令
    cmd = python_cmd + [script_path, "--input", args.input, "--output", args.output]
    
    # 添加豆包API参数（如果提供）
    if args.appid:
        cmd.extend(["--appid", args.appid])
    if args.token:
        cmd.extend(["--token", args.token])
    
    # ATA模式需要参考文本
    if mode == "ata" and args.text:
        cmd.extend(["--text", args.text])
    
    print(f"[INFO] 调度到模式脚本: {script_name}", flush=True)
    print(f"[INFO] 执行命令: {' '.join(cmd)}", flush=True)
    print(f"[DEBUG] 命令列表: {cmd}", flush=True)
    
    # 对于需要 MSST 的模式，使用 MSST 根目录作为工作目录
    from processor_utils import find_msst_root
    msst_root = find_msst_root()
    if msst_root:
        work_dir = msst_root
        print(f"[DEBUG] 工作目录: {work_dir} (MSST 根目录)", flush=True)
    else:
        work_dir = script_dir
        print(f"[DEBUG] 工作目录: {work_dir} (脚本目录)", flush=True)
    
    try:
        env = os.environ.copy()
        env['PYTHONIOENCODING'] = 'utf-8'
        
        print(f"[INFO] 启动子进程: {' '.join(cmd[:3])}...", flush=True)
        
        process = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            env=env,
            cwd=work_dir
        )
        
        # 实时读取并转发输出
        stdout_lines = []
        stderr_lines = []
        
        import threading
        
        def read_stream(stream, lines_list, name):
            try:
                for line in stream:
                    line = line.rstrip()
                    if line:
                        print(line, flush=True)
                        lines_list.append(line)
                        if len(lines_list) > 50:
                            lines_list.pop(0)
            except Exception as e:
                print(f"[DEBUG] 读取 {name} 流时出错: {e}", flush=True)
        
        # 启动线程读取 stdout 和 stderr
        stdout_thread = threading.Thread(target=read_stream, args=(process.stdout, stdout_lines, "stdout"))
        stderr_thread = threading.Thread(target=read_stream, args=(process.stderr, stderr_lines, "stderr"))
        stdout_thread.start()
        stderr_thread.start()
        
        returncode = process.wait()
        stdout_thread.join(timeout=5)
        stderr_thread.join(timeout=5)
        
        if returncode == 0:
            print(f"[SUCCESS] 模式 {mode} 执行成功", flush=True)
            return True
        else:
            print(f"[ERROR] 模式 {mode} 执行失败，退出码: {returncode}", flush=True)
            if stdout_lines:
                print(f"[DEBUG] 最后几行 stdout:", flush=True)
                for line in stdout_lines[-10:]:
                    print(f"  > {line}", flush=True)
            if stderr_lines:
                print(f"[DEBUG] 最后几行 stderr:", flush=True)
                for line in stderr_lines[-10:]:
                    print(f"  > {line}", flush=True)
            return False
            
    except Exception as e:
        print(f"[ERROR] 执行模式脚本时出错: {e}", flush=True)
        import traceback
        print(traceback.format_exc(), flush=True)
        return False


# ============================================================
# 主函数
# ============================================================

def main():
    # 打印Python环境信息（用于调试）
    print(f"[INFO] Python版本: {sys.version}", flush=True)
    print(f"[INFO] 工作目录: {os.getcwd()}", flush=True)
    
    parser = argparse.ArgumentParser(
        description="音频处理主控脚本 - 支持三种处理模式",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
示例:
  # 模式A：MSST + 本地Whisper
  python audio_processor.py -i input.mp3 -o ./output --mode legacy
  
  # 模式B：MSST + 豆包音视频字幕生成
  python audio_processor.py -i input.mp3 -o ./output --mode doubao \
    --appid your_appid --token your_token
  
  # 模式C：MSST + 豆包ATA音频文本对齐
  python audio_processor.py -i input.mp3 -o ./output --mode ata \
    --text reference.txt --appid your_appid --token your_token
        """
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
        "--mode", "-m",
        choices=["legacy", "doubao", "ata"],
        default="legacy",
        help="处理模式：legacy(默认), doubao, 或 ata"
    )
    parser.add_argument(
        "--appid",
        default=os.environ.get("DOUBAO_APPID", ""),
        help="豆包API的appid（mode=doubao/ata时可用，或设置环境变量 DOUBAO_APPID）"
    )
    parser.add_argument(
        "--token",
        default=os.environ.get("DOUBAO_TOKEN", ""),
        help="豆包API的token（mode=doubao/ata时可用，或设置环境变量 DOUBAO_TOKEN）"
    )
    parser.add_argument(
        "--text",
        default="",
        help="参考文本文件路径（mode=ata时必填）"
    )
    
    args = parser.parse_args()
    
    # 验证输入文件
    if not os.path.isfile(args.input):
        print(f"[ERROR] 输入文件不存在: {args.input}", flush=True)
        sys.exit(1)
    
    # ATA模式需要参考文本
    if args.mode == "ata" and not args.text:
        print("[ERROR] ATA模式需要 --text 参数指定参考文本文件", flush=True)
        sys.exit(1)
    
    # 确保输出目录存在
    os.makedirs(args.output, exist_ok=True)
    
    print("=" * 60, flush=True)
    print("[INFO] 音频处理主控脚本启动", flush=True)
    print("=" * 60, flush=True)
    print(f"[INFO] 输入文件: {args.input}", flush=True)
    print(f"[INFO] 输出目录: {args.output}", flush=True)
    print(f"[INFO] 处理模式: {args.mode}", flush=True)
    
    # 根据模式执行
    success = run_mode_script(args.mode, args)
    
    if success:
        print("\n" + "=" * 60, flush=True)
        print("[SUCCESS] 处理成功完成！", flush=True)
        print("=" * 60, flush=True)
        sys.exit(0)
    else:
        print("\n" + "=" * 60, flush=True)
        print("[ERROR] 处理失败", flush=True)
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

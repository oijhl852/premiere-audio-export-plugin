# -*- coding: utf-8 -*-
"""
mode_c_ata.py - 模式C：ATA音频文本对齐

流程：
  1. MSST人声提取（复用 mode_a 的方式）
  2. 豆包ATA（Audio-Text Alignment）API对齐

用法：
  python mode_c_ata.py --input <mp3路径> --output <输出目录> --text <参考文本文件> --appid <appid> --token <token>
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
import json
import time
from pathlib import Path
from typing import Optional, List, Dict

# 将 tools 目录添加到 Python 路径，以便导入 processor_utils
_tools_dir = os.path.dirname(os.path.abspath(__file__))
if _tools_dir not in sys.path:
    sys.path.insert(0, _tools_dir)

# 导入公共工具
from processor_utils import find_msst_root, find_workenv_python, ensure_dir, save_srt, setup_ffmpeg_env, run_msst_only


# ============================================================
# 步骤2: 豆包ATA API
# ============================================================

class DoubaoATAAPI:
    """豆包ATA（Audio-Text Alignment）API封装"""
    
    def __init__(self, appid: str, token: str):
        self.appid = appid
        self.token = token
        self.base_url = "https://openspeech.bytedance.com/api/v1/vc"
    
    def submit_task(self, audio_path: str, reference_text: str) -> Optional[str]:
        """
        提交ATA对齐任务
        
        Args:
            audio_path: 音频文件路径
            reference_text: 参考文本
        
        Returns:
            任务ID，失败返回None
        """
        try:
            import urllib.request
            import urllib.error
            import urllib.parse
            import json
            
            # 读取音频文件
            with open(audio_path, 'rb') as f:
                audio_data = f.read()
            
            # 根据官方文档，使用 multipart/form-data 格式
            # 关键：audio_text 通过 URL 参数传递，Body 直接传输音频二进制
            boundary = '----WebKitFormBoundary' + os.urandom(16).hex()
            
            # 构建请求体
            body_parts = []
            
            # 添加 audio-text 字段
            body_parts.append(f'--{boundary}\r\n'.encode())
            body_parts.append('Content-Disposition: form-data; name="audio-text"\r\n\r\n'.encode())
            body_parts.append(f'{reference_text}\r\n'.encode())
            
            # 结束边界
            body_parts.append(f'--{boundary}--\r\n'.encode())
            
            body = b''.join(body_parts)
            
            # URL 参数
            params = {
                "appid": self.appid,
                "caption_type": "speech",
                "caption_category": "2",
                "cluster": "ata_cluster",
                "audio_text": reference_text,  # 也要在URL参数中传递
            }
            
            submit_url = f"{self.base_url}/submit?{urllib.parse.urlencode(params)}"
            
            # 根据文档：Content-Type 是 audio/wav
            headers = {
                "Content-Type": f"audio/wav",
                "x-api-key": self.token,
            }
            
            print(f"[INFO] 提交ATA对齐任务...", flush=True)
            print(f"[INFO] 音频文件: {audio_path}", flush=True)
            print(f"[INFO] 音频大小: {len(audio_data) / 1024 / 1024:.2f} MB", flush=True)
            print(f"[INFO] 参考文本长度: {len(reference_text)} 字符", flush=True)
            print(f"[INFO] appid: {self.appid}", flush=True)
            
            # 使用 multipart/form-data，但只包含 audio-text，音频直接作为二进制
            # 需要重新构建请求体，包含音频数据
            body_parts = []
            
            # 添加 audio-text 字段
            body_parts.append(f'--{boundary}\r\n'.encode())
            body_parts.append('Content-Disposition: form-data; name="audio-text"\r\n\r\n'.encode())
            body_parts.append(f'{reference_text}\r\n'.encode())
            
            # 添加音频文件
            body_parts.append(f'--{boundary}\r\n'.encode())
            audio_filename = os.path.basename(audio_path)
            # 根据文档使用 audio/wav Content-Type
            body_parts.append(f'Content-Disposition: form-data; name="data"; filename="{audio_filename}"\r\n'.encode())
            body_parts.append(b'Content-Type: audio/wav\r\n\r\n')
            body_parts.append(audio_data)
            body_parts.append(b'\r\n')
            
            # 结束边界
            body_parts.append(f'--{boundary}--\r\n'.encode())
            
            body = b''.join(body_parts)
            
            headers = {
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "x-api-key": self.token,
            }
            
            print(f"[DEBUG] 提交URL: {submit_url}", flush=True)
            
            req = urllib.request.Request(
                submit_url,
                data=body,
                headers=headers,
                method='POST'
            )
            
            try:
                with urllib.request.urlopen(req, timeout=120) as response:
                    response_data = response.read().decode('utf-8')
                    print(f"[DEBUG] 提交响应: {response_data}", flush=True)
                    
                    result = json.loads(response_data)
                    if result.get("message") == "Success":
                        job_id = result.get("id")
                        print(f"[INFO] 任务提交成功，任务ID: {job_id}", flush=True)
                        return job_id
                    else:
                        print(f"[ERROR] 任务提交失败: {result}", flush=True)
                        return None
            except urllib.error.HTTPError as e:
                # 读取错误响应体以获取详细错误信息
                error_body = e.read().decode('utf-8', errors='replace')
                print(f"[ERROR] HTTP {e.code} 错误: {e.reason}", flush=True)
                print(f"[ERROR] 错误响应体: {error_body}", flush=True)
                return None
                
        except Exception as e:
            print(f"[ERROR] 提交任务时发生异常: {e}", flush=True)
            import traceback
            print(traceback.format_exc(), flush=True)
            return None
    
    def query_result(self, job_id: str, blocking: bool = True) -> Optional[List[Dict]]:
        """
        查询ATA对齐结果
        
        Args:
            job_id: 任务ID
            blocking: 是否阻塞等待结果
        
        Returns:
            对齐结果列表，失败返回None
        """
        try:
            import urllib.request
            import urllib.parse
            
            params = {
                "id": job_id,
                "appid": self.appid,
            }
            
            if not blocking:
                params["blocking"] = "0"
            
            query_url = f"{self.base_url}/query?{urllib.parse.urlencode(params)}"
            
            headers = {
                "x-api-key": self.token,
            }
            
            print(f"[INFO] 查询任务结果...", flush=True)
            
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
                    print(f"[INFO] 对齐完成，共 {len(utterances)} 句", flush=True)
                    return utterances
                else:
                    print(f"[DEBUG] 任务处理中: {result.get('message')}", flush=True)
                    return None
                
        except Exception as e:
            print(f"[ERROR] 查询任务时发生异常: {e}", flush=True)
            import traceback
            print(traceback.format_exc(), flush=True)
            return None
    
    def align(self, audio_path: str, reference_text: str, max_wait: int = 300) -> Optional[List[Dict]]:
        """
        执行ATA对齐（提交任务并轮询结果）
        
        Args:
            audio_path: 音频文件路径
            reference_text: 参考文本
            max_wait: 最大等待时间（秒）
        
        Returns:
            对齐结果列表，失败返回None
        """
        # 提交任务
        job_id = self.submit_task(audio_path, reference_text)
        if not job_id:
            return None
        
        # 轮询查询结果
        print("[INFO] 开始轮询对齐结果...", flush=True)
        start_time = time.time()
        check_count = 0
        
        while True:
            time.sleep(2)
            check_count += 1
            
            utterances = self.query_result(job_id, blocking=False)
            
            if utterances is not None:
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

def run_ata_mode(input_path: str, output_dir: str, text_file: str, appid: str, token: str) -> bool:
    """
    运行ATA模式：MSST降噪 + 豆包ATA对齐
    
    Args:
        input_path: 输入MP3文件路径
        output_dir: 输出目录
        text_file: 参考文本文件路径
        appid: 豆包API appid
        token: 豆包API token
    
    Returns:
        是否成功
    """
    try:
        print("=" * 60, flush=True)
        print("[INFO] 模式C：MSST人声提取 + 豆包ATA音频文本对齐", flush=True)
        print("=" * 60, flush=True)
        
        # 读取参考文本
        if not os.path.isfile(text_file):
            print(f"[ERROR] 参考文本文件不存在: {text_file}", flush=True)
            return False
        
        try:
            with open(text_file, 'r', encoding='utf-8') as f:
                reference_text = f.read().strip()
            print(f"[INFO] 已读取参考文本: {len(reference_text)} 字符", flush=True)
        except Exception as e:
            print(f"[ERROR] 读取参考文本失败: {e}", flush=True)
            return False
        
        # 步骤1: MSST人声提取
        print("[INFO] 开始步骤1: MSST人声提取...", flush=True)
        vocals_path = run_msst_only(input_path, output_dir)
        if not vocals_path:
            print("[ERROR] MSST人声提取失败", flush=True)
            return False
        print(f"[INFO] MSST人声提取完成: {vocals_path}", flush=True)
        
        # 步骤2: 豆包ATA对齐
        print("=" * 60, flush=True)
        print("[INFO] 步骤2: 豆包ATA音频文本对齐", flush=True)
        print("[INFO] 注意: 此步骤需要上传音频到豆包服务器，可能需要几分钟时间", flush=True)
        print("=" * 60, flush=True)
        
        print("[INFO] 初始化豆包ATA API...", flush=True)
        api = DoubaoATAAPI(appid, token)
        
        print("[INFO] 开始调用豆包ATA API进行对齐...", flush=True)
        utterances = api.align(vocals_path, reference_text)
        
        # 区分None（失败）和空列表（成功但无对齐内容）
        if utterances is None:
            print("[ERROR] ATA对齐失败 - API返回None", flush=True)
            return False
        
        print(f"[INFO] 获取到 {len(utterances)} 条对齐结果", flush=True)
        
        # 空列表表示API调用成功，但没有对齐结果
        if len(utterances) == 0:
            print("[WARNING] API返回0条对齐结果（可能是静音或无匹配内容），但仍视为成功", flush=True)
        
        # 保存SRT字幕
        print("[INFO] 正在保存SRT字幕...", flush=True)
        srt_dir = os.path.join(output_dir, "srt")
        ensure_dir(srt_dir)
        input_name = os.path.splitext(os.path.basename(input_path))[0]
        srt_path = os.path.join(srt_dir, f"{input_name}_ATA.srt")
        if save_srt(srt_path, utterances):
            print(f"[SUCCESS] 对齐字幕已保存: {srt_path}", flush=True)
            return True
        else:
            print("[ERROR] 保存字幕失败", flush=True)
            return False
            
    except Exception as e:
        print(f"[ERROR] 运行ATA模式时发生异常: {e}", flush=True)
        import traceback
        print(traceback.format_exc(), flush=True)
        return False


def main():
    print(f"[INFO] Python版本: {sys.version}", flush=True)
    print(f"[INFO] 工作目录: {os.getcwd()}", flush=True)
    
    parser = argparse.ArgumentParser(
        description="模式C：MSST人声提取 + 豆包ATA音频文本对齐",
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
        "--text", "-t",
        required=True,
        help="参考文本文件路径（txt格式）"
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
    
    # 处理 --text 参数：可能是文件路径，也可能是直接传递的文本内容
    # 如果不是有效文件路径，且长度较长（>50字符），则认为是直接文本内容，需要保存到临时文件
    text_file = args.text
    if not os.path.isfile(args.text) and len(args.text) > 50:
        print(f"[INFO] 检测到直接文本内容（{len(args.text)}字符），保存到临时文件...", flush=True)
        # 保存到临时文件
        import tempfile
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', suffix='.txt', delete=False) as tf:
            tf.write(args.text)
            text_file = tf.name
        print(f"[INFO] 临时文本文件: {text_file}", flush=True)
    
    if not os.path.isfile(text_file):
        print(f"[ERROR] 参考文本文件不存在: {text_file}", flush=True)
        sys.exit(1)
    
    if not all([args.appid, args.token]):
        print("[ERROR] ATA模式需要 --appid 和 --token 参数", flush=True)
        print("[ERROR] 可以通过环境变量设置: DOUBAO_APPID, DOUBAO_TOKEN", flush=True)
        sys.exit(1)
    
    ensure_dir(args.output)
    
    print("=" * 60, flush=True)
    print("[INFO] 模式C启动", flush=True)
    print("=" * 60, flush=True)
    print(f"[INFO] 输入文件: {args.input}", flush=True)
    print(f"[INFO] 输出目录: {args.output}", flush=True)
    print(f"[INFO] 参考文本: {text_file[:100] if len(text_file) > 100 else text_file}...", flush=True)
    
    success = run_ata_mode(args.input, args.output, text_file, args.appid, args.token)
    
    if success:
        print("\n" + "=" * 60, flush=True)
        print("[SUCCESS] 模式C处理成功！", flush=True)
        print("=" * 60, flush=True)
        sys.exit(0)
    else:
        print("\n" + "=" * 60, flush=True)
        print("[ERROR] 模式C处理失败", flush=True)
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

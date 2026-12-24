#!/usr/bin/env python3
"""Local batch Whisper worker, one JSON object per line; not a streaming ASR server.

Input:  {"id": "...", "audio": "<base64 mono 16 kHz PCM16LE>", "language": "zh"}
Output: {"id": "...", "text": "..."} or {"id": "...", "error": {"code": ..., "message": ...}}
Each process uses one absolute local model directory. Input is held only in memory.
Requests are serial. Cancellation, incremental results and live capture are not implemented.
"""
import base64
import binascii
import contextlib
import ctypes
import io
import json
import os
from pathlib import Path
import re
import sys

MAX_AUDIO_BYTES = 320_000  # 10 seconds of mono 16 kHz signed 16-bit PCM.
MAX_MESSAGE_BYTES = 440_000
MAX_ID_CHARS = 128
MAX_TEXT_CHARS = 65_536
LANGUAGE_PATTERN = re.compile(r'^[a-z]{2,3}$')


def validate_model_path(value):
    """Require existing absolute directory with Whisper config and local weights."""
    if not isinstance(value, str) or not value or not Path(value).is_absolute():
        raise ValueError('A local absolute model directory is required')
    try:
        path = Path(value).resolve(strict=True)
        if not path.is_dir():
            raise ValueError('A local model directory is required')
        config = json.loads((path / 'config.json').read_text(encoding='utf-8'))
        if not isinstance(config, dict) or config.get('model_type') != 'whisper':
            raise ValueError('Whisper model config is required')
        if not any((path / name).is_file() for name in ('weights.npz', 'weights.safetensors')):
            raise ValueError('Local model weights are required')
        return path
    except (OSError, ValueError, TypeError, json.JSONDecodeError) as exc:
        raise ValueError('A valid local Whisper model directory is required') from exc


def disable_network():
    """Block Python socket networking and prevent model-library downloads.

    This is a guard for the trusted local runtime, not an OS-level network sandbox.
    """
    import socket

    def blocked(*args, **kwargs):
        raise OSError('Network access disabled for local transcription')

    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    for name in ('connect', 'connect_ex', 'send', 'sendall', 'sendto', 'sendmsg'):
        if hasattr(socket.socket, name):
            setattr(socket.socket, name, blocked)
    socket.create_connection = blocked
    socket.getaddrinfo = blocked


def local_transcribe(pcm, model_path, language):
    """Convert PCM in memory and call the preinstalled MLX Whisper runtime."""
    import numpy as np
    import mlx_whisper
    # No remote fallback even if a supplied path disappears between validation and use.
    import mlx_whisper.load_models as load_models

    def no_download(*args, **kwargs):
        raise OSError('Model downloading disabled')

    load_models.snapshot_download = no_download
    if not model_path.is_dir():
        raise OSError('Local model unavailable')
    samples = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768.0
    result = mlx_whisper.transcribe(
        samples, path_or_hf_repo=str(model_path), language=language,
        temperature=0, verbose=None,
    )
    text = result.get('text') if isinstance(result, dict) else None
    if not isinstance(text, str):
        raise ValueError('Invalid ASR response')
    return text


def error_reply(request_id, code, message):
    return {'id': request_id, 'error': {'code': code, 'message': message}}



def valid_unicode(value):
    try:
        value.encode('utf-8', errors='strict')
        return True
    except UnicodeEncodeError:
        return False


@contextlib.contextmanager
def silence_inference_output():
    """Suppress Python, fd 1/2, and flushed C stdio output during serial inference.

    The worker is single-threaded at the protocol layer. This cannot suppress
    output from native threads that write after the inference call returns.
    """
    with open(os.devnull, 'w', encoding='utf-8') as sink:
        saved_stdout = os.dup(1)
        try:
            saved_stderr = os.dup(2)
        except BaseException:
            os.close(saved_stdout)
            raise
        try:
            os.dup2(sink.fileno(), 1)
            os.dup2(sink.fileno(), 2)
            try:
                with contextlib.redirect_stdout(sink), contextlib.redirect_stderr(sink):
                    yield
            finally:
                # C stdio can buffer data beyond the native function's return.
                sink.flush()
                ctypes.CDLL('msvcrt' if os.name == 'nt' else None).fflush(None)
        finally:
            try:
                os.dup2(saved_stdout, 1)
            finally:
                try:
                    os.dup2(saved_stderr, 2)
                finally:
                    os.close(saved_stdout)
                    os.close(saved_stderr)


def process_request(request, model_path, transcribe):
    if not isinstance(request, dict):
        return error_reply(None, 'INVALID_REQUEST', '请求格式无效')
    request_id = request.get('id')
    if not isinstance(request_id, str) or not request_id or len(request_id) > MAX_ID_CHARS or not valid_unicode(request_id):
        return error_reply(None, 'INVALID_ID', '请求 ID 无效')
    if 'audio' not in request or 'language' not in request:
        return error_reply(request_id, 'INVALID_REQUEST', '缺少必要字段')
    language = request['language']
    if not isinstance(language, str) or not LANGUAGE_PATTERN.fullmatch(language):
        return error_reply(request_id, 'INVALID_LANGUAGE', '语言代码无效')
    encoded = request['audio']
    if not isinstance(encoded, str):
        return error_reply(request_id, 'INVALID_BASE64', '音频编码无效')
    if not encoded:
        return error_reply(request_id, 'EMPTY_AUDIO', '音频为空')
    if len(encoded) > 4 * ((MAX_AUDIO_BYTES + 2) // 3):
        return error_reply(request_id, 'AUDIO_TOO_LARGE', '音频超过长度限制')
    try:
        pcm = base64.b64decode(encoded, validate=True)
    except (ValueError, binascii.Error):
        return error_reply(request_id, 'INVALID_BASE64', '音频编码无效')
    if not pcm:
        return error_reply(request_id, 'EMPTY_AUDIO', '音频为空')
    if len(pcm) > MAX_AUDIO_BYTES:
        return error_reply(request_id, 'AUDIO_TOO_LARGE', '音频超过长度限制')
    if len(pcm) % 2:
        return error_reply(request_id, 'INVALID_PCM', 'PCM16 数据长度无效')
    # Only exact digital zero is silent; do not filter low-volume audio.
    if not any(pcm):
        return {'id': request_id, 'text': ''}
    try:
        # The backend may print input-derived content through Python or native C code.
        with silence_inference_output():
            text = transcribe(pcm, model_path, language)
        if not isinstance(text, str) or len(text) > MAX_TEXT_CHARS or not valid_unicode(text):
            raise ValueError('invalid transcription response')
    except Exception:
        return error_reply(request_id, 'INFERENCE_FAILED', '本地转写失败')
    return {'id': request_id, 'text': text}



def open_protocol_stream():
    """Reserve original stdout for JSONL and suppress native fd 1/2 for process lifetime.

    Invoke only in this dedicated single-worker process before starting inference.
    Direct library use of serve() alone does not provide lifetime-wide isolation.
    """
    if os.name == 'nt':
        import msvcrt
        msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
        msvcrt.setmode(1, os.O_BINARY)
    protocol = os.fdopen(os.dup(1), 'wb', buffering=0)
    try:
        saved_stderr = os.dup(2)
    except BaseException:
        protocol.close()
        raise
    sink = None
    try:
        sink = os.open(os.devnull, os.O_WRONLY)
        os.dup2(sink, 1)
        os.dup2(sink, 2)
    except BaseException:
        try:
            os.dup2(protocol.fileno(), 1)
        finally:
            os.dup2(saved_stderr, 2)
            os.close(saved_stderr)
            if sink is not None:
                os.close(sink)
            protocol.close()
        raise
    os.close(saved_stderr)
    os.close(sink)
    return protocol


def send(stream, data):
    stream.write((json.dumps(data, ensure_ascii=False, separators=(',', ':')) + '\n').encode('utf-8'))
    stream.flush()


def serve(input_stream, output_stream, model_path, transcribe=local_transcribe):
    while True:
        line = input_stream.readline(MAX_MESSAGE_BYTES + 1)
        if not line:
            return
        if len(line) > MAX_MESSAGE_BYTES:
            while not line.endswith(b'\n'):
                line = input_stream.readline(MAX_MESSAGE_BYTES + 1)
                if not line:
                    break
            send(output_stream, error_reply(None, 'MESSAGE_TOO_LARGE', '请求超过长度限制'))
            continue
        try:
            request = json.loads(line.decode('utf-8'))
        except (UnicodeDecodeError, ValueError, RecursionError):
            send(output_stream, error_reply(None, 'INVALID_JSON', '请求不是有效 JSON'))
            continue
        send(output_stream, process_request(request, model_path, transcribe))


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print('用法: whisper_worker.py <本地模型绝对路径>', file=sys.stderr)
        return 2
    try:
        model_path = validate_model_path(args[0])
    except ValueError:
        print('本地 Whisper 模型路径无效或权重缺失', file=sys.stderr)
        return 2
    with open_protocol_stream() as protocol:
        disable_network()
        serve(sys.stdin.buffer, protocol, model_path)
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

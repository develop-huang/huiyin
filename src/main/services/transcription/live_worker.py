#!/usr/bin/env python3
"""Experimental local VAD + Whisper JSONL worker; audio stays in memory.

Usage: live_worker.py /absolute/whisper/model /absolute/silero_vad.jit
Input: {id, op:'feed', audio:base64 PCM16LE} or {id, op:'finish'}.
Output: {id, texts:[...]} or {id, error:{code,message}}. Serial use only.
"""
import argparse
import base64
import binascii
import json
from pathlib import Path
import sys

# The worker handles audio in memory and should not create cache files beside
# application sources when started from a development checkout.
sys.dont_write_bytecode = True
import whisper_worker as whisper
from vad_segmenter import Segmenter, SileroDetector
from backends import get_backend

MAX_AUDIO_BYTES = whisper.MAX_AUDIO_BYTES
MAX_MESSAGE_BYTES = whisper.MAX_MESSAGE_BYTES
MAX_TEXT_CHARS = whisper.MAX_TEXT_CHARS


class Session:
    def __init__(self, detector, model_path, transcribe=whisper.local_transcribe, **segment_options):
        self.segmenter = Segmenter(detector, **segment_options)
        self.model_path = model_path
        self.transcribe = transcribe
        self.finished = False
        self.failed = False

    def process(self, request):
        if not isinstance(request, dict):
            return whisper.error_reply(None, 'INVALID_REQUEST', '请求格式无效')
        request_id = request.get('id')
        if (not isinstance(request_id, str) or not request_id or
                len(request_id) > whisper.MAX_ID_CHARS or not whisper.valid_unicode(request_id)):
            return whisper.error_reply(None, 'INVALID_ID', '请求 ID 无效')
        op = request.get('op')
        if ((op == 'feed' and set(request) != {'id', 'op', 'audio'}) or
                (op == 'finish' and set(request) != {'id', 'op'}) or
                op not in ('feed', 'finish')):
            return whisper.error_reply(request_id, 'INVALID_REQUEST', '请求格式无效')
        if self.failed:
            return whisper.error_reply(request_id, 'SESSION_FAILED', '本地听记已停止')
        if self.finished:
            return whisper.error_reply(request_id, 'SESSION_FINISHED', '本地听记已结束')
        pcm = b''
        if op == 'feed':
            encoded = request['audio']
            if not isinstance(encoded, str):
                return whisper.error_reply(request_id, 'INVALID_BASE64', '音频编码无效')
            if not encoded:
                return whisper.error_reply(request_id, 'EMPTY_AUDIO', '音频为空')
            if len(encoded) > 4 * ((MAX_AUDIO_BYTES + 2) // 3):
                return whisper.error_reply(request_id, 'AUDIO_TOO_LARGE', '音频超过长度限制')
            try:
                pcm = base64.b64decode(encoded, validate=True)
            except (ValueError, binascii.Error):
                return whisper.error_reply(request_id, 'INVALID_BASE64', '音频编码无效')
            if not pcm:
                return whisper.error_reply(request_id, 'EMPTY_AUDIO', '音频为空')
            if len(pcm) > MAX_AUDIO_BYTES:
                return whisper.error_reply(request_id, 'AUDIO_TOO_LARGE', '音频超过长度限制')
            if len(pcm) % 2:
                return whisper.error_reply(request_id, 'INVALID_PCM', '音频格式无效')
        try:
            with whisper.silence_inference_output():
                segments = self.segmenter.feed(pcm) if op == 'feed' else self.segmenter.finish()
                texts = []
                for segment in segments:
                    result = self.transcribe(segment, self.model_path, 'zh')
                    if (not isinstance(result, str) or not whisper.valid_unicode(result)
                            or len(result) > MAX_TEXT_CHARS):
                        raise ValueError('invalid transcription result')
                    if result.strip():
                        texts.append(result.strip())
                if sum(len(text) for text in texts) > MAX_TEXT_CHARS:
                    raise ValueError('transcription result too large')
            if op == 'finish':
                self.finished = True
            return {'id': request_id, 'texts': texts}
        except Exception:
            self.failed = True
            return whisper.error_reply(request_id, 'INFERENCE_FAILED', '本地转写失败')


def serve(input_stream, output_stream, session):
    while True:
        line = input_stream.readline(MAX_MESSAGE_BYTES + 1)
        if not line:
            return
        if len(line) > MAX_MESSAGE_BYTES:
            while line and not line.endswith(b'\n'):
                line = input_stream.readline(MAX_MESSAGE_BYTES + 1)
            whisper.send(output_stream, whisper.error_reply(None, 'MESSAGE_TOO_LARGE', '请求超过长度限制'))
            continue
        try:
            request = json.loads(line.decode('utf-8'))
        except (UnicodeDecodeError, ValueError, RecursionError):
            whisper.send(output_stream, whisper.error_reply(None, 'INVALID_JSON', '请求不是有效 JSON'))
            continue
        whisper.send(output_stream, session.process(request))


def main(argv=None):
    parser = argparse.ArgumentParser(description='Local microphone transcription worker')
    parser.add_argument('--backend', choices=('mlx', 'faster-whisper'), default='mlx')
    parser.add_argument('model')
    parser.add_argument('vad')
    args = parser.parse_args(argv)
    backend = get_backend(args.backend)
    try:
        model_path = backend.validate_model_path(args.model)
        vad_path = Path(args.vad)
        if not vad_path.is_absolute() or not vad_path.is_file():
            raise ValueError('invalid model')
    except (ValueError, OSError):
        print('本地模型路径无效或权重缺失', file=sys.stderr)
        return 2
    with whisper.open_protocol_stream() as protocol:
        whisper.disable_network()
        try:
            if args.backend == 'faster-whisper':
                from onnx_detector import OnnxDetector
                detector = OnnxDetector(vad_path)
            else:
                detector = SileroDetector(vad_path)
                detector.torch.set_num_threads(1)
            session = Session(detector, model_path, transcribe=backend.create_transcriber(model_path))
            serve(sys.stdin.buffer, protocol, session)
        except Exception:
            return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())

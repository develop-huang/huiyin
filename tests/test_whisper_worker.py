import base64
import importlib.util
import io
import json
import os
import subprocess
import sys
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

MODULE_PATH = Path(__file__).resolve().parents[1] / 'src/main/services/transcription/whisper_worker.py'
spec = importlib.util.spec_from_file_location('whisper_worker', MODULE_PATH)
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.model = Path(self.tmp.name) / 'model'
        self.model.mkdir()
        (self.model / 'config.json').write_text('{"model_type":"whisper"}', encoding='utf-8')
        (self.model / 'weights.npz').write_bytes(b'fixture')
        self.calls = []

    def fake(self, pcm, model_path, language):
        self.calls.append((pcm, model_path, language))
        return '识别结果'

    def message(self, **kw):
        return {'id': 'request-1', 'audio': base64.b64encode(b'\x00\x00\x01\x00').decode(), 'language': 'zh', **kw}

    def test_valid_multiple_requests_preserve_ids_and_pass_pcm_in_memory(self):
        raw = (json.dumps(self.message()) + '\n' + json.dumps(self.message(id='request-2', language='en')) + '\n').encode()
        inp, out = io.BytesIO(raw), io.BytesIO()
        worker.serve(inp, out, self.model, self.fake)
        replies = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual(replies, [{'id': 'request-1', 'text': '识别结果'}, {'id': 'request-2', 'text': '识别结果'}])
        self.assertEqual(self.calls, [(b'\x00\x00\x01\x00', self.model, 'zh'), (b'\x00\x00\x01\x00', self.model, 'en')])

    def test_input_validation_and_invalid_json_have_stable_errors(self):
        cases = [
            (self.message(id=''), 'INVALID_ID'),
            (self.message(audio='%%%'), 'INVALID_BASE64'),
            (self.message(audio=''), 'EMPTY_AUDIO'),
            (self.message(audio=base64.b64encode(b'x').decode()), 'INVALID_PCM'),
            (self.message(audio=base64.b64encode(b'x' * (worker.MAX_AUDIO_BYTES + 2)).decode()), 'AUDIO_TOO_LARGE'),
            (self.message(language='not a language'), 'INVALID_LANGUAGE'),
            ({'id': 'one', 'language': 'zh'}, 'INVALID_REQUEST'),
            ([], 'INVALID_REQUEST'),
        ]
        for request, code in cases:
            with self.subTest(code=code):
                self.assertEqual(worker.process_request(request, self.model, self.fake)['error']['code'], code)
        out = io.BytesIO()
        worker.serve(io.BytesIO(b'{bad json}\n'), out, self.model, self.fake)
        self.assertEqual(json.loads(out.getvalue())['error']['code'], 'INVALID_JSON')
        self.assertEqual(self.calls, [])

    def test_overlong_line_is_drained_and_next_request_processed(self):
        line = b'x' * (worker.MAX_MESSAGE_BYTES + 1) + b'\n'
        valid = json.dumps(self.message()).encode() + b'\n'
        out = io.BytesIO()
        worker.serve(io.BytesIO(line + valid), out, self.model, self.fake)
        lines = [json.loads(item) for item in out.getvalue().splitlines()]
        self.assertEqual(lines[0]['error']['code'], 'MESSAGE_TOO_LARGE')
        self.assertEqual(lines[1], {'id': 'request-1', 'text': '识别结果'})

    def test_model_path_must_be_absolute_existing_whisper_with_local_weights(self):
        self.assertEqual(worker.validate_model_path(str(self.model)), self.model.resolve())
        for invalid in ('https://example.com/model', 'relative/model', '/nonexistent/model', self.tmp.name):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                worker.validate_model_path(invalid)
        (self.model / 'config.json').write_text('{broken', encoding='utf-8')
        with self.assertRaises(ValueError):
            worker.validate_model_path(str(self.model))
        (self.model / 'config.json').write_text('{"model_type":"not-whisper"}', encoding='utf-8')
        with self.assertRaises(ValueError):
            worker.validate_model_path(str(self.model))

    def test_error_details_are_not_returned_and_stdout_chatter_is_suppressed(self):
        def failure(pcm, model, language):
            print('secret audio leak')
            raise RuntimeError('private path or token')
        out = io.BytesIO()
        with patch('sys.stderr', new_callable=io.StringIO) as err:
            worker.serve(io.BytesIO(json.dumps(self.message()).encode() + b'\n'), out, self.model, failure)
        body = out.getvalue().decode()
        self.assertEqual(json.loads(body), {'id': 'request-1', 'error': {'code': 'INFERENCE_FAILED', 'message': '本地转写失败'}})
        self.assertNotIn('secret', body + err.getvalue())
        self.assertNotIn('private', body + err.getvalue())

    def test_ten_second_limit_and_malformed_utf8(self):
        exact = self.message(audio=base64.b64encode(b"\x01\x00" * (worker.MAX_AUDIO_BYTES // 2)).decode())
        self.assertEqual(worker.process_request(exact, self.model, self.fake), {'id': 'request-1', 'text': '识别结果'})
        out = io.BytesIO()
        worker.serve(io.BytesIO(b'\xff\n'), out, self.model, self.fake)
        self.assertEqual(json.loads(out.getvalue())['error']['code'], 'INVALID_JSON')

    def test_network_guard_in_separate_python_process(self):
        script = """import importlib.util, socket, sys
s=importlib.util.spec_from_file_location('worker', sys.argv[1])
m=importlib.util.module_from_spec(s); s.loader.exec_module(m); m.disable_network()
for action in (lambda: socket.create_connection(('example.invalid',80)), lambda: socket.getaddrinfo('example.invalid',80), lambda: socket.socket().connect(('127.0.0.1',80)), lambda: socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b'x',('127.0.0.1',80))):
 try: action()
 except OSError: pass
 else: raise AssertionError('network call was not blocked')
"""
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
        result = subprocess.run([sys.executable, '-c', script, str(MODULE_PATH)], capture_output=True, env=env, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr.decode())

    def test_cli_invalid_model_has_no_unstructured_stdout(self):
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
        result = subprocess.run([sys.executable, str(MODULE_PATH), 'https://example.com/model'], capture_output=True, env=env, timeout=10)
        self.assertEqual(result.returncode, 2)
        self.assertEqual(result.stdout, b'')
        self.assertNotIn(b'https://example.com', result.stderr)

    def test_deep_json_is_rejected_without_crashing(self):
        payload = b'[' * 2000 + b']' * 2000 + b'\n'
        valid = json.dumps(self.message(id='next')).encode() + b'\n'
        out = io.BytesIO()
        worker.serve(io.BytesIO(payload + valid), out, self.model, self.fake)
        replies = [json.loads(line) for line in out.getvalue().splitlines()]
        # Some Python JSON decoders hit their recursion limit; others parse the
        # valid array, which is then rejected as a non-object request.
        self.assertIn(replies[0]['error']['code'], ('INVALID_JSON', 'INVALID_REQUEST'))
        self.assertEqual(replies[1], {'id': 'next', 'text': '识别结果'})

    def test_oversized_backend_response_is_rejected(self):
        response = worker.process_request(self.message(), self.model, lambda *_: 'x' * (worker.MAX_TEXT_CHARS + 1))
        self.assertEqual(response['error']['code'], 'INFERENCE_FAILED')

    def test_native_fd_and_c_stdio_output_never_reach_protocol(self):
        script = r"""import ctypes, importlib.util, io, json, os, sys
s=importlib.util.spec_from_file_location('worker', sys.argv[1])
m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
def backend(pcm, model, lang):
    os.write(1, b'PRIVATE_NATIVE_STDOUT\n'); os.write(2, b'PRIVATE_NATIVE_STDERR\n')
    ctypes.CDLL('msvcrt' if os.name == 'nt' else None).printf(b'PRIVATE_BUFFERED_STDOUT\n')
    if lang == 'en': raise RuntimeError('private failure')
    return 'ok'
request=lambda ident,lang: json.dumps({'id':ident,'audio':'AQA=','language':lang}).encode()+b'\n'
m.serve(io.BytesIO(request('a','zh')+request('b','en')+request('c','zh')), sys.stdout.buffer, None, backend)
"""
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
        result = subprocess.run([sys.executable, '-c', script, str(MODULE_PATH)], capture_output=True, env=env, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        replies = [json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(replies[0], {'id': 'a', 'text': 'ok'})
        self.assertEqual(replies[1]['error']['code'], 'INFERENCE_FAILED')
        self.assertEqual(replies[2], {'id': 'c', 'text': 'ok'})
        self.assertNotIn(b'PRIVATE', result.stdout + result.stderr)

    def test_protocol_descriptor_stays_clean_after_late_native_output(self):
        script = r"""import importlib.util, io, json, os, sys, threading
s=importlib.util.spec_from_file_location('worker', sys.argv[1])
m=importlib.util.module_from_spec(s); s.loader.exec_module(m)
with m.open_protocol_stream() as protocol:
    os.write(1, b'PRIVATE_BEFORE\n'); os.write(2, b'PRIVATE_ERROR\n')
    request=json.dumps({'id':'a','audio':'AQA=','language':'zh'}).encode()+b'\n'
    release=threading.Event()
    thread=threading.Thread(target=lambda: (release.wait(), os.write(1, b'PRIVATE_AFTER\n'), os.write(2, b'PRIVATE_LATE_ERROR\n')))
    def backend(*_):
        thread.start()
        return 'ok'
    m.serve(io.BytesIO(request), protocol, None, backend)
    release.set(); thread.join()
"""
        env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1')
        result = subprocess.run([sys.executable, '-c', script, str(MODULE_PATH)], capture_output=True, env=env, timeout=10)
        self.assertEqual(result.returncode, 0, result.stderr.decode())
        self.assertEqual([json.loads(line) for line in result.stdout.splitlines()], [{'id': 'a', 'text': 'ok'}])
        self.assertEqual(result.stderr, b'')

    def test_invalid_unicode_id_and_backend_text_keep_worker_alive(self):
        calls = []
        def backend(pcm, model, language):
            calls.append(language)
            return '\ud800' if language == 'zh' else 'valid'
        inputs = (json.dumps(self.message(id='\ud800')) + '\n' +
                  json.dumps(self.message(id='bad-text', language='zh')) + '\n' +
                  json.dumps(self.message(id='next', language='en')) + '\n').encode()
        out = io.BytesIO()
        worker.serve(io.BytesIO(inputs), out, self.model, backend)
        replies = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual(replies[0]['error']['code'], 'INVALID_ID')
        self.assertEqual(replies[1]['error']['code'], 'INFERENCE_FAILED')
        self.assertEqual(replies[2], {'id': 'next', 'text': 'valid'})
        self.assertEqual(calls, ['zh', 'en'])

    def test_exact_digital_silence_returns_empty_without_inference(self):
        request = self.message(audio=base64.b64encode(b'\x00' * 32000).decode())
        self.assertEqual(worker.process_request(request, self.model, self.fake), {'id': 'request-1', 'text': ''})
        self.assertEqual(self.calls, [])
        low = self.message(audio=base64.b64encode(b'\x00\x00\x01\x00').decode())
        self.assertEqual(worker.process_request(low, self.model, self.fake)['text'], '识别结果')
        self.assertEqual(len(self.calls), 1)

    def test_language_and_boolean_id_validation(self):
        self.assertEqual(worker.process_request(self.message(id=True), self.model, self.fake)['error']['code'], 'INVALID_ID')
        self.assertEqual(worker.process_request(self.message(language=None), self.model, self.fake)['error']['code'], 'INVALID_LANGUAGE')


if __name__ == '__main__':
    unittest.main()

import base64
import importlib.util
import io
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).parents[1] / 'src/main/services/transcription'
sys.path.insert(0, str(ROOT))
SPEC = importlib.util.spec_from_file_location('live_worker', ROOT / 'live_worker.py')
worker = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(worker)


class Detector:
    def __call__(self, frame):
        return 0.9 if frame[0] == 1 else 0.01

    def reset(self):
        pass


def audio(speech):
    return bytes([int(speech), 0]) * 512


def feed(request_id, pcm):
    return {'id': request_id, 'op': 'feed', 'audio': base64.b64encode(pcm).decode()}


class LiveWorkerTests(unittest.TestCase):
    def setUp(self):
        self.inputs = []
        def transcribe(pcm, model, language):
            self.inputs.append((pcm, language))
            return '识别结果'
        self.session = worker.Session(Detector(), Path('/not-used'), transcribe=transcribe,
                                      pre_roll_frames=1, silence_frames=2, max_frames=6)

    def test_feed_and_finish_return_actual_segments(self):
        source = audio(True) * 2 + audio(False) * 2
        self.assertEqual(self.session.process(feed('1', source)), {'id': '1', 'texts': ['识别结果']})
        self.assertEqual(self.inputs, [(source, 'zh')])
        self.assertEqual(self.session.process(feed('2', audio(True))), {'id': '2', 'texts': []})
        self.assertEqual(self.session.process({'id': '3', 'op': 'finish'}), {'id': '3', 'texts': ['识别结果']})
        self.assertEqual(self.session.process(feed('4', audio(True)))['error']['code'], 'SESSION_FINISHED')

    def test_silence_is_not_transcribed(self):
        self.assertEqual(self.session.process(feed('1', audio(False) * 4)), {'id': '1', 'texts': []})
        self.assertEqual(self.session.process({'id': '2', 'op': 'finish'}), {'id': '2', 'texts': []})
        self.assertEqual(self.inputs, [])

    def test_invalid_requests_are_bounded_and_do_not_abort_session(self):
        for req, code in [({'id': 'x', 'op': 'feed', 'audio': '!'}, 'INVALID_BASE64'),
                          ({'id': 'x', 'op': 'feed', 'audio': ''}, 'EMPTY_AUDIO'),
                          (feed('x', b'1'), 'INVALID_PCM'),
                          (feed('x', bytes(320002)), 'AUDIO_TOO_LARGE'),
                          ({'id': 'x', 'op': 'unexpected'}, 'INVALID_REQUEST')]:
            self.assertEqual(self.session.process(req)['error']['code'], code)
        self.assertEqual(self.session.process(feed('ok', audio(False))), {'id': 'ok', 'texts': []})

    def test_failure_is_sanitized_and_disables_session(self):
        def failing(*args):
            raise RuntimeError('private audio contents')
        self.session.transcribe = failing
        result = self.session.process(feed('1', audio(True) * 6))
        self.assertEqual(result['error']['code'], 'INFERENCE_FAILED')
        self.assertNotIn('private', str(result))
        self.assertEqual(self.session.process({'id': '2', 'op': 'finish'})['error']['code'], 'SESSION_FAILED')

    def test_jsonl_keeps_working_after_bad_json(self):
        input_ = io.BytesIO(b'not json\n' + json.dumps(feed('ok', audio(False))).encode() + b'\n')
        output = io.BytesIO()
        worker.serve(input_, output, self.session)
        replies = [json.loads(line) for line in output.getvalue().splitlines()]
        self.assertEqual(replies[0]['error']['code'], 'INVALID_JSON')
        self.assertEqual(replies[1], {'id': 'ok', 'texts': []})


if __name__ == '__main__':
    unittest.main()

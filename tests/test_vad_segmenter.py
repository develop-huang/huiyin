import importlib.util
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location('vad_segmenter', Path(__file__).parents[1] / 'src/main/services/transcription/vad_segmenter.py')
vad = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(vad)
FRAME = 1024


class Detector:
    def __init__(self):
        self.resets = 0

    def __call__(self, frame):
        self.assert_frame(frame)
        return 0.9 if frame[0] == 1 else 0.01

    def assert_frame(self, frame):
        if len(frame) != FRAME:
            raise AssertionError('wrong frame length')

    def reset(self):
        self.resets += 1


def frame(speech):
    return bytes([int(speech), 0]) * (FRAME // 2)


class SegmenterTests(unittest.TestCase):
    def make(self, **kwargs):
        return vad.Segmenter(Detector(), pre_roll_frames=2, silence_frames=2, max_frames=6, **kwargs)

    def test_silence_does_not_generate_a_segment(self):
        s = self.make()
        self.assertEqual(s.feed(frame(False) * 5), [])
        self.assertEqual(s.finish(), [])

    def test_speech_preserves_preroll_and_end_silence_across_chunks(self):
        s = self.make()
        source = frame(False) * 3 + frame(True) * 2 + frame(False) * 2
        self.assertEqual(s.feed(source[:1300]), [])
        self.assertEqual(s.feed(source[1300:]), [source[FRAME:]])
        self.assertEqual(s.finish(), [])

    def test_long_speech_is_bounded_and_finish_returns_last_frames(self):
        s = self.make()
        source = frame(True) * 9
        self.assertEqual(s.feed(source), [source[:6 * FRAME]])
        self.assertEqual(s.finish(), [source[6 * FRAME:]])

    def test_silence_after_forced_split_does_not_become_a_new_segment(self):
        s = self.make()
        speech = frame(True) * 6
        self.assertEqual(s.feed(speech + frame(False) * 2), [speech])
        self.assertEqual(s.finish(), [])

    def test_finish_pads_only_detector_input_and_keeps_actual_tail(self):
        s = self.make()
        tail = frame(True)[:400]
        self.assertEqual(s.feed(tail), [])
        self.assertEqual(s.finish(), [tail])
        self.assertEqual(s.finish(), [])

    def test_reset_discards_pending_audio_and_resets_model(self):
        d = Detector()
        s = vad.Segmenter(d, pre_roll_frames=2, silence_frames=2, max_frames=6)
        s.feed(frame(True))
        s.reset()
        self.assertEqual(s.finish(), [])
        self.assertGreaterEqual(d.resets, 1)

    def test_invalid_audio_is_rejected(self):
        s = self.make()
        for value in (b'\x01', 'audio', None):
            with self.assertRaises((TypeError, ValueError)):
                s.feed(value)

    def test_detector_failure_does_not_silently_continue(self):
        class Broken(Detector):
            def __call__(self, frame):
                raise RuntimeError('bad detector')
        s = vad.Segmenter(Broken())
        with self.assertRaises(RuntimeError):
            s.feed(frame(True))
        with self.assertRaises(RuntimeError):
            s.feed(frame(True))
        s.reset()
        self.assertEqual(s.finish(), [])


if __name__ == '__main__':
    unittest.main()

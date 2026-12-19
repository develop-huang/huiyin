"""Experimental local Silero segmentation for mono 16 kHz PCM16LE.

Call feed serially with even-length PCM bytes; submit each returned segment to
the existing Whisper worker. Call finish before ending a session. The default
parameters are exploratory, not validated for real meetings. No audio is saved.
"""
from collections import deque
import math
from pathlib import Path

FRAME_SAMPLES = 512
FRAME_BYTES = FRAME_SAMPLES * 2
MAX_FRAMES = 312  # 319488 bytes, below the Whisper worker's 320000-byte cap.


class SileroDetector:
    """Load a trusted local TorchScript Silero model; never downloads a model."""
    def __init__(self, model_path):
        path = Path(model_path)
        if not path.is_absolute() or not path.is_file():
            raise ValueError('An existing absolute VAD model path is required')
        import numpy as np
        import torch
        self.np = np
        self.torch = torch
        self.model = torch.jit.load(str(path), map_location='cpu').eval()
        self.model.reset_states()

    def __call__(self, frame):
        samples = self.np.frombuffer(frame, dtype='<i2').astype(self.np.float32) / 32768.0
        with self.torch.inference_mode():
            return float(self.model(self.torch.from_numpy(samples), 16000).item())

    def reset(self):
        self.model.reset_states()


class Segmenter:
    def __init__(self, detector, threshold=0.5, pre_roll_frames=10,
                 silence_frames=16, max_frames=300):
        if not callable(detector) or not callable(getattr(detector, 'reset', None)):
            raise ValueError('detector must be callable and support reset')
        if (not isinstance(threshold, (int, float)) or isinstance(threshold, bool)
                or not math.isfinite(threshold) or not 0 <= threshold <= 1):
            raise ValueError('invalid threshold')
        if (any(not isinstance(n, int) or isinstance(n, bool) for n in
                (pre_roll_frames, silence_frames, max_frames)) or
                not 0 <= pre_roll_frames < max_frames or
                not 1 <= silence_frames <= max_frames or
                not 1 <= max_frames <= MAX_FRAMES):
            raise ValueError('invalid frame limits')
        self.detector = detector
        self.threshold = threshold
        self.pre_roll_frames = pre_roll_frames
        self.silence_frames = silence_frames
        self.max_frames = max_frames
        self._clear()

    def _clear(self):
        self.pending = bytearray()
        self.preroll = deque(maxlen=self.pre_roll_frames)
        self.segment = []
        self.segment_has_voice = False
        self.active = False
        self.silence = 0
        self.failed = False
        self.finished = False

    def reset(self):
        self.detector.reset()
        self._clear()

    def _frame(self, audio, output):
        try:
            probability = self.detector(audio.ljust(FRAME_BYTES, b'\0'))
            if (not isinstance(probability, (int, float)) or isinstance(probability, bool)
                    or not math.isfinite(probability) or not 0 <= probability <= 1):
                raise ValueError('invalid VAD probability')
        except Exception:
            self.failed = True
            raise
        voiced = probability >= self.threshold
        if not self.active:
            if not voiced:
                self.preroll.append(audio)
                return
            self.segment = list(self.preroll)
            self.preroll.clear()
            self.active = True
            self.silence = 0
        self.segment.append(audio)
        self.segment_has_voice = self.segment_has_voice or voiced
        self.silence = 0 if voiced else self.silence + 1
        if self.silence >= self.silence_frames:
            if self.segment_has_voice:
                output.append(b''.join(self.segment))
            self.segment = []
            self.segment_has_voice = False
            self.active = False
            self.silence = 0
        elif len(self.segment) >= self.max_frames:
            output.append(b''.join(self.segment))
            self.segment = []
            self.segment_has_voice = False

    def feed(self, audio):
        if self.failed or self.finished:
            raise RuntimeError('VAD session requires reset')
        if not isinstance(audio, bytes):
            raise TypeError('audio must be bytes')
        if len(audio) % 2:
            raise ValueError('PCM16 audio must have an even number of bytes')
        self.pending.extend(audio)
        output = []
        while len(self.pending) >= FRAME_BYTES:
            frame = bytes(self.pending[:FRAME_BYTES])
            del self.pending[:FRAME_BYTES]
            self._frame(frame, output)
        return output

    def finish(self):
        if self.failed:
            raise RuntimeError('VAD session requires reset')
        if self.finished:
            return []
        output = []
        if self.pending:
            self._frame(bytes(self.pending), output)
            self.pending.clear()
        if self.segment and self.segment_has_voice:
            output.append(b''.join(self.segment))
        self.segment = []
        self.segment_has_voice = False
        self.active = False
        self.preroll.clear()
        self.finished = True
        return output

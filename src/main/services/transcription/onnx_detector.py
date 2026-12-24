"""Streaming Silero v6 ONNX adapter implementing the shared Segmenter contract."""
from pathlib import Path


class OnnxDetector:
    def __init__(self, model_path):
        if not Path(model_path).is_absolute() or not Path(model_path).is_file():
            raise ValueError('An existing absolute VAD model is required')
        import numpy as np
        import onnxruntime as ort

        self.np = np
        options = ort.SessionOptions()
        options.inter_op_num_threads = 1
        options.intra_op_num_threads = 1
        options.log_severity_level = 4
        self.session = ort.InferenceSession(str(model_path), options, providers=['CPUExecutionProvider'])
        self.reset()

    def reset(self):
        self.h = self.np.zeros((1, 1, 128), dtype=self.np.float32)
        self.c = self.np.zeros((1, 1, 128), dtype=self.np.float32)
        self.context = self.np.zeros(64, dtype=self.np.float32)

    def __call__(self, frame):
        if len(frame) != 1024:
            raise ValueError('A 512-sample PCM16 frame is required')
        samples = self.np.frombuffer(frame, dtype='<i2').astype(self.np.float32) / 32768.0
        audio = self.np.concatenate((self.context, samples)).reshape(1, -1)
        output, self.h, self.c = self.session.run(None, {'input': audio, 'h': self.h, 'c': self.c})
        self.context = samples[-64:].copy()
        return float(output.reshape(-1)[0])

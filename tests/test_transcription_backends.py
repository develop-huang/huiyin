import importlib
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parents[1] / 'src/main/services/transcription'
sys.path.insert(0, str(ROOT))


class BackendTests(unittest.TestCase):
    def test_cpu_backend_loads_once_from_local_path_with_int8(self):
        backend = importlib.import_module('backends.faster_backend')
        model = MagicMock()
        model.transcribe.return_value = ([SimpleNamespace(text='你好'), SimpleNamespace(text=' 世界')], None)
        factory = MagicMock(return_value=model)
        numpy = MagicMock()
        with patch.dict(sys.modules, {'faster_whisper': SimpleNamespace(WhisperModel=factory), 'numpy': numpy}):
            transcribe = backend.create_transcriber(Path('/local/model'))
            self.assertEqual(transcribe(b'\x01\x00', Path('/local/model'), 'zh'), '你好 世界')
            self.assertEqual(transcribe(b'\x01\x00', Path('/local/model'), 'en'), '你好 世界')
        self.assertEqual(factory.call_count, 1)
        options = factory.call_args.kwargs
        self.assertEqual(options['device'], 'cpu')
        self.assertEqual(options['compute_type'], 'int8')
        self.assertTrue(options['local_files_only'])
        self.assertEqual(model.transcribe.call_args.kwargs['language'], 'en')
        self.assertFalse(model.transcribe.call_args.kwargs['vad_filter'])

    def test_cpu_model_validation_rejects_missing_assets_and_remote_ids(self):
        backend = importlib.import_module('backends.faster_backend')
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            for name in ('config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt'):
                (path / name).write_text('{}', encoding='utf-8')
            self.assertEqual(backend.validate_model_path(str(path)), path.resolve())
            (path / 'tokenizer.json').unlink()
            with self.assertRaises(ValueError):
                backend.validate_model_path(str(path))
        for value in ('Systran/faster-whisper-base', 'https://example.com/model'):
            with self.assertRaises(ValueError):
                backend.validate_model_path(value)


if __name__ == '__main__':
    unittest.main()

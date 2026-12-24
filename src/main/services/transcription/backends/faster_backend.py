"""CPU-only, offline CTranslate2 Whisper backend; a model loads once per session."""
import json
import os
from pathlib import Path

REQUIRED_FILES = ('config.json', 'model.bin', 'tokenizer.json', 'vocabulary.txt')


def validate_model_path(value):
    if not isinstance(value, str) or not value or not Path(value).is_absolute():
        raise ValueError('An absolute local CTranslate2 directory is required')
    try:
        folder = Path(value).resolve(strict=True)
        if not folder.is_dir() or not all((folder / name).is_file() and (folder / name).stat().st_size for name in REQUIRED_FILES):
            raise ValueError('CTranslate2 model files are missing')
        if not isinstance(json.loads((folder / 'config.json').read_text(encoding='utf-8')), dict):
            raise ValueError('Invalid CTranslate2 config')
        return folder
    except (OSError, ValueError, TypeError) as error:
        raise ValueError('A complete local CTranslate2 model is required') from error


def create_transcriber(model_path):
    import numpy as np
    from faster_whisper import WhisperModel

    model = WhisperModel(str(model_path), device='cpu', compute_type='int8',
                         cpu_threads=min(4, os.cpu_count() or 1), num_workers=1,
                         local_files_only=True)

    def transcribe(pcm, selected_model, language):
        if Path(selected_model) != model_path:
            raise ValueError('The model cannot change during a listening session')
        samples = np.frombuffer(pcm, dtype='<i2').astype(np.float32) / 32768.0
        segments, _ = model.transcribe(samples, language=language, beam_size=1,
                                       temperature=0, vad_filter=False,
                                       condition_on_previous_text=False)
        return ''.join(segment.text for segment in segments).strip()

    return transcribe

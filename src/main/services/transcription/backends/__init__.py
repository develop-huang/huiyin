"""Local transcription engines implement one PCM-to-text callable interface."""
from importlib import import_module


def get_backend(name):
    modules = {'mlx': 'mlx_backend', 'faster-whisper': 'faster_backend'}
    if name not in modules:
        raise ValueError('Unsupported transcription backend')
    return import_module('.' + modules[name], __name__)

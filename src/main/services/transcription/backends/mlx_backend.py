"""Adapter for the existing macOS MLX Whisper implementation."""
from whisper_worker import local_transcribe, validate_model_path


def create_transcriber(model_path):
    return local_transcribe

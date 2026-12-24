# Build with: python -m PyInstaller --noconfirm build/windows-worker.spec
from pathlib import Path
import sys
from PyInstaller.utils.hooks import collect_all, copy_metadata

root = Path(SPECPATH).parent
binaries, datas, hiddenimports = [], [], []
# A venv can use a Conda CPython. Its stdlib extension DLLs live outside
# the venv and must travel with the worker, even without Conda on PATH.
stdlib_dlls = Path(sys.base_prefix) / 'Library' / 'bin'
for name in ('liblzma.dll', 'LIBBZ2.dll', 'ffi.dll', 'libexpat.dll', 'sqlite3.dll'):
    library = stdlib_dlls / name
    if library.is_file():
        binaries.append((str(library), '.'))
for package in ('faster_whisper', 'ctranslate2', 'onnxruntime', 'tokenizers', 'av'):
    package_datas, package_binaries, package_imports = collect_all(package)
    datas += package_datas
    binaries += package_binaries
    hiddenimports += package_imports
for package in ('faster-whisper', 'ctranslate2', 'huggingface-hub', 'tokenizers', 'onnxruntime', 'av', 'numpy'):
    datas += copy_metadata(package)
hiddenimports += ['backends.faster_backend', 'onnx_detector', 'pkg_resources']
analysis = Analysis([str(root / 'src/main/services/transcription/live_worker.py')],
    pathex=[str(root / 'src/main/services/transcription')],
    binaries=binaries, datas=datas, hiddenimports=hiddenimports,
    excludes=['torch', 'mlx', 'mlx_whisper', 'mlx_audio', 'tkinter', 'matplotlib'], noarchive=False)
archive = PYZ(analysis.pure)
exe = EXE(archive, analysis.scripts, [], exclude_binaries=True, name='huiyin-asr',
    debug=False, bootloader_ignore_signals=False, strip=False, upx=False, console=True)
coll = COLLECT(exe, analysis.binaries, analysis.datas, strip=False, upx=False, name='huiyin-asr')

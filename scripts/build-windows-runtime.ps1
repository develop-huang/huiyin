param([string]$Python = $env:HUIYIN_BUILD_PYTHON)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try {
    if (-not $Python) { throw 'Set HUIYIN_BUILD_PYTHON to a dedicated CPython 3.12 x64 environment.' }
    & $Python -c "import sys,struct; assert sys.version_info[:2] == (3,12) and struct.calcsize('P') == 8, 'CPython 3.12 x64 is required'"
    if ($LASTEXITCODE -ne 0) { throw 'Unsupported Python build environment.' }
    & $Python -m PyInstaller --noconfirm --clean --distpath build/runtime --workpath build/worker-temp build/windows-worker.spec
    if ($LASTEXITCODE -ne 0) { throw 'Windows speech runtime build failed.' }
    if (-not (Test-Path build/runtime/huiyin-asr/huiyin-asr.exe)) { throw 'Speech worker is missing.' }
    if (-not (Test-Path build/runtime/huiyin-asr/_internal/faster_whisper/assets/silero_vad_v6.onnx)) { throw 'Bundled Silero VAD is missing.' }
} finally { Pop-Location }

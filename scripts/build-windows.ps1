$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT') { throw 'Build on Windows x64 to compile and verify native dependencies.' }
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try {
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    & "$PSScriptRoot/build-windows-runtime.ps1"
    npx.cmd electron-builder --config build/electron-builder.cjs --win nsis --x64 --publish never
    if ($LASTEXITCODE -ne 0) { throw 'Windows installer build failed.' }
    Get-ChildItem dist-electron/*-setup.exe | Get-FileHash -Algorithm SHA256 | Format-Table -AutoSize
} finally { Pop-Location }

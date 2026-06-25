param()
$ErrorActionPreference = 'Stop'

Write-Host "Building Windows Python runtime (venv) for packaging..."

#$PY_EXE: prefer an explicit Python path if available, otherwise rely on system `python`
$PY_EXE = "C:\\Python313\\python.exe"
if (-not (Test-Path $PY_EXE)) {
  $PY_EXE = "python"
}

$ROOT = Split-Path -Parent $MyInvocation.MyCommand.Definition
$OUT = Join-Path $ROOT "..\src-tauri\packaging\python-venv"

if (Test-Path $OUT) {
  Write-Host "Removing existing venv at $OUT"
  Remove-Item $OUT -Recurse -Force
}

Write-Host "Creating venv at: $OUT"
& $PY_EXE -m venv $OUT

$PY_IN_VENV = Join-Path $OUT "Scripts\python.exe"
if (-not (Test-Path $PY_IN_VENV)) {
  Write-Host "Warning: created venv but did not find $PY_IN_VENV; falling back to system python for installs"
  $PY_IN_VENV = $PY_EXE
}

Write-Host "Upgrading pip and installing requirements..."
& $PY_IN_VENV -m pip install --upgrade pip
& $PY_IN_VENV -m pip install -r (Join-Path $ROOT "..\python-ai\requirements.txt")

$PY_AI = (Resolve-Path (Join-Path $ROOT "..\python-ai")).Path
Write-Host "Caching MediaPipe task models in $PY_AI\models ..."
& $PY_IN_VENV -c @"
import sys
sys.path.insert(0, r'$PY_AI')
from app.mediapipe_runtime import ensure_models
ensure_models()
print('MediaPipe models ready')
"@

Write-Host "Windows Python runtime ready at: $OUT"
Write-Host "You can run it with: .\src-tauri\packaging\python-venv\Scripts\python.exe -m uvicorn main:app --host 127.0.0.1 --port 8000 (from python-ai)"
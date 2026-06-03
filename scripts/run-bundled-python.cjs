const { spawn } = require('child_process');
const path = require('path');

const PKG_ROOT = path.join(__dirname, '..', 'packaging', 'python-venv');
const PY_IN_VENV = path.join(PKG_ROOT, 'Scripts', 'python.exe');
const PY_FALLBACK = 'python';
const PY = require('fs').existsSync(PY_IN_VENV) ? PY_IN_VENV : PY_FALLBACK;

const PY_CWD = path.join(__dirname, '..', 'python-ai');

console.log('Using python:', PY);

const uv = spawn(PY, ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8000'], { cwd: PY_CWD, stdio: 'inherit' });
uv.on('exit', (code) => process.exit(code));
uv.on('error', (err) => {
  console.error('Failed to start bundled python:', err.message);
  process.exit(1);
});

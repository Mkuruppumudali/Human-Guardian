const { spawn } = require('child_process');
const http = require('http');
const path = require('path');

const HOST = '127.0.0.1';
const PORT = 8000;
const PY_CWD = path.join(__dirname, '..', 'python-ai');
const PY_CMD = process.platform === 'win32' ? 'python' : 'python3';

function checkHealth(timeoutMs = 1200) {
  return new Promise((resolve) => {
    const req = http.get({ host: HOST, port: PORT, path: '/health', timeout: timeoutMs }, (res) => {
      resolve(res.statusCode === 200);
      res.resume();
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

(async function run() {
  const alreadyUp = await checkHealth();
  if (alreadyUp) {
    console.log(
      `[dev:python] Existing API detected on http://${HOST}:${PORT}; reusing it.`,
    );
    console.log(
      '[dev:python] If live body sketch looks wrong, stop that process and restart so Python picks up code changes.',
    );
    const keepAlive = setInterval(() => {}, 10_000);
    process.on('SIGINT', () => {
      clearInterval(keepAlive);
      process.exit(0);
    });
    process.on('SIGTERM', () => {
      clearInterval(keepAlive);
      process.exit(0);
    });
    return;
  }

  console.log('[dev:python] Starting uvicorn...');
  const args = ['-m', 'uvicorn', 'main:app', '--reload', '--host', HOST, '--port', String(PORT)];
  const child = spawn(PY_CMD, args, { cwd: PY_CWD, stdio: 'inherit' });

  const stop = () => {
    if (!child.killed) child.kill();
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  child.on('exit', (code) => process.exit(code ?? 0));
  child.on('error', (err) => {
    console.error('[dev:python] Failed to start:', err.message);
    process.exit(1);
  });
})();

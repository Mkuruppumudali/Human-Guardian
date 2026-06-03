const { spawn } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

const child = spawn(process.execPath, [viteBin], {
  stdio: 'inherit',
  cwd: root,
  env: process.env,
});

const stop = () => {
  if (!child.killed) child.kill();
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (err) => {
  console.error('[dev:vite] Failed to start:', err.message);
  process.exit(1);
});

const { spawnSync } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const tscBin = path.join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');

function run(label, args) {
  const result = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: root, env: process.env });
  if (result.status !== 0) {
    console.error(`[build-frontend] ${label} failed`);
    process.exit(result.status ?? 1);
  }
}

run('tsc', [tscBin, '-b']);
run('vite build', [viteBin, 'build']);
console.log('[build-frontend] Done');

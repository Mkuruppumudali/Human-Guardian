const { spawn } = require('child_process');
const path = require('path');

const root = path.join(__dirname, '..');
const tauriJs = path.join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');

const cargoBin = path.join(process.env.USERPROFILE || '', '.cargo', 'bin');
const env = { ...process.env };
if (cargoBin && !env.PATH?.toLowerCase().includes(cargoBin.toLowerCase())) {
  env.PATH = `${cargoBin};${env.PATH || ''}`;
}

// Run the local Tauri CLI via Node (avoids Windows npx/spawn EINVAL issues).
const child = spawn(process.execPath, [tauriJs, 'dev'], {
  stdio: 'inherit',
  env,
  cwd: root,
});

const stop = () => {
  if (!child.killed) child.kill();
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

child.on('exit', (code) => process.exit(code ?? 0));
child.on('error', (err) => {
  console.error('[dev:tauri] Failed to start:', err.message);
  process.exit(1);
});

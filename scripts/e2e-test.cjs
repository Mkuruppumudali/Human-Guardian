const { spawn } = require('child_process');
const http = require('http');
const WebSocket = require('ws');
const path = require('path');

const PY_CWD = path.join(__dirname, '..', 'python-ai');
const PORT = process.env.E2E_PORT || '8001';
const PY_CMD = process.platform === 'win32' ? 'python' : 'python3';

function waitForHealth(timeoutMs = 15000, port = '8000') {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tryReq = () => {
      http.get({ host: '127.0.0.1', port: port, path: '/health', timeout: 2000 }, (res) => {
        if (res.statusCode === 200) return resolve();
        if (Date.now() - start > timeoutMs) return reject(new Error('health timeout'));
        setTimeout(tryReq, 200);
      }).on('error', () => {
        if (Date.now() - start > timeoutMs) return reject(new Error('health timeout'));
        setTimeout(tryReq, 200);
      });
    };
    tryReq();
  });
}

async function run() {
  console.log('Checking for existing /health...');
  let uv = null;
  try {
    await waitForHealth(3000);
    console.log('Existing service responded to /health — will use it');
  } catch (e) {
    console.log('No existing service, starting uvicorn...');
    uv = spawn(PY_CMD, ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', PORT], { cwd: PY_CWD, stdio: ['ignore', 'pipe', 'pipe'] });
    uv.stdout.on('data', (d) => process.stdout.write(`[uv stdout] ${d}`));
    uv.stderr.on('data', (d) => process.stderr.write(`[uv stderr] ${d}`));

    try {
      await waitForHealth(20000, PORT);
      console.log('Health OK — connecting to websocket');
    } catch (e) {
      console.error('Health check failed:', e.message);
      if (uv) uv.kill();
      process.exit(2);
    }
  }

  // connect requesting simulated capture so CI/headless environments receive messages
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/analyze/live?frames=0&simulate=1`);
  let opened = false;
  const openTimeout = setTimeout(() => {
    if (!opened) {
      console.error('WS open timeout');
      ws.terminate();
      uv.kill();
      process.exit(3);
    }
  }, 10000);

  const messageTimeout = setTimeout(() => {
    console.error('Did not receive a message from server in time');
    ws.terminate();
    uv.kill();
    process.exit(5);
  }, 15000);

  ws.on('open', () => {
    opened = true;
    clearTimeout(openTimeout);
    console.log('WebSocket opened — waiting for a message');
  });

  ws.on('message', (data) => {
    clearTimeout(messageTimeout);
    try {
      const parsed = JSON.parse(data.toString());
      console.log('Received message:', parsed);
      // basic validation
      if (parsed.timestamp && typeof parsed.blink_rate !== 'undefined') {
        console.log('Message looks valid — success');
        ws.close();
        uv.kill();
        process.exit(0);
      }
    } catch (e) {
      console.error('Failed to parse message', e.message);
      ws.terminate();
      uv.kill();
      process.exit(6);
    }
  });

  ws.on('error', (err) => {
    console.error('WebSocket error', err.message);
    uv.kill();
    process.exit(4);
  });
}

run();

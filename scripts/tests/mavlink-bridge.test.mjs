import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { createServer } from 'node:net';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { heartbeatFrame } from '../mavlink-bridge.mjs';

const BRIDGE = fileURLToPath(new URL('../mavlink-bridge.mjs', import.meta.url));

async function freePort() {
  return new Promise(resolve => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Starts the bridge and resolves once its WebSocket server is listening. */
async function startBridge(args) {
  const child = spawn(process.execPath, [BRIDGE, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`bridge did not start:\n${output}`)), 5000);
    child.stdout.on('data', () => { if (output.includes('WebSocket server')) { clearTimeout(timer); resolve(); } });
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`bridge exited ${code}:\n${output}`)); });
  });
  return { child, output: () => output, stop: () => child.kill() };
}

/** Raw WebSocket handshake so the test controls the Origin header. */
function handshake(port, origin) {
  return new Promise((resolve, reject) => {
    const socket = connect(port, '127.0.0.1');
    let response = Buffer.alloc(0);
    socket.on('error', reject);
    socket.on('connect', () => {
      socket.write([
        'GET / HTTP/1.1', `Host: 127.0.0.1:${port}`, 'Upgrade: websocket', 'Connection: Upgrade',
        'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
        ...(origin ? [`Origin: ${origin}`] : []), '', '',
      ].join('\r\n'));
    });
    const onData = chunk => {
      response = Buffer.concat([response, chunk]);
      const end = response.indexOf('\r\n\r\n');
      if (end < 0) return;
      socket.off('data', onData);
      const status = Number(response.subarray(0, end).toString().split(' ')[1]);
      const rest = response.subarray(end + 4);
      resolve({ socket, status, rest });
    };
    socket.on('data', onData);
    socket.on('close', () => resolve({ socket, status: 0, rest: Buffer.alloc(0) }));
  });
}

/** A masked client frame (RFC 6455 §5.2). */
function clientFrame(payload, { opcode = 2, fin = true } = {}) {
  const data = Buffer.from(payload);
  const mask = Buffer.from([1, 2, 3, 4]);
  const masked = Buffer.from(data.map((byte, index) => byte ^ mask[index % 4]));
  let header;
  if (data.length < 126) header = Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | data.length]);
  else if (data.length <= 0xffff) { header = Buffer.alloc(4); header[0] = (fin ? 0x80 : 0) | opcode; header[1] = 0x80 | 126; header.writeUInt16BE(data.length, 2); }
  else { header = Buffer.alloc(10); header[0] = (fin ? 0x80 : 0) | opcode; header[1] = 0x80 | 127; header.writeBigUInt64BE(BigInt(data.length), 2); }
  return Buffer.concat([header, mask, masked]);
}

/** Collects unmasked server frames' payloads. */
function readPayloads(socket, initial) {
  const payloads = [];
  let buffer = initial;
  const parse = () => {
    while (buffer.length >= 2) {
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) { if (buffer.length < 4) return; length = buffer.readUInt16BE(2); offset = 4; }
      if (buffer.length < offset + length) return;
      payloads.push({ opcode: buffer[0] & 0x0f, data: buffer.subarray(offset, offset + length) });
      buffer = buffer.subarray(offset + length);
    }
  };
  socket.on('data', chunk => { buffer = Buffer.concat([buffer, chunk]); parse(); });
  parse();
  return payloads;
}

const waitFor = async (condition, ms = 2000) => {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > ms) return false;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return true;
};

test('rejects WebSocket connections from other web sites', async t => {
  const port = await freePort();
  const bridge = await startBridge([`wsserver://127.0.0.1:${port}`, `udpclient://127.0.0.1:${await freePort()}`]);
  t.after(bridge.stop);
  const { status, socket } = await handshake(port, 'https://evil.example');
  socket.destroy();
  assert.equal(status, 403);
});

test('accepts the local app, non-browser clients, and --allow-origin', async t => {
  const port = await freePort();
  const bridge = await startBridge([`wsserver://127.0.0.1:${port}`, `udpclient://127.0.0.1:${await freePort()}`, '--allow-origin', 'https://gcs.example.org']);
  t.after(bridge.stop);
  for (const origin of ['http://127.0.0.1:8080', 'http://localhost:5173', undefined, 'https://gcs.example.org']) {
    const { status, socket } = await handshake(port, origin);
    socket.destroy();
    assert.equal(status, 101, `origin ${origin}`);
  }
});

test('an empty host listens on loopback, not every interface', async t => {
  const port = await freePort();
  const bridge = await startBridge([`wsserver://:${port}`, `udpclient://127.0.0.1:${await freePort()}`]);
  t.after(bridge.stop);
  assert.match(bridge.output(), new RegExp(`ws://127\\.0\\.0\\.1:${port}`));
});

test('closes a connection that announces an oversized frame', async t => {
  const port = await freePort();
  const bridge = await startBridge([`wsserver://127.0.0.1:${port}`, `udpclient://127.0.0.1:${await freePort()}`]);
  t.after(bridge.stop);
  const { socket } = await handshake(port);
  let closed = false;
  socket.on('close', () => { closed = true; });
  const header = Buffer.alloc(14);
  header[0] = 0x82; header[1] = 0x80 | 127; header.writeBigUInt64BE(1n << 40n, 2);
  socket.write(header);
  assert.equal(await waitFor(() => closed), true);
});

test('reassembles fragmented messages before routing them', async t => {
  const port = await freePort();
  const bridge = await startBridge([`wsserver://127.0.0.1:${port}`, `udpclient://127.0.0.1:${await freePort()}`]);
  t.after(bridge.stop);
  const sender = await handshake(port);
  const receiver = await handshake(port);
  t.after(() => { sender.socket.destroy(); receiver.socket.destroy(); });
  const payloads = readPayloads(receiver.socket, receiver.rest);
  sender.socket.write(Buffer.concat([clientFrame('abc', { opcode: 2, fin: false }), clientFrame('def', { opcode: 0, fin: true })]));
  assert.equal(await waitFor(() => payloads.length > 0), true);
  assert.equal(payloads[0].data.toString(), 'abcdef');
});

test('survives a UDP output that cannot be reached', async t => {
  const port = await freePort();
  const bridge = await startBridge([`wsserver://127.0.0.1:${port}`, 'udpclient://does-not-exist.invalid:14551']);
  t.after(bridge.stop);
  const { socket } = await handshake(port);
  t.after(() => socket.destroy());
  socket.write(clientFrame('ping'));
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(bridge.child.exitCode, null, bridge.output());
});

test('the test heartbeat carries the checksum MAVLink expects', () => {
  // Reference: CRC-16/MCRF4XX over the frame from the length byte on, plus HEARTBEAT's CRC_EXTRA (50).
  const frame = heartbeatFrame(7);
  let crc = 0xffff;
  for (const byte of [...frame.subarray(1, -2), 50]) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >> 1) ^ 0x8408 : crc >> 1;
  }
  assert.equal(frame.readUInt16LE(frame.length - 2), crc);
});

import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { once } from 'node:events';
import test from 'node:test';
import { createTelemetryLink, validateLink } from '../telemetry-link.mjs';

const FRAME = Buffer.from([0xfe, 9, 0, 1, 1, 0, 0, 0, 0, 0, 2, 3, 0, 3, 3, 0, 0]);

async function udpSocket(t) {
  const socket = createSocket('udp4');
  t.after(() => socket.close());
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  return socket;
}

async function freeUdpPort() {
  const socket = createSocket('udp4');
  socket.bind(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function startLink(t) {
  const gcsPort = await freeUdpPort();
  const link = createTelemetryLink({ gcsPort });
  const server = createServer().on('upgrade', (...args) => link.acceptWebSocket(...args)).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { link.close(); server.close(); });
  const connect = async () => {
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`);
    socket.binaryType = 'arraybuffer';
    await once(socket, 'open');
    return socket;
  };
  return { link, gcsPort, connect };
}

test('a GCS copy reaches the viewer and nothing goes back to the vehicle', async t => {
  const { link, gcsPort, connect } = await startLink(t);
  const gcs = await udpSocket(t);
  let sentBack = 0;
  gcs.on('message', () => { sentBack += 1; });
  const viewer = await connect();
  assert.equal(link.status().receiving, false);

  const received = once(viewer, 'message');
  gcs.send(FRAME, gcsPort, '127.0.0.1');
  assert.deepEqual(Buffer.from((await received)[0].data), FRAME);
  assert.equal(link.status().receiving, true);

  viewer.send(FRAME);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(sentBack, 0);
  viewer.close();
});

test('traffic that is not MAVLink does not count as a vehicle', async t => {
  const { link, gcsPort, connect } = await startLink(t);
  const viewer = await connect();
  const sender = await udpSocket(t);
  const received = once(viewer, 'message');
  sender.send('hello', gcsPort, '127.0.0.1');
  await received;
  assert.equal(link.status().receiving, false);
  viewer.close();
});

test('a direct TCP link works both ways and survives switching back', async t => {
  const { link, gcsPort, connect } = await startLink(t);
  const vehicle = createTcpServer().listen(0, '127.0.0.1');
  await once(vehicle, 'listening');
  t.after(() => vehicle.close());
  const accepted = once(vehicle, 'connection');
  const status = link.configure({ mode: 'tcp', host: '127.0.0.1', port: vehicle.address().port });
  assert.deepEqual([status.watchOnly, status.sharePort], [false, 14550]);
  const [socket] = await accepted;
  socket.on('error', () => {});
  const viewer = await connect();
  const command = once(socket, 'data');
  viewer.send(FRAME);
  assert.deepEqual((await command)[0], FRAME);

  const closed = once(viewer, 'close');
  assert.equal(link.configure({ mode: 'gcs' }).address, `127.0.0.1:${gcsPort}`);
  await closed;
});

test('a busy port is reported instead of crashing the server', async t => {
  const { link } = await startLink(t);
  const other = createSocket('udp4');
  t.after(() => other.close());
  other.bind(0, '0.0.0.0');
  await once(other, 'listening');
  link.configure({ mode: 'udp', port: other.address().port });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.match(link.status().error, /EADDRINUSE/);
});

test('bad settings are refused and keep the link running', () => {
  for (const bad of [{}, { mode: 'udp', port: 0 }, { mode: 'udp', port: '14550' }, { mode: 'tcp', port: 5760, host: 'a/b' }]) {
    assert.throws(() => validateLink(bad), { status: 400 });
  }
  assert.deepEqual(validateLink({ mode: 'gcs', lan: 'yes' }), { mode: 'gcs', lan: false });
});

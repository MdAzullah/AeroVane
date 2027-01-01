/**
 * The telemetry link the local server offers the Live Viewer, so nobody has to
 * start the MAVLink bridge by hand:
 *   gcs  a copy forwarded by Mission Planner, QGroundControl, ... Watch only.
 *   udp  the vehicle sends UDP to this computer.
 *   tcp  this computer connects to the vehicle.
 * In udp and tcp mode a second copy goes to a local port a GCS can listen on.
 */
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { createBridge } from './mavlink-bridge.mjs';

/** QGroundControl forwards to this port unless told otherwise. */
export const GCS_PORT = 14445;
const RECEIVING_MS = 3000;

/** The port a GCS listens on; 14550 is every GCS's default, unless the vehicle already uses it. */
const sharePort = port => (port === 14550 ? 14551 : 14550);

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

export function validateLink({ mode, host, port, lan } = {}) {
  if (mode === 'gcs') return { mode, lan: lan === true };
  if (mode !== 'udp' && mode !== 'tcp') fail('mode must be gcs, udp or tcp');
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail('Port must be a number from 1 to 65535.');
  if (mode === 'udp') {
    // QGroundControl may forward here as well; with the shared copy that would send the data round in circles.
    if (port === GCS_PORT) fail(`Port ${GCS_PORT} is for copies from a GCS. Choose "With my GCS", or use another port.`);
    if (host !== undefined && !isIPv4(host)) fail('Enter the drone\'s IP address, for example 192.168.1.10, or leave it empty.');
    return { mode, port, host };
  }
  if (typeof host !== 'string' || !/^[a-z0-9.-]{1,253}$/i.test(host)) fail('Enter the drone\'s IP address or host name.');
  return { mode, host, port };
}

function lanAddress() {
  return Object.values(networkInterfaces()).flat().find(item => item.family === 'IPv4' && !item.internal)?.address ?? null;
}

export function createTelemetryLink({ gcsPort = GCS_PORT } = {}) {
  let config;
  let bridge;
  let lastData = 0;
  let error = null;
  let other = null;

  function configure(next) {
    config = validateLink(next);
    bridge?.close();
    lastData = 0;
    error = null;
    other = null;
    bridge = createBridge({
      watchOnly: config.mode === 'gcs',
      onePeer: true,
      peerHost: config.mode === 'udp' ? config.host : undefined,
      onIgnored: address => { other = { address, at: Date.now() }; },
      // 0xFE and 0xFD start a MAVLink 1 or 2 frame; other traffic is not a vehicle.
      onData: data => { if (data.includes(0xfd) || data.includes(0xfe)) { lastData = Date.now(); error = null; } },
      onError: message => { error = message; console.error(message); },
    });
    if (config.mode === 'gcs') bridge.start(`udpserver://${config.lan ? '0.0.0.0' : '127.0.0.1'}:${gcsPort}`);
    else {
      bridge.start(config.mode === 'udp' ? `udpserver://0.0.0.0:${config.port}` : `tcpclient://${config.host}:${config.port}`);
      bridge.start(`udpclient://127.0.0.1:${sharePort(config.port)}`);
    }
    return status();
  }

  function status() {
    return {
      ...config,
      address: config.mode === 'gcs' ? `${config.lan ? lanAddress() ?? '127.0.0.1' : '127.0.0.1'}:${gcsPort}` : null,
      sharePort: config.mode === 'gcs' ? null : sharePort(config.port),
      watchOnly: config.mode === 'gcs',
      receiving: Date.now() - lastData < RECEIVING_MS,
      otherSender: other && Date.now() - other.at < RECEIVING_MS ? other.address : null,
      error,
    };
  }

  configure({ mode: 'gcs' });
  return { configure, status, acceptWebSocket: (...args) => bridge.acceptWebSocket(...args), close: () => bridge.close() };
}

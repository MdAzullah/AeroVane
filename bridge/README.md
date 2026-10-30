# AeroVane MAVLink Bridges

AeroVane's recommended bridge is the cross-platform Node.js implementation at
`scripts/mavlink-bridge.mjs`. It works on Windows, macOS, and Linux and routes
MAVLink byte streams between UDP, TCP, and WebSockets without extra packages.
For USB connections, Live Viewer's **Connect Serial** button talks directly to the
vehicle through Chromium's Web Serial support.

The `mavlink-server` file in this directory is retained as an optional legacy
Linux x86-64 binary for users who need its additional serial and REST features.

## Features
- **Cross-platform Default**: Runs with the same Node.js installation as AeroVane.
- **Multi-Endpoint Routing**: Bridges UDP, TCP, WebSocket, and generated test telemetry.
- **WebSocket Streaming**: Exposes real-time MAVLink feeds to browser applications (like AeroVane Live Viewer).

## Quick Start

Run these commands from the repository root.

### 1. Connecting with USB

Open Live Viewer in Chrome, Edge, or Brave and click **Connect Serial**.

### 2. Launching with UDP (e.g. ArduPilot / SITL / PX4 Simulator)
Route telemetry from SITL / QGroundControl UDP port 14550 to WebSocket:
```bash
npm run bridge -- udpserver://0.0.0.0:14550 wsserver://127.0.0.1:9988
```

### 3. Launching with Simulated / Fake Heartbeat Telemetry
Generate fake telemetry for UI testing and verification:
```bash
npm run bridge -- fakesource:// wsserver://127.0.0.1:9988
```

### 4. Who may connect

The WebSocket server only accepts browser pages served from `localhost`,
`127.0.0.1` or `[::1]` (any port), plus non-browser tools that send no
`Origin` header. Any other web page open in your browser is refused, so it
cannot send commands to the vehicle. To open AeroVane from another device
(for example a tablet on your LAN), allow its address explicitly and listen
on all interfaces on purpose:

```bash
npm run bridge -- udpserver://0.0.0.0:14550 wsserver://0.0.0.0:9988 --allow-origin http://192.168.1.20:4173
```

An empty host (`wsserver://:9988`) means `127.0.0.1`. Frames over 64 KB close
the connection.

### 5. Command-line Options
To view all available arguments and endpoint formats:
```bash
npm run bridge -- --help
```

### Optional legacy Linux bridge

On Linux x86-64, run `./bridge/mavlink-server --help` to see the legacy
binary's serial, TLOG, and REST options.

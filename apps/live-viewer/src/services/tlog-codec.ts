export interface TlogRecord {
  timestampUs: number;
  packet: Uint8Array;
}

// Standard tlogs (MAVProxy, Mission Planner, pymavlink) store a big-endian
// microsecond Unix timestamp before each packet. Builds before 2026-10-30
// wrote little-endian, so the reader detects the order from the first record.
const MIN_PLAUSIBLE_US = 946_684_800_000_000n; // 2000-01-01
const MAX_PLAUSIBLE_US = 4_102_444_800_000_000n; // 2100-01-01

export function encodeTlogRecord(timestampUs: number, packet: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + packet.length);
  const dv = new DataView(out.buffer);
  const safeTs = Math.max(0, Math.floor(timestampUs));
  dv.setBigUint64(0, BigInt(safeTs), false);
  out.set(packet, 8);
  return out;
}

export function parseTlogBytes(bytes: Uint8Array): TlogRecord[] {
  const records: TlogRecord[] = [];
  const littleEndian = detectLittleEndian(bytes);
  let offset = 0;

  while (offset + 8 <= bytes.length) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset + offset, 8);
    const tsUs = Number(dv.getBigUint64(0, littleEndian));
    offset += 8;

    const packetLen = parsePacketLength(bytes, offset);
    if (packetLen <= 0 || offset + packetLen > bytes.length) break;

    records.push({
      timestampUs: tsUs,
      packet: bytes.slice(offset, offset + packetLen),
    });
    offset += packetLen;
  }

  return records;
}

function detectLittleEndian(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, 8);
  const plausible = (value: bigint) => value >= MIN_PLAUSIBLE_US && value < MAX_PLAUSIBLE_US;
  return !plausible(dv.getBigUint64(0, false)) && plausible(dv.getBigUint64(0, true));
}

function parsePacketLength(bytes: Uint8Array, offset: number): number {
  const stx = bytes[offset];
  if (stx === 0xfe) {
    if (offset + 2 > bytes.length) return -1;
    const payloadLen = bytes[offset + 1];
    return 8 + payloadLen;
  }
  if (stx === 0xfd) {
    if (offset + 2 > bytes.length) return -1;
    const payloadLen = bytes[offset + 1];
    return 12 + payloadLen;
  }
  return -1;
}

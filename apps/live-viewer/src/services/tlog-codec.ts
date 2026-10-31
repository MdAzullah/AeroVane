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
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const timestampAt = (offset: number) => Number(view.getBigUint64(offset, littleEndian));
  let offset = 0;

  while (offset + 8 <= bytes.length) {
    const packetLen = parsePacketLength(bytes, offset + 8);
    if (packetLen > 0 && offset + 8 + packetLen <= bytes.length) {
      records.push({ timestampUs: timestampAt(offset), packet: bytes.slice(offset + 8, offset + 8 + packetLen) });
      offset += 8 + packetLen;
      continue;
    }
    // A corrupt byte used to end the file here. Scan forward for the next
    // record instead: a start byte after a timestamp close to the last good one.
    const next = findNextRecord(bytes, offset + 1, records.at(-1)?.timestampUs, timestampAt);
    if (next < 0) break;
    offset = next;
  }

  return records;
}

/** Records more than this far from the previous timestamp are not trusted when resyncing. */
const RESYNC_WINDOW_US = 3_600_000_000;

function findNextRecord(bytes: Uint8Array, from: number, lastUs: number | undefined, timestampAt: (offset: number) => number): number {
  for (let offset = from; offset + 8 < bytes.length; offset += 1) {
    const stx = bytes[offset + 8];
    if (stx !== 0xfe && stx !== 0xfd) continue;
    const packetLen = parsePacketLength(bytes, offset + 8);
    if (packetLen <= 0 || offset + 8 + packetLen > bytes.length) continue;
    const timestamp = timestampAt(offset);
    const plausible = lastUs === undefined
      ? BigInt(timestamp) >= MIN_PLAUSIBLE_US && BigInt(timestamp) < MAX_PLAUSIBLE_US
      : timestamp >= lastUs && timestamp - lastUs <= RESYNC_WINDOW_US;
    if (plausible) return offset;
  }
  return -1;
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
    if (offset + 3 > bytes.length) return -1;
    const payloadLen = bytes[offset + 1];
    // incompat_flags bit 0 (MAVLINK_IFLAG_SIGNED): a 13-byte signature follows the CRC.
    const signature = bytes[offset + 2] & 0x01 ? 13 : 0;
    return 12 + payloadLen + signature;
  }
  return -1;
}

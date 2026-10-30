import { describe, expect, it } from 'vitest';
import type { PortLike } from '../serial-backend';
import { WebSerialByteSource } from '../webserial-byte-source';

/** A port whose writable is a real WritableStream that takes 5 ms per chunk. */
function slowPort(received: number[][]): PortLike {
  const writable = new WritableStream<Uint8Array>({
    write: chunk => new Promise(resolve => setTimeout(() => { received.push([...chunk]); resolve(); }, 5)),
  });
  return { writable, readable: null, open: async () => undefined, close: async () => undefined } as unknown as PortLike;
}

describe('WebSerialByteSource.write', () => {
  it('delivers overlapping writes in order instead of dropping the second', async () => {
    const received: number[][] = [];
    const source = new WebSerialByteSource(115200, () => undefined);
    await source.connect(slowPort(received));

    // Callers fire writes without awaiting (one per outgoing MAVLink frame).
    await Promise.all([source.write(new Uint8Array([1])), source.write(new Uint8Array([2])), source.write(new Uint8Array([3]))]);

    expect(received).toEqual([[1], [2], [3]]);
  });

  it('keeps writing after one write fails', async () => {
    let calls = 0;
    const received: number[][] = [];
    const writable = new WritableStream<Uint8Array>({ write: chunk => { calls += 1; received.push([...chunk]); } });
    const port = { writable, readable: null, open: async () => undefined, close: async () => undefined } as unknown as PortLike;
    const source = new WebSerialByteSource(115200, () => undefined);
    await source.connect(port);
    Object.defineProperty(port, 'writable', { value: null, configurable: true });
    await expect(source.write(new Uint8Array([9]))).rejects.toThrow('not writable');
    Object.defineProperty(port, 'writable', { value: writable, configurable: true });
    await source.write(new Uint8Array([4]));
    expect(received).toEqual([[4]]);
    expect(calls).toBe(1);
  });
});

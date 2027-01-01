import { describe, expect, it, vi } from 'vitest';
import { VehicleLock } from '../vehicle-lock';
import type { MavlinkMessage } from '../decoder';

const message = (name: string, systemId: number, componentId = 1, values: Record<string, unknown> = {}) =>
  ({ name, systemId, componentId, values }) as unknown as MavlinkMessage;
const heartbeat = (systemId: number, componentId = 1) => message('HEARTBEAT', systemId, componentId, { autopilot: 3, type: 2 });

function setup() {
  const onTarget = vi.fn();
  const onOther = vi.fn();
  return { lock: new VehicleLock(onTarget, onOther), onTarget, onOther };
}

describe('VehicleLock', () => {
  it('stays on the first drone and refuses everything from a second one', () => {
    const { lock, onOther } = setup();
    expect(lock.accept(heartbeat(1), 0)).toBe(true);
    expect(lock.accept(heartbeat(2), 500)).toBe(false);
    expect(lock.accept(message('ATTITUDE', 2), 600)).toBe(false);
    expect(lock.accept(heartbeat(2), 1500)).toBe(false);
    expect(lock.target?.systemId).toBe(1);
    expect(lock.isTarget(message('PARAM_VALUE', 2))).toBe(false);
    expect(onOther).toHaveBeenCalledTimes(1);
  });

  it('passes radios, gimbals and the GCS without following them', () => {
    const { lock } = setup();
    lock.accept(heartbeat(1), 0);
    expect(lock.accept(message('RADIO_STATUS', 51, 68), 1)).toBe(true);
    expect(lock.accept(message('HEARTBEAT', 255, 190, { autopilot: 8, type: 6 }), 2)).toBe(true);
    expect(lock.accept(message('HEARTBEAT', 1, 154, { autopilot: 8, type: 26 }), 3)).toBe(true);
    expect(lock.target).toMatchObject({ systemId: 1, componentId: 1 });
  });

  it('moves on when the drone is silent for over 10 s', () => {
    const { lock, onTarget } = setup();
    lock.accept(heartbeat(1), 0);
    lock.accept(heartbeat(2), 9_000);
    expect(lock.target?.systemId).toBe(1);
    expect(lock.accept(heartbeat(2), 11_000)).toBe(true);
    expect(lock.target?.systemId).toBe(2);
    expect(onTarget).toHaveBeenLastCalledWith(expect.objectContaining({ systemId: 2 }), expect.objectContaining({ systemId: 1 }));
    expect(lock.accept(message('ATTITUDE', 1), 11_100)).toBe(false);
  });

  it('treats the same ID after a long silence as a new drone', () => {
    const { lock, onTarget } = setup();
    lock.accept(heartbeat(1), 0);
    lock.accept(heartbeat(1), 5_000);
    expect(onTarget).toHaveBeenCalledTimes(1);
    lock.accept(heartbeat(1), 16_000);
    expect(onTarget).toHaveBeenCalledTimes(2);
  });
});

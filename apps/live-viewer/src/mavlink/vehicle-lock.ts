import type { MavlinkMessage } from './decoder';
import { isAutopilotHeartbeat } from '../analysis/vehicle-family';

export interface VehicleIdentity {
  systemId: number;
  componentId: number;
  lastHeartbeatMs: number;
}

/** Another drone is shown only after the current one has been silent this long. */
const SILENCE_MS = 10_000;
const AUTOPILOT_COMPONENT = 1;

/**
 * Keeps the viewer on one drone when a link carries several (a GCS forwards all
 * of them). Otherwise their readings mix, and a parameter change would go to
 * whichever drone sent the latest heartbeat.
 */
export class VehicleLock {
  target: VehicleIdentity | null = null;
  private readonly others = new Set<number>();

  constructor(
    private readonly onTarget: (target: VehicleIdentity, previous: VehicleIdentity | null) => void,
    private readonly onOther: (systemId: number, target: VehicleIdentity) => void,
  ) {}

  /** False for a message of a drone that is not being shown. Radios, gimbals and GCSs pass. */
  accept(message: Readonly<MavlinkMessage>, nowMs: number): boolean {
    const { systemId, componentId } = message;
    if (message.name === 'HEARTBEAT' && isAutopilotHeartbeat(message.values)) {
      const current = this.target;
      if (current && current.systemId === systemId && (current.componentId === componentId || componentId !== AUTOPILOT_COMPONENT)) {
        if (current.componentId === componentId) {
          const returned = nowMs - current.lastHeartbeatMs > SILENCE_MS;
          this.target = { systemId, componentId, lastHeartbeatMs: nowMs };
          // After a long silence the same ID can be another drone, so it counts as new.
          if (returned) this.onTarget(this.target, current);
        }
      } else if (!current || current.systemId === systemId || nowMs - current.lastHeartbeatMs > SILENCE_MS) {
        this.target = { systemId, componentId, lastHeartbeatMs: nowMs };
        this.others.delete(systemId);
        if (current && current.systemId !== systemId) this.others.add(current.systemId);
        this.onTarget(this.target, current);
      } else if (!this.others.has(systemId)) {
        this.others.add(systemId);
        this.onOther(systemId, current);
      }
    }
    return !this.others.has(systemId);
  }

  isTarget(message: Readonly<MavlinkMessage>): boolean {
    return this.target?.systemId === message.systemId && this.target.componentId === message.componentId;
  }

  reset(): void {
    this.target = null;
    this.others.clear();
  }
}

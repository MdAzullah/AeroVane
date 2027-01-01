import { describe, expect, it } from 'vitest';
import { shouldJoinLink } from '../telemetry-link';

describe('shouldJoinLink', () => {
  const idle = { link: { receiving: true }, paused: false, status: 'disconnected' as const, logActive: false, ownWebSocket: false };

  it('joins by itself when GCS data arrives and nothing else is in use', () => {
    expect(shouldJoinLink(idle)).toBe(true);
    expect(shouldJoinLink({ ...idle, status: 'probing' })).toBe(true);
  });

  it('stays out of the way otherwise', () => {
    expect(shouldJoinLink({ ...idle, link: null })).toBe(false);
    expect(shouldJoinLink({ ...idle, link: { receiving: false } })).toBe(false);
    expect(shouldJoinLink({ ...idle, paused: true })).toBe(false);
    expect(shouldJoinLink({ ...idle, status: 'connected' })).toBe(false);
    expect(shouldJoinLink({ ...idle, status: 'reconnecting' })).toBe(false);
    expect(shouldJoinLink({ ...idle, logActive: true })).toBe(false);
    expect(shouldJoinLink({ ...idle, ownWebSocket: true })).toBe(false);
  });
});

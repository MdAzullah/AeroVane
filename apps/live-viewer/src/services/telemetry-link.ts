/**
 * Client for the local server's telemetry link (scripts/telemetry-link.mjs):
 * a copy of a GCS's telemetry, or a direct UDP/TCP connection to the vehicle.
 * Only the desktop app and `npm start` offer it.
 */

import type { ConnectionStatus } from './worker-bridge';

export type LinkConfig =
  | { mode: 'gcs'; lan: boolean }
  /** Without a host, the first drone that sends is taken. */
  | { mode: 'udp'; port: number; host?: string }
  | { mode: 'tcp'; host: string; port: number };

/** What the user picked last in the Connect panel; USB is handled by the browser, not the server. */
export type LinkChoice = LinkConfig | { mode: 'usb' };

export type LinkStatus = LinkConfig & {
  /** Where a GCS must forward to; null for a direct connection. */
  address: string | null;
  /** Local UDP port that gets a second copy for a GCS; null in gcs mode. */
  sharePort: number | null;
  /** The server drops everything sent to the vehicle. */
  watchOnly: boolean;
  receiving: boolean;
  /** Address of another sender on the same port; its data is ignored. */
  otherSender: string | null;
  error: string | null;
};

const CONFIG_KEY = 'aerovane-telemetry-link';

export const linkStreamUrl = () => `ws://${location.host}/api/link/stream`;

/** Null when this server has no telemetry link (Vite dev server, `npm run serve`). */
export async function fetchLinkStatus(): Promise<LinkStatus | null> {
  const response = await fetch('/api/link', { cache: 'no-store' });
  // Read in every case: an unread reply keeps its connection open.
  const body = await response.text();
  return response.ok && response.headers.get('content-type')?.includes('application/json') ? JSON.parse(body) as LinkStatus : null;
}

export async function configureLink(config: LinkConfig): Promise<LinkStatus> {
  const response = await fetch('/api/link', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config),
  });
  const body = await response.json() as LinkStatus & { error: string | null };
  if (!response.ok) throw new Error(body.error ?? 'Could not change the connection.');
  rememberLink(config);
  return body;
}

export function rememberLink(choice: LinkChoice): void {
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(choice)); } catch { /* Remembering the choice is optional. */ }
}

/** The choice from last time; the server itself always starts waiting for a GCS. */
export function rememberedLink(): LinkChoice | null {
  try {
    return JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as LinkChoice | null;
  } catch {
    return null;
  }
}

/** Connect by itself only when nothing else is in use and the user did not disconnect. */
export function shouldJoinLink(state: {
  link: Pick<LinkStatus, 'receiving'> | null;
  paused: boolean;
  status: ConnectionStatus;
  logActive: boolean;
  ownWebSocket: boolean;
}): boolean {
  return state.link?.receiving === true && !state.paused && !state.logActive && !state.ownWebSocket
    && (state.status === 'disconnected' || state.status === 'probing' || state.status === 'error');
}

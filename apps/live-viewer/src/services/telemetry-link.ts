/**
 * Client for the local server's telemetry link (scripts/telemetry-link.mjs):
 * a copy of a GCS's telemetry, or a direct UDP/TCP connection to the vehicle.
 * Only the desktop app and `npm start` offer it.
 */

import type { ConnectionStatus } from './worker-bridge';

export type LinkConfig =
  | { mode: 'gcs'; lan: boolean }
  | { mode: 'udp'; port: number }
  | { mode: 'tcp'; host: string; port: number };

export type LinkStatus = LinkConfig & {
  /** Where a GCS must forward to; null for a direct connection. */
  address: string | null;
  /** Local UDP port that gets a second copy for a GCS; null in gcs mode. */
  sharePort: number | null;
  /** The server drops everything sent to the vehicle. */
  watchOnly: boolean;
  receiving: boolean;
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
  try { localStorage.setItem(CONFIG_KEY, JSON.stringify(config)); } catch { /* Remembering the choice is optional. */ }
  return body;
}

/** The choice from last time; the server itself always starts waiting for a GCS. */
export function rememberedLink(): LinkConfig | null {
  try {
    return JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null') as LinkConfig | null;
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

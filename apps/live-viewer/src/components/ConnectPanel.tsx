import { createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { appState, setAppState } from '../store';
import { configureLink, type LinkConfig } from '../services';

interface ConnectPanelProps {
  onClose: () => void;
  onChooseUsb: () => void;
  /** Disconnects whatever is live now, so a new choice takes its place. */
  onDisconnect: () => void;
  /** The WebSocket address controls, for people who run their own bridge. */
  advanced: JSX.Element;
}

const TABS = [
  { id: 'gcs', label: 'With my GCS' },
  { id: 'usb', label: 'USB' },
  { id: 'network', label: 'Network' },
] as const;

const MUTED = { color: 'var(--text-secondary)' };

export default function ConnectPanel(props: ConnectPanelProps) {
  const link = () => appState.linkStatus;
  const [tab, setTab] = createSignal<(typeof TABS)[number]['id']>(appState.linkUsb ? 'usb' : link()?.mode === 'gcs' ? 'gcs' : 'network');
  const initial = link();
  const [protocol, setProtocol] = createSignal<'udp' | 'tcp'>(initial?.mode === 'tcp' ? 'tcp' : 'udp');
  const [host, setHost] = createSignal(initial && initial.mode !== 'gcs' ? initial.host ?? '' : '');
  const [port, setPort] = createSignal(initial && initial.mode !== 'gcs' ? initial.port : 14550);
  const [formError, setFormError] = createSignal<string | null>(null);
  const [copied, setCopied] = createSignal(false);
  let dialog!: HTMLDivElement;

  onMount(() => dialog.focus());
  const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') props.onClose(); };
  window.addEventListener('keydown', onKey);
  onCleanup(() => window.removeEventListener('keydown', onKey));

  async function apply(config: LinkConfig) {
    setFormError(null);
    try {
      const status = await configureLink(config);
      props.onDisconnect();
      setAppState('linkStatus', status);
      setAppState('linkPaused', false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : String(error));
    }
  }

  function chooseTab(id: (typeof TABS)[number]['id']) {
    setTab(id);
    if (id === 'gcs' && (link()?.mode !== 'gcs' || appState.linkUsb)) void apply({ mode: 'gcs', lan: false });
  }

  function resume() {
    const status = link();
    if (status?.mode === 'gcs') void apply({ mode: 'gcs', lan: status.lan });
    else if (status?.mode === 'udp') void apply({ mode: 'udp', port: status.port, host: status.host });
    else if (status) void apply({ mode: 'tcp', port: status.port, host: status.host });
  }

  async function copyAddress() {
    await navigator.clipboard.writeText(link()?.address ?? '');
    setCopied(true);
  }

  const state = () => {
    const status = link();
    if (status?.receiving) return { color: 'var(--accent-green)', text: 'Receiving data' };
    if (status?.error) {
      return {
        color: 'var(--accent-red)',
        text: status.error.includes('EADDRINUSE')
          ? 'Another program already uses this port. Close it or choose another port.'
          : `Not connected: ${status.error}`,
      };
    }
    return { color: 'var(--accent-yellow)', text: status?.mode === 'gcs' ? 'Waiting for your GCS' : 'Waiting for the drone' };
  };

  const StatusLine = () => (
    <p class="flex items-center gap-2 text-sm font-medium" role="status" style={{ color: 'var(--text-primary)' }}>
      <span class="w-2 h-2 shrink-0 rounded-full" aria-hidden="true" style={{ 'background-color': state().color }} />
      {state().text}
    </p>
  );
  const OtherSender = () => (
    <Show when={link()?.otherSender}>
      <p class="text-sm" role="status" style={{ color: 'var(--accent-yellow)' }}>
        {link()?.otherSender} also sends data here. AeroVane ignores it.
      </p>
    </Show>
  );
  const Resume = () => (
    <Show when={appState.linkPaused}>
      <button class="ui-button primary" onClick={resume}>Show this data</button>
    </Show>
  );

  return (
    <div
      class="fixed inset-0 z-[9999] flex items-center justify-center"
      style={{ 'background-color': 'rgba(2,8,14,0.66)' }}
      onClick={event => { if (event.target === event.currentTarget) props.onClose(); }}
    >
      <div
        ref={dialog}
        tabindex="-1"
        role="dialog"
        aria-modal="true"
        aria-label="Connect"
        class="w-[520px] max-w-[94vw] max-h-[88vh] overflow-y-auto rounded-lg border outline-none"
        style={{ 'background-color': 'var(--bg-panel)', 'border-color': 'var(--border)', 'box-shadow': 'var(--shadow-modal)' }}
      >
        <div class="flex items-center justify-between px-4 py-3 border-b" style={{ 'border-color': 'var(--border)' }}>
          <h2 class="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>Connect</h2>
          <button class="ui-button compact" onClick={() => props.onClose()}>Close</button>
        </div>

        <div class="p-4 space-y-4">
          <div class="flex gap-2" role="group" aria-label="How the drone is connected">
            <For each={TABS}>
              {item => <button class="ui-button flex-1" aria-pressed={tab() === item.id} onClick={() => chooseTab(item.id)}>{item.label}</button>}
            </For>
          </div>

          <Show when={tab() === 'gcs'}>
            <p class="text-sm" style={MUTED}>Connect the drone to your GCS as usual, then send a copy to this address:</p>
            <div class="flex items-center gap-2">
              <code class="ui-field flex flex-1 items-center font-mono">{link()?.address}</code>
              <button class="ui-button" onClick={() => void copyAddress()}>{copied() ? 'Copied' : 'Copy'}</button>
            </div>
            <dl class="space-y-2 text-sm" style={MUTED}>
              <div>
                <dt class="font-semibold" style={{ color: 'var(--text-primary)' }}>QGroundControl</dt>
                <dd>Application Settings, then MAVLink (or Telemetry). Turn on MAVLink forwarding and enter the address.</dd>
              </div>
              <div>
                <dt class="font-semibold" style={{ color: 'var(--text-primary)' }}>Mission Planner</dt>
                <dd>Press Ctrl+F, then Mavlink. Choose UDP Client and connect, then enter the address and port.</dd>
              </div>
              <div>
                <dt class="font-semibold" style={{ color: 'var(--text-primary)' }}>Other GCS</dt>
                <dd>Look for MAVLink forwarding, mirror or UDP output.</dd>
              </div>
            </dl>
            <label class="flex items-center gap-2 text-sm" style={MUTED}>
              <input
                type="checkbox"
                checked={(() => { const status = link(); return status?.mode === 'gcs' && status.lan; })()}
                onChange={event => void apply({ mode: 'gcs', lan: event.currentTarget.checked })}
              />
              My GCS runs on another computer in this network
            </label>
            <StatusLine />
            <OtherSender />
            <p class="text-xs" style={MUTED}>Watch only: AeroVane sends nothing to the drone. Your GCS stays in control.</p>
            <Resume />
          </Show>

          <Show when={tab() === 'usb'}>
            <p class="text-sm" style={MUTED}>
              Use this without a GCS. Only one program can use a USB drone at a time, so close your GCS first.
            </p>
            <button class="ui-button primary" onClick={() => { props.onClose(); props.onChooseUsb(); }}>Choose USB port</button>
          </Show>

          <Show when={tab() === 'network'}>
            <form
              class="flex flex-wrap items-end gap-2"
              onSubmit={event => {
                event.preventDefault();
                void apply(protocol() === 'udp' ? { mode: 'udp', port: port(), host: host().trim() || undefined } : { mode: 'tcp', host: host().trim(), port: port() });
              }}
            >
              <label class="text-xs font-medium" style={MUTED}>
                Type
                <select class="ui-field mt-1 block" value={protocol()} onChange={event => setProtocol(event.currentTarget.value as 'udp' | 'tcp')}>
                  <option value="udp">UDP</option>
                  <option value="tcp">TCP</option>
                </select>
              </label>
              <label class="flex-1 text-xs font-medium" style={MUTED}>
                {protocol() === 'tcp' ? 'Drone address' : 'Drone address (optional)'}
                <input class="ui-field mt-1 block w-full font-mono" value={host()} placeholder="192.168.1.10" required={protocol() === 'tcp'} onInput={event => setHost(event.currentTarget.value)} />
              </label>
              <label class="text-xs font-medium" style={MUTED}>
                Port
                <input class="ui-field mt-1 block w-24 font-mono" type="number" min="1" max="65535" required value={port()} onInput={event => setPort(event.currentTarget.valueAsNumber)} />
              </label>
              <button class="ui-button primary" type="submit">Connect</button>
            </form>
            <Show when={link()?.sharePort}>
              <StatusLine />
              <OtherSender />
              <p class="text-xs" style={MUTED}>
                <Show when={link()?.mode === 'udp' && !link()?.otherSender}>Enter the drone's address to ignore every other device on the network. </Show>
                A GCS on this computer can use the same drone: connect it to UDP port {link()?.sharePort}. Change parameters from one program only.
              </p>
              <Resume />
            </Show>
            <details class="text-xs" style={MUTED}>
              <summary class="cursor-pointer">I run my own WebSocket bridge</summary>
              <div class="mt-2 flex items-center gap-2">{props.advanced}</div>
            </details>
          </Show>

          <Show when={formError()}>
            <p class="text-sm" role="alert" style={{ color: 'var(--accent-red)' }}>{formError()}</p>
          </Show>
        </div>
      </div>
    </div>
  );
}

import { Chevron } from './icons';
import { createSignal, createEffect, onCleanup, For, Show } from 'solid-js';
import {
  clearStatusTextEntries,
  getStatusTextEntries,
  onStatusTextClear,
  onStatusTextEntry,
  type StatusTextLogEntry,
} from '../services';

const SEVERITY_LABELS: Record<number, string> = {
  0: 'EMERGENCY',
  1: 'ALERT',
  2: 'CRITICAL',
  3: 'ERROR',
  4: 'WARNING',
  5: 'NOTICE',
  6: 'INFO',
  7: 'DEBUG',
};

const SEVERITY_COLORS: Record<number, string> = {
  0: 'var(--accent-red)',
  1: 'var(--accent-red)',
  2: 'var(--accent-red)',
  3: 'var(--av-severe)',
  4: 'var(--accent-yellow)',
  5: 'var(--accent)',
  6: 'var(--text-secondary)',
  7: 'var(--text-quiet)',
};

export default function StatusTextLog() {
  const [entries, setEntries] = createSignal<StatusTextLogEntry[]>(getStatusTextEntries());
  const [isExpanded, setIsExpanded] = createSignal(false);
  const [logHeight, setLogHeight] = createSignal(180);
  let scrollRef: HTMLDivElement | undefined;
  let dragStartY = 0;
  let dragStartHeight = 0;

  createEffect(() => {
    const unsubEntry = onStatusTextEntry((entry) => {
      setEntries(prev => [...prev, entry]);
      // Auto-scroll after DOM update
      requestAnimationFrame(() => {
        if (scrollRef && isExpanded()) {
          scrollRef.scrollTop = scrollRef.scrollHeight;
        }
      });
    });
    const unsubClear = onStatusTextClear(() => {
      setEntries([]);
    });
    onCleanup(() => {
      unsubEntry();
      unsubClear();
    });
  });

  function formatTime(timestamp: number): string {
    const d = new Date(timestamp);
    return d.toTimeString().slice(0, 8); // HH:MM:SS
  }

  return (
    <div
      class="border-t"
      style={{
        'border-color': 'var(--border)',
        'background-color': 'var(--bg-panel)',
      }}
    >
      {/* Header */}
      <div
        class="flex items-center justify-between w-full px-3 py-2 text-xs font-semibold cursor-pointer interactive-hover"
        style={{ color: 'var(--text-secondary)', 'background-color': 'var(--bg-panel)' }}
        onClick={() => setIsExpanded(prev => !prev)}
      >
        <div class="flex items-center gap-1.5">
          <Chevron open={isExpanded()} />
          <span>Status</span>
          <Show when={entries().length > 0}>
            <span
              class="text-xs px-1.5 py-0.5 rounded-full normal-case"
              style={{
                'background-color': 'var(--bg-hover)',
                color: 'var(--text-secondary)',
              }}
            >
              {entries().length}
            </span>
            <button
              class="p-0.5 rounded transition-colors interactive-hover"
              style={{ color: 'var(--text-secondary)' }}
              title="Clear status messages"
              aria-label="Clear status messages"
              onClick={(e) => {
                e.stopPropagation();
                clearStatusTextEntries();
              }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          </Show>
        </div>
      </div>

      {/* Expanded log */}
      <Show when={isExpanded()}>
        {/* Drag handle */}
        <div
          style={{ height: '4px', cursor: 'ns-resize', 'background-color': 'var(--border)' }}
          onPointerDown={(e) => {
            dragStartY = e.clientY;
            dragStartHeight = logHeight();
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const delta = dragStartY - e.clientY;
            setLogHeight(Math.min(500, Math.max(60, dragStartHeight + delta)));
          }}
          onPointerUp={(e) => {
            e.currentTarget.releasePointerCapture(e.pointerId);
          }}
        />
        <div
          ref={scrollRef}
          class="overflow-y-auto px-2 pb-2"
          style={{ height: `${logHeight()}px` }}
        >
          <For each={entries()}>
            {(entry) => (
              <div
                class="text-xs font-mono py-0.5 flex gap-2"
                style={{ color: SEVERITY_COLORS[entry.severity] ?? 'var(--text-secondary)' }}
              >
                <span style={{ color: 'var(--text-secondary)', 'flex-shrink': '0' }}>
                  [{formatTime(entry.timestamp)}]
                </span>
                <span style={{ 'flex-shrink': '0' }}>
                  [{SEVERITY_LABELS[entry.severity] ?? `SEV${entry.severity}`}]
                </span>
                <span>{entry.text}</span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

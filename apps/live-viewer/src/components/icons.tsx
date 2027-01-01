import type { JSX } from 'solid-js';

/** Line icons in one stroke style; the caller labels the control, so they are hidden from screen readers. */
const SHAPES = {
  plus: () => <path d="M12 5v14M5 12h14" />,
  chevron: () => <path d="m9 6 6 6-6 6" />,
  attitude: () => <><circle cx="12" cy="12" r="9" /><path d="m4 15 5-2 3 2 3-2 5 2M12 3v3" /></>,
  altitude: () => <path d="m3 19 6-10 4 6 2-3 6 7zM17 8V3m-2.5 2.5L17 3l2.5 2.5" />,
  battery: () => <><rect x="3" y="7" width="15" height="10" rx="1" /><path d="M21 10.5v3M7 10.5v3M11 10.5v3" /></>,
  gps: () => <><path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>,
} satisfies Record<string, () => JSX.Element>;

export type IconName = keyof typeof SHAPES;

export function Icon(props: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true" width={props.size ?? 16} height={props.size ?? 16} viewBox="0 0 24 24" class="shrink-0"
      fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
    >
      {SHAPES[props.name]()}
    </svg>
  );
}

/** Points right when closed, down when open. */
export function Chevron(props: { open: boolean }) {
  return <span class="chevron inline-flex" style={{ transform: props.open ? 'rotate(90deg)' : 'none' }}><Icon name="chevron" size={12} /></span>;
}

# AeroVane design language

The portal (`/`), the Live Viewer (`/live/`) and the Saved Log Analyzer (`/logs/`)
are three apps on three stacks (static HTML, SolidJS + Tailwind, plain JS). They
share one look through a single file of design tokens, while each keeps the
layout its job needs: the portal is a landing page, the Live Viewer a dense
monitoring console, the Log Analyzer a scrolling investigation workspace.

## Where the tokens live

| File | Role |
|---|---|
| `apps/shared/theme/tokens.css` | **The source.** All `--av-*` variables, dark by default, light under `:root.light` / `:root[data-theme="light"]`. |
| `apps/live-viewer/src/global.css` | Imports the source and maps the Live Viewer's variables (`--bg-panel`, `--accent`…) onto it. Also sets Tailwind's radius and font scale. |
| `apps/saved-log-viewer/analyzer.css` | Maps the Log Analyzer's variables (`--surface`, `--brand`…) onto the tokens and holds all of its styles. |
| `apps/portal/assets/portal.css` | Uses the tokens for its ground, text, fonts and brand hues. |
| `apps/portal/assets/tokens.css`, `apps/saved-log-viewer/tokens.css` and the `fonts/` beside them | **Generated** copies (these two apps are served as plain folders). Run `npm run sync:theme` after editing the source; `npm test` fails if they are stale. |

Components use their app's own variables, not `--av-*` directly, so a token
change reaches every component without edits.

## The language

**Ground.** Deep navy (`--av-bg` `#050b12`) with a slow diagonal gradient. Panels
are a step lighter (`--av-surface`), inset areas a step darker
(`--av-surface-sunken`). The light theme keeps the same structure in cool
blue-greys.

**Colour roles.**

| Role | Dark | Light | Used for |
|---|---|---|---|
| Accent (`--av-accent`) | `#4fdcff` cyan | `#09719c` | Focus rings, primary buttons, links, active tabs, selection |
| Live signature (`--av-live`) | cyan | `#09719c` | Live Viewer brand mark and header tint |
| Logs signature (`--av-logs`) | `#ad9dff` violet | `#5b43c9` | Log Analyzer brand mark and header tint |
| Good (`--av-good`) | `#3ddc97` | `#0b7a53` | Connected, normal, complete |
| Warning (`--av-warning`) | `#f5b14c` | `#935400` | Connecting, caution, no data |
| Severe (`--av-severe`) | `#ff9248` | `#b4430a` | The *warning* fault level, between caution and critical |
| Danger (`--av-danger`) | `#ff6b6b` | `#c43333` | Errors, critical faults, deletion |

Status colours mean the same in every app and are never used as decoration.

The two signatures repeat the portal's cards (cyan *Live Flight Monitor*,
violet *Saved Flight Log Analyzer*), so each tool is recognisable on arrival.

**Type.** Inter for everything people read and JetBrains Mono for data: message
and field names, values, addresses. Both are bundled (`apps/shared/theme/fonts`,
SIL Open Font License, 89 KB together), so they work offline and look the same on
every computer. Digits are tabular so values do not jitter as they update.

| Token | Size | Used for |
|---|---|---|
| `--av-size-2xs` | 11px | Counts, units, legends. Nothing is smaller. |
| `--av-size-xs` | 12px | Secondary text, table rows |
| `--av-size-sm` | 13px | Controls and body |
| `--av-size-md` | 15px | Key values, card and dialog titles |
| `--av-size-lg` | 17px | Panel headings |
| `--av-size-xl` | 20px | Page title |

Sizes are in `rem`, so the Live Viewer's UI zoom scales all of them. Labels and
headings use sentence case. A heading stands alone; a note goes below it, never a
small label above it. Only the portal's headline is larger than this scale.

**Icons.** Drawn line icons with a 2px stroke (`components/icons.tsx` in the Live
Viewer, inline SVG elsewhere). No emoji or text symbols as icons.

**Organisation.** The Live Viewer's top bar holds navigation and the connection;
everything about plots (time window, *Add plot*) is on the plot tab bar. Settings
are grouped as General, Maps, Serial, MAVLink, Advanced. The Log Analyzer fills
the page with the drop area until a log is open.

**Shape.** Square, like the portal: `--av-radius-control` 2px for buttons and
inputs, `--av-radius-panel` 4px for panels and cards, pills only for chips and
toggles.

**Depth and motion.** Thin borders that pick up the accent on hover; low,
soft shadows. The portal's moving backgrounds (grid, radar, aircraft) stay on the
portal; working screens keep only meaningful motion, such as the connection
pulse and progress indicators. Everything honours `prefers-reduced-motion`.

**Charts.** Chart chrome (background, grid, axes, tooltips) follows the tokens.
Trace palettes and fault-severity colours are fixed, so a signal keeps its
colour across sessions and themes.

**Maps.** The map style is shared and theme-independent (see
[MAPS.md](MAPS.md)); overlays drawn on it keep light colours in both themes.

## Responsive behaviour

- Portal: two cards side by side, stacked below 760px.
- Live Viewer: below 700px the signal list stacks above the plots (collapsible
  to a thin bar) and the plot grid shows one plot per row. The 12-column desktop
  layout remains the saved one and returns when the window widens.
- Log Analyzer: six overview cards become three (1180px) then two (680px); the
  signal explorer moves behind a toggle below 960px.

## Adding UI

1. Use the app's existing variables; add a token only when a value is genuinely
   shared by more than one app.
2. Check dark and light themes, and widths of 1440, 900 and 390px.
3. Do not hard-code colours other than status and severity colours.

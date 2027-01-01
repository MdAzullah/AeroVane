/**
 * "Download area" for offline use, shared by both viewers (no UI framework).
 *
 * The user drags a box on the map, sees the estimated size, names the area and
 * downloads it through the local AeroVane server (/api/maps, see
 * scripts/serve-aerovane.mjs). Downloaded regions are listed with Remove.
 */
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { OfflineRegion } from './aerovane-map';

export interface RegionPickerOptions {
  /** Called after a region was saved or removed (reload the manifest and style). */
  onRegionsChanged: () => void | Promise<void>;
  /** Current regions, for the list. */
  regions: () => readonly OfflineRegion[];
  origin?: string;
}

const STYLE_ID = 'av-region-picker-style';
const CSS = `
.av-region-panel { position: absolute; z-index: 1001; left: 50%; bottom: 16px; transform: translateX(-50%); width: min(380px, calc(100% - 24px));
  padding: 12px 14px; border-radius: 8px; border: 1px solid rgba(120, 190, 220, .35); background: rgba(9, 20, 30, .94); color: #dbe9f1;
  font: 13px/1.45 system-ui, sans-serif; box-shadow: 0 10px 30px rgba(0, 0, 0, .35); }
.av-region-panel h3 { margin: 0 0 6px; font-size: 13px; font-weight: 650; }
.av-region-panel p { margin: 4px 0; color: #9db5c3; }
.av-region-panel label { display: block; margin: 8px 0 4px; color: #9db5c3; font-size: 12px; }
.av-region-panel input[type=checkbox] { width: auto; margin: 0 6px 0 0; vertical-align: -2px; }
.av-region-panel input:not([type]) { width: 100%; box-sizing: border-box; padding: 6px 8px; border-radius: 5px; border: 1px solid #355466; background: #0e2130; color: #e8f2f7; font: inherit; }
.av-region-actions { display: flex; gap: 8px; justify-content: flex-end; margin-top: 10px; }
.av-region-panel button { padding: 6px 12px; border-radius: 5px; border: 1px solid #355466; background: #12293a; color: #dbe9f1; font: inherit; cursor: pointer; }
.av-region-panel button.primary { background: #1677c9; border-color: #1677c9; color: #fff; }
.av-region-panel button:disabled { opacity: .5; cursor: default; }
.av-region-panel ul { margin: 6px 0 0; padding: 0; list-style: none; max-height: 120px; overflow: auto; }
.av-region-panel li { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 3px 0; border-top: 1px solid rgba(120, 190, 220, .12); }
.av-region-panel li button { padding: 2px 8px; font-size: 12px; }
.av-region-bar { height: 6px; margin-top: 8px; border-radius: 3px; background: #1b3445; overflow: hidden; }
.av-region-bar > i { display: block; height: 100%; width: 0; background: #39b5ff; transition: width .3s; }
.av-region-box { position: absolute; z-index: 1000; border: 2px solid #39b5ff; background: rgba(57, 181, 255, .14); pointer-events: none; }
.av-region-drawing { cursor: crosshair !important; }
`;

const megabytes = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(0.1, bytes / 1e6).toFixed(1)} MB`);

function element<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

export function attachRegionPicker(map: MapLibreMap, options: RegionPickerOptions) {
  const origin = options.origin ?? location.origin;
  const container = map.getContainer();
  if (!document.getElementById(STYLE_ID)) document.head.append(element('style', { id: STYLE_ID, textContent: CSS }));
  let panel: HTMLDivElement | undefined;
  let box: HTMLDivElement | undefined;
  let drawing = false;
  let cleanupDraw: (() => void) | undefined;

  const api = async (path: string, init?: RequestInit) => {
    const response = await fetch(`${origin}/api/maps${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
    // Anything but JSON (e.g. the Vite dev server's HTML 404) means the AeroVane server is not serving this page.
    if (!String(response.headers.get('content-type')).includes('application/json')) {
      throw new Error('Region downloads need the AeroVane server (npm start)');
    }
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
    return body;
  };

  function close() {
    cleanupDraw?.();
    panel?.remove();
    box?.remove();
    panel = undefined;
    box = undefined;
  }

  function showPanel(...children: Node[]) {
    panel?.remove();
    panel = element('div', { className: 'av-region-panel' }, ...children);
    panel.addEventListener('keydown', event => { if (event.key === 'Escape') close(); });
    container.append(panel);
    return panel;
  }

  function regionList(): Node {
    const regions = options.regions();
    if (!regions.length) return element('p', {}, 'No downloaded areas yet.');
    return element('ul', {}, ...regions.map(region => {
      const remove = element('button', { type: 'button', textContent: 'Remove' });
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        try {
          await api(`/regions/${encodeURIComponent(region.id)}`, { method: 'DELETE' });
          await options.onRegionsChanged();
          start();
        } catch (error) {
          remove.disabled = false;
          remove.textContent = (error as Error).message;
        }
      });
      return element('li', {}, element('span', {}, `${region.name} · ${megabytes((region as OfflineRegion & { bytes?: number }).bytes ?? 0)}`), remove);
    }));
  }

  /** Opens the picker: instructions, existing regions, then box drawing. */
  function start() {
    close();
    const cancel = element('button', { type: 'button', textContent: 'Close' });
    cancel.addEventListener('click', close);
    showPanel(
      element('h3', {}, 'Download an area for offline use'),
      element('p', {}, 'Drag a box over the area on the map. Esc cancels.'),
      element('label', {}, 'Downloaded areas'),
      regionList(),
      element('div', { className: 'av-region-actions' }, cancel),
    );
    beginDrawing();
  }

  function beginDrawing() {
    drawing = true;
    container.classList.add('av-region-drawing');
    map.dragPan.disable();
    map.boxZoom.disable();
    let startPoint: { x: number; y: number } | undefined;
    const local = (event: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const onDown = (event: PointerEvent) => {
      if (event.button !== 0 || (panel && panel.contains(event.target as Node))) return;
      startPoint = local(event);
      box?.remove();
      box = element('div', { className: 'av-region-box' });
      container.append(box);
      container.setPointerCapture?.(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (!startPoint || !box) return;
      const point = local(event);
      Object.assign(box.style, {
        left: `${Math.min(startPoint.x, point.x)}px`, top: `${Math.min(startPoint.y, point.y)}px`,
        width: `${Math.abs(point.x - startPoint.x)}px`, height: `${Math.abs(point.y - startPoint.y)}px`,
      });
    };
    const onUp = (event: PointerEvent) => {
      if (!startPoint) return;
      const point = local(event);
      const first = startPoint;
      startPoint = undefined;
      if (Math.abs(point.x - first.x) < 8 || Math.abs(point.y - first.y) < 8) { box?.remove(); return; }
      const a = map.unproject([first.x, first.y]);
      const b = map.unproject([point.x, point.y]);
      stopDrawing();
      void confirm([Math.min(a.lng, b.lng), Math.min(a.lat, b.lat), Math.max(a.lng, b.lng), Math.max(a.lat, b.lat)]);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') close(); };
    container.addEventListener('pointerdown', onDown);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerup', onUp);
    document.addEventListener('keydown', onKey);
    const stopDrawing = () => {
      if (!drawing) return;
      drawing = false;
      container.classList.remove('av-region-drawing');
      map.dragPan.enable();
      map.boxZoom.enable();
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onUp);
      document.removeEventListener('keydown', onKey);
    };
    cleanupDraw = stopDrawing;
  }

  async function confirm(bbox: [number, number, number, number]) {
    const status = element('p', {}, 'Estimating size…');
    const name = element('input', { value: `Area near ${((bbox[1] + bbox[3]) / 2).toFixed(3)}, ${((bbox[0] + bbox[2]) / 2).toFixed(3)}`, maxLength: 80 });
    const download = element('button', { type: 'button', className: 'primary', textContent: 'Download', disabled: true });
    const cancel = element('button', { type: 'button', textContent: 'Cancel' });
    const terrain = element('input', { type: 'checkbox' });
    const terrainLabel = element('label', {}, terrain, ' Include terrain (hill shading)');
    terrainLabel.hidden = true;
    const satellite = element('input', { type: 'checkbox' });
    const satelliteLabel = element('label', {}, satellite, ' Include Sentinel-2 satellite image');
    satelliteLabel.hidden = true;
    const bar = element('div', { className: 'av-region-bar' }, element('i'));
    bar.hidden = true;
    cancel.addEventListener('click', close);
    showPanel(element('h3', {}, 'Save this area offline'), element('label', {}, 'Name'), name, status, terrainLabel, satelliteLabel, bar,
      element('div', { className: 'av-region-actions' }, cancel, download));
    name.focus();
    name.select();
    try {
      const estimate = await api('/estimate', { method: 'POST', body: JSON.stringify({ bbox, maxzoom: 15 }) });
      if (estimate.tooLarge) {
        status.textContent = `This area is about ${megabytes(estimate.bytes)}, over the 2 GB limit. Draw a smaller box.`;
        return;
      }
      status.textContent = `About ${megabytes(estimate.bytes)} · ${estimate.tiles.toLocaleString()} tiles · street detail (zoom 15)`;
      if (estimate.terrainBytes != null) {
        terrainLabel.hidden = false;
        terrainLabel.lastChild!.textContent = ` Include terrain (hill shading) · +${megabytes(estimate.terrainBytes)}`;
      }
      if (estimate.satellite) {
        satelliteLabel.hidden = false;
        satelliteLabel.lastChild!.textContent = ` Include Sentinel-2 image · +${megabytes(estimate.satellite.bytes)} · ${estimate.satellite.resolution} m · ${String(estimate.satellite.acquired).slice(0, 10)}`;
      }
      download.disabled = false;
    } catch (error) {
      status.textContent = (error as Error).message;
      return;
    }
    download.addEventListener('click', async () => {
      download.disabled = true;
      name.disabled = true;
      terrain.disabled = true;
      satellite.disabled = true;
      bar.hidden = false;
      try {
        let job = await api('/regions', { method: 'POST', body: JSON.stringify({ name: name.value, bbox, maxzoom: 15, includeTerrain: terrain.checked, includeSatellite: satellite.checked }) });
        while (job.state === 'running') {
          await new Promise(resolve => setTimeout(resolve, 500));
          job = await api(`/jobs/${job.id}`);
          const percent = job.total ? Math.round((job.fetched / job.total) * 100) : 0;
          (bar.firstChild as HTMLElement).style.width = `${percent}%`;
          status.textContent = `Downloading… ${percent}%`;
        }
        if (job.state === 'error') throw new Error(job.error);
        (bar.firstChild as HTMLElement).style.width = '100%';
        status.textContent = `Saved “${job.region.name}” (${megabytes(job.region.bytes)}). Available offline in both viewers.`;
        cancel.textContent = 'Close';
        box?.remove();
        await options.onRegionsChanged();
      } catch (error) {
        status.textContent = `Download failed: ${(error as Error).message}`;
        download.disabled = false;
        name.disabled = false;
        terrain.disabled = false;
        satellite.disabled = false;
      }
    });
  }

  return { start, close };
}

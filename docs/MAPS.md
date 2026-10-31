# Maps: online, offline, no API keys

Both AeroVane viewers (Live Viewer `/live/` and Log Analyser `/logs/`) share one
map setup ([`apps/shared/maps`](../apps/shared/maps)). It needs **no account and no
API key**, works **online and offline**, and switches between the two on its own.

| Map | Online | Offline |
|---|---|---|
| **Map** | OpenFreeMap "Liberty" | Protomaps: world map + your downloaded areas |
| **Satellite** | Esri World Imagery + labels | not available (greyed out; Map is shown) |
| **Terrain** (switch) | Mapterhorn hill shading everywhere | in areas downloaded with terrain |

"Online" means the map service actually answers, not just that the computer is
on a network: the viewers probe it every 30 s, and at once after a run of
failed tiles, so a Wi-Fi network without internet still counts as offline.
Until the first answer the downloaded map is shown, so it appears at once.

**Map** has a Google-Maps-like look (grey land, white streets, yellow main
roads and highways, green parks, blue water), the same online and offline: one
palette, `GOOGLE_COLORS` in `apps/shared/maps/aerovane-map.ts`, colours both
styles. Google's own map cannot be used: it needs an API key and billing, and
its terms forbid offline use. There is no satellite imagery that is both free
and allowed offline at drone detail (free Sentinel-2 is 10 m per pixel), so
Satellite stays online only.

## One-time setup

```bash
npm run maps:setup
```

Downloads into `maps/` (git-ignored, outside the build, so rebuilds never touch it):

| File | What | Size |
|---|---|---|
| `maps/world.pmtiles` | Whole world, countries to major cities (zoom 0–6) | ≈ 45 MB |
| `maps/assets/` | Label fonts and map icons for the offline style | ≈ 20 MB on disk |
| `maps/manifest.json` | Which Protomaps build and which areas are installed | – |

Without it the viewers still work offline, with a plain background and a note
saying to run this command; flight paths, markers and coordinates are always shown.

## Download the areas where you fly

**In either viewer:** press **Download area** (Log Analyser toolbar) or the
download icon (Live Viewer map toolbar), drag a box over the area, check the
estimated size, give it a name, optionally tick **Include terrain**, and press
**Download**. The map uses the new area as soon as it is saved. The same panel
lists your areas with **Remove**.

**From the command line:**

```bash
npm run maps:download -- --name "Test field" --bbox 13.30,52.45,13.50,52.56 --terrain --dry-run   # size only
npm run maps:download -- --name "Test field" --bbox 13.30,52.45,13.50,52.56 --terrain             # download
npm run maps:list
npm run maps:remove -- <area id>
```

`--bbox` is `west,south,east,north` in degrees. Areas include street detail up to
zoom 15 (every street, building and place name); vector maps stay sharp when you
zoom in further. A city centre is typically 2–100 MB; terrain adds a little more
(≈ 1 MB for a downtown). One area may not exceed 2 GB.

Downloads use the AeroVane server (`npm start`); the Vite dev server can show
offline maps but cannot download areas.

## Keeping maps current

```bash
npm run maps:update
```

Re-downloads the world map and every area from the newest Protomaps build. It
never runs by itself, so maps prepared for a flight do not change behind your
back. Protomaps keeps daily builds for about two months: area downloads use the
build recorded in `maps/manifest.json` while it exists, otherwise the newest
build with the same basemap schema (v4), which the bundled style supports.

## How it works (for developers)

- **Files:** [PMTiles](https://docs.protomaps.com/pmtiles/) archives served by
  `scripts/serve-aerovane.mjs` at `/maps/` with HTTP range requests (and by a small
  Vite plugin in development).
- **Cutting areas:** `scripts/maps/pmtiles-extract.mjs` reads byte ranges from the
  hosted Protomaps / Mapterhorn archives and writes a new archive, like
  `pmtiles extract`, without a separate binary. Tests read every archive it writes
  back with the official `pmtiles` library.
- **Several archives, one map:** the offline style stacks two copies of the
  basemap layers: `world` (always there, stretched past zoom 6) and `detail`
  (zoom 7–15) served by an `aerovane-regions://` protocol from whichever downloaded
  area covers each tile. Inside an area its land and water hide the coarse world;
  elsewhere detail tiles are empty and the world shows through.
- **Style switches** (`setStyle` with `transformStyle`) carry the flight path,
  markers and hill shading over, so changing map or connection never loses them.
- **Online styles** load through an `aerovane-safe://` protocol that fetches the
  real `https://` style and TileJSON and reduces their attribution to text and
  plain links. MapLibre GL 5's attribution sanitizer can be bypassed
  ([GHSA-jrc7-96c5-q579](https://github.com/advisories/GHSA-jrc7-96c5-q579), fixed
  only in 6.4.1), so third-party attribution HTML never reaches it unchecked.
  Remove this once MapLibre is upgraded to 6.4.1 or later.
- **Local API** (`/api/maps/estimate`, `/regions`, `/jobs/:id`): changes only
  from this server's own pages (Origin check) with JSON bodies.
- **Tests:** `npm run test:scripts` (extractor, server, setup);
  `apps/live-viewer/e2e/maps.spec.ts` unplugs the internet and checks both
  viewers draw local maps without trying to reach it
  (`AEROVANE_E2E_ONLINE=1` also tests switching online ↔ offline).

## Data sources and licences

All sources below are used without an API key. Attribution is shown on the map.

| Source | Used for | Licence / terms |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors | All street map data | ODbL; attribution required |
| [Protomaps](https://protomaps.com) basemap builds | Offline map tiles | ODbL produced work; [`@protomaps/basemaps`](https://github.com/protomaps/basemaps) style: BSD-3 code, CC0 design |
| Protomaps [basemaps-assets](https://github.com/protomaps/basemaps-assets) | Offline fonts, icons | Noto fonts: SIL OFL; icons: MIT |
| [OpenFreeMap](https://openfreemap.org/tos/) | Online street map | Free, no key, no request limit, commercial use allowed; attribution required. Only tiles you viewed are cached; offline areas come from Protomaps instead. |
| [Mapterhorn](https://mapterhorn.com/attribution) | Terrain (hill shading) | Per-source licences (CC BY, CC0, OGL, public domain, Copernicus); attribution page linked on the map |
| [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) | Satellite (online only) | Esri Master License Agreement. Not cached or stored offline. **Before commercial use, check Esri's terms**: keyless use outside Esri products may require an ArcGIS subscription. |

Not used: CARTO basemaps (they now require an API key and returned
"API KEY REQUIRED" tiles), OpenStreetMap's own tile server (its policy forbids
offline use).

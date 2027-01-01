# Maps: online, offline, no API keys

Both AeroVane viewers (Live Viewer `/live/` and Log Analyser `/logs/`) share one
map setup ([`apps/shared/maps`](../apps/shared/maps)). It needs **no account and no
API key**, works **online and offline**, and switches between the two on its own.

| Map | Online | Offline |
|---|---|---|
| **Map** | OpenFreeMap "Liberty" | Protomaps: world map + your downloaded areas |
| **Satellite** | Esri World Imagery + OpenFreeMap street and place names | NASA Blue Marble world overview + installed Sentinel-2 packages |
| **Terrain** (also a switch for the other types) | Mapterhorn hill shading everywhere | NOAA ETOPO world elevation overview + installed terrain packages |

"Online" means the map service actually answers, not just that the computer is
on a network: the viewers probe it every 30 s, and at once after a run of
failed tiles, so a Wi-Fi network without internet still counts as offline.
With internet the online maps are always used, even when local maps are installed:
streets, buildings and close-up imagery stream in for the part of the world on
screen, with nothing to download first. Street-map tiles already seen stay in the
browser cache (up to about 6,000 files).

**Privacy:** online maps request the tiles around what you look at, so the map
services (OpenFreeMap, Esri, Mapterhorn) can see roughly which areas you view,
including your flight areas. Logs and telemetry are never sent. Work without
internet to use only the local maps.

**Map** has a Google-Maps-like look (grey land, white streets, yellow main
roads and highways, green parks, blue water), the same online and offline: one
palette, `GOOGLE_COLORS` in `apps/shared/maps/aerovane-map.ts`, colours both
styles. Google's own map cannot be used: it needs an API key and billing, and
its terms forbid offline use. Offline Satellite packages use real Sentinel-2 Level-2A
true-colour pixels at their native 10 m resolution. It is context imagery, not
drone-detail inspection; each package records its acquisition date and source.

## One-time setup

```bash
npm run maps:setup
```

Downloads into `maps/` (git-ignored, outside the build, so rebuilds never touch it):

| File | What | Size |
|---|---|---|
| `maps/world.pmtiles` | Whole world, countries to towns and major roads (zoom 0–7) | ≈ 191 MB |
| `maps/satellite/world-blue-marble.pmtiles` | NASA Blue Marble January 2004, 2 km/pixel, zoom 0–6. Rebuild: `npm run maps:atlas -- --satellite world.200401.3x21600x10800.jpg` | ≈ 25 MB |
| `maps/terrain/world-etopo2022.pmtiles` | NOAA ETOPO 2022, 60 arc-second Terrarium elevation, zoom 0–5 | ≈ 167 MB |
| `maps/assets/` | Label fonts and map icons for the offline style | ≈ 20 MB on disk |
| `maps/manifest.json` | Which Protomaps build and which areas are installed | – |

Without it the viewers still work offline, with a plain background and a note
saying to run this command; flight paths, markers and coordinates are always shown.

## What works offline

| Place | Map | Satellite |
|---|---|---|
| Opened online before | Streets, from the saved tiles | World overview; zoomed in, the saved streets (Esri's close-up photos may not be kept offline) |
| Downloaded with **Download area** | Streets | Sentinel-2 photo, 10 m, when that box was ticked |
| Anywhere else | World overview, towns and major roads | World overview |

Both viewers save the streets for a few kilometres around what you view online, and the Log Analyser
around each flight it opens. The Live Viewer does this for a vehicle outside the view only with **Settings → Smart Offline Maps → Allow automatic map acquisition**.
The browser keeps its own copy of the two world maps (about 220 MB), so they open even when
the local server cannot be reached, e.g. with developer tools set to Offline.

## Download the areas where you fly

**In either viewer:** press **Download area** (Log Analyser toolbar) or the
download icon (Live Viewer map toolbar), drag a box over the area, check the
estimated size, give it a name, optionally tick **Include terrain** and/or
**Include Sentinel-2 satellite image**, and press
**Download**. The map uses the new area as soon as it is saved. The same panel
lists your areas with **Remove**.

**From the command line:**

```bash
npm run maps:download -- --name "Test field" --bbox 13.30,52.45,13.50,52.56 --terrain --satellite --dry-run   # size only
npm run maps:download -- --name "Test field" --bbox 13.30,52.45,13.50,52.56 --terrain --satellite             # download
npm run maps:satellite -- <area-id>  # add or refresh imagery for an existing area
npm run maps:import-satellite -- --region <area-id> --file ./orthomosaic.tif  # local GeoTIFF/UAV orthomosaic
npm run maps:list
npm run maps:remove -- <area id>
```

`--bbox` is `west,south,east,north` in degrees. Satellite acquisition searches
the public Earth Search STAC catalogue, picks a low-cloud Sentinel-2 L2A
true-colour scene, clips only the selected box from its Cloud-Optimized GeoTIFF,
and stores a validated JPEG at `maps/satellite/<area-id>.jpg`. Areas include street detail up to
zoom 15 (every street, building and place name); vector maps stay sharp when you
zoom in further. A city centre is typically 2–100 MB; terrain adds a little more
(≈ 1 MB for a downtown). One area may not exceed 2 GB.

Downloads use the AeroVane server (`npm start`); the Vite dev server can show
offline maps but cannot download areas.

## Importing higher-resolution imagery

Use `maps:import-satellite` with a properly georeferenced RGB GeoTIFF. AeroVane
validates its UTM CRS and RGB bands, clips it to the selected installed region,
records the native resolution, and atomically replaces only that region's local
Satellite image. Plain photographs without georeferencing and MBTiles are not
accepted by this lightweight importer; convert them to a georeferenced GeoTIFF
or raster PMTiles with a GIS tool first.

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
  basemap layers: `world` (always there, stretched past zoom 7) and `detail-15`
  (zoom 8–15; one such source per maximum zoom in use) served by an `aerovane-regions://` protocol from whichever downloaded
  area covers each tile. Inside an area its land and water hide the coarse world;
  elsewhere detail tiles are empty and the world shows through.
- **Zoom speed:** past zoom 7 the world tiles are stretched instead of laid out again at
  every zoom level (`speedUpZoom`), and up to four worker threads prepare tiles.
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
| [Mapterhorn](https://mapterhorn.com/attribution) | Detailed regional terrain | Per-source licences (CC BY, CC0, OGL, public domain, Copernicus); attribution page linked on the map |
| [NOAA/NCEI ETOPO 2022](https://www.ncei.noaa.gov/products/etopo-global-relief-model) | Pre-packaged global terrain overview | CC0 metadata; cite DOI 10.25921/fd45-gt74; not suitable for navigation |
| [NASA Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/) | Pre-packaged global satellite overview | NASA Earth Observatory / Reto Stöckli; January 2004 MODIS composite, 2 km/pixel |
| [Copernicus Sentinel-2 L2A](https://dataspace.copernicus.eu/explore-data/data-collections/sentinel-data/sentinel-2) via [Earth Search](https://earth-search.aws.element84.com/v1) | Downloaded Satellite packages | Copernicus Sentinel Data licence: free and open; retain the map attribution “Contains modified Copernicus Sentinel data”. |
| [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) | Satellite map whenever the internet is available | Esri Master License Agreement. Never stored by AeroVane. **Before commercial use, check Esri's terms**: keyless use outside Esri products may require an ArcGIS subscription. |

Not used: CARTO basemaps (they now require an API key and returned
"API KEY REQUIRED" tiles), OpenStreetMap's own tile server (its policy forbids
offline use).

## Smart Offline Maps

The Live Viewer records quantized geographic boxes when a valid telemetry position or saved-log path is opened. The record is local to the AeroVane server in `maps/smart-offline.json` and contains only the box, visit count, log count, timestamp and pin state.

Automatic acquisition is disabled until the user gives consent in **Settings → Maps → Smart Offline Maps**. After consent, areas visited at least twice (or pinned) are queued through the existing regional installer. The queue is persistent, deduplicated, single-concurrency, retries transient failures with backoff, validates archives through the existing atomic installer, and never touches the pre-packaged `world.pmtiles` atlas.

Automatic cleanup considers only regions marked `automatic`; all three pre-packaged world atlases, pinned regions and manually installed regions are protected. The storage limit is a soft budget checked before automatic installation. Daily update checks and the manual **Check for map updates** action use the existing queue/update path and record status locally. No flight log, telemetry history or external analytics request is sent by this feature.

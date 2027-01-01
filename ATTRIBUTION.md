# Third-Party Attributions & Open Source Notices

AeroVane integrates and builds upon exceptional open-source projects. We gratefully acknowledge the upstream creators and maintainers:

---

### 1. MavDeck
- **Upstream Author**: Dan Wilson
- **Repository**: [https://github.com/DanWilson00/MavDeck](https://github.com/DanWilson00/MavDeck)
- **License**: MIT License
- **Component**: Foundation for `apps/live-viewer` real-time MAVLink telemetry visualization.

---

### 2. SearchWing ArduPilot LogViewer
- **Upstream Author**: Friedrich Beckmann (SearchWing)
- **Repository**: [https://searchwing.org](https://searchwing.org)
- **License**: GNU General Public License v3.0 (GPL-3.0)
- **Component**: Foundation for `apps/saved-log-viewer` dataflash (`.bin`) flight log analyzer.

---

### 3. Plotly.js
- **License**: MIT License
- **Component**: `apps/saved-log-viewer/plotly-2.14.0.min.js` interactive graphing library.

---

### 4. MapLibre GL, PMTiles and map data
- **License**: MapLibre GL JS BSD-3-Clause; PMTiles BSD-3-Clause; @protomaps/basemaps style BSD-3 code / CC0 design; map data © OpenStreetMap contributors (ODbL) via Protomaps (offline) and OpenFreeMap (online, MIT); Noto fonts SIL OFL and map icons MIT (basemaps-assets); terrain © Mapterhorn (per-source licences, https://mapterhorn.com/attribution); satellite imagery © Esri (online only, Esri terms).
- **Component**: Both viewers' flight maps (`apps/shared/maps`). Full details in [docs/MAPS.md](docs/MAPS.md).

---

### 5. uPlot
- **License**: MIT License
- **Component**: High-performance, low-memory 2D canvas time-series chart renderer.

---

### 6. MapLibre GL JS
- **Repository**: [https://github.com/maplibre/maplibre-gl-js](https://github.com/maplibre/maplibre-gl-js)
- **License**: BSD-3-Clause
- **Component**: WebGL flight map in `apps/saved-log-viewer` (bundled into `map-runtime.js`).

---

### 7. PMTiles
- **Repository**: [https://github.com/protomaps/PMTiles](https://github.com/protomaps/PMTiles)
- **License**: BSD-3-Clause
- **Component**: Offline single-file basemaps in `apps/saved-log-viewer` (bundled into `map-runtime.js`).

---

### 8. Other runtime libraries (Live Viewer)
| Library | License |
| :--- | :--- |
| [SolidJS](https://github.com/solidjs/solid) | MIT |
| [Gridstack.js](https://github.com/gridstack/gridstack.js) | MIT |
| [idb-keyval](https://github.com/jakearchibald/idb-keyval) | Apache-2.0 |
| [xz-decompress](https://github.com/httptoolkit/xz-decompress) | MIT |

---

### 9. UAV-FD actuator fault dataset
- **Creators**: Alessandro Baldini, Lorenzo D'Alleva, Riccardo Felicetti, Francesco Ferracuti, Alessandro Freddi, and Andrea Monteriù
- **Dataset**: [https://doi.org/10.5281/zenodo.7648996](https://doi.org/10.5281/zenodo.7648996)
- **License**: Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Use**: Real hexarotor normal and chipped-propeller flight data used for propulsion-anomaly research and held-out evaluation.

---

### 10. UAV-SEAD flight anomaly dataset
- **Dataset**: [https://huggingface.co/datasets/aykutkabaoglu/uav-flight-anomaly-dataset](https://huggingface.co/datasets/aykutkabaoglu/uav-flight-anomaly-dataset)
- **License**: Creative Commons Attribution 4.0 International (CC BY 4.0), as declared on the dataset card (see `ml/LICENSE_AUDIT.md`)
- **Use**: Labelled flights for the v2 fault models (`ml/pipeline`); earlier used for the retired `aerovane-real-anomaly-2.0.0` model.

---

### 11. PX4 Flight Review public logs
- **Source**: [https://review.px4.io](https://review.px4.io/browse), published by the PX4 community (Dronecode Foundation)
- **License**: "CC-BY PX4", as stated in the PX4 documentation on [statistical flight-log analysis](https://docs.px4.io/main/en/dev_log/flight_log_analysis_statistical), which permits public logs for statistical analysis and machine learning. Written confirmation of the exact CC-BY version was requested from the PX4 maintainers.
- **Use**: 429 public flight logs used as normal-flight data for the v2 fault models (`ml/pipeline`). Flight data © PX4 Flight Review contributors.

---

### 12. ALFA (AirLab Failure and Anomaly) dataset
- **Creators**: Azarakhsh Keipour, Mohammadreza Mousaei and Sebastian Scherer (Carnegie Mellon University AirLab)
- **Dataset**: [https://doi.org/10.1184/R1/12707963](https://doi.org/10.1184/R1/12707963)
- **License**: Creative Commons Attribution 4.0 International (CC BY 4.0), per the KiltHub record
- **Use**: 20 labelled fixed-wing flights (engine and control-surface failures) for the v2 fault models.

---

### 13. PinPoint VTOL flight logs
- **Dataset**: [https://zenodo.org/records/22671839](https://zenodo.org/records/22671839)
- **License**: Creative Commons Attribution 4.0 International (CC BY 4.0)
- **Use**: 2 real VTOL flights used for parser tests and as normal-flight data.

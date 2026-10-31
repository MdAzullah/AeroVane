import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  isChoiceAvailable, loadOfflineManifest, registerMapProtocols, removeRetiredMapCaches, styleFor, watchConnectivity, withTerrain,
  type OfflineManifest,
} from '../shared/maps/aerovane-map';
import { attachRegionPicker } from '../shared/maps/region-picker';

/** The shared AeroVane map setup (apps/shared/maps), exposed to the plain-JS map-gl.js. */
const mapApi = {
  maplibregl,
  styleFor,
  withTerrain,
  isChoiceAvailable,
  loadOfflineManifest,
  watchConnectivity,
  registerMapProtocols: (manifest: OfflineManifest | null) => registerMapProtocols(maplibregl, manifest),
  attachRegionPicker,
  removeRetiredMapCaches,
};
(window as unknown as { AeroVaneMap: typeof mapApi }).AeroVaneMap = mapApi;

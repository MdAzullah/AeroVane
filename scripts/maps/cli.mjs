#!/usr/bin/env node
/**
 * Offline map regions from the command line.
 *
 *   npm run maps:download -- --name "Test field" --bbox 13.30,52.45,13.50,52.56 [--maxzoom 15] [--terrain] [--satellite] [--dry-run]
 *   npm run maps:satellite -- <region id>
 *   npm run maps:import-satellite -- --region <region id> --file <georeferenced.tif>
 *   npm run maps:list
 *   npm run maps:remove -- <region id>
 *   npm run maps:update            # newest Protomaps build for the world map and every region
 */
import { progressPrinter } from './setup.mjs';
import { downloadRegion, estimateRegion, importSatelliteForRegion, installSatelliteForRegion, listRegions, removeRegion, updateAll } from './regions.mjs';

const megabytes = bytes => `${(bytes / 1e6).toFixed(1)} MB`;

function option(args, name) {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? args[index + 1] : undefined;
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'download') {
    const bbox = (option(args, 'bbox') || '').split(',').map(Number);
    const maxzoom = option(args, 'maxzoom');
    const estimate = await estimateRegion({ bbox, maxzoom });
    const terrain = args.includes('--terrain');
    const satellite = args.includes('--satellite');
    console.log(`Region ${estimate.bbox.join(',')} zoom 0-${estimate.maxzoom}: ${estimate.tiles} tiles, about ${megabytes(estimate.bytes)} (Protomaps build ${estimate.build})${estimate.terrainBytes != null ? `; terrain ${terrain ? '' : 'would add '}${megabytes(estimate.terrainBytes)}` : ''}${estimate.satellite ? `; Sentinel-2 ${satellite ? '' : 'would add '}${megabytes(estimate.satellite.bytes)} (${estimate.satellite.resolution} m, ${String(estimate.satellite.acquired).slice(0, 10)})` : ''}.`);
    if (estimate.tooLarge) throw new Error('region is too large; choose a smaller area or a lower --maxzoom');
    if (args.includes('--dry-run')) return;
    const region = await downloadRegion({ name: option(args, 'name') || 'Region', bbox, maxzoom, includeTerrain: terrain, includeSatellite: satellite, onProgress: progressPrinter('Downloading') });
    console.log(`Saved region "${region.name}" (${region.id}, ${megabytes(region.bytes)}). Both viewers use it offline now.`);
  } else if (command === 'list') {
    const { build, world, regions } = await listRegions();
    if (!world) { console.log('No offline maps installed. Run npm run maps:setup.'); return; }
    console.log(`Protomaps build ${build}. World map: zoom 0-${world.maxzoom}, ${megabytes(world.bytes)}${world.present ? '' : ' (file missing!)'}.`);
    if (!regions.length) console.log('No downloaded regions.');
    for (const region of regions) console.log(`  ${region.id.padEnd(32)} ${region.name.padEnd(24)} zoom 0-${region.maxzoom}  ${megabytes(region.bytes).padStart(9)}${region.terrainFile ? ` + terrain ${megabytes(region.terrainBytes ?? 0)}` : ''}${region.satellite ? ` + Sentinel-2 ${megabytes(region.satellite.bytes)}` : ''}  [${region.bbox.join(', ')}]`);
  } else if (command === 'satellite') {
    const region = await installSatelliteForRegion(args[0], { onProgress: progressPrinter('Satellite') });
    console.log(`Saved Sentinel-2 imagery for "${region.name}" (${megabytes(region.satellite.bytes)}, ${region.satellite.resolution} m, ${region.satellite.acquired}).`);
  } else if (command === 'import-satellite') {
    const region = await importSatelliteForRegion(option(args, 'region'), { input: option(args, 'file'), acquired: option(args, 'acquired'), source: option(args, 'source') });
    console.log(`Imported imagery for "${region.name}" (${megabytes(region.satellite.bytes)}, ${region.satellite.resolution} m).`);
  } else if (command === 'remove') {
    const region = await removeRegion(args[0]);
    console.log(`Removed "${region.name}".`);
  } else if (command === 'update') {
    const result = await updateAll({ onStatus: message => console.log(message), onProgress: progressPrinter('Downloading') });
    console.log(result.updated ? `Updated ${result.updated} map files to build ${result.build}.` : 'Nothing to update.');
  } else {
    console.log('usage: cli.mjs download --name NAME --bbox W,S,E,N [--maxzoom 15] [--terrain] [--satellite] [--dry-run] | satellite REGION_ID | import-satellite --region ID --file FILE.tif | list | remove ID | update');
    process.exitCode = 2;
  }
}

main().catch(error => {
  console.error(`maps: ${error.message}`);
  process.exitCode = 1;
});

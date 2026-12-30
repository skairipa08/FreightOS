import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Portable, environment-driven map data path helpers.
 * Avoids hardcoded OS-specific drive letters inside runtime routes.
 * Configure via `MAP_TILES_DATA_DIR`, `VALHALLA_DATA_DIR`, and `GEOCODING_DB_PATH`.
 */
export function resolveMapTilesDataDir(): string {
  const configured = process.env.MAP_TILES_DATA_DIR?.trim();
  if (configured) return resolve(/*turbopackIgnore: true*/ configured);
  return resolve(/*turbopackIgnore: true*/ join(process.cwd(), '.data', 'map-tiles'));
}

export function resolveValhallaDataDir(): string {
  const configured = process.env.VALHALLA_DATA_DIR?.trim();
  if (configured) return resolve(/*turbopackIgnore: true*/ configured);
  return resolve(/*turbopackIgnore: true*/ join(process.cwd(), '.data', 'valhalla'));
}

export function resolveGeocodingDbPath(): string {
  const configured = process.env.GEOCODING_DB_PATH?.trim();
  if (configured) return resolve(/*turbopackIgnore: true*/ configured);
  return resolve(/*turbopackIgnore: true*/ join(resolveValhallaDataDir(), 'geocoding', 'geocoding.sqlite'));
}

export function hasFile(filePath: string): boolean {
  try {
    return existsSync(/*turbopackIgnore: true*/ filePath);
  } catch {
    return false;
  }
}

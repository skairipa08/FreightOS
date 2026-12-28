import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import ts from '../apps/web/node_modules/typescript/lib/typescript.js';

function loadTsModule(filePath, mocks = {}) {
  const source = readFileSync(filePath, 'utf-8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
  });
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', outputText);
  fn(id => {
    if (id in mocks) return mocks[id];
    throw new Error(`Unexpected import: ${id}`);
  }, mod, mod.exports);
  return mod.exports;
}

const mapConfig = loadTsModule(resolve('apps/web/src/components/map/map-config.ts'));
const truckPlayback = loadTsModule(resolve('apps/web/src/components/map/truck-playback.ts'), {
  './map-config': mapConfig,
});

const {
  buildPmtilesProtocolUrl,
  isGpsFixFresh,
  isInsideBbox,
  isValidLngLat,
  sanitizeLineCoords,
  splitValidLineSegments,
  validateContinuousLineCoords,
  MAP_CONFIG,
} = mapConfig;
const { computeBearing, createPlaybackIndex, joinContinuousLegs, lerpBearing, samplePlayback } = truckPlayback;

test('isValidLngLat strictly validates [longitude, latitude] bounds and finite numbers', () => {
  assert.equal(isValidLngLat([31.159536, 40.839153]), true); // Düzce [lng, lat]
  assert.equal(isValidLngLat([30.403858, 40.772629]), true); // Sakarya [lng, lat]
  assert.equal(isValidLngLat([200, 40]), false);
  assert.equal(isValidLngLat([31, 95]), false);
  assert.equal(isValidLngLat([Number.NaN, 40]), false);
  assert.equal(isValidLngLat(['31', '40']), false);
  assert.equal(isValidLngLat([31]), false);
});

test('validateContinuousLineCoords and sanitizeLineCoords reject malformed intermediate vertices (no straight-line bridging)', () => {
  const broken = [
    [31.15, 40.83],
    [999, 40.82],
    [30.90, 40.80],
    [30.40, 40.77],
  ];
  assert.equal(validateContinuousLineCoords(broken), null);
  assert.deepEqual(sanitizeLineCoords(broken), []);
  // splitValidLineSegments preserves contiguous valid parts separately without bridging across [999, 40.82]
  assert.deepEqual(splitValidLineSegments(broken), [
    [[30.90, 40.80], [30.40, 40.77]],
  ]);
  const valid = [[31.15, 40.83], [30.90, 40.80], [30.40, 40.77]];
  assert.deepEqual(validateContinuousLineCoords(valid), valid);
});

test('joinContinuousLegs rejects disconnected or malformed legs for truck playback', () => {
  const legA = { geometry: [[31.159, 40.839], [31.0, 40.82]] };
  const legBConnected = { geometry: [[31.0, 40.82], [30.403, 40.772]] };
  const legBDisconnected = { geometry: [[30.7, 40.79], [30.403, 40.772]] };
  const legBMalformed = { geometry: [[31.0, 40.82], [Number.NaN, 40.8], [30.403, 40.772]] };

  const joined = joinContinuousLegs([legA, legBConnected]);
  assert.ok(joined);
  assert.equal(joined.length, 3);
  assert.equal(joinContinuousLegs([legA, legBDisconnected]), null);
  assert.equal(joinContinuousLegs([legA, legBMalformed]), null);
  assert.equal(createPlaybackIndex([[31.15, 40.83], [999, 40.82], [30.40, 40.77]], 70), null);
});

test('isGpsFixFresh strictly requires 0 <= ageMs <= 90_000 and prefers server receivedAt', () => {
  const nowMs = Date.parse('2026-12-26T00:00:00.000Z');
  assert.equal(isGpsFixFresh({ recordedAt: '2026-12-25T23:59:00.000Z' }, nowMs), true); // 60s ago
  assert.equal(isGpsFixFresh({ recordedAt: '2026-12-25T23:58:30.000Z' }, nowMs), true); // exactly 90s ago
  assert.equal(isGpsFixFresh({ recordedAt: '2026-12-25T23:58:29.999Z' }, nowMs), false); // stale
  assert.equal(isGpsFixFresh({ recordedAt: '2026-12-26T00:00:00.001Z' }, nowMs), false); // future
  // Server-authoritative receivedAt overrides a spoofed/future client recordedAt
  assert.equal(
    isGpsFixFresh({ recordedAt: '2026-12-26T05:00:00.000Z', receivedAt: '2026-12-25T23:59:30.000Z' }, nowMs),
    true,
  );
  // Server-authoritative stale receivedAt overrides a fake fresh client recordedAt
  assert.equal(
    isGpsFixFresh({ recordedAt: '2026-12-26T00:00:00.000Z', receivedAt: '2026-12-25T23:50:00.000Z' }, nowMs),
    false,
  );
});

test('isInsideBbox accurately checks Düzce–Sakarya corridor coverage', () => {
  const bbox = [30.15, 40.55, 31.5, 41.15];
  assert.equal(isInsideBbox([31.159536, 40.839153], bbox), true); // Düzce
  assert.equal(isInsideBbox([30.403858, 40.772629], bbox), true); // Sakarya
  assert.equal(isInsideBbox([28.9784, 41.0082], bbox), false); // İstanbul
});

test('MAP_CONFIG preserves OpenMapTiles and OpenStreetMap attribution', () => {
  assert.match(MAP_CONFIG.osmAttribution, /OpenStreetMap contributors/);
  assert.match(MAP_CONFIG.osmAttribution, /OpenMapTiles/);
  assert.equal(MAP_CONFIG.terrainTilesUrl, null);
});

test('buildPmtilesProtocolUrl normalizes absolute and relative URLs', () => {
  assert.equal(
    buildPmtilesProtocolUrl('https://tiles.example.com/a.pmtiles'),
    'pmtiles://https://tiles.example.com/a.pmtiles',
  );
  assert.equal(
    buildPmtilesProtocolUrl('pmtiles://https://tiles.example.com/a.pmtiles'),
    'pmtiles://https://tiles.example.com/a.pmtiles',
  );
});

test('computeBearing and lerpBearing handle cardinal directions and 0/360 wraparound', () => {
  const north = computeBearing([31.0, 40.0], [31.0, 41.0]);
  const east = computeBearing([31.0, 40.0], [32.0, 40.0]);
  const west = computeBearing([31.0, 40.0], [30.0, 40.0]);
  assert.ok(Math.abs(north - 0) < 1 || Math.abs(north - 360) < 1, `Expected ~0, got ${north}`);
  assert.ok(Math.abs(east - 90) < 1, `Expected ~90, got ${east}`);
  assert.ok(Math.abs(west - 270) < 1, `Expected ~270, got ${west}`);

  const mid = lerpBearing(350, 10, 0.5);
  assert.ok(mid < 1 || mid > 359, `Expected ~0, got ${mid}`);
});

test('createPlaybackIndex rejects invalid geometry or non-positive distance', () => {
  assert.equal(createPlaybackIndex([], 70), null);
  assert.equal(createPlaybackIndex([[31.1, 40.8]], 70), null);
  assert.equal(createPlaybackIndex([[31.1, 40.8], [30.4, 40.7]], 0), null);
  assert.equal(createPlaybackIndex([[31.1, 40.8], [30.4, 40.7]], -5), null);
});

test('samplePlayback follows exact polyline vertices and preserves authoritative total distance', () => {
  const route = [
    [31.159587, 40.839155],
    [30.950000, 40.820000],
    [30.745273, 40.795503],
    [30.403829, 40.772641],
  ];
  const authoritativeKm = 70.688;
  const index = createPlaybackIndex(route, authoritativeKm);
  assert.ok(index);

  const start = samplePlayback(index, 0);
  assert.deepEqual(start.position, [31.159587, 40.839155]);
  assert.equal(start.completedKm, 0);
  assert.equal(start.remainingKm, authoritativeKm);
  assert.equal(start.remainingCoords.length, 4);

  const mid = samplePlayback(index, 0.5);
  assert.ok(Math.abs(mid.completedKm + mid.remainingKm - authoritativeKm) < 1e-6);
  assert.ok(mid.position[0] < 31.159587 && mid.position[0] > 30.403829);
  assert.ok(mid.completedCoords.length >= 2);
  assert.ok(mid.remainingCoords.length >= 2);
  assert.deepEqual(
    mid.completedCoords[mid.completedCoords.length - 1],
    mid.remainingCoords[0],
  );
  assert.ok(mid.bearing > 240 && mid.bearing < 290, `Expected westward bearing, got ${mid.bearing}`);

  const end = samplePlayback(index, 1);
  assert.deepEqual(end.position, [30.403829, 40.772641]);
  assert.equal(end.completedKm, authoritativeKm);
  assert.equal(end.remainingKm, 0);
  assert.equal(end.completedCoords.length, 4);
});

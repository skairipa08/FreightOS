#!/usr/bin/env node
import assert from 'node:assert/strict';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3200';

async function getJson(path) {
  const res = await fetch(`${BASE}${path}`);
  const body = await res.json();
  return { status: res.status, body };
}

async function main() {
  const checks = [];
  const check = async (name, fn) => {
    await fn();
    checks.push(name);
    console.log(`PASS: ${name}`);
  };

  await check('health endpoint reports sqlite-fts5-osm ready', async () => {
    const { status, body } = await getJson('/api/map-geocoding?mode=health');
    assert.equal(status, 200);
    assert.equal(body.geocodingReady, true);
    assert.equal(body.engine, 'sqlite-fts5-osm');
    assert.ok(body.totalIndexed >= 400000, `expected >= 400k entries, got ${body.totalIndexed}`);
    assert.equal(body.license, 'ODbL-1.0');
  });

  await check('street search returns real OSM street entries', async () => {
    const { status, body } = await getJson('/api/map-geocoding?q=Atat%C3%BCrk&kind=street&limit=5');
    assert.equal(status, 200);
    assert.ok(body.results.length > 0, 'expected street matches');
    assert.equal(body.results[0].kind, 'street');
    assert.equal(body.results[0].source, 'LOCAL_OSM_INDEX');
  });

  await check('address search returns real OSM addresses with precision', async () => {
    const { status, body } = await getJson('/api/map-geocoding?q=Ankara&kind=address&limit=5');
    assert.equal(status, 200);
    assert.ok(body.results.length > 0, 'expected address matches');
    assert.equal(body.results[0].kind, 'address');
    assert.equal(body.results[0].precision, 'ADDRESS_APPROXIMATE');
  });

  await check('POI search returns real OSM logistics/industrial POIs', async () => {
    const { status, body } = await getJson('/api/map-geocoding?q=OSB&kind=poi&limit=5');
    assert.equal(status, 200);
    assert.ok(body.results.length > 0, 'expected POI matches');
    assert.equal(body.results[0].kind, 'poi');
  });

  await check('Bulgaria settlement search returns Sofia', async () => {
    const { status, body } = await getJson('/api/map-geocoding?q=Sofia&country=BG&limit=5');
    assert.equal(status, 200);
    assert.ok(body.results.some(r => r.countryCode === 'BG'), 'expected BG match');
  });

  await check('ambiguous settlement query flags ambiguous=true', async () => {
    const { status, body } = await getJson('/api/map-geocoding?q=Merkez&kind=settlement&limit=10');
    assert.equal(status, 200);
    assert.equal(body.ambiguous, true, 'expected ambiguous flag for Merkez');
    assert.ok(body.ambiguousCount >= 2);
  });

  await check('empty lat/lng returns 400 INVALID_COORDINATES (never coerced to 0,0)', async () => {
    const r1 = await getJson('/api/map-geocoding?mode=reverse&lat=&lng=29');
    assert.equal(r1.status, 400);
    assert.equal(r1.body.error, 'INVALID_COORDINATES');

    const r2 = await getJson('/api/map-geocoding?mode=reverse&lat=41&lng=');
    assert.equal(r2.status, 400);
    assert.equal(r2.body.error, 'INVALID_COORDINATES');

    const r3 = await getJson('/api/map-geocoding?mode=reverse&lat=NaN&lng=29');
    assert.equal(r3.status, 400);
    assert.equal(r3.body.error, 'INVALID_COORDINATES');

    const r4 = await getJson('/api/map-geocoding?mode=reverse&lat=999&lng=29');
    assert.equal(r4.status, 400);
    assert.equal(r4.body.error, 'INVALID_COORDINATES');
  });

  await check('out-of-coverage reverse geocoding (London) returns 404 OUTSIDE_COVERAGE', async () => {
    const { status, body } = await getJson('/api/map-geocoding?mode=reverse&lat=51.5074&lng=-0.1278');
    assert.equal(status, 404);
    assert.equal(body.error, 'OUTSIDE_COVERAGE');
    assert.equal(body.result, null);
  });

  await check('in-coverage reverse geocoding (Istanbul) returns real nearby feature', async () => {
    const { status, body } = await getJson('/api/map-geocoding?mode=reverse&lat=41.0082&lng=28.9784');
    assert.equal(status, 200);
    assert.equal(body.status, 'ok');
    assert.ok(body.result?.name, 'expected feature name');
    assert.ok(typeof body.result.distanceKm === 'number' && body.result.distanceKm < 5);
  });

  await check('in-coverage reverse geocoding (Sofia, BG) returns real nearby feature', async () => {
    const { status, body } = await getJson('/api/map-geocoding?mode=reverse&lat=42.6977&lng=23.3219');
    assert.equal(status, 200);
    assert.equal(body.status, 'ok');
    assert.equal(body.result?.countryCode, 'BG');
    assert.ok(typeof body.result.distanceKm === 'number' && body.result.distanceKm < 5);
  });

  console.log(`\nALL ${checks.length} GEOCODING CONTRACT CHECKS PASSED.`);
}

main().catch(err => {
  console.error('FAILED:', err);
  process.exit(1);
});

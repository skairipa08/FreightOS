import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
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
  const fn = new Function('require', 'module', 'exports', 'process', outputText);
  fn(id => {
    if (id in mocks) return mocks[id];
    if (id === 'node:fs') return requireFs();
    if (id === 'node:path') return requirePath();
    throw new Error(`Unexpected import: ${id}`);
  }, mod, mod.exports, process);
  return mod.exports;
}

import * as nodeFs from 'node:fs';
import * as nodePath from 'node:path';
const requireFs = () => nodeFs;
const requirePath = () => nodePath;

const security = loadTsModule(resolve('apps/web/src/app/api/_lib/map-security.ts'));

function fakeReq(headers = {}, bodyText = undefined, url = 'http://localhost:3000/api/map-routing/demo') {
  const normalized = new Headers(headers);
  let body = null;
  if (typeof bodyText === 'string') {
    const encoded = new TextEncoder().encode(bodyText);
    body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoded);
        controller.close();
      },
    });
  }
  return { headers: normalized, body, url };
}

test('getClientKey ignores spoofed forwarding headers when MAP_TRUST_PROXY is disabled', () => {
  const prev = process.env.MAP_TRUST_PROXY;
  delete process.env.MAP_TRUST_PROXY;
  try {
    security.resetRateLimitBucketsForTest();
    const k1 = security.getClientKey(
      fakeReq({ 'x-forwarded-for': '203.0.113.1', 'x-real-ip': '203.0.113.9' }),
      'demo-route',
    );
    const k2 = security.getClientKey(
      fakeReq({ 'x-forwarded-for': '198.51.100.77', 'x-real-ip': '198.51.100.88' }),
      'demo-route',
    );
    assert.equal(k1, 'demo-route:direct');
    assert.equal(k2, 'demo-route:direct');

    // Spoofed IP rotation MUST NOT bypass process-local rate limits when trustProxy=false
    assert.equal(security.checkRateLimit(k1, 2, 60_000).allowed, true);
    assert.equal(security.checkRateLimit(k2, 2, 60_000).allowed, true);
    const blocked = security.checkRateLimit(k2, 2, 60_000);
    assert.equal(blocked.allowed, false);
    assert.equal(blocked.scope, 'PROCESS_LOCAL');
    assert.ok(blocked.retryAfterSec >= 1);
  } finally {
    if (prev === undefined) delete process.env.MAP_TRUST_PROXY;
    else process.env.MAP_TRUST_PROXY = prev;
  }
});

test('getClientKey peels trustedProxyHops from the RIGHT so prepended spoofed IPs cannot bypass limits', () => {
  security.resetRateLimitBucketsForTest();
  // Attacker prepends 1.2.3.4 / 5.6.7.8; trusted ingress appends real client IP 198.51.100.42
  const reqA = fakeReq({ 'x-forwarded-for': '1.2.3.4, 198.51.100.42' });
  const reqB = fakeReq({ 'x-forwarded-for': '5.6.7.8, 9.9.9.9, 198.51.100.42' });
  const keyA = security.getClientKey(reqA, 'tiles', { trustProxy: true, trustedProxyHops: 1 });
  const keyB = security.getClientKey(reqB, 'tiles', { trustProxy: true, trustedProxyHops: 1 });
  assert.equal(keyA, 'tiles:198.51.100.42');
  assert.equal(keyB, 'tiles:198.51.100.42');

  // With 2 trusted hops (e.g. CDN -> Nginx -> app), peels the second entry from the right
  const keyTwoHops = security.getClientKey(
    fakeReq({ 'x-forwarded-for': '1.2.3.4, 198.51.100.42, 10.0.0.1' }),
    'tiles',
    { trustProxy: true, trustedProxyHops: 2 },
  );
  assert.equal(keyTwoHops, 'tiles:198.51.100.42');
});

test('isAllowedOrigin validates full origin (scheme, hostname, port) and rejects spoofed forwarded headers', () => {
  const spoofedReq = fakeReq(
    {
      origin: 'https://evil.example.com',
      host: 'localhost:3000',
      'x-forwarded-host': 'evil.example.com',
      'x-forwarded-proto': 'https',
    },
    undefined,
    'http://localhost:3000/api/map-routing/demo',
  );
  assert.equal(security.isAllowedOrigin(spoofedReq, { trustProxy: false }), false);
  assert.equal(security.isAllowedOrigin(spoofedReq, { trustProxy: true }), true);

  // Scheme mismatch (HTTP origin against HTTPS request) MUST be rejected
  assert.equal(
    security.isAllowedOrigin(
      fakeReq(
        { origin: 'http://app.example.com', host: 'app.example.com' },
        undefined,
        'https://app.example.com/api/map-routing/demo',
      ),
      { trustProxy: false },
    ),
    false,
  );

  // Port mismatch MUST be rejected
  assert.equal(
    security.isAllowedOrigin(
      fakeReq(
        { origin: 'http://localhost:3001', host: 'localhost:3000' },
        undefined,
        'http://localhost:3000/api/map-routing/demo',
      ),
      { trustProxy: false },
    ),
    false,
  );

  // Normalized default port (:443 for https) matches
  assert.equal(
    security.isAllowedOrigin(
      fakeReq(
        { origin: 'https://app.example.com:443', host: 'app.example.com' },
        undefined,
        'https://app.example.com/api/map-routing/demo',
      ),
      { trustProxy: false },
    ),
    true,
  );

  // Comma-injected X-Forwarded-Host / X-Forwarded-Proto MUST fail closed
  assert.equal(
    security.isAllowedOrigin(
      fakeReq(
        {
          origin: 'https://app.example.com',
          host: 'internal:3000',
          'x-forwarded-host': 'app.example.com, evil.example.com',
          'x-forwarded-proto': 'https',
        },
        undefined,
        'http://internal:3000/api/map-routing/demo',
      ),
      { trustProxy: true },
    ),
    false,
  );

  const sameOriginReq = fakeReq(
    { origin: 'http://localhost:3000', host: 'localhost:3000' },
    undefined,
    'http://localhost:3000/api/map-routing/demo',
  );
  assert.equal(security.isAllowedOrigin(sameOriginReq, { trustProxy: false }), true);
});

test('SAFE_PMTILES_NAME_RE and resolveContainedFile block traversal and out-of-root escapes', () => {
  assert.equal(security.SAFE_PMTILES_NAME_RE.test('duzce-sakarya.pmtiles'), true);
  assert.equal(security.SAFE_PMTILES_NAME_RE.test('active.pmtiles'), true);
  assert.equal(security.SAFE_PMTILES_NAME_RE.test('../secret.pmtiles'), false);
  assert.equal(security.SAFE_PMTILES_NAME_RE.test('foo..bar.pmtiles'), false);
  assert.equal(security.SAFE_PMTILES_NAME_RE.test('sub/dir.pmtiles'), false);
  assert.equal(security.SAFE_PMTILES_NAME_RE.test('archive.json'), false);

  const root = mkdtempSync(join(tmpdir(), 'fos-map-sec-'));
  try {
    const insideDir = join(root, 'datasets');
    mkdirSync(insideDir, { recursive: true });
    const validFile = join(insideDir, 'demo.pmtiles');
    writeFileSync(validFile, 'ok');

    assert.ok(security.resolveContainedFile(root, 'datasets/demo.pmtiles'));
    assert.equal(security.resolveContainedFile(root, '../../etc/passwd'), null);
    assert.equal(security.resolveContainedFile(root, 'datasets/../../outside.pmtiles'), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('readJsonWithLimit enforces hard body byte ceiling even without Content-Length', async () => {
  const oversized = JSON.stringify({ data: 'x'.repeat(2048) });
  const res1 = await security.readJsonWithLimit(fakeReq({}, oversized), 512);
  assert.equal(res1.ok, false);
  assert.equal(res1.status, 413);

  const res2 = await security.readJsonWithLimit(fakeReq({ 'content-length': '9999' }, '{}'), 512);
  assert.equal(res2.ok, false);
  assert.equal(res2.status, 413);

  const okRes = await security.readJsonWithLimit(fakeReq({}, '{"originKey":"duzce"}'), 512);
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.data, { originKey: 'duzce' });
});

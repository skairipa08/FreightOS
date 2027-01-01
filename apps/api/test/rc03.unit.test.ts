import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import { readConfig } from '../src/config';
import { ClamAvDaemonScanner } from '../src/storage-provider';

async function startMockClamd(handler: (payload: Buffer) => string) {
  const server = createServer(socket => {
    const received: Buffer[] = [];
    socket.on('data', chunk => {
      received.push(chunk);
      const buf = Buffer.concat(received);
      const cmdEnd = buf.indexOf(0);
      if (cmdEnd === -1) return;
      let offset = cmdEnd + 1;
      const bodyParts: Buffer[] = [];
      while (offset + 4 <= buf.length) {
        const len = buf.readUInt32BE(offset);
        offset += 4;
        if (len === 0) {
          socket.end(handler(Buffer.concat(bodyParts)) + '\0');
          return;
        }
        if (offset + len > buf.length) return;
        bodyParts.push(buf.subarray(offset, offset + len));
        offset += len;
      }
    });
  });

  await new Promise<void>(resolveStart => server.listen(0, '127.0.0.1', resolveStart));
  const { port } = server.address() as AddressInfo;
  return {
    port,
    close: () => new Promise<void>(resolveClose => server.close(() => resolveClose())),
  };
}

test('ClamAvDaemonScanner handles CLEAN, INFECTED, unexpected reply, and unreachable daemon fail-closed', async () => {
  const mock = await startMockClamd(payload =>
    payload.toString('utf8').includes('EICAR') ? 'stream: Eicar-Test-Signature FOUND' : 'stream: OK',
  );
  try {
    const scanner = new ClamAvDaemonScanner();
    const clean = await scanner.scanOverTcp(Buffer.from('%PDF-1.4 clean'), '127.0.0.1', mock.port, 5000);
    assert.equal(clean.scanStatus, 'CLEAN');
    assert.equal(clean.quarantined, false);

    const infected = await scanner.scanOverTcp(Buffer.from('EICAR test payload'), '127.0.0.1', mock.port, 5000);
    assert.equal(infected.scanStatus, 'INFECTED');
    assert.equal(infected.quarantined, true);

    // Concurrent load check (20 simultaneous scans over TCP)
    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        scanner.scanOverTcp(Buffer.from(`%PDF-1.4 doc-${i}`), '127.0.0.1', mock.port, 5000),
      ),
    );
    assert.equal(results.every(r => r.scanStatus === 'CLEAN' && !r.quarantined), true);
  } finally {
    await mock.close();
  }

  const unexpected = await startMockClamd(() => 'GARBAGE_RESPONSE');
  try {
    const scanner = new ClamAvDaemonScanner();
    const bad = await scanner.scanOverTcp(Buffer.from('abc'), '127.0.0.1', unexpected.port, 5000);
    assert.equal(bad.scanStatus, 'SCAN_UNAVAILABLE');
    assert.equal(bad.quarantined, true);
  } finally {
    await unexpected.close();
  }

  // Unreachable port must fail closed
  const scanner = new ClamAvDaemonScanner();
  const down = await scanner.scanOverTcp(Buffer.from('abc'), '127.0.0.1', mock.port, 2000);
  assert.equal(down.scanStatus, 'SCAN_UNAVAILABLE');
  assert.equal(down.quarantined, true);
});

test('SEC-06 scanner rejects mixed and oversized replies and enforces an absolute deadline', async () => {
  const scanner = new ClamAvDaemonScanner();
  for (const response of ['error: OK', 'stream: infected FOUND\0stream: OK', 'x'.repeat(2048)]) {
    const mock = await startMockClamd(() => response);
    try {
      const result = await scanner.scanOverTcp(Buffer.from('fixture'), '127.0.0.1', mock.port, 1000);
      assert.equal(result.scanStatus, 'SCAN_UNAVAILABLE');
      assert.equal(result.quarantined, true);
    } finally { await mock.close(); }
  }
  const server = createServer(socket => {
    socket.resume();
    socket.on('error', () => socket.destroy());
    const timer = setInterval(() => socket.write('x'), 10);
    socket.on('close', () => clearInterval(timer));
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  try {
    const result = await scanner.scanOverTcp(Buffer.from('fixture'), '127.0.0.1', (server.address() as AddressInfo).port, 150);
    assert.equal(result.detail, 'CLAMD_TIMEOUT_FAILED_CLOSED');
    assert.equal(result.quarantined, true);
  } finally { server.close(); }
});

test('readConfig validates CLAMAV_DAEMON settings and production operational gate', () => {
  const cfg = readConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user:pass@database:5432/freightos',
    WEB_ORIGINS: 'https://staging.example.com',
    MALWARE_SCANNER_MODE: 'CLAMAV_DAEMON',
    CLAMD_HOST: 'clamav',
    CLAMD_PORT: '3310',
    CLAMD_TIMEOUT_MS: '12000',
    PILOT_OPERATIONAL_DOCUMENTS_ENABLED: 'false',
  });
  assert.equal(cfg.documents.malwareScannerMode, 'CLAMAV_DAEMON');
  assert.equal(cfg.documents.clamdHost, 'clamav');
  assert.equal(cfg.documents.clamdPort, 3310);
  assert.equal(cfg.documents.clamdTimeoutMs, 12000);
  assert.equal(cfg.documents.operationalDocumentsEnabled, false);
});

test('Deployment compose and Caddyfile enforce isolation, limits, healthchecks, and fail-closed flags', () => {
  const root = resolve(__dirname, '../../../..');
  const compose = readFileSync(resolve(root, 'infrastructure/deploy/compose.production.yaml'), 'utf8');
  const caddy = readFileSync(resolve(root, 'infrastructure/deploy/Caddyfile'), 'utf8');

  assert.match(compose, /dockerfile: Dockerfile\.postgis/);
  assert.match(readFileSync(resolve(root, 'infrastructure/deploy/Dockerfile.postgis'), 'utf8'),
    /^FROM postgis\/postgis:17-3\.6-alpine@sha256:[a-f0-9]{64}$/m);
  assert.match(compose, /dockerfile: Dockerfile\.caddy/);
  const caddyDockerfile = readFileSync(resolve(root, 'infrastructure/deploy/Dockerfile.caddy'), 'utf8');
  assert.match(caddyDockerfile, /^FROM golang:1\.27\.5-alpine3\.25@sha256:[a-f0-9]{64} AS builder$/m);
  assert.match(caddyDockerfile, /^FROM alpine:3\.25\.1@sha256:[a-f0-9]{64}$/m);
  assert.match(caddyDockerfile, /^ARG CADDY_VERSION=v\d+\.\d+\.\d+$/m);
  assert.match(caddyDockerfile, /^ARG CADDY_COMMIT=[a-f0-9]{40}$/m);
  assert.match(caddyDockerfile, /^ARG CADDY_MOD_H1=h1:\S+$/m);
  assert.match(compose, /dockerfile: Dockerfile\.clamav/);
  assert.match(readFileSync(resolve(root, 'infrastructure/deploy/Dockerfile.clamav'), 'utf8'),
    /^FROM clamav\/clamav:1\.5\.5@sha256:[a-f0-9]{64}$/m);
  assert.match(compose, /MALWARE_SCANNER_MODE:\s*CLAMAV_DAEMON/);
  assert.match(compose, /DOCUMENTS_ALLOW_UNSCANNED_RELEASE:\s*"false"/);
  assert.match(compose, /ROUTING_ALLOW_FIXTURE:\s*"false"/);
  assert.match(compose, /WEATHER_ALLOW_FIXTURE:\s*"false"/);
  assert.match(compose, /OCR_ALLOW_FIXTURE:\s*"false"/);
  assert.match(compose, /SWAGGER_ENABLED:\s*"false"/);
  assert.match(compose, /internal:\s*true/);
  assert.doesNotMatch(compose, /5432:5432/);
  assert.doesNotMatch(compose, /3310:3310/);

  assert.match(caddy, /Strict-Transport-Security/);
  assert.match(caddy, /X-Content-Type-Options\s+"nosniff"/);
  assert.match(caddy, /X-Frame-Options\s+"DENY"/);
  assert.match(caddy, /max_size\s+25MB/);
  assert.ok(
    caddy.indexOf('handle /api/public-status') > -1
      && caddy.indexOf('handle /api/public-status') < caddy.indexOf('handle /api/*'),
    'Caddyfile must route /api/public-status to web before /api/* catch-all',
  );

  // Web build + runtime must forward SEO settings (fail-closed NEXT_PUBLIC_NOINDEX=true default).
  const webDockerfile = readFileSync(resolve(root, 'infrastructure/deploy/Dockerfile.web'), 'utf8');
  assert.match(webDockerfile, /ARG NEXT_PUBLIC_NOINDEX=true/);
  assert.match(webDockerfile, /ARG NEXT_PUBLIC_SITE_URL=/);
  assert.match(compose, /NEXT_PUBLIC_NOINDEX:\s*\$\{NEXT_PUBLIC_NOINDEX:-true\}/);
  assert.match(compose, /NEXT_PUBLIC_SITE_URL:\s*\$\{NEXT_PUBLIC_SITE_URL:-/);

  // Fail-closed NO-GO base protection even if compose.no-go.yaml is omitted.
  assert.match(compose, /profiles:\s*\["disabled-edge"\]/);
  assert.match(compose, /\.\/Caddyfile\.closed:\/etc\/caddy\/Caddyfile:ro/);
  assert.match(compose, /"127\.0\.0\.1:\$\{HTTP_PORT:-80\}:80"/);
  assert.match(compose, /"127\.0\.0\.1:\$\{HTTPS_PORT:-443\}:443"/);
  assert.match(compose, /LIVE_DATA_PRODUCTION_GATE:\s*"false"/);
  assert.match(compose, /PILOT_OPERATIONAL_DOCUMENTS_ENABLED:\s*"false"/);
  assert.match(compose, /\$\{FOS_INGRESS_PREFIX:\?/);
  assert.doesNotMatch(compose, /\$\{FOS_INGRESS_PREFIX:-/);

  const startScript = readFileSync(resolve(root, 'infrastructure/deploy/start-service.sh'), 'utf8');
  assert.match(startScript, /LIVE_DATA_PRODUCTION_GATE:-false.*!= "false"/);

  // Environment-specific isolation: demo, staging, and production must NEVER collide.
  const parseEnvFile = (file: string) => {
    const out: Record<string, string> = {};
    for (const line of readFileSync(resolve(root, 'infrastructure/deploy', file), 'utf8').split(/\r?\n/)) {
      const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
      if (m) out[m[1]] = m[2];
    }
    return out;
  };
  const envs = [
    parseEnvFile('zarvekt-demo.env.example'),
    parseEnvFile('zarvekt-staging.env.example'),
    parseEnvFile('zarvekt-production.env.example'),
  ];
  for (const field of ['FOS_ENV', 'FOS_INGRESS_PREFIX', 'TRUSTED_INGRESS_IP', 'APP_DOMAIN', 'FOS_SECRET_DIR', 'CADDY_STATE_DIR', 'POSTGRES_DB']) {
    const vals = envs.map(e => e[field]);
    assert.ok(vals.every(Boolean), `Missing ${field} in one of the zarvekt env templates`);
    assert.equal(new Set(vals).size, envs.length, `Collision detected for ${field}: ${vals.join(', ')}`);
  }
  for (const e of envs) {
    assert.equal(e.LIVE_DATA_PRODUCTION_GATE, 'false');
    assert.equal(e.PILOT_OPERATIONAL_DOCUMENTS_ENABLED, 'false');
    assert.equal(e.TRUSTED_INGRESS_IP, `${e.FOS_INGRESS_PREFIX}.254`);
  }
});

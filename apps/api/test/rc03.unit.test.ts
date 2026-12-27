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
});

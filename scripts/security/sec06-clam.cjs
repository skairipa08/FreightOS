// Run from the repository root with the pinned Windows SEC-00 installation after freshclam.
const { spawn } = require('node:child_process');
const { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { tmpdir } = require('node:os');
const { createServer } = require('node:net');
const { setTimeout: delay } = require('node:timers/promises');
const assert = require('node:assert/strict');
const { ClamAvDaemonScanner } = require('../../apps/api/dist/src/storage-provider');

async function verify() {
  const server = createServer();
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const { port } = server.address();
  await new Promise(done => server.close(done));
  const dir = mkdtempSync(join(tmpdir(), 'sec06-'));
  const config = join(dir, 'clamd.conf');
  writeFileSync(config, [
    'Foreground yes', 'TCPAddr 127.0.0.1', 'TCPSocket ' + port, 'MaxThreads 2',
    'StreamMaxLength 10M', 'MaxScanSize 64M', 'MaxFileSize 16M', 'MaxRecursion 12',
    'AlertExceedsMax yes', 'DatabaseDirectory ' + resolve('.sec00/audit/clam'), '',
  ].join('\n'));
  const child = spawn(resolve('.sec00/clamav/clamav-1.5.5.win.x64/clamd.exe'),
    ['--config-file=' + config], { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] });
  const stopped = new Promise(done => child.once('exit', done));
  try {
    const scanner = new ClamAvDaemonScanner({ documents: {
      malwareScannerMode: 'CLAMAV_DAEMON', clamdPort: port, clamdHost: '127.0.0.1', clamdTimeoutMs: 5000,
    } });
    const scan = text => scanner.scan(Buffer.from(text), 'text/plain');
    for (let i = 0; i < 90 && child.exitCode === null; i++) {
      await delay(1000);
      const clean = await scan('FreightOS synthetic fixture');
      if (clean.scanStatus === 'SCAN_UNAVAILABLE') continue;
      assert.equal(clean.scanStatus, 'CLEAN');
      assert.equal(clean.quarantined, false);
      // Standard harmless EICAR test file, constructed in memory only.
      const marker = ['X5O!P%@AP[4', '\\PZX54(P^)7CC)7}', '$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join('');
      const result = await scan(marker);
      assert.equal(result.scanStatus, 'INFECTED');
      assert.equal(result.quarantined, true);
      console.log('SEC-06 live local ClamAV clean and EICAR checks passed');
      return;
    }
    throw new Error('Local ClamAV unavailable');
  } finally {
    if (child.exitCode === null) child.kill();
    await stopped;
    unlinkSync(config);
    rmdirSync(dir);
  }
}
verify().catch(error => { console.error(error.message); process.exitCode = 1; });

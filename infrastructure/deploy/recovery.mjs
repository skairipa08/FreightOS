// Run on the isolated operator host. No secrets in Compose, command arguments or logs.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { lstat, open, readFile, unlink, link, writeFile, rename } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { dirname, join } from 'node:path';

const magic = Buffer.from('FOS09GCM');
const [mode, keyFile, file, destination] = process.argv.slice(2);
const requireSafe = condition => { if (!condition) throw new Error('Invalid recovery input'); };
async function privatePath(path, directory) {
  const stat = await lstat(path);
  requireSafe(directory ? stat.isDirectory() : stat.isFile());
  if (process.platform !== 'win32') requireSafe(!(stat.mode & 0o077));
}

async function run() {
  requireSafe(mode === 'backup' || mode === 'open');
  await privatePath(keyFile, false);
  const raw = (await readFile(keyFile, 'utf8')).trim();
  requireSafe(/^[0-9a-f]{64}$/i.test(raw));
  const key = Buffer.from(raw, 'hex');
  const target = mode === 'backup' ? file : destination;
  const dir = dirname(target);
  await privatePath(dir, true);
  const temp = join(dir, '.partial-' + randomBytes(16).toString('hex'));
  const handle = await open(temp, 'wx', 0o600);
  try {
    if (mode === 'backup') {
      requireSafe(process.env.FOS_WRITERS_STOPPED === 'yes' && process.env.COMPOSE_FILE);
      const running = execFileSync('docker', ['compose', 'ps', '--status', 'running', '--services'],
        { encoding: 'utf8' }).trim().split(/\r?\n/);
      requireSafe(running.includes('database') && !running.includes('api') && !running.includes('migrate'));
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
      cipher.setAAD(magic);
      await handle.writeFile(Buffer.concat([magic, iv]));
      const child = spawn('docker', ['compose', 'run', '--rm', '--no-deps', '-T', '-e', 'FOS_WRITERS_STOPPED=yes', 'backup'],
        { stdio: ['ignore', 'pipe', 'inherit'] });
      const exit = once(child, 'close');
      const stream = createWriteStream(temp, { flags: 'a' });
      await Promise.all([pipeline(child.stdout, cipher, stream), exit.then(([code]) => requireSafe(code === 0))]);
      requireSafe(stream.bytesWritten > 0);
      requireSafe((await handle.write(cipher.getAuthTag(), 0, 16, 20 + stream.bytesWritten)).bytesWritten === 16);
    } else {
      const source = await open(file, 'r');
      try {
        const { size } = await source.stat();
        requireSafe(size > 36);
        const header = Buffer.alloc(20), tag = Buffer.alloc(16);
        await source.read(header, 0, 20, 0);
        await source.read(tag, 0, 16, size - 16);
        requireSafe(header.subarray(0, 8).equals(magic));
        const cipher = createDecipheriv('aes-256-gcm', key, header.subarray(8), { authTagLength: 16 });
        cipher.setAAD(magic);
        cipher.setAuthTag(tag);
        await pipeline(createReadStream(file, { fd: source.fd, autoClose: false, start: 20, end: size - 17 }),
          cipher, createWriteStream(temp, { flags: 'a' }));
      } finally { await source.close(); }
    }
    await handle.sync();
    await handle.close();
    await link(temp, target); // Atomic publication without overwriting another generation.
    if (mode === 'backup') {
      const metric = join(dir, 'freightos_backup.prom');
      await writeFile(temp + '.prom', 'freightos_last_backup_timestamp_seconds ' + Math.floor(Date.now()/1000) + '\n',
        { flag: 'wx', mode: 0o600 });
      await rename(temp + '.prom', metric);
    }
    console.log(mode === 'backup' ? 'BACKUP_SEALED' : 'BACKUP_AUTHENTICATED');
  } finally {
    key.fill(0);
    await handle.close();
    await unlink(temp);
  }
}
run().catch(() => {
  console.error('Recovery failed. Check key, private paths, writer freeze and archive integrity.');
  process.exitCode = 1;
});

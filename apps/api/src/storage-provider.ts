import { BadRequestException, Inject, Injectable, Optional } from '@nestjs/common';
import type { MalwareScanStatus } from '@freightos/contracts';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, lstat, unlink, writeFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { dirname, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { CONFIG, type Config } from './config';

const execFileAsync = promisify(execFile);

export interface StorageHealthStatus {
  providerId: string;
  available: boolean;
  status: 'READY' | 'BLOCKED_EXTERNAL_PROVIDER' | 'ERROR';
  detail: string;
}

export interface StorageProvider {
  readonly providerId: string;
  put(storageKey: string, bytes: Uint8Array, mimeType: string): Promise<{ storageKey: string; sizeBytes: number }>;
  get(storageKey: string): Promise<Buffer>;
  delete(storageKey: string): Promise<void>;
  exists(storageKey: string): Promise<boolean>;
  healthStatus(): Promise<StorageHealthStatus>;
}

export interface MalwareScanResult {
  scanStatus: MalwareScanStatus;
  quarantined: boolean;
  detail: string;
  scannedAt: Date;
}

export interface MalwareScanAdapter {
  readonly scannerId: string;
  scan(bytes: Uint8Array, mimeType: string): Promise<MalwareScanResult>;
}

const MIME_TO_EXT: Record<string, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'text/plain': 'txt',
};

export function extensionForMimeType(mimeType: string): string {
  return MIME_TO_EXT[mimeType] ?? 'bin';
}

export function safeAttachmentName(raw: string, mimeType: string) {
  const base = raw.replace(/\.[^.]*$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
  const stem = !base || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base) ? 'document' : base;
  return stem + '.' + extensionForMimeType(mimeType);
}

export function buildRandomStorageKey(organizationId: string, mimeType: string, now = new Date()): string {
  const ym = now.toISOString().slice(0, 7);
  const ext = extensionForMimeType(mimeType);
  return `org/${organizationId}/${ym}/${randomUUID()}.${ext}`;
}

export function assertPrivateStorageRoot(rootDir: string): string {
  const resolved = resolve(rootDir);
  const normalizedLower = resolved.replaceAll('\\', '/').toLowerCase();
  if (normalizedLower.includes('/apps/web/public') || normalizedLower.split('/').includes('public')) {
    throw new Error('DOCUMENT_STORAGE_ROOT_MUST_BE_PRIVATE_OUTSIDE_WEB_PUBLIC');
  }
  return resolved;
}

export function resolveContainedStoragePath(rootDir: string, storageKey: string): string {
  if (!storageKey || storageKey.includes('\0') || storageKey.includes('\\')) {
    throw new BadRequestException({ fields: ['storageKey'] });
  }
  const segments = storageKey.split('/');
  if (
    storageKey.startsWith('/')
    || segments.some(seg => !/^[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(seg) || seg.endsWith('.') || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(seg))
  ) {
    throw new BadRequestException({ fields: ['storageKey'] });
  }
  const normalizedRoot = assertPrivateStorageRoot(rootDir);
  const target = resolve(normalizedRoot, storageKey);
  const rel = relative(normalizedRoot, target);
  if (!rel || rel.startsWith('..') || rel.includes(`..${sep}`) || target === normalizedRoot) {
    throw new BadRequestException({ fields: ['storageKey'] });
  }
  return target;
}

@Injectable()
export class LocalPrivateStorageProvider implements StorageProvider {
  readonly providerId = 'LOCAL_PRIVATE';
  private readonly rootDir: string;

  constructor(@Optional() @Inject(CONFIG) config?: Config) {
    const rawRoot = config?.documents.storageRoot ?? resolve(process.cwd(), '.data', 'private-documents');
    this.rootDir = assertPrivateStorageRoot(rawRoot);
  }

  static forRoot(rootDir: string): LocalPrivateStorageProvider {
    return new LocalPrivateStorageProvider({
      documents: { storageRoot: rootDir },
    } as Config);
  }

  private async checkedPath(key: string) {
    const target = resolveContainedStoragePath(this.rootDir, key);
    let current = this.rootDir;
    for (const part of ['', ...key.split('/')]) {
      current = resolve(current, part);
      try {
        const info = await lstat(current);
        if (info.isSymbolicLink() || (current === target && (!info.isFile() || info.nlink !== 1))) {
          throw new BadRequestException({ fields: ['storageKey'] });
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') break;
        throw error;
      }
    }
    return target;
  }

  async put(storageKey: string, bytes: Uint8Array, _mimeType: string): Promise<{ storageKey: string; sizeBytes: number }> {
    void _mimeType;
    const targetPath = await this.checkedPath(storageKey);
    await mkdir(dirname(targetPath), { recursive: true, mode: 0o700 });
    const tempPath = `${targetPath}.${randomUUID()}.tmp`;
    try {
      await writeFile(tempPath, bytes, { flag: 'wx', mode: 0o600 });
      await rename(tempPath, targetPath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
    return { storageKey, sizeBytes: bytes.byteLength };
  }

  async get(storageKey: string): Promise<Buffer> {
    const targetPath = await this.checkedPath(storageKey);
    const file = await open(targetPath, 'r');
    try {
      const info = await file.stat();
      const limit = storageKey.endsWith('.zip') ? 64 * 1024 * 1024 : 10 * 1024 * 1024;
      if (!info.isFile() || info.size > limit) throw new Error('PRIVATE_FILE_LIMIT');
      return await file.readFile();
    } finally { await file.close(); }
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = await this.checkedPath(storageKey);
    try {
      await unlink(targetPath);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      if (code !== 'ENOENT') throw error;
    }
  }

  async exists(storageKey: string): Promise<boolean> {
    const targetPath = await this.checkedPath(storageKey);
    try {
      const s = await lstat(targetPath);
      return s.isFile();
    } catch {
      return false;
    }
  }

  async healthStatus(): Promise<StorageHealthStatus> {
    try {
      await mkdir(this.rootDir, { recursive: true, mode: 0o700 });
      return {
        providerId: this.providerId,
        available: true,
        status: 'READY',
        detail: 'Local private filesystem storage ready (outside web public root).',
      };
    } catch {
      return {
        providerId: this.providerId,
        available: false,
        status: 'ERROR',
        detail: 'Local private storage root is not writable.',
      };
    }
  }
}

@Injectable()
export class S3CompatibleStorageProvider implements StorageProvider {
  readonly providerId = 'S3_COMPATIBLE';
  private readonly configured: boolean;

  constructor(@Optional() @Inject(CONFIG) config?: Config) {
    const s3 = config?.documents.s3;
    this.configured = Boolean(s3?.endpoint && s3.bucket && s3.region && s3.accessKeyId && s3.secretAccessKey);
  }

  private assertConfigured(): never | void {
    if (!this.configured) {
      throw new Error('BLOCKED_EXTERNAL_PROVIDER:S3_CREDENTIALS_OR_BUCKET_NOT_CONFIGURED');
    }
  }

  async put(storageKey: string, _bytes: Uint8Array, _mimeType: string): Promise<{ storageKey: string; sizeBytes: number }> {
    void _bytes;
    void _mimeType;
    this.assertConfigured();
    throw new Error(`BLOCKED_EXTERNAL_PROVIDER:S3_CLIENT_NOT_ENABLED:${storageKey}`);
  }

  async get(storageKey: string): Promise<Buffer> {
    this.assertConfigured();
    throw new Error(`BLOCKED_EXTERNAL_PROVIDER:S3_CLIENT_NOT_ENABLED:${storageKey}`);
  }

  async delete(storageKey: string): Promise<void> {
    this.assertConfigured();
    throw new Error(`BLOCKED_EXTERNAL_PROVIDER:S3_CLIENT_NOT_ENABLED:${storageKey}`);
  }

  async exists(_storageKey: string): Promise<boolean> {
    void _storageKey;
    return false;
  }

  async healthStatus(): Promise<StorageHealthStatus> {
    return {
      providerId: this.providerId,
      available: false,
      status: 'BLOCKED_EXTERNAL_PROVIDER',
      detail: this.configured
        ? 'S3 client transport not enabled in this offline build.'
        : 'S3 credentials/bucket not configured (BLOCKED_EXTERNAL_PROVIDER).',
    };
  }
}

@Injectable()
export class UnconfiguredMalwareScanner implements MalwareScanAdapter {
  readonly scannerId = 'UNCONFIGURED_SCANNER';

  async scan(_bytes: Uint8Array, _mimeType: string): Promise<MalwareScanResult> {
    void _bytes;
    void _mimeType;
    // Never mark a file CLEAN without a real malware scanner.
    return {
      scanStatus: 'SCAN_UNAVAILABLE',
      quarantined: true,
      detail: 'NO_LIVE_MALWARE_SCANNER_CONFIGURED: File remains quarantined until a clean rescan.',
      scannedAt: new Date(),
    };
  }
}

@Injectable()
export class ClamAvLocalScanner implements MalwareScanAdapter {
  readonly scannerId = 'CLAMAV_LOCAL';

  constructor(@Optional() @Inject(CONFIG) private readonly config?: Config) {}

  async scan(bytes: Uint8Array, mimeType: string): Promise<MalwareScanResult> {
    if (this.config?.documents.malwareScannerMode !== 'CLAMAV_LOCAL') {
      return new UnconfiguredMalwareScanner().scan(bytes, mimeType);
    }
    const config = this.config;
    return boundedScan(bytes, () => this.scanFile(bytes, config));
  }

  private async scanFile(bytes: Uint8Array, config: Config): Promise<MalwareScanResult> {
    const bin = config.documents.clamscanPath ?? 'clamdscan';
    try {
      const root = assertPrivateStorageRoot(config.documents.storageRoot);
      await mkdir(root, { recursive: true, mode: 0o700 });
      if ((await lstat(root)).isSymbolicLink()) throw new Error('INVALID_SCAN_ROOT');
      const tempDir = resolve(root, '.scan-tmp');
      await mkdir(tempDir, { recursive: true, mode: 0o700 });
      if ((await lstat(tempDir)).isSymbolicLink()) throw new Error('INVALID_SCAN_DIRECTORY');
      const tmpFile = resolve(tempDir, `${randomUUID()}.bin`);
      await writeFile(tmpFile, bytes, { flag: 'wx', mode: 0o600 });
      try {
        const { stdout, stderr } = await execFileAsync(bin, ['--no-summary', tmpFile],
          { timeout: 30_000, maxBuffer: 4096, killSignal: 'SIGKILL' });
        if (stdout.trim() !== tmpFile + ': OK' || stderr.trim()) throw new Error('INVALID_SCAN_RESULT');
        return {
          scanStatus: 'CLEAN',
          quarantined: false,
          detail: 'CLAMAV_CLEAN',
          scannedAt: new Date(),
        };
      } catch (err) {
        const code = (err as { code?: number | string } | undefined)?.code;
        if (code === 1) {
          return {
            scanStatus: 'INFECTED',
            quarantined: true,
            detail: 'CLAMAV_INFECTED',
            scannedAt: new Date(),
          };
        }
        return {
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: true,
          detail: `CLAMAV_SCAN_FAILED_CLOSED (${String(code ?? 'ERR')})`,
          scannedAt: new Date(),
        };
      } finally {
        await unlink(tmpFile).catch(() => undefined);
      }
    } catch {
      return {
        scanStatus: 'SCAN_UNAVAILABLE',
        quarantined: true,
        detail: 'CLAMAV_TEMP_IO_FAILED_CLOSED',
        scannedAt: new Date(),
      };
    }
  }
}

let scansInFlight = 0;
async function boundedScan(bytes: Uint8Array, scan: () => Promise<MalwareScanResult>) {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024 || scansInFlight >= 4) {
    return new UnconfiguredMalwareScanner().scan(bytes, '');
  }
  scansInFlight++;
  try { return await scan(); } finally { scansInFlight--; }
}

const CLAMD_CHUNK_SIZE = 64 * 1024;

/**
 * Persistent ClamAV daemon (`clamd`) TCP scanner using the official `zINSTREAM\0` protocol.
 * Zero extra dependencies (uses built-in `node:net`). Strictly fail-closed: any socket error,
 * timeout, or unrecognized response quarantines the file as `SCAN_UNAVAILABLE`.
 */
@Injectable()
export class ClamAvDaemonScanner implements MalwareScanAdapter {
  readonly scannerId = 'CLAMAV_DAEMON';

  constructor(@Optional() @Inject(CONFIG) private readonly config?: Config) {}

  async scan(bytes: Uint8Array, mimeType: string): Promise<MalwareScanResult> {
    if (this.config && this.config.documents.malwareScannerMode !== 'CLAMAV_DAEMON') {
      return new UnconfiguredMalwareScanner().scan(bytes, mimeType);
    }
    const host = this.config?.documents.clamdHost ?? '127.0.0.1';
    const port = this.config?.documents.clamdPort ?? 3310;
    const timeoutMs = this.config?.documents.clamdTimeoutMs ?? 15_000;

    return boundedScan(bytes, () => this.scanOverTcp(bytes, host, port, timeoutMs));
  }

  async scanOverTcp(
    bytes: Uint8Array,
    host: string,
    port: number,
    timeoutMs: number,
  ): Promise<MalwareScanResult> {
    return new Promise<MalwareScanResult>(resolveResult => {
      let settled = false;
      const chunks: Buffer[] = [];
      const finish = (result: MalwareScanResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        socket.destroy();
        resolveResult(result);
      };

      const socket = createConnection({ host, port });
      const deadline = setTimeout(() => socket.emit('timeout'), timeoutMs);
      let received = 0;
      socket.once('close', () => finish({ scanStatus: 'SCAN_UNAVAILABLE', quarantined: true,
        detail: 'CLAMD_CLOSED', scannedAt: new Date() }));

      socket.on('connect', () => {
        socket.write('zINSTREAM\0');
        for (let offset = 0; offset < bytes.length; offset += CLAMD_CHUNK_SIZE) {
          const slice = bytes.subarray(offset, Math.min(offset + CLAMD_CHUNK_SIZE, bytes.length));
          const lenBuf = Buffer.allocUnsafe(4);
          lenBuf.writeUInt32BE(slice.length, 0);
          socket.write(lenBuf);
          socket.write(slice);
        }
        socket.write(Buffer.alloc(4, 0));
      });

      socket.on('data', chunk => {
        received += chunk.length;
        if (received > 1024) return socket.destroy();
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });

      socket.on('end', () => {
        const reply = Buffer.concat(chunks).toString('utf8');
        if (reply === 'stream: OK\0') {
          finish({
            scanStatus: 'CLEAN',
            quarantined: false,
            detail: 'CLAMD_CLEAN',
            scannedAt: new Date(),
          });
          return;
        }
        if (/^stream: [^\r\n\0]+ FOUND\0$/.test(reply)) {
          finish({
            scanStatus: 'INFECTED',
            quarantined: true,
            detail: 'CLAMD_INFECTED',
            scannedAt: new Date(),
          });
          return;
        }
        finish({
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: true,
          detail: 'CLAMD_UNEXPECTED_REPLY_FAILED_CLOSED',
          scannedAt: new Date(),
        });
      });

      socket.on('timeout', () => {
        finish({
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: true,
          detail: 'CLAMD_TIMEOUT_FAILED_CLOSED',
          scannedAt: new Date(),
        });
      });

      socket.on('error', err => {
        const code = (err as { code?: string }).code ?? 'ERR';
        finish({
          scanStatus: 'SCAN_UNAVAILABLE',
          quarantined: true,
          detail: `CLAMD_ERROR_FAILED_CLOSED (${code})`,
          scannedAt: new Date(),
        });
      });
    });
  }
}

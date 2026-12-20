import { catalogEntry, catalogSourceInput, type CatalogEntry } from '@freightos/contracts';
import { Prisma, type PrismaClient } from '@prisma/client';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const dataJson = (value: object) => value as Prisma.InputJsonObject;
const maxLine = 64 * 1024;
const batchSize = 200;

export async function catalogFile(path: string) {
  const file = resolve(path);
  const info = await stat(file);
  if (!info.isFile() || !file.toLowerCase().endsWith('.ndjson')) throw new Error('İçe aktarma için yerel bir NDJSON dosyası seçin.');
  const digest = createHash('sha256');
  for await (const bytes of createReadStream(file)) digest.update(bytes as Buffer);
  const fileHash = digest.digest('hex');
  async function* rows() {
    const integrity = createHash('sha256');
    const decoder = new StringDecoder('utf8');
    let rest = '';
    for await (const bytes of createReadStream(file)) {
      integrity.update(bytes as Buffer);
      const lines = (rest + decoder.write(bytes as Buffer)).split('\n');
      rest = lines.pop()!;
      for (const line of lines) {
        if (line.length > maxLine) throw new Error('NDJSON satırı 64 KiB sınırını aşıyor.');
        yield line;
      }
      if (rest.length > maxLine) throw new Error('NDJSON satırı 64 KiB sınırını aşıyor.');
    }
    rest += decoder.end();
    if (rest) yield rest;
    if (integrity.digest('hex') !== fileHash) throw new Error('Dosya içe aktarma sırasında değişti.');
  }
  return { fileHash, rows: rows() };
}

function readRow(line: string) {
  try { return catalogEntry.safeParse(JSON.parse(line)); }
  catch { return null; }
}

function pendingReason(data: CatalogEntry, permission: string) {
  if (permission === 'UNCONFIRMED') return 'LICENSE_UNCONFIRMED';
  if (data.evidence === 'U' && data.kind !== 'CANDIDATE') return 'EVIDENCE_UNVERIFIED';
  if (data.kind === 'VARIANT' && data.evidence !== 'A' && data.evidence !== 'B') return 'TECHNICAL_EVIDENCE_MISSING';
  return null;
}

export async function importCatalog(db: PrismaClient | null, manifest: unknown, fileHash: string, rows: AsyncIterable<string>) {
  const source = catalogSourceInput.parse(manifest);
  const sourceRevision = hash(JSON.stringify(source));
  const stats = { processed: 0, accepted: 0, quarantined: 0, duplicates: 0 };
  const met = new Set<string>();
  async function process(tx?: Prisma.TransactionClient, batchId?: string) {
    const records: Prisma.CatalogRecordCreateManyInput[] = [];
    const reviews: Prisma.CatalogReviewEventCreateManyInput[] = [];
    async function flush() {
      if (!tx || !batchId) return;
      if (reviews.length) await tx.catalogReviewEvent.createMany({ data: reviews.splice(0) });
      if (records.length) {
        const total = records.length;
        const stored = await tx.catalogRecord.createMany({ data: records.splice(0), skipDuplicates: true });
        stats.accepted += stored.count;
        stats.duplicates += total - stored.count;
      }
    }
    let rowNumber = 0;
    for await (const line of rows) {
      rowNumber++;
      if (!line.trim()) continue;
      stats.processed++;
      const parsed = readRow(line);
      const data = parsed?.success ? parsed.data : undefined;
      const reason = data ? pendingReason(data, source.permission) : 'INVALID_ROW';
      if (reason || !data) {
        stats.quarantined++;
        if (batchId) reviews.push({ batchId, rowNumber, rowHash: hash(line), reason: reason ?? 'INVALID_ROW',
          evidence: data?.evidence, ...(data?.kind === 'OBSERVATION' && { payload: dataJson(data) }) });
      } else {
        const revision = hash(sourceRevision + JSON.stringify(data));
        if (tx && batchId) {
          records.push({ batchId, key: data.key, revision, kind: data.kind, evidence: data.evidence, name: data.name,
            manufacturer: 'manufacturer' in data ? data.manufacturer : null, family: 'family' in data ? data.family : null,
            category: data.kind === 'VARIANT' ? data.category : null, variantKey: 'variantKey' in data ? data.variantKey : null,
            payload: dataJson(data) });
        } else if (met.has(revision)) stats.duplicates++;
        else { met.add(revision); stats.accepted++; }
      }
      if (records.length + reviews.length >= batchSize) await flush();
    }
    await flush();
  }
  if (!db) { await process(); return { ...stats, dryRun: true, repeated: false }; }
  return db.$transaction(async tx => {
    const registered = await tx.catalogSource.upsert({
      where: { sourceKey_revision: { sourceKey: source.key, revision: sourceRevision } }, update: {},
      create: { sourceKey: source.key, revision: sourceRevision, version: source.version, permission: source.permission, metadata: dataJson(source) },
    });
    const key = { sourceId: registered.id, fileHash };
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${registered.id + fileHash}, 0))`;
    const old = await tx.catalogImportBatch.findUnique({ where: { sourceId_fileHash: key } });
    if (old) return { processed: old.processed, accepted: old.accepted, quarantined: old.quarantined,
      duplicates: old.duplicates, dryRun: false, repeated: true };
    const batch = await tx.catalogImportBatch.create({ data: key });
    await process(tx, batch.id);
    await tx.catalogImportBatch.update({ where: { id: batch.id }, data: stats });
    return { ...stats, dryRun: false, repeated: false };
  }, { timeout: 300_000 });
}

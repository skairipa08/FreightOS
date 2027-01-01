import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PrismaClient } from '@prisma/client';
import { catalogEntry, catalogSourceInput } from '@freightos/contracts';
import { z } from 'zod';
import { importCatalog } from './catalog-import';

const directory = resolve(__dirname, '../../../../kaynaklar/FreightOS_MultiVehicle_Database_v1_0');
const read = async (name: string): Promise<unknown> => JSON.parse(await readFile(resolve(directory, name), 'utf8'));

export async function seedCatalog(db: PrismaClient | null) {
  const sources = catalogSourceInput.array().parse(await read('sources.json'));
  const { records } = z.object({ version: z.literal('1.0'),
    records: z.array(z.looseObject({ source: z.string() })) }).parse(await read('database.json'));
  const keys = new Set<string>();
  const batches = new Map(sources.map(source => [source.key, [] as string[]]));
  if (sources.length !== batches.size) throw new Error('Duplicate source');
  for (const { source, ...raw } of records) {
    const row = catalogEntry.parse(raw);
    if (!batches.has(source) || keys.has(row.key)) throw new Error('Invalid reference ' + row.key);
    keys.add(row.key);
    batches.get(source)!.push(JSON.stringify(raw));
  }
  const variants = new Set(records.filter(r => r.kind === 'VARIANT').map(r => r.key));
  for (const row of records) if (row.variantKey && !variants.has(row.variantKey)) throw new Error('Missing variant');
  const manufacturersByLower = new Map<string, string>();
  for (const row of records) {
    if (typeof row.manufacturer === 'string') {
      const normalized = row.manufacturer.trim().toLowerCase();
      const prev = manufacturersByLower.get(normalized);
      if (prev && prev !== row.manufacturer) {
        throw new Error(`Manufacturer casing mismatch: "${prev}" vs "${row.manufacturer}"`);
      }
      manufacturersByLower.set(normalized, row.manufacturer);
    }
  }
  const results = [];
  for (const manifest of sources) {
    const rows = batches.get(manifest.key)!;
    if (!rows.length) throw new Error('Empty source');
    const fileHash = createHash('sha256').update(rows.join('\n')).digest('hex');
    async function* stream() { yield* rows; }
    results.push({ source: manifest.key, fileHash, ...await importCatalog(db, manifest, fileHash, stream()) });
  }
  return results;
}

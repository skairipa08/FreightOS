import { PrismaClient } from '@prisma/client';
import { readFile } from 'node:fs/promises';
import { catalogFile, importCatalog } from './src/catalog-import';
import { catalogReport } from './src/catalog';
import { seedCatalog } from './src/catalog-starter';

async function run() {
  const [command, manifestFile, dataFile] = process.argv.slice(2);
  const client = ['validate','check-seed'].includes(command) ? null : new PrismaClient();
  try {
    if (['seed','check-seed'].includes(command)) {
      process.stdout.write(JSON.stringify(await seedCatalog(client), null, 2) + '\n');
      return;
    }
    if (command === 'report' && client) {
      process.stdout.write(JSON.stringify(await catalogReport(client), null, 2) + '\n');
      return;
    }
    if (!['validate', 'import'].includes(command) || !manifestFile || !dataFile) {
      throw new Error('Kullanım: catalog:validate veya catalog:import <manifest.json> <veri.ndjson>. Özet: catalog:report.');
    }
    const manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
    const data = await catalogFile(dataFile);
    const result = await importCatalog(client, manifest, data.fileHash, data.rows);
    process.stdout.write(JSON.stringify({ fileHash: data.fileHash, ...result }, null, 2) + '\n');
  } finally {
    await client?.$disconnect();
  }
}

void run().catch(error => {
  process.stderr.write(error instanceof Error && /^(Kullanım|Dosya|NDJSON|İçe aktarma)/.test(error.message)
    ? error.message + '\n' : 'Katalog işlemi başarısız. Kaynak bildirimi, veri şeması ve veritabanı bağlantısını kontrol edin.\n');
  process.exitCode = 1;
});

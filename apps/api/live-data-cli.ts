import 'reflect-metadata';
import { readConfig } from './src/config';
import { Database } from './src/database';
import { LiveDataService } from './src/live-data/service';

async function main() {
  const config = readConfig(process.env);
  const db = new Database(config);
  await db.$connect();
  try {
    const service = new LiveDataService(db, config);
    const runs = await service.syncAll();
    const snapshot = await service.getSnapshot();
    console.log(JSON.stringify({ runs, snapshot }, null, 2));
  } finally {
    await db.$disconnect();
  }
}

main().catch((err) => {
  console.error('LD-01 CLI failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});

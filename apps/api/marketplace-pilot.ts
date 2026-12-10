import { idSchema } from '@freightos/contracts';
import { PrismaClient } from '@prisma/client';

async function run() {
  const id = idSchema.parse(process.argv[2]);
  const action = process.argv[3];
  if (action !== 'enable' && action !== 'disable') throw new Error('Kullanım: pnpm marketplace:pilot <organizasyon UUID> enable|disable');
  const db = new PrismaClient();
  try {
    const row = await db.organization.update({
      where: { id }, data: { marketplacePilot: action === 'enable' }, select: { id: true, marketplacePilot: true },
    });
    process.stdout.write(JSON.stringify(row) + '\n');
  } finally { await db.$disconnect(); }
}

void run().catch(() => { process.stderr.write('Pazaryeri pilot işlemi başarısız. Organizasyonu ve veritabanı bağlantısını kontrol edin.\n'); process.exitCode = 1; });

import { PrismaClient } from '@prisma/client';
import { hashPassword } from './src/auth';

async function seed() {
  const url = new URL(process.env.DATABASE_URL ?? '');
  const password = process.env.DEV_SEED_PASSWORD;
  const mode = process.env.NODE_ENV ?? 'development';
  if (!['development', 'test'].includes(mode) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    || url.pathname !== (mode === 'test' ? '/freightos_test' : '/freightos')) {
    throw new Error('Seed yalnızca yerel FreightOS geliştirme ve test veritabanlarında çalışır.');
  }
  if (!password || password.length < 16 || password.length > 256) {
    throw new Error('DEV_SEED_PASSWORD uzunluğu 16–256 karakter olmalıdır.');
  }

  const db = new PrismaClient();
  try {
    const passwordHash = await hashPassword(password);
    const seeded = await db.$transaction(async tx => {
      // Never reset credentials, grants or sessions on an existing development installation.
      if (mode === 'development' && (await tx.user.count() || await tx.organization.count())) {
        console.log('Existing development data preserved.');
        return false;
      }
      const [north, south] = await Promise.all([
        tx.organization.upsert({
          where: { id: 'f205b777-cde0-415d-a19d-94c6635d7b4a' },
          create: { id: 'f205b777-cde0-415d-a19d-94c6635d7b4a', name: 'Kuzey Kurgusal Lojistik' }, update: {},
        }),
        tx.organization.upsert({
          where: { id: '8248ba82-a90a-47b7-8fd2-de8ce82159c2' },
          create: { id: '8248ba82-a90a-47b7-8fd2-de8ce82159c2', name: 'Güney Kurgusal Lojistik' }, update: {},
        }),
      ]);
      const accounts = [
        { email: 'owner@north.example.test', role: 'OWNER', org: north },
        { email: 'admin@north.example.test', role: 'ADMIN', org: north },
        { email: 'dispatch@north.example.test', role: 'DISPATCHER', org: north },
        { email: 'viewer@north.example.test', role: 'VIEWER', org: north },
        { email: 'owner@south.example.test', role: 'OWNER', org: south },
      ] as const;
      for (const { email, role, org } of accounts) {
        const { id } = await tx.user.upsert({
          where: { email },
          create: { email, passwordHash, firstName: 'Kurgusal', lastName: role, emailVerifiedAt: new Date() },
          update: { passwordHash, emailVerifiedAt: new Date() }, select: { id: true },
        });
        await tx.organizationMembership.upsert({
          where: { userId_organizationId: { userId: id, organizationId: org.id } },
          create: { userId: id, organizationId: org.id, role }, update: { role },
        });
        await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return true;
    }, { isolationLevel: 'Serializable' });
    if (seeded) console.log('İki kurgusal organizasyon ve beş geliştirme hesabı hazır.');
  } finally {
    await db.$disconnect();
  }
}

void seed().catch(() => {
  console.error('Seed başarısız. Yerel veritabanı, migration ve DEV_SEED_PASSWORD ayarlarını kontrol edin.');
  process.exitCode = 1;
});

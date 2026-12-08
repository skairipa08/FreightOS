import { PrismaClient } from '@prisma/client';

async function cleanup() {
  const db = new PrismaClient();
  try {
    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    const [sessions, tokens, invitations] = await db.$transaction([
      db.session.deleteMany({ where: { OR: [{ expiresAt: { lt: new Date(now - 7 * day) } }, { revokedAt: { lt: new Date(now - 7 * day) } }] } }),
      db.userActionToken.deleteMany({ where: { expiresAt: { lt: new Date(now - 7 * day) } } }),
      db.organizationInvitation.deleteMany({ where: { expiresAt: { lt: new Date(now - 30 * day) } } }),
    ]);
    console.log(`Temizlenen oturum: ${sessions.count}, hesap bağlantısı: ${tokens.count}, davet: ${invitations.count}.`);
  } finally { await db.$disconnect(); }
}

void cleanup().catch(() => {
  console.error('Temizleme işlemi başarısız.');
  process.exitCode = 1;
});

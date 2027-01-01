import type { PrismaClient } from '@prisma/client';
import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { z } from 'zod';

const packet = z.strictObject({
  protocol: z.literal('signed-fix-v1'),
  device: z.uuid(), trip: z.uuid(), sequence: z.int().positive(),
  at: z.int().positive(), lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180), accuracy: z.number().positive().max(50),
});
type Fix = z.infer<typeof packet>;
type Identity = { org: string; trip: string; public_key: string; seq: number; last_ms: number };

function deny(): never { throw new Error('TELEMETRY_DENIED'); }

// Private host only. The host must authorize the dispatcher and verify possession
// of the public key out of band. No network listener or unsigned OsmAnd fallback.
export function telemetry(db: PrismaClient, authorizedOrg: string) {
  if (process.env.NODE_ENV !== 'test') deny();
  const org = z.uuid().parse(authorizedOrg);
  return {
    async enroll(tripId: string, pem: string) {
      const trip = z.uuid().parse(tripId);
      if (!pem.startsWith('-----BEGIN PUBLIC KEY-----') || pem.length > 256) deny();
      const key = createPublicKey(pem);
      if (key.asymmetricKeyType !== 'ed25519') deny();
      const canonical = key.export({type:'spki',format:'pem'}).toString();
      const device = randomUUID();
      await db.$executeRaw`INSERT INTO private_device (id,org,trip,public_key)
        VALUES (${device},${org},${trip},${canonical})`;
      return device;
    },
    async revoke(device: string) {
      await db.$executeRaw`UPDATE private_device SET revoked=true WHERE org=${org} AND id=${device}`;
    },
    async ingest(body: string, signature: string) {
      if (body.length > 1024 || signature.length > 100) deny();
      const fix = packet.parse(JSON.parse(body));
      const ok = await db.$transaction(async tx => {
        const [row] = await tx.$queryRaw<Identity[]>`SELECT org,trip,public_key,seq,last_ms
          FROM private_device WHERE org=${org} AND id=${fix.device} AND NOT revoked FOR UPDATE`;
        if (!row || row.trip !== fix.trip || !verify(null,Buffer.from(body),row.public_key,
          Buffer.from(signature,'base64url'))) return false;
        const now = Date.now();
        if (fix.at < now - 90000 || fix.at > now || fix.sequence <= row.seq ||
            fix.at <= row.last_ms || (row.seq > 0 && fix.at - row.last_ms < 5000)) return false;
        const changed = await tx.$executeRaw`UPDATE private_device SET seq=${fix.sequence},last_ms=${fix.at},
            received=clock_timestamp() WHERE id=${fix.device} AND org=${org}
            AND (received IS NULL OR received <= clock_timestamp() - interval '1 second')`;
        if (!changed) return false;
        await tx.$executeRaw`INSERT INTO private_fix(org,device,seq,body)
          VALUES (${org},${fix.device},${fix.sequence},${body})`;
        return true;
      });
      if (!ok) deny();
    },
    async history(device: string, trip: string): Promise<Fix[]> {
      const rows = await db.$queryRaw<{body:string}[]>`SELECT f.body FROM private_fix f JOIN private_device d
        ON d.id=f.device AND d.org=f.org WHERE d.org=${org} AND d.id=${device} AND d.trip=${trip}
        AND NOT d.revoked ORDER BY f.seq DESC LIMIT 256`;
      return rows.reverse().map(row => packet.parse(JSON.parse(row.body)));
    },
  };
}

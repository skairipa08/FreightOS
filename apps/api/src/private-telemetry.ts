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

// Private host only. The trusted host authorizes the dispatcher and trip.
// No network listener or unsigned OsmAnd fallback.
export function telemetry(db: PrismaClient, authorizedOrg: string) {
  if (process.env.NODE_ENV !== 'test') deny();
  const org = z.uuid().parse(authorizedOrg);
  let bucket = 0, attempts = 0;
  return {
    async enroll(tripId: string, pem: string, prove: (challenge: string) => Promise<string>) {
      const trip = z.uuid().parse(tripId);
      if (!pem.startsWith('-----BEGIN PUBLIC KEY-----') || pem.length > 256) deny();
      const key = createPublicKey(pem);
      if (key.asymmetricKeyType !== 'ed25519') deny();
      const canonical = key.export({type:'spki',format:'pem'}).toString();
      const device = randomUUID();
      const deadline = Date.now()+60000;
      const challenge = JSON.stringify(['enroll-v1',org,trip,device,deadline]);
      const proof = await prove(challenge);
      if (Date.now() > deadline || proof.length > 100 ||
          !verify(null,Buffer.from(challenge),key,Buffer.from(proof,'base64url'))) deny();
      await db.$executeRaw`INSERT INTO private_device (id,org,trip,public_key)
        VALUES (${device},${org},${trip},${canonical})`;
      return device;
    },
    async revoke(device: string) {
      await db.$executeRaw`UPDATE private_device SET revoked=true WHERE org=${org} AND id=${device}`;
    },
    async ingest(body: string, signature: string) {
      const minute = Math.floor(Date.now()/60000);
      if (minute !== bucket) { bucket = minute; attempts = 0; }
      if (++attempts > 120) deny();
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

type Zone = { south: number; north: number; west: number; east: number; version: string };

// Advisory events projected from one authenticated stream. A fresh pair is
// required on either side of the boundary. Silence never establishes dwell.
export function zoneEvents(fixes: Fix[], zone: Zone, now: number) {
  const events: { key: string; kind: string; at: number }[] = [];
  // A partial history starts with unknown membership, never assumed outside.
  let inside: boolean | undefined;
  let baseline: boolean | undefined;
  let pending = 0, entered = 0, last = 0, sequence = 0;
  let dwelled = false;
  for (const fix of fixes) {
    if (fix.device !== fixes[0].device || fix.trip !== fixes[0].trip ||
        fix.sequence <= sequence || fix.at <= last || fix.at > now || now - fix.at > 90000) continue;
    if (fix.at - last > 30000) {
      pending = 0;
      entered = 0;
      inside = baseline = undefined;
      dwelled = false;
    }
    last = fix.at;
    sequence = fix.sequence;
    const margin = Math.min(fix.lat-zone.south,zone.north-fix.lat,fix.lon-zone.west,zone.east-fix.lon);
    // Conservative angular dead band for the TR pilot. No road metric.
    if (fix.accuracy > 20 || Math.abs(margin) < 0.0003) {
      pending = entered = 0;
      continue;
    }
    if (inside === undefined) {
      const observed = margin > 0;
      if (!pending || baseline !== observed) {
        pending = fix.at;
        baseline = observed;
      } else if (fix.at - pending >= 10000) {
        inside = observed;
        pending = 0;
        // Never infer dwell or a crossing from the unobserved interval.
        dwelled = observed;
      }
      continue;
    }
    const emit = (kind: string) => events.push({
      kind, at: fix.at, key: [fix.device, fix.trip, zone.version, fix.sequence, kind].join(':'),
    });
    if ((margin > 0) !== inside) {
      if (!pending) pending = fix.at;
      if (fix.at - pending < 10000) continue;
      inside = !inside;
      emit(inside ? 'ENTRY' : 'EXIT');
      emit(inside ? 'ARRIVAL' : 'DEPARTURE');
      entered = inside ? fix.at : 0;
      dwelled = false;
    } else if (inside && !dwelled) {
      if (pending || !entered) entered = fix.at;
      if (fix.at - entered >= 30000) {
        emit('DWELL');
        dwelled = true;
      }
    }
    pending = 0;
  }
  return events;
}

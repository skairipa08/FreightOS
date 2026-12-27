import { ConflictException, ForbiddenException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import type { LocationUpdate } from '@freightos/contracts';

type Entry = {
  fix: NonNullable<LocationUpdate['fix']>;
  receivedAt: string;
  session: string;
  userId: string;
  expires: number;
};

function digest(key: string, userId: string, session: string) {
  return createHash('sha256').update([key, userId, session].join(':')).digest('hex');
}

export class TripLocations {
  private readonly latest = new Map<string, Entry>();

  // A replica without the corresponding sample returns unknown. Never persist coordinates.
  async current(db: PrismaClient, tripId: string, key: string) {
    const row = this.latest.get(key);
    if (!row) return null;
    const cursor = await db.tripLocationCursor.findUnique({ where: { tripId } });
    return cursor && !cursor.stopped && cursor.sessionDigest === digest(key, row.userId, row.session)
      && cursor.recordedAt.getTime() === Date.parse(row.fix.recordedAt) && this.latest.get(key) === row
      ? this.read(key) : null;
  }

  async ingest(db: PrismaClient, tripId: string, key: string, userId: string, update: LocationUpdate) {
    const { session, fix } = update;
    const sessionDigest = digest(key, userId, session);
    const accepted = await db.$transaction(async tx => {
      // Serialize even first samples and stops across API replicas.
      const rows = await tx.$queryRaw<{ scope: string }[]>
        `SELECT concat_ws(':', "organizationId", "id", "vehicleId", "driverId") AS scope
         FROM "Trip" WHERE "id" = ${tripId}::uuid AND status = 'IN_TRANSIT' FOR UPDATE`;
      if (rows[0]?.scope !== key) throw new ForbiddenException();
      const prior = await tx.tripLocationCursor.findUnique({ where: { tripId } });
      const now = Date.now();
      const same = prior?.sessionDigest === sessionDigest;
      // Retain stopped sessions through the entire replay window including clock skew.
      const retired = (prior?.retired ?? []).filter(item => Number(item.split(':')[0]) > now - 95000);
      if (!fix) {
        if (prior && !same && !prior.stopped && prior.recordedAt.getTime() > now - 90000) return false;
        if (retired.some(item => item.endsWith(':' + sessionDigest))) return false;
        if (retired.length >= 32 && !same) return false;
        retired.push(now + ':' + sessionDigest);
      }
      if (fix) {
        if (retired.length >= 32 || retired.some(item => item.endsWith(':' + sessionDigest)))
          throw new ConflictException('STALE_GPS');
        const time = Date.parse(fix.recordedAt);
        if (!Number.isFinite(time) || time <= now - 90000 || time > now + 5000 ||
          (prior && time <= prior.recordedAt.getTime()) || (same && prior?.stopped)) throw new ConflictException('STALE_GPS');
        if (prior && !prior.stopped && !same && prior.recordedAt.getTime() > now - 90000)
          throw new ConflictException('GPS_ALREADY_ACTIVE');
        const last = this.latest.get(key);
        // Coarse sensor discontinuity only. Never derive road distance or a fraud verdict.
        const delta = last ? Math.abs(last.fix.lng - fix.lng) : 0;
        const eastWestJump = Math.abs(fix.lat) < 80 && Math.min(delta, 360 - delta) > 0.5;
        if (fix.accuracy > 5000 || (same && last && last.session === session &&
          time - Date.parse(last.fix.recordedAt) < 30000 && (Math.abs(last.fix.lat - fix.lat) > 0.1 || eastWestJump)))
          throw new ConflictException('GPS_UNRELIABLE');
      }
      const recordedAt = fix ? new Date(fix.recordedAt) : new Date(Math.max(now, prior?.recordedAt.getTime() ?? 0));
      const data = { recordedAt, sessionDigest, retired, stopped: !fix };
      await tx.tripLocationCursor.upsert({ where: { tripId }, create: { tripId, ...data }, update: data });
      return true;
    });
    if (accepted) {
      this.latest.delete(key);
      if (fix) this.update(key, userId, update);
    }
  }

  read(key: string, now = Date.now()) {
    const row = this.latest.get(key);
    return row && row.expires > now ? { ...row.fix, receivedAt: row.receivedAt } : null;
  }

  update(key: string, userId: string, { session, fix }: LocationUpdate, now = Date.now()) {
    const previous = this.latest.get(key);
    if (!fix) {
      if (previous?.session === session && previous.userId === userId) this.latest.delete(key);
      return;
    }
    const time = Date.parse(fix.recordedAt);
    const ageMs = now - time;
    // Strict freshness: require 0 <= ageMs <= 90_000 (reject future-dated and stale timestamps).
    if (
      !Number.isFinite(time)
      || ageMs < 0
      || ageMs > 90_000
      || (previous && Date.parse(previous.fix.recordedAt) >= time)
    )
      throw new ConflictException('STALE_GPS');
    if (previous && previous.expires > now && (userId !== previous.userId || session !== previous.session))
      throw new ConflictException('GPS_ALREADY_ACTIVE');
    const receivedAt = new Date(now).toISOString();
    const entry: Entry = { session, userId, fix, receivedAt, expires: time + 90_000 };
    this.latest.set(key, entry);
    setTimeout(() => {
      if (this.latest.get(key) === entry) this.latest.delete(key);
    }, Math.max(0, entry.expires - now)).unref();
  }
}

export function locationAccess(org: string, driver: string, user: string, dispatch: boolean, write: boolean) {
  const assigned = (process.env.PILOT_DRIVER_LINKS ?? '').split(',').includes([org, driver, user].join(':'));
  if (!assigned && (write || !dispatch)) throw new ForbiddenException();
  return assigned;
}

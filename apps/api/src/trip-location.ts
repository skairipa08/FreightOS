import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { LocationUpdate } from '@freightos/contracts';

type Entry = {
  fix: NonNullable<LocationUpdate['fix']>;
  receivedAt: string;
  session: string;
  userId: string;
  expires: number;
};

export class TripLocations {
  private readonly latest = new Map<string, Entry>();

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

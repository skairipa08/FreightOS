import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { LocationUpdate } from '@freightos/contracts';

type Entry = { fix: NonNullable<LocationUpdate['fix']>; session: string; userId: string; expires: number };

export class TripLocations {
  private readonly latest = new Map<string, Entry>();

  read(key: string, now = Date.now()) {
    const row = this.latest.get(key);
    return row && row.expires > now ? row.fix : null;
  }

  update(key: string, userId: string, { session, fix }: LocationUpdate, now = Date.now()) {
    const previous = this.latest.get(key);
    if (!fix) {
      if (previous?.session === session && previous.userId === userId) this.latest.delete(key);
      return;
    }
    const time = Date.parse(fix.recordedAt);
    if (time > now + 5000 || time <= now - 90000 || (previous && Date.parse(previous.fix.recordedAt) >= time))
      throw new ConflictException('STALE_GPS');
    if (previous && previous.expires > now && (userId !== previous.userId || session !== previous.session))
      throw new ConflictException('GPS_ALREADY_ACTIVE');
    const entry = { session, userId, fix, expires: time + 90000 };
    this.latest.set(key, entry);
    setTimeout(() => {
      if (this.latest.get(key) === entry) this.latest.delete(key);
    }, entry.expires - now).unref();
  }
}

export function locationAccess(org: string, driver: string, user: string, dispatch: boolean, write: boolean) {
  const assigned = (process.env.PILOT_DRIVER_LINKS ?? '').split(',').includes([org, driver, user].join(':'));
  if (!assigned && (write || !dispatch)) throw new ForbiddenException();
  return assigned;
}

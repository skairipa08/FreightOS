import { randomUUID } from 'node:crypto';
import type { TomtomComparisonInput, TomtomComparisonResult } from '@freightos/contracts';
import { decimal } from './cpie';

type Leg = { input: TomtomComparisonInput; metres: number; seconds: number; scope: string; expires: number; shape: string };
type Route = Extract<TomtomComparisonResult, { routes: unknown }>['routes'][number];
type Pair = { empty: Leg; loaded: Leg };
const city = (name: string) => name.trim().normalize('NFC').toLocaleLowerCase('tr-TR').replaceAll('ı', 'i');
function samePoint(a: Leg, b: Leg) {
  return city(a.input.destination) === city(b.input.origin)
    && JSON.stringify(a.input.destinationPin) === JSON.stringify(b.input.originPin);
}
function totals({ empty, loaded }: Pair) {
  return {
    emptyKm: decimal(empty.metres).div(1000).toFixed(3),
    loadedKm: decimal(loaded.metres).div(1000).toFixed(3),
    driveHours: decimal(empty.seconds).add(loaded.seconds).div(3600).toFixed(6),
  };
}

// Short-lived server evidence only. No provider geometry or keys are retained.
export class TomtomEconomics {
  private legs = new Map<string, Leg>();
  private active = new Map<string, Pair>();

  private prune(now: number) {
    for (const [id, leg] of this.legs) if (leg.expires <= now) this.legs.delete(id);
    for (const [key, pair] of this.active) {
      if (Math.min(pair.empty.expires, pair.loaded.expires) <= now) this.active.delete(key);
    }
  }

  record(scope: string, input: TomtomComparisonInput, shape: string, route: Route, axleChecked: boolean) {
    const now = Date.now();
    this.prune(now);
    if (!axleChecked || !input.maxAxleKg || route.truckStatus !== 'TRUCK_MODE' || route.blocked.length ||
      route.ferry || route.tollAvoidanceIncomplete || (input.avoidTolls && route.tollSections) ||
      Date.parse(input.departureAt) <= now || this.legs.size >= 1000) return undefined;
    const id = randomUUID();
    this.legs.set(id, { scope, input, shape, metres: route.distanceMetres, seconds: route.seconds,
      expires: Math.min(now + 900000, Date.parse(input.departureAt)) });
    return id;
  }

  select(scope: string, emptyId: string, loadedId: string, matching: boolean) {
    this.prune(Date.now());
    const empty = this.legs.get(emptyId), loaded = this.legs.get(loadedId);
    if (!empty || !loaded || empty.scope !== scope || loaded.scope !== scope ||
      empty.shape !== loaded.shape || !samePoint(empty, loaded) ||
      empty.input.vehicleId !== loaded.input.vehicleId || empty.input.trailerId !== loaded.input.trailerId ||
      empty.input.payloadKg !== 0 || loaded.input.payloadKg <= 0 ||
      Date.parse(empty.input.departureAt) + empty.seconds * 1000 !== Date.parse(loaded.input.departureAt)) return;
    const pair = { empty, loaded };
    if (matching) {
      // Marketplace locations are city-level. A different gate cannot prove that lane.
      if (empty.input.originPin || empty.input.destinationPin || loaded.input.originPin || loaded.input.destinationPin) return;
      this.active.set(scope, pair);
    }
    return totals(pair);
  }

  lookup(scope: string, vehicle: string, trailer: string | null, start?: string) {
    this.prune(Date.now());
    const pair = this.active.get(scope);
    if (!pair || !start || pair.loaded.input.vehicleId !== vehicle ||
      (pair.loaded.input.trailerId ?? null) !== trailer || city(pair.empty.input.origin) !== city(start)) return;
    const leg = pair.loaded.input;
    return (terms: {originCity: string; destinationCity: string; originCountry: string; destinationCountry: string;
      weightKg: number; adr: boolean | null; originAddress?: string | null; destinationAddress?: string | null; pickup: {start: string; end: string}}) => {
      const departure = Date.parse(leg.departureAt);
      if (terms.adr !== false || terms.originAddress || terms.destinationAddress || terms.originCountry !== 'TR' || terms.destinationCountry !== 'TR' ||
        city(leg.origin) !== city(terms.originCity) || city(leg.destination) !== city(terms.destinationCity) ||
        terms.weightKg !== leg.payloadKg || !(Date.parse(terms.pickup.start) <= departure && departure <= Date.parse(terms.pickup.end))) return;
      return totals(pair);
    };
  }
}

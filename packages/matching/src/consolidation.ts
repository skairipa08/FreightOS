import type { MarketTerms, Space } from '@freightos/contracts';
import { money, decimal, energyForLeg, sharedEconomics, type EnergyTerms } from '@freightos/cpie';

export type Load = Pick<
  MarketTerms,
  'shipment' | 'weightKg' | 'volumeM3' | 'pallets' | 'mode' | 'adr' | 'temperatureC'
>;
export interface Capacity {
  payloadKg: number | null;
  volumeM3: number | null;
  pallets: number | null;
  space?: Space;
  tareKg?: number | null;
  grossKg?: number | null;
  combined?: boolean;
}

// Axis-aligned floor placement. A failed shelf search is not proof of infeasibility.
// Reject only a pair of non-stackable items that cannot be separated on either axis
// under any permitted rotation. Unknown outlines and larger sets remain conditional.
function floorLayout(space: Space | undefined, loads: Load[]) {
  if (!space?.widthMm || !space.lengthMm || loads.length === 0) return null;
  const { widthMm: width, lengthMm: length } = space;
  type Rect = { l: number; w: number };
  const boxes: { orientations: Rect[]; single: boolean; area: number }[] = [];
  for (const load of loads) {
    if (!load.shipment) return null;
    for (const line of load.shipment.lines) {
      if (!line.sizeMm || boxes.length + line.quantity > 48) return null;
      const [l, w] = line.sizeMm;
      const orientations = [{ l, w }, ...(line.rotate && l !== w ? [{ l: w, w: l }] : [])].filter(
        (r) => r.l <= length && r.w <= width,
      );
      if (!orientations.length) return null;
      for (let i = 0; i < line.quantity; i++) boxes.push({ orientations, single: !line.stackable, area: l * w });
    }
  }
  boxes.sort((a, b) => b.area - a.area);
  const shelves: { length: number; used: number }[] = [];
  let occupied = 0;
  for (const box of boxes) {
    const fits = shelves.find((row) => box.orientations.some((r) => r.l <= row.length && row.used + r.w <= width));
    if (fits) {
      const rect = box.orientations.find((r) => r.l <= fits.length && fits.used + r.w <= width)!;
      fits.used += rect.w;
      continue;
    }
    const rect = box.orientations.filter((r) => occupied + r.l <= length).sort((a, b) => a.l - b.l)[0];
    if (!rect) {
      const rigid = boxes.filter((b) => b.single);
      const conflict = rigid.some((a, i) =>
        rigid
          .slice(i + 1)
          .some((b) =>
            a.orientations.every((x) => b.orientations.every((y) => x.l + y.l > length && x.w + y.w > width)),
          ),
      );
      return { conflict, rows: null, freeLengthMm: null };
    }
    occupied += rect.l;
    shelves.push({ length: rect.l, used: rect.w });
  }
  return { conflict: false, rows: shelves.length, freeLengthMm: length - occupied };
}

export function occupancy(unit: Capacity, loads: Load[]) {
  const hard = new Set<string>(),
    review = new Set<string>();
  const s = unit.space;
  let kg = 0,
    volume = 0,
    pallets = 0,
    floor = 0,
    length = 0,
    unknownVolume = false,
    unknownPallets = false;
  let low = s?.temperature?.[0] ?? -Infinity,
    high = s?.temperature?.[1] ?? Infinity;
  if (new Set(loads.map((l) => l.shipment?.segregation)).size > 1) hard.add('SEGREGATION');
  for (const l of loads) {
    const cargo = l.shipment;
    if (loads.length > 1 && (l.mode === 'FTL' || !cargo?.shared)) hard.add('EXCLUSIVE');
    if (cargo?.highValue || cargo?.fragile) review.add('SPECIAL_CARE');
    if (l.adr) hard.add('ADR_SPECIALIST');
    if (l.adr === null) review.add('ADR_UNKNOWN');
    if (cargo?.body && s && cargo.body !== s.body) hard.add('BODY');
    if (cargo?.handling.some((e) => !s?.equipment.includes(e))) (s ? hard : review).add('HANDLING');
    for (const range of [
      cargo?.temperature,
      l.temperatureC === null ? undefined : [l.temperatureC, l.temperatureC],
    ]) {
      if (!range) continue;
      low = Math.max(low, range[0]);
      high = Math.min(high, range[1]);
      if (!s?.temperature) review.add('COOLING_UNKNOWN');
      if (low > high) hard.add('TEMPERATURE');
    }
    kg += l.weightKg;
    length += cargo?.loadingMetres ?? 0;
    let derived = 0,
      slots = 0;
    if (!cargo || !s) review.add('GEOMETRY');
    for (const line of cargo?.lines ?? []) {
      if (line.unit === 'PALLET') slots += line.quantity;
      if (!line.sizeMm) {
        review.add('GEOMETRY');
        continue;
      }
      const [a, b, h] = line.sizeMm;
      derived += (a * b * h * line.quantity) / 1e9;
      if (!line.stackable) floor += a * b * line.quantity;
      const fits = (x: number, y: number) =>
        x <= (s?.lengthMm ?? Infinity) && y <= (s?.widthMm ?? Infinity) && y <= (s?.doorWidthMm ?? Infinity);
      if (
        !(fits(a, b) || (line.rotate && fits(b, a))) ||
        h > Math.min(s?.heightMm ?? Infinity, s?.doorHeightMm ?? Infinity)
      )
        hard.add('APERTURE');
    }
    if (l.volumeM3 === null && (!cargo || cargo.lines.some((p) => !p.sizeMm))) unknownVolume = true;
    volume += Math.max(derived, l.volumeM3 ?? 0);
    if (l.pallets === null && !cargo) unknownPallets = true;
    pallets += Math.max(l.pallets ?? 0, slots);
  }
  const gross = unit.tareKg == null ? null : unit.tareKg + kg;
  if (unit.payloadKg === null) review.add('PAYLOAD_UNKNOWN');
  else if (kg > unit.payloadKg) hard.add('PAYLOAD');
  if (unit.volumeM3 === null || unknownVolume) review.add('VOLUME_UNKNOWN');
  if (unit.volumeM3 !== null && volume > unit.volumeM3 + 1e-7) hard.add('VOLUME');
  if (unit.pallets !== null && pallets > unit.pallets) hard.add('PALLETS');
  if (unknownPallets || (pallets && unit.pallets === null)) review.add('PALLET_UNKNOWN');
  if (gross === null || unit.grossKg == null) review.add('GROSS_UNKNOWN');
  else if (gross > unit.grossKg) hard.add('GROSS');
  if (gross !== null && !unit.combined && s?.axleLimitsKg && gross > s.axleLimitsKg.reduce((a, b) => a + b, 0))
    hard.add('AXLES');
  const area = s?.widthMm && s.lengthMm ? s.widthMm * s.lengthMm : null;
  const layout = floorLayout(s, loads);
  if ((area && floor > area) || layout?.conflict) hard.add('FLOOR');
  if (layout && !layout.conflict && layout.rows === null) review.add('LAYOUT_UNRESOLVED');
  if (s?.lengthMm && length * 1000 > s.lengthMm) hard.add('LENGTH');
  if (loads.length) {
    review.add('PLACEMENT');
    review.add('AXLE_DISTRIBUTION');
  }
  return {
    hard: [...hard],
    review: [...review],
    kg,
    gross,
    volume: unknownVolume ? null : volume,
    remainingKg: unit.payloadKg === null ? null : unit.payloadKg - kg,
    remainingM3: unit.volumeM3 === null || unknownVolume ? null : unit.volumeM3 - volume,
    remainingPallets: unit.pallets === null || unknownPallets ? null : unit.pallets - pallets,
    remainingMetres:
      s?.lengthMm && loads.every((l) => l.shipment?.loadingMetres !== undefined)
        ? s.lengthMm / 1000 - length
        : null,
    nonStackableM2: floor / 1e6,
    layout,
  };
}

export interface Job extends Load {
  id: string;
  title: string;
  price: string;
  currency: string;
  taxBasis: string;
  from: string;
  to: string;
  pickup: [number, number];
  delivery: [number, number];
}
export interface RoadLeg {
  km: number;
  minutes: number;
  toll: string | null;
  source: string;
}
export interface SearchOptions {
  slots?: number[];
  firstStop?: string;
  order?: string[];
  fixed?: string[];
  onboard?: string[];
  limit?: number;
  nextJobAt?: number;
  origin?: string;
  start?: number;
  road?: (from: string, to: string, kg: number, departure: number) => RoadLeg | null;
  energy?: EnergyTerms;
  overhead?: string;
  serviceCosts?: string;
  deadlineReached?: () => boolean;
}
export function optimise(unit: Capacity, jobs: (Job | Omit<Job, 'price'>)[], opts: SearchOptions = {}) {
  if (!jobs.length || jobs.length > 5 || new Set(jobs.map((j) => j.id)).size !== jobs.length)
    throw new RangeError('CANDIDATES');
  const map = new Map(jobs.map((j) => [j.id, j]));
  const initial = opts.onboard ?? [];
  if (initial.some((id) => !map.has(id)) || new Set(initial).size !== initial.length)
    throw new RangeError('ONBOARD');
  const keys = jobs.flatMap((j) => (initial.includes(j.id) ? ['D' + j.id] : ['P' + j.id, 'D' + j.id]));
  const limit = Math.min(512, Math.max(1, opts.limit ?? 192));
  let checked = 0,
    partial = false;
  const rejected = new Set<string>();
  function evaluate(order: string[]) {
    const hard = new Set<string>(),
      review = new Set(['DRIVER_HISTORY', 'LEGAL_REVIEW']);
    const onboard = new Set(initial);
    const atStart = occupancy(
      unit,
      initial.map((id) => map.get(id)!),
    );
    atStart.hard.forEach((x) => hard.add(x));
    if (
      order.length !== keys.length ||
      new Set(order).size !== keys.length ||
      keys.some((k) => !order.includes(k)) ||
      (opts.fixed ?? []).some(
        (key, i, f) => !order.includes(key) || (i > 0 && order.indexOf(key) < order.indexOf(f[i - 1])),
      )
    )
      hard.add('ORDER');
    let time = opts.start ?? Math.min(...jobs.map((j) => j.pickup[0])),
      km = 0,
      previous = opts.origin;
    const costs: (string | null)[] = [opts.overhead ?? null, opts.serviceCosts ?? null];
    const stops = [];
    for (const key of order) {
      const job = map.get(key.slice(1)),
        pick = key.startsWith('P');
      if (!job || pick === onboard.has(job.id)) {
        hard.add('ORDER');
        break;
      }
      const site = pick ? job.from : job.to;
      const before = occupancy(
        unit,
        [...onboard].map((id) => map.get(id)!),
      );
      const road = previous ? opts.road?.(previous, site, before.kg, time) : null;
      const energy = road && opts.energy ? energyForLeg(opts.energy, before.kg, road.km) : null;
      if (!road) review.add('ROAD_UNAVAILABLE');
      else {
        km += road.km;
        time += road.minutes * 60000;
      }
      costs.push(road?.toll ?? null, energy?.cost ?? null);
      const [start, end] = pick ? job.pickup : job.delivery;
      const slot = opts.slots?.[stops.length];
      if (opts.slots && (slot === undefined || slot < time || slot < start)) hard.add('WINDOW');
      time = Math.max(time, start, slot ?? start);
      if (time > end) hard.add('WINDOW');
      const service = pick ? job.shipment?.pickupMinutes : job.shipment?.deliveryMinutes;
      if (service === undefined) review.add('SERVICE_UNKNOWN');
      const arrival = time;
      time += (service ?? 0) * 60000;
      if (pick) onboard.add(job.id);
      else onboard.delete(job.id);
      const after = occupancy(
        unit,
        [...onboard].map((id) => map.get(id)!),
      );
      after.hard.forEach((x) => hard.add(x));
      after.review.forEach((x) => review.add(x));
      stops.push({
        key,
        site,
        arrival,
        departure: time,
        road: road ?? null,
        energy,
        after,
        onboard: [...onboard],
      });
      previous = site;
    }
    if (opts.nextJobAt !== undefined && time > opts.nextJobAt) hard.add('NEXT_JOB');
    if (onboard.size) hard.add('OUTSTANDING');
    const priced = jobs.filter((j): j is Job => 'price' in j);
    const economics = sharedEconomics(priced.length === jobs.length ? priced : [], costs);
    if (economics.cost === null) review.add('COST_UNKNOWN');
    return {
      order,
      stops,
      hard: [...hard],
      review: [...review],
      economics,
      km: review.has('ROAD_UNAVAILABLE') ? null : km,
      end: time,
    };
  }
  type Result = ReturnType<typeof evaluate>;
  const results: Result[] = [];
  const baseline = evaluate(keys);
  function visit(order: string[], rest: string[]) {
    if (checked >= limit || opts.deadlineReached?.()) {
      partial = true;
      return;
    }
    if (!rest.length) {
      checked++;
      const row = evaluate(order);
      row.hard.forEach((x) => rejected.add(x));
      if (!row.hard.length) results.push(row);
      return;
    }
    for (const k of rest) {
      if (partial) return;
      if (!order.length && opts.firstStop && opts.firstStop !== k) continue;
      if (k[0] === 'D' && rest.includes('P' + k.slice(1))) continue;
      // Insert new pairs around committed stops without enumerating permutations of the commitments.
      if (opts.fixed?.includes(k) && opts.fixed.find((f) => rest.includes(f)) !== k) continue;
      visit(
        [...order, k],
        rest.filter((x) => x !== k),
      );
    }
  }
  if (opts.order) visit(opts.order, []);
  else {
    // Earliest windows first keeps the unique time-feasible order reachable for five fixed jobs.
    const deadline = (k: string) => map.get(k.slice(1))![k.startsWith('P') ? 'pickup' : 'delivery'][1];
    visit(
      [],
      keys.slice().sort((a, b) => deadline(a) - deadline(b) || (a < b ? -1 : 1)),
    );
  }
  // Same time slots, no invented travel times. Prefer releasing loaded mass earlier.
  const exposure = (r: Result) =>
    r.stops.reduce(
      (sum, stop, i) => sum + stop.after.kg * ((r.stops[i + 1]?.arrival ?? stop.arrival) - stop.arrival),
      0,
    );
  results.sort(
    (a, b) =>
      Number(a.economics.cost === null) - Number(b.economics.cost === null) ||
      Number(a.economics.cost) - Number(b.economics.cost) ||
      Number(a.km === null) - Number(b.km === null) ||
      Number(a.km) - Number(b.km) ||
      (opts.slots ? exposure(a) - exposure(b) : 0) ||
      a.end - b.end ||
      (a.order.join() < b.order.join() ? -1 : 1),
  );
  return {
    algorithm: 'single-vehicle/2',
    checked,
    partial,
    limit,
    baseline,
    best: results[0] ?? null,
    alternatives: results.slice(1, 4),
    rejected: [...rejected],
  };
}

// Rebuild operation state exclusively from accepted events, including failed delivery attempts.
export function manifestProgress(
  jobs: Job[],
  order: string[],
  events: NonNullable<import('@freightos/contracts').PlanAction['event']>[],
  payloadKg: number | null = null,
) {
  const expected = new Map(jobs.map((j) => [j.id, j.shipment?.lines.map((l) => l.quantity) ?? [1]]));
  const onboard = new Map(jobs.map((j) => [j.id, expected.get(j.id)!.map(() => 0)]));
  const inventory = jobs.map((j) => ({
    id: j.id,
    lines: expected.get(j.id)!.map((quantity, i) => ({
      expected: quantity,
      loaded: 0,
      delivered: 0,
      onboard: 0,
      outstanding: quantity,
      pickupDamage: 0 as number | null,
      deliveryDamage: 0 as number | null,
      kg: j.shipment?.lines[i].kg ?? j.weightKg,
    })),
  }));
  let next = 0;
  const remaining = () => {
    const k = order[next];
    if (!k) return [];
    const id = k.slice(1);
    return onboard.get(id)!.map((n, i) => (k[0] === 'P' ? expected.get(id)![i] - n : n));
  };
  const attempts: NonNullable<import('@freightos/contracts').ManifestView['attempts']> = [];
  const used = new Set<string>();
  for (const e of events) {
    const rest = remaining();
    const pick = e.stop.startsWith('P');
    const complete = e.quantities.every((n, i) => n === rest[i]);
    if (
      e.stop !== order[next] ||
      (e.damaged !== undefined &&
        (e.outcome !== 'DAMAGED' ||
          e.damaged.length !== rest.length ||
          !e.damaged.some(Boolean) ||
          e.damaged.some((q, i) => !Number.isInteger(q) || q < 0 || q > e.quantities[i]))) ||
      e.quantities.length !== rest.length ||
      e.quantities.some((n, i) => !Number.isInteger(n) || n < 0 || n > rest[i]) ||
      (e.outcome === 'OK' && !complete) ||
      (e.outcome === 'PARTIAL' && (complete || !e.quantities.some(Boolean))) ||
      (e.outcome === 'REFUSED' && (pick || e.quantities.some(Boolean))) ||
      (e.outcome !== 'OK' && !e.note) ||
      (e.evidenceId && used.has(e.evidenceId))
    )
      throw new Error('INVALID_STOP');
    if (e.evidenceId) used.add(e.evidenceId);
    // An explicit shortage is recorded per attempt. It never releases custody.
    attempts.push({
      stop: e.stop,
      outcome: e.outcome,
      note: e.note,
      proof: !!e.evidenceId,
      lines: rest.map((expected, i) => ({
        expected,
        processed: e.quantities[i],
        remaining: expected - e.quantities[i],
        damaged: e.outcome === 'DAMAGED' ? (e.damaged?.[i] ?? null) : 0,
        missing: e.outcome === 'MISSING' ? expected - e.quantities[i] : 0,
      })),
    });
    const counts = onboard.get(e.stop.slice(1))!;
    e.quantities.forEach((n, i) => {
      counts[i] += pick ? n : -n;
      const line = inventory.find((j) => j.id === e.stop.slice(1))!.lines[i];
      if (pick) line.loaded += n;
      else line.delivered += n;
      line.onboard = counts[i];
      line.outstanding = line.expected - line.delivered;
      if (e.outcome === 'DAMAGED') {
        const field = pick ? 'pickupDamage' : 'deliveryDamage';
        // Historic reports without counts must remain unknown.
        line[field] = line[field] === null || !e.damaged ? null : line[field] + e.damaged[i];
      }
    });
    if (complete) next++;
  }
  const actualKg = jobs.reduce(
    (n, j) => n + onboard.get(j.id)!.reduce((m, q, i) => m + q * (j.shipment?.lines[i].kg ?? j.weightKg), 0),
    0,
  );
  return {
    next,
    remaining: remaining(),
    attempts,
    actualKg,
    inventory,
    availableKg: payloadKg === null ? null : payloadKg - actualKg,
  };
}

// Keep the first job as an explicit anchor. All subsets are previews, never a release of another job.
export function combinations(unit: Capacity, jobs: Job[], opts: SearchOptions = {}) {
  if (!jobs.length) return [];
  if (jobs.length > 5) throw new RangeError('CANDIDATES');
  const mandatory = new Set([jobs[0].id, ...(opts.onboard ?? []), ...(opts.fixed ?? []).map((k) => k.slice(1))]);
  const optional = jobs.filter((j) => !mandatory.has(j.id));
  const result = [];
  for (let mask = 0; mask < 2 ** optional.length; mask++) {
    const picked = jobs.filter((j) => mandatory.has(j.id) || Boolean(mask & (1 << optional.indexOf(j))));
    const s = optimise(unit, picked, { ...opts, order: undefined, limit: Math.min(24, opts.limit ?? 24) });
    result.push({
      ids: picked.map((j) => j.id),
      order: s.best?.order ?? [],
      checked: s.checked,
      partial: s.partial,
      rejected: s.best ? [] : s.rejected,
      profit: s.best?.economics.profit ?? null,
      revenue: s.best?.economics.revenue ?? null,
      currency: s.best?.economics.currency ?? null,
      peakKg: s.best ? Math.max(...s.best.stops.map((x) => x.after.kg)) : null,
    });
  }
  const baseline = result[0];
  return result.map((r) => {
    const comparable = r.profit !== null && baseline.profit !== null && baseline.currency === r.currency;
    return { ...r, delta: comparable ? money(decimal(r.profit!).sub(baseline.profit!)) : null };
  });
}

// Declared light drawbar assembly, freight in the trailer only. Never sum the two payload ratings.
export function drawbarPayload(
  motor: { space?: Space; maxGrossKg?: number | null; maxCombinationKg?: number | null },
  attachment: { space?: Space; maxGrossKg?: number | null; payloadKg: number | null },
) {
  const m = motor.space,
    t = attachment.space;
  const head = m?.operatingTareKg,
    tail = t?.operatingTareKg;
  if (
    !m?.couplingRef ||
    m.couplingRef !== t?.couplingRef ||
    !head ||
    !tail ||
    !m.maxTowKg ||
    !motor.maxCombinationKg ||
    !motor.maxGrossKg ||
    head >= motor.maxGrossKg ||
    motor.maxGrossKg > 3500 ||
    !attachment.maxGrossKg ||
    !attachment.payloadKg ||
    attachment.maxGrossKg > m.maxTowKg ||
    !t.axleLimitsKg ||
    !m.axleLimitsKg ||
    t.maxTowKg ||
    !t.externalMm ||
    !m.externalMm
  )
    return null;
  if (m.axleLimitsKg.reduce((a, b) => a + b, 0) < head) return null;
  const kg = Math.min(
    attachment.payloadKg,
    attachment.maxGrossKg - tail,
    motor.maxCombinationKg - head - tail,
    t.axleLimitsKg.reduce((a, b) => a + b, 0) - tail,
  );
  return kg > 0 ? kg : null;
}

// Joint insertion is a feasibility screen, never a price quote or reservation.
export function jointInsertions(
  unit: Capacity,
  committed: Job[],
  extras: Omit<Job, 'price'>[],
  opts: Pick<SearchOptions, 'fixed' | 'start' | 'nextJobAt' | 'deadlineReached'>,
) {
  const groups: { ids: string[]; order: string[]; peakKg: number; review: string[]; end: number }[] = [];
  const pool = extras.slice(0, 8);
  const max = Math.min(5 - committed.length, pool.length);
  let checked = 0,
    partial = extras.length > pool.length && max >= 2;
  const budget = 720;
  // Interleave group sizes so one large, difficult subset cannot consume the entire search.
  const subsets: number[][] = [];
  for (let mask = 1; mask < 1 << pool.length; mask++) {
    const indices = pool.map((_, i) => i).filter((i) => mask & (1 << i));
    if (indices.length >= 2 && indices.length <= max) subsets.push(indices);
  }
  const queues = Array.from({ length: Math.max(0, max - 1) }, (_, i) =>
    subsets.filter((x) => x.length === max - i),
  );
  while (queues.some((q) => q.length)) {
    for (const queue of queues) {
      const indices = queue.shift();
      if (!indices) continue;
      if (checked >= budget || opts.deadlineReached?.()) {
        partial = true;
        break;
      }
      const added = indices.map((i) => pool[i]);
      const search = optimise(unit, [...committed, ...added], { ...opts, limit: Math.min(90, budget - checked) });
      checked += search.checked;
      partial ||= search.partial;
      const r = search.best;
      if (r)
        groups.push({
          ids: added.map((x) => x.id),
          order: r.order,
          peakKg: Math.max(...r.stops.map((x) => x.after.kg)),
          review: r.review,
          end: r.end,
        });
    }
    if (checked >= budget || opts.deadlineReached?.()) {
      partial ||= queues.some((q) => q.length);
      break;
    }
  }
  groups.sort((a, b) => b.ids.length - a.ids.length || a.end - b.end || a.peakKg - b.peakKg);
  return { groups: groups.slice(0, 5), checked, partial: partial || groups.length > 5 };
}

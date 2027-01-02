import { enforce } from './billing-policy';
import { assignedDriver } from './driver-access';
import { progress, manifestCommand } from './manifest-execution';
import { Body, Controller, Get, NotFoundException, Param, Post, Query, Req } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  acknowledgementSchema,
  driverTask,
  driverStop,
  financeCurrency,
  routeCalculateRequestSchema,
  type RoadReview,
  idSchema,
  manifestView,
  insertionScan,
  scanRequest,
  publicMarketTerms,
  marketTerms,
  marketBidTerms,
  pageQuerySchema,
  planAction,
  planRequest,
  roadReview,
  roadReviewRequest,
  reorderRequest,
  reorderResult,
  type RoadReviewRequest,
  registeredTechnical,
  type PlanAction,
  type PlanRequest,
} from '@freightos/contracts';
import { rankReviewed, sameDeliveryEnd } from './manifest-ranking';
import { ledgerTotals } from './finance-ledger';
import { resolveProfile } from './finance-profiles';
import {
  remainingScenario,
  allocateMultiStopPartialLoads,
  allocatePlanCost,
  allocatePostedCosts,
  money,
  costManifest,
  decimal,
} from '@freightos/cpie';
import {
  drawbarPayload,
  combinations,
  optimise,
  jointInsertions,
  type Job,
  type Capacity,
} from '@freightos/matching';
import { buildTruckRouteProfile, commercialScope } from '@freightos/routing';
import type { Prisma, PlanState, TripStatus } from '@prisma/client';
import { z } from 'zod';
import { RoutingService } from './routing';
import { OrganizationAccess } from './authorization';
import { AuditLogs } from './audit-logs';
import { SchemaPipe, type ApiRequest } from './http';
import { canonical, json } from './finance-estimates';
import { availableListing, marketActor, pilotActor, notice } from './marketplace-access';
import { Contract } from './openapi';
import { operationConflict, OperationsStore } from './operations-store';
import { verifyAssignment, usesVehicle, runningTrip, openTrip } from './trip-rules';

type Tx = Prisma.TransactionClient;
const include = {
  events: { orderBy: { version: 'asc' } },
  trip: { include: { financeEntries: { where: { reversedAt: null } } } },
} as const;
type Row = Prisma.SharedPlanGetPayload<{ include: typeof include }>;
const scoped = { auth: true, scoped: true };
function fail(code: string): never {
  return operationConflict(code, 'Plan, zaman veya yük bilgilerini kontrol edin.');
}

async function calculate(tx: Tx, organizationId: string, input: PlanRequest) {
  const { vehicleId, driverId, trailerId, bookingIds } = input;
  const vehicle = await tx.vehicle.findFirst({ where: { organizationId, id: vehicleId } });
  const trailer = trailerId ? await tx.vehicle.findFirst({ where: { organizationId, id: trailerId } }) : null;
  const driver = await tx.driver.findFirst({ where: { organizationId, id: driverId } });
  const rows = await tx.transportBooking.findMany({
    where: { carrierId: organizationId, id: { in: bookingIds }, status: 'CONFIRMED' },
    include: { listing: { select: { organizationId: true, status: true, version: true } }, freight: true },
  });
  if (!vehicle || !driver || (trailerId && !trailer) || rows.length !== bookingIds.length)
    throw new NotFoundException();
  if (
    vehicle.type === 'TRAILER' ||
    (!trailer && vehicle.type === 'TRACTOR') ||
    (trailer && trailer.type !== 'TRAILER')
  )
    fail('COMBINATION');
  const motor = registeredTechnical.parse(vehicle.registeredTechnical ?? {});
  const cargo = trailer ? registeredTechnical.parse(trailer.registeredTechnical ?? {}) : motor;
  const unit = trailer ?? vehicle;
  const space = cargo.space;
  const tare = motor.space?.operatingTareKg;
  const drawbar = !!trailer && vehicle.type !== 'TRACTOR';
  const towCapacity = drawbar ? drawbarPayload(motor, { ...cargo, payloadKg: unit.payloadKg }) : null;
  if (drawbar && (!towCapacity || !['BE', 'C1E', 'CE'].includes(driver.licenseClass.toUpperCase())))
    fail('DRAWBAR');
  if (trailer && !drawbar && space?.couplingRef) fail('COMBINATION');
  const capacity: Capacity = {
    combined: !!trailer,
    space,
    volumeM3: unit.volumeM3,
    pallets: unit.pallets,
    payloadKg: drawbar
      ? towCapacity
      : unit.payloadKg === null
        ? null
        : Math.min(unit.payloadKg, vehicle.payloadKg ?? unit.payloadKg),
    tareKg: trailer ? (tare && space?.operatingTareKg ? tare + space.operatingTareKg : null) : (tare ?? null),
    grossKg: trailer ? motor.maxCombinationKg : motor.maxGrossKg,
  };
  if (
    (vehicle.type === 'TRACTOR' && ['B', 'BE', 'C1', 'C', 'C1E'].includes(driver.licenseClass.toUpperCase())) ||
    (motor.maxGrossKg && motor.maxGrossKg > 7500 && ['C1', 'C1E'].includes(driver.licenseClass.toUpperCase())) ||
    (motor.maxGrossKg && motor.maxGrossKg > 3500 && ['B', 'BE'].includes(driver.licenseClass.toUpperCase()))
  )
    fail('LICENSE_CLASS');
  const ordered = bookingIds.map((id) => rows.find((r) => r.id === id)!);
  const jobs: Job[] = ordered.map((r) => {
    const snapshot = r.snapshot as { listing: unknown; terms: unknown };
    const l = marketTerms.parse(snapshot.listing),
      bid = marketBidTerms.parse(snapshot.terms);
    if (
      !r.freight ||
      r.freight.status !== 'ACTIVE' ||
      r.listing.status !== 'BOOKED' ||
      r.listingVersion !== r.listing.version ||
      r.freight.weightKg !== l.weightKg
    )
      fail('BOOKING_CHANGED');
    if (
      [l.vehicleType, bid.vehicleType].some((v) => v && v !== vehicle.type) ||
      [l.trailerKind, bid.trailerKind].some((t) => t && (!trailer || t !== cargo.trailerKind))
    )
      fail('BODY');
    const p = Date.parse(bid.pickupAt),
      d = Date.parse(bid.deliveryAt);
    if (
      p < Date.parse(l.pickup.start) ||
      p > Date.parse(l.pickup.end) ||
      d < Date.parse(l.delivery.start) ||
      d > Date.parse(l.delivery.end)
    )
      fail('WINDOW');
    return {
      id: r.id,
      title: l.title,
      from: l.originCity,
      to: l.destinationCity,
      pickup: [p, p],
      delivery: [d, d],
      price: bid.price,
      currency: bid.currency,
      taxBasis: bid.taxBasis,
      shipment: l.shipment,
      mode: l.mode,
      weightKg: l.weightKg,
      volumeM3: l.volumeM3,
      pallets: l.pallets,
      adr: l.adr,
      temperatureC: l.temperatureC,
    };
  });
  const search = optimise(capacity, jobs, { order: input.order });
  const earliest = Math.min(...jobs.map((j) => j.pickup[0]));
  const starts = new Date(input.origin?.departureAt ?? earliest);
  if (starts.getTime() > earliest) fail('START_WINDOW');
  const ends = new Date(Math.max(...jobs.map((j) => j.delivery[0] + (j.shipment?.deliveryMinutes ?? 0) * 60000)));
  const following = await tx.trip.findFirst({
    where: { organizationId, vehicleId, status: 'PLANNED', plannedPickup: { gte: ends } },
    orderBy: [{ plannedPickup: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      version: true,
      plannedPickup: true,
      snapshot: true,
      manifest: { select: { snapshot: true } },
    },
  });
  const dispatch = (following?.manifest?.snapshot as { input?: PlanRequest } | undefined)?.input?.origin;
  const place = following?.snapshot as { originCity: string; originCountry: string } | undefined;
  const nextTrip =
    following && place
      ? {
          id: following.id,
          version: following.version,
          dueAt: following.plannedPickup.toISOString(),
          gapMinutes: (+following.plannedPickup - +ends) / 60000,
          city: dispatch?.city ?? place.originCity,
          country: dispatch?.country ?? place.originCountry,
          ...(dispatch ? { addressLine: dispatch.addressLine } : {}),
        }
      : undefined;
  const profiles = drawbar
    ? null
    : search.best?.stops.map((s) =>
        buildTruckRouteProfile({
          vehicleId,
          trailerId,
          vehicleType: vehicle.type,
          tractorCurbKg: tare,
          trailerCurbKg: trailer ? space?.operatingTareKg : null,
          tractorMaxGrossKg: motor.maxGrossKg,
          technicalMaxCombinationKg: motor.maxCombinationKg,
          payloadKg: s.after.kg,
          totalLengthMm: !trailer ? space?.externalMm?.[0] : null,
          totalWidthMm: !trailer ? space?.externalMm?.[1] : null,
          totalHeightMm: !trailer ? space?.externalMm?.[2] : null,
          axleCount: !trailer ? space?.axleLimitsKg?.length : null,
          euroClass: motor.space?.euroClass,
          co2Class: motor.space?.co2Class,
          fuelEnergyType: motor.energy,
        }),
      );
  const countries = new Set(ordered.flatMap((r) => [r.freight!.originCountry, r.freight!.destinationCountry]));
  if (input.origin) countries.add(input.origin.country);
  const rules = [...countries].sort().map((country) => ({
    country,
    ...commercialScope({
      country,
      day: starts.toISOString().slice(0, 10),
      motorKg: motor.maxGrossKg,
      combinationKg: capacity.grossKg ?? null,
      axles: trailer ? undefined : space?.axleLimitsKg?.length,
      wheelbaseMm: space?.wheelbaseMm,
      heightMm: trailer ? undefined : (space?.externalMm?.[2] ?? motor.heightMm ?? undefined),
      operation: countries.size > 1 ? 'INTERNATIONAL' : 'DOMESTIC',
    }),
  }));
  const rateProfile = input.rates
    ? await resolveProfile(tx, {
        organizationId,
        vehicleId,
        kind: 'CONSUMPTION',
        day: starts.toISOString().slice(0, 10),
      })
    : null;
  const candidate = rateProfile?.data.kind === 'CONSUMPTION' ? rateProfile.data.configuration : null;
  const energyProfile =
    candidate &&
    !motor.space?.powertrain &&
    motor.energy === candidate.energy &&
    candidate.configuration === (trailer ? 'TRACTOR_TRAILER' : vehicle.type)
      ? { curve: candidate, id: rateProfile!.row.id, version: rateProfile!.row.version }
      : null;
  if (input.rates && jobs.some((j) => j.currency !== input.rates?.currency || j.taxBasis !== input.rates.taxBasis))
    fail('INCOMPARABLE');
  const snapshot = {
    ...(nextTrip ? { nextTrip } : {}),
    ...(input.rates ? { energyProfile } : {}),
    input,
    comparisons: jobs.length > 1 ? combinations(capacity, jobs) : [],
    jobs,
    search,
    capacity,
    profiles,
    rules,
    provider: 'UNAVAILABLE',
    versions: [vehicle, driver, trailer, ...ordered.map((r) => r.freight)].map(
      (x) => x?.updatedAt.toISOString() ?? null,
    ),
  };
  return { snapshot, ordered, vehicle, trailer, driver, starts, ends };
}
type Approved = Awaited<ReturnType<typeof calculate>>['snapshot'];
type Snapshot = Approved & { roads?: RoadReview; itinerary?: NonNullable<Approved['search']['best']>['stops'] };
function revisionBase(s: Snapshot) {
  const { roads, itinerary, ...base } = s;
  return { roads, itinerary, base };
}
function price(s: Snapshot, offset = 0) {
  const { roads, energyProfile, input, jobs, search } = s;
  if (
    !input.rates ||
    !energyProfile ||
    roads?.source !== 'LIVE_PROVIDER' ||
    roads.blocked ||
    !search.best ||
    roads.legs.length + offset !== search.best.stops.length ||
    roads.legs.some((l) => !l.provider || l.status !== 'VERIFIED_TRUCK_ROUTE')
  )
    return null;
  const stops = (s.itinerary ?? search.best.stops).slice(offset);
  const costManifestBasis =
    input.allocationBasis === 'VOLUME_M3' || input.allocationBasis === 'PALLETS' || input.allocationBasis === 'LDM'
      ? input.allocationBasis
      : input.allocationBasis === 'PLANNED_LDM_KM'
        ? 'LDM'
        : 'WEIGHT';
  const result = costManifest(
    jobs,
    input.rates,
    energyProfile.curve,
    roads.legs.map((leg, i) => ({
      ...leg,
      day: i
        ? new Date(stops[i - 1].departure).toISOString().slice(0, 10)
        : (input.origin?.departureAt ?? roads.checkedAt).slice(0, 10),
    })),
    {
      payloadKg: s.capacity.payloadKg,
      durationMinutes: input.origin
        ? (stops.at(-1)!.departure - Date.parse(input.origin.departureAt)) / 60000
        : null,
      allocationBasis: costManifestBasis,
    },
  );
  if (!result || offset) return result;
  const allocation = allocatePlanCost(result.cost!, jobs, input.allocationBasis, search.best.order, roads);
  const partial = allocateMultiStopPartialLoads({
    jobs: jobs.map((j) => ({ ...j, revenue: j.price, directCost: '0.00' })),
    commonCost: result.cost!,
    basis: input.allocationBasis ?? 'WEIGHT',
    order: search.best.order,
    roads,
  });
  return {
    ...result,
    allocation,
    estimate: {
      ...result.estimate,
      ...allocation,
      allocationFailureReason: partial.allocationReason,
      partialLoadEconomics: partial.loads,
    },
  };
}
function journal(row: Row, selected?: PlanAction['directCosts']) {
  const { jobs, search, input, roads } = row.snapshot as unknown as Snapshot;
  const entries =
    row.trip?.financeEntries.filter(
      (e) => (e.details as { classification: string }).classification === 'ECONOMIC',
    ) ?? [];
  const currency = financeCurrency.safeParse(search.best?.economics.currency);
  if (
    !currency.success ||
    !entries.some((e) => e.kind === 'COST') ||
    entries.some(
      (e) => e.currency !== currency.data || (e.details as { taxBasis?: string }).taxBasis !== jobs[0].taxBasis,
    )
  )
    return null;
  const totals = ledgerTotals(entries, currency.data, [], jobs[0].taxBasis === 'NET' ? 'NET' : 'GROSS');
  if ([...totals.warnings].some((w) => w !== 'FREIGHT_REVENUE_MISSING')) return null;
  const total = money(totals.knownCosts);
  const actualRevenue = totals.warnings.size ? null : money(totals.knownRevenue);
  const difference = actualRevenue ? money(totals.knownRevenue.sub(search.best!.economics.revenue!)) : null;
  const frozen = price(row.snapshot as unknown as Snapshot);
  const estimated = frozen?.cost;
  const costDifference = estimated ? money(totals.knownCosts.sub(estimated)) : null;
  const ids = entries.map((e) => e.id).sort();
  const prior = row.events
    .slice()
    .reverse()
    .find((e) => (e.detail as { ledger?: unknown }).ledger);
  const previous = (prior?.detail as { command?: PlanAction } | undefined)?.command?.directCosts ?? {};
  const costRows = entries.filter((e) => e.kind === 'COST');
  if (
    selected &&
    Object.entries(selected).some(
      ([entry, booking]) => !costRows.some((e) => e.id === entry) || !jobs.some((j) => j.id === booking),
    )
  )
    fail('INVALID_ALLOCATION');

  const costs = costRows.map((e) => {
    const bookingId = (selected ?? previous)[e.id];
    const amount = ledgerTotals([e], currency.data, [], jobs[0].taxBasis === 'NET' ? 'NET' : 'GROSS').knownCosts;

    return {
      id: e.id,
      amount: money(amount),
      bookingId,
      description: (e.details as { description?: string }).description ?? e.category,
    };
  });
  const allocation = allocatePostedCosts(total, costs, jobs, input.allocationBasis, search.best?.order, roads);
  const directByJob = new Map<string, ReturnType<typeof decimal>>();
  for (const c of costs) {
    if (!c.bookingId) continue;
    directByJob.set(c.bookingId, (directByJob.get(c.bookingId) ?? decimal(0)).add(c.amount));
  }
  const partial = allocateMultiStopPartialLoads({
    jobs: jobs.map((j) => ({ ...j, revenue: j.price, directCost: money(directByJob.get(j.id) ?? decimal(0)) })),
    commonCost: allocation.common,
    basis: input.allocationBasis ?? 'WEIGHT',
    order: search.best?.order,
    roads,
  });
  const settled = row.events.some(
    (e) => canonical((e.detail as { ledger?: { ids: string[] } }).ledger?.ids) === canonical(ids),
  );
  const profit = settled && actualRevenue !== null && allocation.unallocated === '0.00'
    ? totals.knownRevenue.sub(totals.knownCosts) : null;
  return {
    recordedProfit:profit?money(profit):null,
    profitDifference:profit && frozen?.profit ? money(profit.sub(frozen.profit)) : null,
    ids,
    total,
    actualRevenue,
    costDifference,
    difference,
    settled,
    basis: input.allocationBasis ?? 'WEIGHT',
    costs,
    ...allocation,
    allocationFailureReason: allocation.reason ?? null,
    partialLoadEconomics: partial.loads,
  };
}

function supersededProof(events: Row['events'], createdAt: Date) {
  return events.some(
    (e) =>
      e.occurredAt > createdAt &&
      (manifestCommand(e.detail)?.action === 'RESCHEDULE' || !!(e.detail as { reorder?: unknown }).reorder),
  );
}

function operationalStops(
  stops: NonNullable<Snapshot['itinerary']>,
  redirects: ReturnType<typeof progress>['redirects'],
) {
  return stops.map((stop) => {
    const target = redirects[stop.key];
    if (!target) return stop;
    const arrival = Date.parse(target.retryAt);
    return { ...stop, site: target.city, arrival, departure: arrival + (stop.departure - stop.arrival) };
  });
}
function latestReview(row: Row) {
  return (
    row.events.at(-1)?.detail as
      | {
          routeReview?: {
            active?: { origin: NonNullable<PlanRequest['origin']>; offset: number };
            checkedAt: string;
          };
        }
      | undefined
  )?.routeReview;
}
function show(row: Row) {
  const { jobs, search, roads } = row.snapshot as unknown as Snapshot;
  const best = search.best;
  const snapshot = row.snapshot as unknown as Snapshot;
  const priced = price(snapshot);
  const state = progress(row);
  const last = latestReview(row);
  const activeReview =
    row.state === 'RUNNING' && last?.active && last.active.offset === state.next
      ? {
          ...last.active,
          roads: roadReview.parse(last),
          expired: Date.now() - Date.parse(last.checkedAt) > 900000,
        }
      : undefined;
  let remaining =
    !activeReview &&
    row.state === 'RUNNING' &&
    roads?.source === 'LIVE_PROVIDER' &&
    !roads.blocked &&
    roads.legs.length === best?.stops.length &&
    roads.legs.every((l) => l.provider)
      ? remainingScenario(
          roads.legs,
          state,
          priced && snapshot.input.rates
            ? { energy: priced.estimate.legs, otherPerKm: snapshot.input.rates.otherPerKm }
            : undefined,
        )
      : null;
  if (
    activeReview &&
    !activeReview.expired &&
    activeReview.roads.source === 'LIVE_PROVIDER' &&
    !activeReview.roads.blocked &&
    activeReview.roads.legs.every((l) => l.provider)
  ) {
    const { origin, offset, roads: updated } = activeReview;
    const revised = price({ ...snapshot, input: { ...snapshot.input, origin }, roads: updated }, offset);
    remaining = remainingScenario(
      updated.legs,
      { ...state, next: 0, scheduleChanged: false, interrupted: false },
      revised && snapshot.input.rates
        ? { energy: revised.estimate.legs, otherPerKm: snapshot.input.rates.otherPerKm }
        : undefined,
    );
  }
  return manifestView.parse({
    ...row,
    lastScan: (row.events.at(-1)?.detail as { candidateScan?: unknown } | undefined)?.candidateScan,
    activeReview,
    roads,
    nextTrip: (row.snapshot as unknown as Snapshot).nextTrip,
    allocationBasis: snapshot.input.allocationBasis ?? 'WEIGHT',
    weights: snapshot.input.weights,
    objective: (row.snapshot as unknown as Snapshot).input.objective ?? 'PROFIT',
    origin: (row.snapshot as unknown as Snapshot).input.origin,
    regimes: Array.isArray((row.snapshot as unknown as Snapshot).rules)
      ? (row.snapshot as unknown as Snapshot).rules
      : [],
    expires: row.expires?.toISOString() ?? null,
    jobs,
    partial: search.partial,
    checked: search.checked,
    rejected: best ? [] : search.rejected,
    comparisons: (row.snapshot as unknown as Snapshot).comparisons,
    alternatives: search.alternatives.map((r) => r.order),
    rates: (row.snapshot as unknown as Snapshot).input.rates,
    review: (best?.review ?? []).filter((k) => {
      if (k === 'COST_UNKNOWN') return !priced;
      if (k === 'ROAD_UNAVAILABLE')
        return !roads || !roads.legs.length || roads.legs.some((l) => l.status !== 'VERIFIED_TRUCK_ROUTE');
      return true;
    }),
    stops: operationalStops(snapshot.itinerary ?? best?.stops ?? [], state.redirects),
    reordered: !!snapshot.itinerary,
    approvedOrder: best?.order,
    ...(best ?? search.baseline).economics,
    ...priced,
    ...state,
    remainingScenario: remaining,
    ledger: journal(row),
  });
}

// Compare only actually reviewed orders from this tenant page. A subset remains conditional until reviewed.
function compareReviewed(rows: Row[]) {
  const now = Date.now();
  const views = rows.map(show);
  const pool = rows.flatMap((row, i) => {
    const s = row.snapshot as unknown as Snapshot,
      v = views[i];
    if (
      !s.roads ||
      s.roads.blocked ||
      !v.profit ||
      (s.nextTrip && s.roads.positioning?.status !== 'VERIFIED_TRUCK_ROUTE') ||
      !s.input.rates ||
      row.state !== 'DRAFT' ||
      now - Date.parse(s.roads.checkedAt) > 900000 ||
      row.starts.getTime() <= now ||
      s.roads.legs.some((l) => l.status !== 'VERIFIED_TRUCK_ROUTE' || !l.provider)
    )
      return [];
    return [
      {
        s,
        v,
        key: canonical([
          s.nextTrip,
          s.input.origin,
          s.input.vehicleId,
          s.input.trailerId,
          s.input.driverId,
          s.input.rates,
          s.versions.slice(0, 3),
          s.energyProfile,
          s.search.algorithm,
          s.roads.legs[0].provider,
          row.starts.toISOString(),
        ]),
      },
    ];
  });
  for (const { s, v, key } of pool) {
    const found = v.comparisons?.map((c) => {
      // A shared final booking also fixes its signed address, time and service duration.
      c.differentEnd = !sameDeliveryEnd(v.comparisons?.[0]?.order ?? [], c.order);
      if (c.differentEnd) return null;
      const option = pool.find(
        (p) =>
          key === p.key &&
          canonical(c.order) === canonical(p.s.search.best?.order) &&
          canonical(c.ids.map((id) => s.jobs.find((j) => j.id === id))) === canonical(p.s.jobs) &&
          c.ids.every((id, i) => s.versions[3 + s.input.bookingIds.indexOf(id)] === p.s.versions[3 + i]),
      );
      const legs = option?.s.roads?.legs;
      if (!legs?.length || legs.some((l) => l.km === null || l.provider !== legs[0].provider)) return null;
      c.profitPerDay = option?.v.estimate?.profitPerDay;
      c.utilisation = option?.v.estimate?.utilisation;
      c.distance = legs.reduce((sum, l) => sum + l.km!, 0);
      c.emptyKm = legs.reduce((sum, l) => sum + (l.payloadKg === 0 ? l.km! : 0), 0);
      return option?.v.profit ?? null;
    });
    if (!found) continue;
    for (const [i, c] of (v.comparisons ?? []).entries()) {
      c.profit = found[i];
      c.delta = found[i] !== null && found[0] !== null ? money(decimal(found[i]!).sub(found[0])) : null;
    }
    rankReviewed(v.comparisons ?? [], v.objective, v.weights);
  }
  return views;
}

@Controller('manifests')
export class ManifestController {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    private readonly routing: RoutingService,
  ) {}

  @Get()
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, query: pageQuerySchema, result: manifestView.array() })
  async list(@Req() req: ApiRequest, @Query(new SchemaPipe(pageQuerySchema)) q: z.infer<typeof pageQuerySchema>) {
    return this.store.write(req, 'marketplace-book', async (tx) => {
      const { organizationId } = await pilotActor(tx, req, 'carrier');
      return compareReviewed(
        await tx.sharedPlan.findMany({
          where: { organizationId },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          take: q.limit,
          skip: (q.page - 1) * q.limit,
          include,
        }),
      );
    });
  }

  @Get('driver/tasks')
  @OrganizationAccess('driver-tasks')
  @Contract({ ...scoped, result: driverTask.array() })
  tasks(@Req() req: ApiRequest) {
    return this.store.write(req, 'driver-tasks', async (tx, organizationId) => {
      const driverId = await assignedDriver(tx, req);
      const rows = await tx.sharedPlan.findMany({
        where: {
          organizationId,
          driverId,
          state: 'RUNNING',
          trip: { driverId, status: { in: ['LOADING', 'IN_TRANSIT'] } },
        },
        orderBy: { starts: 'asc' },
        include: {
          events: { orderBy: { version: 'asc' } },
          trip: {
            select: {
              epodRecords: {
                where: { isCurrent: true, recordedById: req.scope!.userId },
                select: {
                  id: true,
                  createdAt: true,
                  stopSequence: true,
                  deliveryStatus: true,
                  deliveredQuantity: true,
                  damagedQuantity: true,
                  reservations: true,
                },
              },
            },
          },
          bookings: { select: { booking: { select: { id: true, snapshot: true } } } },
        },
      });
      return rows.map((row) => {
        const { next, remaining, actualKg, interrupted, retryAt, redirects } = progress(row);
        const saved = row.snapshot as unknown as Snapshot;
        const stops = operationalStops(saved.itinerary ?? saved.search.best!.stops, redirects).map(
          ({ key, arrival }) => {
            const booking = row.bookings.find((b) => b.booking.id === key.slice(1))!.booking;
            const l = marketTerms.parse((booking.snapshot as { listing: unknown }).listing);
            const dest = redirects[key];
            const pickup = key.startsWith('P');
            return {
              key,
              arrival,
              title: l.title,
              city: dest?.city ?? (pickup ? l.originCity : l.destinationCity),
              country: dest?.country ?? (pickup ? l.originCountry : l.destinationCountry),
              address: dest?.addressLine ?? (pickup ? l.originAddress : l.destinationAddress),
              lines: l.shipment?.lines.map((line) => line.unit) ?? ['PIECE'],
            };
          },
        );
        // Recover a driver's pending proof after reload, never a prior attempt or a superseded destination.
        const pending = row.trip?.epodRecords.find((p) => p.stopSequence === next + 1);
        const proof =
          pending &&
          !supersededProof(row.events, pending.createdAt) &&
          !row.events.some((e) => manifestCommand(e.detail)?.event?.evidenceId === pending.id)
            ? {
                id: pending.id,
                deliveryStatus: pending.deliveryStatus,
                deliveredQuantity: pending.deliveredQuantity,
                damagedQuantity: pending.damagedQuantity,
                reservations: pending.reservations,
              }
            : undefined;
        return driverTask.parse({
          proof,
          id: row.id,
          tripId: row.tripId,
          version: row.version,
          next,
          remaining,
          actualKg,
          interrupted,
          retryAt,
          stops,
        });
      });
    });
  }

  @Post(':id/driver-stop')
  @OrganizationAccess('driver-tasks')
  @Contract({ ...scoped, body: driverStop, result: acknowledgementSchema })
  async driverEvent(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(idSchema)) id: string,
    @Body(new SchemaPipe(driverStop)) input: z.infer<typeof driverStop>,
  ) {
    await this.change(req, id, { ...input, action: 'STOP' });
    return { status: 'accepted' };
  }

  @Get(':id/candidates')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, result: insertionScan })
  async candidates(@Req() req: ApiRequest, @Param('id', new SchemaPipe(idSchema)) id: string) {
    return this.scanCandidates(req, id);
  }

  @Post(':id/candidates')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, body: scanRequest, result: insertionScan })
  async saveCandidates(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(idSchema)) id: string,
    @Body(new SchemaPipe(scanRequest)) body: z.infer<typeof scanRequest>,
  ) {
    return this.scanCandidates(req, id, body.version);
  }

  private scanCandidates(req: ApiRequest, id: string, version?: number) {
    return this.store.write(req, 'marketplace-book', async (tx, organizationId) => {
      await marketActor(tx, req, 'carrier');
      const row = await tx.sharedPlan.findFirst({ where: { organizationId, id, state: 'DRAFT' } });
      if (!row) throw new NotFoundException();
      if (version !== undefined && row.version !== version) fail('STALE_VERSION');
      const { base } = revisionBase(row.snapshot as unknown as Snapshot);
      const { snapshot, vehicle, trailer, driver, ordered, starts, ends } = await calculate(
        tx,
        organizationId,
        base.input,
      );
      if (canonical(base) !== canonical(snapshot) || !snapshot.search.best || snapshot.jobs.length >= 5)
        fail('STALE_PLAN');
      const fixed = snapshot.search.best.order;
      const now = new Date();
      if (starts <= now) fail('EXPIRED');
      if (
        [vehicle, driver, ...(trailer ? [trailer] : [])].some(
          (asset) => asset.archivedAt || asset.status !== 'AVAILABLE',
        )
      )
        fail('RESOURCE_UNAVAILABLE');
      // The draft must fit in one free interval, including any extension by the suggested job.
      // Adjacent assignments may touch. An expired hold cannot shorten this interval.
      const vehicleIds = trailer ? [vehicle.id, trailer.id] : [vehicle.id];
      const tripFilter = { organizationId, ...openTrip, OR: [{ driverId: driver.id }, usesVehicle(vehicleIds)] };
      const holdFilter = {
        organizationId,
        state: 'RESERVED' as const,
        expires: { gt: now },
        OR: [{ driverId: driver.id }, { vehicleId: { in: vehicleIds } }, { trailerId: { in: vehicleIds } }],
      };
      const prior = await tx.trip.aggregate({
        where: { ...tripFilter, plannedPickup: { lte: starts } },
        _max: { plannedDelivery: true },
      });
      const next = await tx.trip.aggregate({
        where: { ...tripFilter, plannedPickup: { gt: starts } },
        _min: { plannedPickup: true },
      });
      const previousHold = await tx.sharedPlan.aggregate({
        where: { ...holdFilter, starts: { lte: starts } },
        _max: { ends: true },
      });
      const nextHold = await tx.sharedPlan.aggregate({
        where: { ...holdFilter, starts: { gt: starts } },
        _min: { starts: true },
      });
      const earliest = Math.max(
        +now,
        prior._max.plannedDelivery?.getTime() ?? 0,
        previousHold._max.ends?.getTime() ?? 0,
      );
      const latest = Math.min(
        next._min.plannedPickup?.getTime() ?? Infinity,
        nextHold._min.starts?.getTime() ?? Infinity,
      );
      if (earliest > +starts || latest < +ends) fail('RESOURCE_OVERLAP');
      const assigned = await tx.trip.findFirst({
        where: { organizationId, ...openTrip, freightId: { in: ordered.map((r) => r.freightId!) } },
        select: { id: true },
      });
      const held = await tx.sharedPlan.findFirst({
        where: {
          organizationId,
          bookings: { some: { bookingId: { in: base.input.bookingIds } } },
          OR: [
            { state: 'RESERVED', expires: { gt: now } },
            { state: { in: ['CONFIRMED', 'RUNNING', 'DELIVERED', 'COMPLETED'] } },
          ],
        },
        select: { id: true },
      });
      if (assigned || held) fail('FREIGHT_ASSIGNED');
      const ceiling = Number.isFinite(latest) ? latest : undefined;
      const candidates = await tx.marketplaceListing.findMany({
        where: {
          ...availableListing(organizationId, now),
          mode: 'LTL',
          ...(ceiling ? { pickupStart: { lt: new Date(ceiling) } } : {}),
        },
        select: { id: true, version: true, terms: true },
        orderBy: [{ pickupStart: 'asc' }, { id: 'asc' }],
        take: 21,
      });
      const items: z.infer<typeof insertionScan>['items'] = [];
      const pool: Omit<Job, 'price'>[] = [];
      const deadline = Date.now() + 350;
      let orders = 0,
        partial = candidates.length > 20;
      for (const candidate of candidates.slice(0, 20)) {
        if (Date.now() >= deadline) {
          partial = true;
          break;
        }
        const l = publicMarketTerms.parse(candidate.terms);
        const { price: asking, ...unpriced } = l;
        void asking;
        const job: Omit<Job, 'price'> = {
          ...unpriced,
          id: candidate.id,
          from: l.originCity,
          to: l.destinationCity,
          pickup: [Date.parse(l.pickup.start), Date.parse(l.pickup.end)],
          delivery: [Date.parse(l.delivery.start), Date.parse(l.delivery.end)],
        };
        // Never use an asking price as confirmed revenue.
        const wrongUnit =
          (l.vehicleType && l.vehicleType !== vehicle.type) ||
          (l.trailerKind &&
            (!trailer ||
              l.trailerKind !== registeredTechnical.parse(trailer.registeredTechnical ?? {}).trailerKind));
        const result = wrongUnit
          ? null
          : optimise(snapshot.capacity, [...snapshot.jobs, job], {
              fixed,
              limit: 45,
              start: snapshot.input.origin ? +starts : earliest,
              nextJobAt: ceiling,
              deadlineReached: () => Date.now() >= deadline,
            });
        orders += result?.checked ?? 0;
        if (result?.partial) partial = true;
        const best = result?.best;
        if (best) pool.push(job);
        items.push({
          id: candidate.id,
          version: candidate.version,
          title: l.title,
          from: l.originCity,
          to: l.destinationCity,
          pickupPosition: best ? best.order.indexOf('P' + candidate.id) + 1 : null,
          deliveryPosition: best ? best.order.indexOf('D' + candidate.id) + 1 : null,
          peakKg: best ? Math.max(...best.stops.map((s) => s.after.kg)) : null,
          reasons: best ? best.review : (result?.rejected ?? ['BODY']),
        });
      }
      items.sort((a, b) => Number(a.peakKg === null) - Number(b.peakKg === null));
      const joint = jointInsertions(snapshot.capacity, snapshot.jobs, pool, {
        fixed,
        start: snapshot.input.origin ? +starts : earliest,
        nextJobAt: ceiling,
        deadlineReached: () => Date.now() >= deadline,
      });
      orders += joint.checked;
      partial ||= joint.partial;
      const summary = { checkedAt: now.toISOString(), checked: items.length, orders, partial };
      if (version !== undefined) {
        // Keep the versioned decision evidence without copying listing text or private addresses.
        const candidateScan = {
          ...summary,
          algorithm: snapshot.search.algorithm,
          fixed,
          earliest,
          ceiling,
          groups: joint.groups,
          limits: { jointOrders: 720, shortlist: 8, listings: 20, ordersPerListing: 45, milliseconds: 350 },
          candidates: items.map(({ id, version, pickupPosition, deliveryPosition, peakKg, reasons }) => ({
            id,
            version,
            pickupPosition,
            deliveryPosition,
            peakKg,
            reasons,
          })),
        };
        await tx.sharedPlan.update({
          where: { id, organizationId, version, state: 'DRAFT' },
          data: {
            version: { increment: 1 },
            events: { create: { version, actorId: req.scope!.userId, detail: json({ candidateScan }) } },
          },
        });
        await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      }
      return insertionScan.parse({
        groups: joint.groups,
        ...summary,
        items,
        planId: id,
        version: row.version + (version === undefined ? 0 : 1),
      });
    });
  }

  @Post()
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, body: planRequest, result: manifestView })
  create(@Req() req: ApiRequest, @Body(new SchemaPipe(planRequest)) input: PlanRequest) {
    return this.store.write(req, 'marketplace-book', async (tx, organizationId) => {
      await pilotActor(tx, req, 'carrier');
      const prior = await tx.sharedPlan.findUnique({ where: { id: input.id }, include });
      if (prior) {
        if (prior.organizationId !== organizationId) throw new NotFoundException();
        if (canonical((prior.snapshot as unknown as Snapshot).input) !== canonical(input)) fail('DUPLICATE');
        return show(prior);
      }
      const { snapshot, starts, ends } = await calculate(tx, organizationId, input);
      const { id, vehicleId, driverId, trailerId } = input;
      const row = await tx.sharedPlan.create({
        data: {
          id,
          organizationId,
          vehicleId,
          driverId,
          trailerId,
          starts,
          ends,
          snapshot: json(snapshot),
          bookings: { create: input.bookingIds.map((bookingId) => ({ bookingId })) },
        },
        include,
      });
      await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return show(row);
    });
  }

  @Post(':id/reorder')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, body: reorderRequest, result: reorderResult })
  reorder(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(idSchema)) id: string,
    @Body(new SchemaPipe(reorderRequest)) body: z.infer<typeof reorderRequest>,
  ) {
    return this.store.write(req, 'marketplace-book', async (tx, organizationId) => {
      const { userId: actorId } = await pilotActor(tx, req, 'carrier');
      const row = await tx.sharedPlan.findFirst({ where: { id, organizationId, state: 'RUNNING' }, include });
      if (!row?.tripId || !row.trip) throw new NotFoundException();
      if (row.version !== body.version) fail('STALE_VERSION');
      const saved = row.snapshot as unknown as Snapshot;
      const { base } = revisionBase(saved);
      const { snapshot, ordered } = await calculate(tx, organizationId, base.input);
      if (canonical(base) !== canonical(snapshot) || !snapshot.search.best) fail('STALE_PLAN');
      const current = progress(row);
      const previous = saved.itinerary ?? snapshot.search.best.stops;
      const pending = previous.slice(current.next);
      if (
        current.interrupted ||
        pending.length < 2 ||
        pending[0].arrival < Date.now() ||
        (await tx.epodRecord.findFirst({
          where: { organizationId, tripId: row.tripId, stopSequence: { gt: current.next }, isCurrent: true },
          select: { id: true },
        }))
      )
        fail('INVALID_STOP');
      // Keep all accepted clock slots and the completed prefix. Only an operator
      // who has checked the revised appointments can apply the proposal.
      const finished = previous.slice(0, current.next);
      const onboard = finished.at(-1)?.onboard ?? [];
      if (Math.abs((finished.at(-1)?.after.kg ?? 0) - current.actualKg) > 1e-6) fail('INVALID_STOP');
      const jobs: Job[] = snapshot.jobs
        .filter((j) => pending.some((x) => x.key.slice(1) === j.id))
        .map((j) => {
          const booking = ordered.find((r) => r.id === j.id)!;
          const terms = marketTerms.parse((booking.snapshot as { listing: unknown }).listing);
          return {
            ...j,
            pickup: [Date.parse(terms.pickup.start), Date.parse(terms.pickup.end)],
            delivery: [Date.parse(terms.delivery.start), Date.parse(terms.delivery.end)],
          };
        });
      const result = optimise(snapshot.capacity, jobs, {
        onboard,
        firstStop: body.firstStop,
        slots: pending.map((x) => x.arrival),
        start: pending[0].arrival,
        nextJobAt: +row.ends,
        limit: 192,
      });
      const best = result.best;
      const preview = {
        stops: best?.stops ?? [],
        checked: result.checked,
        partial: result.partial,
        review: best?.review ?? result.rejected,
      };
      if (!body.confirm) return reorderResult.parse(preview);
      if (
        !best ||
        canonical(best.order) !== canonical(body.confirm.order) ||
        canonical(best.order) === canonical(pending.map((x) => x.key))
      )
        fail('ORDER');
      const itinerary = [...finished, ...best.stops];
      const input = base.input;
      for (const r of ordered) {
        if (!r.freightId) fail('BOOKING_CHANGED');
        await verifyAssignment(
          tx,
          organizationId,
          {
            vehicleId: input.vehicleId,
            driverId: input.driverId,
            trailerId: input.trailerId,
            freightId: r.freightId,
            status: 'PLANNED',
            plannedPickup: row.starts.toISOString(),
            plannedDelivery: row.ends.toISOString(),
            requiredEquipment: marketTerms.parse((r.snapshot as { listing: unknown }).listing).equipment,
            note: null,
          },
          row.tripId,
          current.actualKg,
          {
            sharedPlanId: id,
            enforceMandatoryDocuments:
              process.env.NODE_ENV === 'production' ||
              process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK === 'true',
          },
        );
        if (best.order.some((k) => k.slice(1) === r.id))
          await notice(tx, r.listing.organizationId, 'TRANSPORT_STATUS', r.id);
      }
      const last = itinerary.at(-1)!;
      const first = itinerary[0];
      await tx.trip.update({
        where: { id: row.tripId, version: row.trip.version },
        data: {
          version: { increment: 1 },
          snapshot: json({
            ...(row.trip.snapshot as object),
            originCity: first.site,
            destinationCity: last.site,
            originCountry: ordered.find((r) => r.id === first.key.slice(1))!.freight!.originCountry,
            destinationCountry: ordered.find((r) => r.id === last.key.slice(1))!.freight!.destinationCountry,
            weightKg: Math.max(...itinerary.map((s) => s.after.kg)),
          }),
        },
      });
      const updated = await tx.sharedPlan.update({
        where: { id, version: body.version },
        data: {
          version: { increment: 1 },
          snapshot: json({ ...saved, itinerary }),
          events: {
            create: {
              version: body.version,
              actorId,
              detail: json({
                reorder: {
                  previous: pending.map((x) => x.key),
                  slots: best.stops.map(({ key, arrival }) => ({ key, arrival })),
                  review: body.confirm.review,
                  algorithm: 'slots/1',
                  checked: result.checked,
                  partial: result.partial,
                },
              }),
            },
          },
        },
        include,
      });
      await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return reorderResult.parse({ ...preview, plan: show(updated) });
    });
  }

  // Never hold a database transaction across geocoding, routing or quota waits.
  @Post(':id/roads')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, body: roadReviewRequest, result: manifestView })
  async roads(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(idSchema)) id: string,
    @Body(new SchemaPipe(roadReviewRequest)) request: RoadReviewRequest,
  ) {
    const running = 'origin' in request;
    const eligible = running ? ('RUNNING' as const) : { in: ['DRAFT' as const, 'CONFIRMED' as const] };
    const original = await this.store.write(req, 'marketplace-book', async (tx, organizationId) => {
      await pilotActor(tx, req, 'carrier');
      const plan = await tx.sharedPlan.findFirst({
        where: { id, organizationId, state: eligible },
        include,
      });
      if (!plan) throw new NotFoundException();
      if (running && request.version !== plan.version) fail('STALE_VERSION');
      const { input } = plan.snapshot as unknown as Snapshot;
      const data = await calculate(tx, organizationId, input);
      const { roads: priorRoads, itinerary, base: saved } = revisionBase(plan.snapshot as unknown as Snapshot);
      if (canonical(data.snapshot) !== canonical(saved)) fail('STALE_PLAN');
      const prior = running ? latestReview(plan) : priorRoads;
      if (prior && Date.now() - Date.parse(prior.checkedAt) < 30000) fail('RECENT_ROUTE');
      const best = data.snapshot.search.best;
      if (!best) fail('ORDER');
      const state = progress(plan);
      const stops = operationalStops(itinerary ?? best.stops, state.redirects);
      const redirected = state.retryAt && state.redirects[stops[state.next]?.key];
      if (
        running &&
        ((state.interrupted && !redirected) ||
          !stops[state.next] ||
          (!redirected && Math.abs((stops[state.next - 1]?.after.kg ?? 0) - state.actualKg) > 1e-6))
      )
        fail('INVALID_STOP');
      if (running && Date.parse(request.origin.departureAt) < Date.now() - 300000) fail('START_WINDOW');
      const active = running
        ? { origin: request.origin, offset: state.next, actualKg: state.actualKg }
        : undefined;
      return { ...data, version: plan.version, active, stops, redirects: state.redirects };
    });
    const { snapshot, ordered, vehicle, version, active } = original;
    const origin = active?.origin ?? snapshot.input.origin;
    const offset = active?.offset ?? 0;
    const { input, search } = snapshot;
    const best = { ...search.best!, stops: original.stops };
    const status = await this.routing.getProviders(req);
    const provider = status.primaryProvider;
    const enabled =
      provider &&
      provider !== 'FIXTURE' &&
      status.providers.some((p) => p.capability.providerId === provider && p.capability.configured);
    const roads: RoadReview = {
      checkedAt: new Date().toISOString(),
      source: 'UNAVAILABLE',
      legs: [],
      blocked: false,
    };
    const point = (key: string) => {
      const target = original.redirects[key];
      if (target)
        return {
          kind: 'FULL_ADDRESS',
          city: target.city,
          country: target.country,
          addressLine: target.addressLine,
        };
      const item = ordered.find((r) => r.id === key.slice(1))!;
      const l = marketTerms.parse((item.snapshot as { listing: unknown }).listing);
      const pick = key[0] === 'P';
      const addressLine = pick ? l.originAddress : l.destinationAddress;
      return {
        kind: addressLine ? 'FULL_ADDRESS' : 'CITY_COUNTRY',
        city: pick ? l.originCity : l.destinationCity,
        country: pick ? l.originCountry : l.destinationCountry,
        addressLine: addressLine ?? undefined,
      };
    };
    const started = Date.now();
    let calls = 0;
    const chargeKeys = new Set<string>();
    // The next contract is a positioning constraint. Its approach is not invoiced to this manifest.
    const next = snapshot.nextTrip;
    const targets = [
      ...best.stops.map(({ key, arrival }) => ({ key, arrival })),
      ...(next ? [{ key: 'NEXT', arrival: Date.parse(next.dueAt) }] : []),
    ];
    for (const [i, stop] of targets.entries()) {
      if (i < offset) continue;
      const previous = i === offset ? undefined : best.stops[i - 1];
      const start = previous
        ? point(previous.key)
        : origin
          ? {
              kind: 'FULL_ADDRESS',
              city: origin.city,
              country: origin.country,
              addressLine: origin.addressLine,
              source: 'MANUAL_DISPATCH',
            }
          : vehicle.lastKnownCity && vehicle.lastKnownCountry
            ? { kind: 'CITY_COUNTRY', city: vehicle.lastKnownCity, country: vehicle.lastKnownCountry }
            : null;
      const departure = previous?.departure ?? (origin ? Date.parse(origin.departureAt) : started);
      const payloadKg = previous?.after.kg ?? active?.actualKg ?? 0;
      const leg: RoadReview['legs'][number] = {
        stop: stop.key,
        payloadKg,
        km: null,
        minutes: null,
        toll: null,
        fuelCost: null,
        provider: null,
        snapshotId: null,
        geometry: [],
        status: 'UNAVAILABLE',
      };
      if (stop.key === 'NEXT') roads.positioning = leg;
      else roads.legs.push(leg);
      if ((active || stop.key === 'NEXT') && departure >= stop.arrival) {
        if (active) roads.blocked = true;
        leg.status = 'NO_TRAVEL_WINDOW';
        continue;
      }
      if (input.trailerId && vehicle.type !== 'TRACTOR') {
        leg.status = 'UNSUPPORTED_COMBINATION';
        continue;
      }
      if (!enabled || !start || !best.economics.currency) continue;
      if (calls >= 10 || Date.now() - started > 20000) {
        leg.status = 'BUDGET';
        continue;
      }
      calls++;
      const result = await this.routing.calculate(
        req,
        routeCalculateRequestSchema.parse({
          vehicleId: input.vehicleId,
          trailerId: input.trailerId,
          driverId: input.driverId,
          payloadKg,
          pickupLocation: start,
          deliveryLocation:
            stop.key === 'NEXT' && next
              ? {
                  kind: next.addressLine ? 'FULL_ADDRESS' : 'CITY_COUNTRY',
                  city: next.city,
                  country: next.country,
                  addressLine: next.addressLine,
                }
              : point(stop.key),
          departureAt: new Date(departure).toISOString(),
          promisedDeliveryAt: new Date(stop.arrival).toISOString(),
          preferredProvider: provider,
          allowFallbackProvider: false,
          currency: best.economics.currency,
          persistSnapshot: true,
          objectives: ['FASTEST'],
          maxRecalculationIterations: 1,
        }),
      );
      leg.status = result.status;
      const alt = result.alternatives.find((a) => a.alternativeId === result.selectedAlternativeId);
      if (
        !alt ||
        result.dataSourceKind !== 'LIVE_PROVIDER' ||
        alt.dataSourceKind !== 'LIVE_PROVIDER' ||
        result.vehicleProfile.vehicleCategory !== vehicle.type ||
        alt.routeConfidence === 'UNAVAILABLE'
      )
        continue;
      roads.source = 'LIVE_PROVIDER';
      const late = departure + alt.totalCalendarMinutes * 60000 > stop.arrival;
      const exactTarget = stop.key !== 'NEXT' || (!!next?.addressLine && !!point(previous!.key).addressLine);
      if (alt.restrictions.violations.length || (late && exactTarget)) roads.blocked = true;
      const summary = alt.tollSummary;
      let comparable =
        summary.doubleCountCheckPassed &&
        summary.currency === best.economics.currency &&
        !summary.unknownTollKm &&
        !summary.missingCountries.length;
      for (const e of summary.events.filter((e) => !e.isParentSummary)) {
        if (chargeKeys.has(e.chargeKey) || ![snapshot.jobs[0].taxBasis, 'EXEMPT'].includes(e.taxBasis))
          comparable = false;
        chargeKeys.add(e.chargeKey);
      }
      if (!summary.events.length && decimal(summary.completeTotalAmount ?? '0').gt(0)) comparable = false;
      Object.assign(leg, {
        status: !exactTarget
          ? 'CITY_REVIEW'
          : late
            ? 'LATE'
            : alt.restrictions.violations.length
              ? 'RESTRICTED'
              : alt.routeConfidence,
        snapshotId: result.snapshotId,
        provider: result.providerUsed,
        km: alt.totalDistanceKm,
        minutes: alt.totalCalendarMinutes,
        toll: comparable ? summary.completeTotalAmount : null,
        fuelCost: alt.economicSummary?.fuelCost ?? null,
        geometry: alt.legs.map((l) => l.geometry),
      });
    }
    return this.store.write(req, 'marketplace-book', async (tx, organizationId) => {
      await pilotActor(tx, req, 'carrier');
      const current = await tx.sharedPlan.findFirst({
        where: { id, organizationId, version, state: eligible },
      });
      if (!current || canonical((await calculate(tx, organizationId, input)).snapshot) !== canonical(snapshot))
        fail('STALE_PLAN');
      const row = await tx.sharedPlan.update({
        where: { id, version },
        data: {
          ...(active ? {} : { snapshot: json({ ...snapshot, roads }) }),
          version: { increment: 1 },
          events: {
            create: {
              actorId: req.scope!.userId,
              version,
              detail: json({
                routeReview: active
                  ? { ...roads, active }
                  : {
                      ...roads,
                      legs: roads.legs.map((l) => ({ ...l, geometry: undefined })),
                      economics: price({ ...snapshot, roads }),
                    },
              }),
            },
          },
        },
        include,
      });
      await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return show(row);
    });
  }

  @Post(':id')
  @OrganizationAccess('marketplace-book')
  @Contract({ ...scoped, body: planAction, result: manifestView })
  change(
    @Req() req: ApiRequest,
    @Param('id', new SchemaPipe(idSchema)) id: string,
    @Body(new SchemaPipe(planAction)) cmd: PlanAction,
  ) {
    const driver = req.scope!.role === 'DRIVER';
    return this.store.write(req, driver ? 'driver-tasks' : 'marketplace-book', async (tx, organizationId) => {
      const { userId: actorId } = await pilotActor(tx, req, 'carrier');
      const driverId = driver ? await assignedDriver(tx, req) : undefined;
      const row = await tx.sharedPlan.findFirst({ where: { id, organizationId, driverId }, include });
      if (driver && (cmd.action !== 'STOP' || !row?.trip || row.trip.driverId !== driverId))
        throw new NotFoundException();
      if (!row) throw new NotFoundException();
      const { version, action, event } = cmd;
      if (row.version !== version) {
        if (
          row.events.some(
            (e) =>
              e.version === version &&
              canonical((e.detail as { command?: unknown }).command ?? e.detail) === canonical(cmd),
          )
        )
          return show(row);
        fail('STALE_VERSION');
      }
      if (driver && (row.state !== 'RUNNING' || !row.trip || !['LOADING', 'IN_TRANSIT'].includes(row.trip.status)))
        fail('INVALID_STATE');
      if (cmd.redirect && action !== 'RESCHEDULE') fail('INVALID_STOP');
      if (cmd.directCosts && action !== 'RECONCILE') fail('INVALID_ALLOCATION');
      if (!!cmd.retryAt !== (action === 'RESCHEDULE')) fail('INVALID_STOP');
      if (!!event !== (action === 'STOP')) fail('INVALID_STOP');
      const { input, search, jobs } = row.snapshot as unknown as Snapshot;
      let state: PlanState = row.state,
        tripId = row.tripId,
        expires = row.expires;
      const now = new Date();
      const move = async (status: TripStatus) => {
        const current = row!.trip!;
        await tx.trip.update({
          where: { id: current.id },
          data: {
            status,
            version: { increment: 1 },
            ...(status === 'LOADING' && { startedAt: now }),
            ...(status === 'DELIVERED' && { deliveredAt: now }),
            events: { create: { actorId, previous: current.status, next: status } },
          },
        });
        await this.audit.record(req, 'TRIP_STATUS_CHANGED', { resourceId: current.id }, tx);
      };
      if (action === 'UNASSIGN' && state === 'CONFIRMED' && tripId && row.trip?.status === 'PLANNED') {
        if (!cmd.review) fail('MANUAL_REVIEW_REQUIRED');
        const trip = await tx.trip.findUniqueOrThrow({
          where: { id: tripId },
          select: {
            _count: {
              select: {
                estimates: true,
                financeEntries: true,
                financeReconciliations: true,
                documentShares: true,
                cmrDocuments: { where: { status: { not: 'CANCELLED' } } },
                epodRecords: true,
                invoiceTripAllocations: true,
                waitDisputeCases: true,
              },
            },
          },
        });
        if (Object.values(trip._count).some(Boolean)) fail('TRIP_HAS_RECORDS');
        await tx.customerTrackingLink.updateMany({ where: { tripId, revokedAt: null }, data: { revokedAt: now } });
        await move('CANCELLED');
        state = 'RELEASED';
        const parties = await tx.transportBooking.findMany({
          where: { carrierId: organizationId, id: { in: input.bookingIds } },
          select: { id: true, listing: { select: { organizationId: true } } },
        });
        for (const r of parties) await notice(tx, r.listing.organizationId, 'TRANSPORT_STATUS', r.id);
      } else if (action === 'RELEASE' && ['DRAFT', 'RESERVED'].includes(state)) {
        state = 'RELEASED';
        expires = null;
      } else if (
        (action === 'RESERVE' && state === 'DRAFT') ||
        (action === 'CONFIRM' && state === 'RESERVED') ||
        (action === 'DISPATCH' && state === 'CONFIRMED')
      ) {
        const { snapshot, ordered, vehicle, trailer, driver, starts, ends } = await calculate(
          tx,
          organizationId,
          input,
        );
        const { roads, base: saved } = revisionBase(row.snapshot as unknown as Snapshot);
        if (roads?.blocked) fail('ROUTE_CONFLICT');
        if (roads?.source === 'LIVE_PROVIDER' && now.getTime() - Date.parse(roads.checkedAt) > 900000)
          fail('STALE_ROAD');
        if (
          !search.best ||
          !search.best.economics.currency ||
          !snapshot.capacity.payloadKg ||
          canonical(snapshot) !== canonical(saved)
        )
          fail('STALE_PLAN');
        if (starts <= now || (expires && expires <= now)) fail('EXPIRED');
        const warnings = new Set<string>();
        for (const r of ordered) {
          const result = await verifyAssignment(
            tx,
            organizationId,
            {
              vehicleId: vehicle.id,
              driverId: driver.id,
              trailerId: row.trailerId,
              freightId: r.freightId!,
              status: 'PLANNED',
              plannedPickup: starts.toISOString(),
              plannedDelivery: ends.toISOString(),
              requiredEquipment: marketTerms.parse((r.snapshot as { listing: unknown }).listing).equipment,
              note: null,
            },
            tripId ?? undefined,
            undefined,
            {
              sharedPlanId: id,
              enforceMandatoryDocuments:
                process.env.NODE_ENV === 'production' ||
                process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK === 'true',
            },
          );
          result.warnings.forEach((w) => warnings.add(w));
        }
        if (action === 'RESERVE') {
          state = 'RESERVED';
          expires = new Date(Math.min(+starts, +now + 900000));
        } else if (action === 'CONFIRM') {
          if (!cmd.review) fail('MANUAL_REVIEW_REQUIRED');
          state = 'CONFIRMED';
          expires = null;
          const first = ordered[0].freight!;
          await enforce(tx, req, 'fleet', 0);
          const trip = await tx.trip.create({
            data: {
              organizationId,
              reference: 'ML-' + randomUUID().slice(0, 16),
              freightId: first.id,
              vehicleId: vehicle.id,
              trailerId: row.trailerId,
              driverId: driver.id,
              vehiclePlate: vehicle.plate,
              trailerPlate: trailer?.plate,
              driverName: driver.firstName + ' ' + driver.lastName,
              status: 'PLANNED',
              plannedPickup: starts,
              plannedDelivery: ends,
              warnings: [...warnings],
              snapshot: {
                cargo: 'ML · ' + jobs.length,
                originCity: search.best.stops[0].site,
                destinationCity: search.best.stops.at(-1)!.site,
                originCountry: ordered.find((r) => r.id === search.best!.order[0].slice(1))!.freight!
                  .originCountry,
                destinationCountry: ordered.find((r) => r.id === search.best!.order.at(-1)!.slice(1))!.freight!
                  .destinationCountry,
                weightKg: Math.max(...search.best.stops.map((s) => s.after.kg)),
                pickupDate: starts.toISOString().slice(0, 10),
              },
              events: { create: { actorId, next: 'PLANNED' } },
            },
          });
          tripId = trip.id;
          await this.audit.record(req, 'TRIP_CREATED', { resourceId: tripId }, tx);
          for (const r of ordered) await notice(tx, r.listing.organizationId, 'TRANSPORT_STATUS', r.id);
        } else {
          if (
            await tx.trip.findFirst({
              where: {
                organizationId,
                ...runningTrip,
                OR: [{ driverId: driver.id }, usesVehicle([vehicle.id, ...(trailer ? [trailer.id] : [])])],
              },
            })
          )
            fail('RUNNING');
          state = 'RUNNING';
          await move('LOADING');
        }
      } else if (
        action === 'RESCHEDULE' &&
        state === 'RUNNING' &&
        tripId &&
        row.trip &&
        cmd.retryAt &&
        cmd.review &&
        search.best
      ) {
        const current = progress(row);
        const revised = (row.snapshot as unknown as Snapshot).itinerary;
        const stops = operationalStops(revised ?? search.best.stops, current.redirects);
        const stop = stops[current.next];
        const retry = Date.parse(cmd.retryAt);
        if (!current.interrupted || !stop || retry <= Math.max(+now, stop.arrival)) fail('INVALID_RETRY');
        const departure = retry + stop.departure - stop.arrival;
        const following = stops[current.next + 1];
        const { roads } = row.snapshot as unknown as Snapshot;
        const travel =
          revised || cmd.redirect || current.redirects[stop.key] ? undefined : roads?.legs[current.next + 1];
        if (
          following &&
          (departure >= following.arrival ||
            (travel?.minutes != null && departure + travel.minutes * 60000 > following.arrival))
        )
          fail('WINDOW');
        const ends = new Date(Math.max(departure, +row.ends));
        const nextTrip = (row.snapshot as unknown as Snapshot).nextTrip;
        if (nextTrip && +ends >= Date.parse(nextTrip.dueAt)) fail('WINDOW');
        const related = await tx.transportBooking.findMany({
          where: { carrierId: organizationId, id: { in: input.bookingIds }, status: 'CONFIRMED' },
          select: { id: true, freightId: true, snapshot: true, listing: { select: { organizationId: true } } },
        });
        if (related.length !== jobs.length) fail('BOOKING_CHANGED');
        if (cmd.redirect) {
          const last = current.attempts.at(-1);
          const booking = related.find((r) => 'D' + r.id === stop.key);
          if (!booking || last?.stop !== stop.key || last.outcome !== 'REFUSED' || !last.proof)
            fail('INVALID_RETRY');
          const listing = marketTerms.parse((booking.snapshot as { listing: unknown }).listing);
          const previous = current.redirects[stop.key] ?? {
            city: listing.destinationCity,
            country: listing.destinationCountry,
            addressLine: listing.destinationAddress,
          };
          const normalized = (v: string | null | undefined) => v?.trim().replace(/\s+/g, ' ').toLowerCase();
          if (
            previous.country === cmd.redirect.country &&
            normalized(previous.city) === normalized(cmd.redirect.city) &&
            normalized(previous.addressLine) === normalized(cmd.redirect.addressLine)
          )
            fail('INVALID_RETRY');
          await tx.customerTrackingLink.updateMany({
            where: { organizationId, tripId, bookingId: booking.id, revokedAt: null },
            data: { revokedAt: now },
          });
        }
        for (const r of related) {
          if (!r.freightId) fail('BOOKING_CHANGED');
          await verifyAssignment(
            tx,
            organizationId,
            {
              vehicleId: input.vehicleId,
              driverId: input.driverId,
              trailerId: input.trailerId,
              freightId: r.freightId,
              status: 'PLANNED',
              plannedPickup: row.starts.toISOString(),
              plannedDelivery: ends.toISOString(),
              requiredEquipment: null,
              note: null,
            },
            tripId,
            current.actualKg,
            {
              sharedPlanId: id,
              enforceMandatoryDocuments:
                process.env.NODE_ENV === 'production' ||
                process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK === 'true',
            },
          );
          if (r.id === stop.key.slice(1)) await notice(tx, r.listing.organizationId, 'TRANSPORT_STATUS', r.id);
        }
        await tx.trip.update({
          where: { id: tripId, version: row.trip.version },
          data: {
            plannedDelivery: ends,
            version: { increment: 1 },
            ...(cmd.redirect && !following
              ? {
                  snapshot: json({
                    ...(row.trip.snapshot as object),
                    destinationCity: cmd.redirect.city,
                    destinationCountry: cmd.redirect.country,
                  }),
                }
              : {}),
          },
        });
        row.ends = ends;
      } else if (action === 'STOP' && event && state === 'RUNNING' && tripId && search.best) {
        const before = progress(row),
          after = progress(row, event);
        if (event.outcome === 'DAMAGED' && !event.damaged) fail('INVALID_STOP');
        if (event.outcome === 'MISSING' && after.next !== before.next) fail('INVALID_STOP');
        if (event.stop.startsWith('D')) {
          if (!event.evidenceId) fail('POD_REQUIRED');
          const pod = await tx.epodRecord.findFirst({
            where: {
              id: event.evidenceId,
              organizationId,
              tripId,
              stopSequence: before.next + 1,
              isCurrent: true,
            },
          });
          const sum = (a: number[]) => a.reduce((t, q) => t + q, 0);
          const expected =
            event.outcome === 'OK'
              ? 'DELIVERED_CLEAN'
              : event.outcome === 'REFUSED'
                ? 'REFUSED'
                : after.next === before.next
                  ? 'PARTIAL_DELIVERY'
                  : 'DELIVERED_WITH_RESERVATIONS';
          if (
            !pod ||
            (driver && (pod.recordedById !== actorId || supersededProof(row.events, pod.createdAt))) ||
            (before.redirects[event.stop] &&
              +pod.createdAt < Date.parse(before.redirects[event.stop].recordedAt)) ||
            pod.deliveryStatus !== expected ||
            pod.expectedQuantity !== sum(before.remaining) ||
            pod.deliveredQuantity !== sum(event.quantities) ||
            (pod.damagedQuantity ?? 0) !== sum(event.damaged ?? []) ||
            (event.outcome === 'MISSING' && pod.missingQuantity !== sum(before.remaining) - sum(event.quantities))
          )
            fail('POD_MISMATCH');
        }
        if (after.next === search.best.order.length) {
          state = 'DELIVERED';
          await move('DELIVERED');
        } else if (row.trip?.status === 'LOADING' && after.next > 0) await move('IN_TRANSIT');
      } else if (action === 'CLOSE' && state === 'DELIVERED') {
        state = 'COMPLETED';
        await move('COMPLETED');
      } else if (action === 'RECONCILE' && state === 'COMPLETED') {
        const ledger = journal(row, cmd.directCosts);
        if (!ledger?.actualRevenue || ledger.unallocated !== '0.00' || ledger.settled || !cmd.review)
          fail('LEDGER_INCOMPLETE');
      } else fail('INVALID_STATE');
      const updated = await tx.sharedPlan.update({
        where: { id, version },
        data: {
          state,
          ends: row.ends,
          expires,
          tripId,
          version: { increment: 1 },
          events: {
            create: {
              actorId,
              version,
              detail: json(
                action === 'RESCHEDULE'
                  ? {
                      command: cmd,
                      stop: ((row.snapshot as unknown as Snapshot).itinerary ?? search.best!.stops)[
                        progress(row).next
                      ].key,
                    }
                  : action === 'RECONCILE'
                    ? { command: cmd, ledger: journal(row, cmd.directCosts) }
                    : cmd,
              ),
            },
          },
        },
        include,
      });
      await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: id }, tx);
      return show(updated);
    });
  }
}

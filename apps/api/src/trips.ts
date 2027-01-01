import { localGatewayEndpoint, providerJson, unverifiedOsmWarning } from '@freightos/routing';
import { laneEstimate } from './lane-estimate';
import { enforce } from './billing-policy';
import { routeCalculateResponseSchema, tripProgress, locationUpdate, tripLocation, type LocationUpdate } from '@freightos/contracts';
import { locationAccess, TripLocations } from './trip-location';
import { permits } from './authorization';
import { Body, Controller, Get, HttpCode, Inject, Injectable, Module, NotFoundException, Optional, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiParam, ApiTags } from '@nestjs/swagger';
import { fleetReportSchema, idSchema, marketBidTerms, operationsOverviewSchema, storedTripSnapshotSchema, tripCheckSchema, tripContextSchema, tripInputSchema, tripItemSchema, tripPageSchema, tripPatchSchema,
  tripQuerySchema, tripSchema, tripTransitionSchema, tripTransitions, type TripInput, type TripPatch, type TripQuery, type TripTransition } from '@freightos/contracts';
import { Prisma, type Trip as TripRow, type TripStatusEvent } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditLogs } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { CONFIG, ConfigModule, type Config } from './config';
import { SchemaPipe, type ApiRequest } from './http';
import { Contract } from './openapi';
import { notice } from './marketplace-access';
import { istanbulDateAddDays } from './istanbul-time';
import { operationConflict, OperationsStore, OperationsStoreModule } from './operations-store';
import { driverIdle, runningTrip, usesVehicle, vehicleIdle, verifyAssignment } from './trip-rules';

export function expiringSoonCutoffIstanbul(now: Date = new Date(), days = 30): string {
  return istanbulDateAddDays(now, days);
}

export function tripItem(row: TripRow) {
  return tripItemSchema.parse({ ...row, plannedPickup: row.plannedPickup.toISOString(), plannedDelivery: row.plannedDelivery.toISOString(),
    startedAt: row.startedAt?.toISOString() ?? null, deliveredAt: row.deliveredAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() });
}

const eventOrder = [{ recordedAt: 'asc' }, { id: 'asc' }] satisfies Prisma.TripStatusEventOrderByWithRelationInput[];
function detail({ events, ...row }: TripRow & { events: TripStatusEvent[] }) {
  return { ...tripItem(row), events: events.map(event => ({ ...event, recordedAt: event.recordedAt.toISOString() })) };
}

const orders = {
  newest: { createdAt: 'desc' }, pickup: { plannedPickup: 'asc' }, delivery: { plannedDelivery: 'asc' },
} satisfies Record<TripQuery['sort'], Prisma.TripOrderByWithRelationInput>;

@Injectable()
class Trips {
  constructor(
    private readonly store: OperationsStore,
    private readonly audit: AuditLogs,
    @Optional() @Inject(CONFIG) private readonly config?: Config,
  ) {}

  private readonly positions = new TripLocations();

  async location(request: ApiRequest, id: string, update?: LocationUpdate) {
    const { organizationId, userId, role } = request.scope!;
    const row = await this.store.db.trip.findFirst({
      where: { ...this.store.scoped(request), id, status: 'IN_TRANSIT' },
      select: { driverId: true, vehicleId: true },
    });
    if (!row) throw new NotFoundException();
    const canShare = locationAccess(organizationId, row.driverId, userId, permits(role, 'dispatch'), !!update);
    const key = [organizationId, id, row.vehicleId, row.driverId].join(':');
    if (update) await this.positions.ingest(this.store.db, id, key, userId, update);
    const fix = await this.positions.current(this.store.db, id, key);
    const gateway = localGatewayEndpoint(this.config?.routing.customBaseUrl, '/progress', this.config?.nodeEnv === 'production');
    const progress = fix && gateway
      ? await this.progress(gateway, organizationId, id, row.vehicleId, {
          lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy, recordedAt: fix.recordedAt,
        }) : null;
    const latest = await this.positions.current(this.store.db, id, key);
    return { canShare, fix: latest, progress: latest === fix ? progress : null };
  }

  private async progress(gateway: URL, organizationId: string, tripId: string, vehicleId: string, fix: LocationUpdate['fix']) {
    const snapshot = await this.store.db.routeSnapshot.findFirst({
      where: { organizationId, tripId, vehicleId, providerId: 'CUSTOM', dataSourceKind: 'LIVE_PROVIDER' },
      orderBy: { createdAt: 'desc' }, select: { responseSnapshot: true, selectedAlternativeId: true },
    });
    const route = routeCalculateResponseSchema.safeParse(snapshot?.responseSnapshot).data;
    const selected = route?.alternatives.find(a => a.alternativeId === snapshot?.selectedAlternativeId);
    if (!selected || !unverifiedOsmWarning(selected.warnings) || selected.legs.length !== 1) return null;
    try {
      const response = await fetch(gateway, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
        signal: AbortSignal.timeout(3000),
        body: JSON.stringify({ fix, profile: route?.vehicleProfile, geometry: selected.legs[0].geometry }),
      });
      return response.ok ? tripProgress.safeParse(await providerJson(response, 4096)).data ?? null : null;
    } catch { return null; }
  }

  private enforceMandatoryDocs(): boolean {
    if (process.env.NODE_ENV === 'production' || this.config?.nodeEnv === 'production') {
      return process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK !== 'false'
        && (this.config?.documents.enforceMandatoryTripDocuments ?? true);
    }
    return process.env.DOCUMENTS_STRICT_MANDATORY_TRIP_CHECK === 'true'
      || this.config?.documents.enforceMandatoryTripDocuments === true;
  }

  async context(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const company = await this.store.db.organization.findFirst({
      where: { id: scope.organizationId, memberships: scope.organization.memberships }, select: { timeZone: true },
    });
    if (!company) throw new NotFoundException();
    return company;
  }

  async fleetReport(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const until = new Date();
    const from = new Date(until.getTime() - 28 * 86400000);
    const completed = { ...scope, status: 'COMPLETED' as const, deliveredAt: { gte: from, lt: until } };
    const db = this.store.db;
    const queries = [
      db.freightListing.groupBy({
        by: ['originCountry', 'originCity', 'destinationCountry', 'destinationCity', 'currency'],
        where: { ...scope, marketBooking: { is: { status: 'CONFIRMED', carrierId: scope.organizationId,
          confirmedAt: { gte: from, lt: until } } } },
        _count: true, _avg: { rateAmount: true }, _max: { weightKg: true },
        orderBy: [{ _count: { id: 'desc' } }, { originCity: 'asc' }, { destinationCity: 'asc' }], take: 50,
      }),
      db.vehicle.aggregate({ where: { ...scope, archivedAt: null, status: 'AVAILABLE', ...vehicleIdle,
        type: { not: 'TRAILER' } }, _max: { payloadKg: true } }),
      db.trip.groupBy({ by: ['driverId', 'driverName'], where: completed, _count: true,
        orderBy: [{ _count: { id: 'desc' } }, { driverId: 'asc' }], take: 100 }),
      db.trip.groupBy({ by: ['driverId', 'driverName'], where: { ...completed,
        deliveredAt: { ...completed.deliveredAt, lte: db.trip.fields.plannedDelivery } }, orderBy: { driverId: 'asc' }, _count: true }),
    ] as const;
    const [lanes, capacity, drivers, punctual] = await db.$transaction([...queries], { isolationLevel: 'RepeatableRead' });
    const availablePayloadKg = capacity._max.payloadKg;
    const counts = new Map(punctual.map(row => [row.driverId + row.driverName, row._count]));
    return fleetReportSchema.parse({
      organizationId: scope.organizationId, from: from.toISOString(), until: until.toISOString(),
      drivers: drivers.map(({ driverId, driverName, _count }) => ({
        driverId, driverName, completed: _count, onTime: counts.get(driverId + driverName) ?? 0,
      })),
      lanes: lanes.map(({ _avg, _max, _count, ...lane }) => ({
        ...lane, bookings: _count, maxWeightKg: _max.weightKg, availablePayloadKg,
        ...laneEstimate(_count, _max.weightKg, availablePayloadKg, _avg.rateAmount),
      })),
    });
  }

  async overview(request: ApiRequest) {
    const scope = this.store.scoped(request);
    const orgId = scope.organizationId;
    const userId = request.scope!.userId;
    const isViewer = request.scope?.role === 'VIEWER';
    const now = new Date();
    const soonIso = expiringSoonCutoffIstanbul(now, 30);
    const [
      company,
      activeFreight,
      vehicleStatsRows,
      availableDrivers,
      tripStatsRows,
      recentCompleted,
      upcoming,
      docStatsRows,
      pendingMarketInboundBids,
      pendingMarketBookings,
    ] = await this.store.db.$transaction([
      this.store.db.organization.findFirst({ where: { id: orgId, memberships: scope.organization.memberships },
        select: { timeZone: true } }),
      this.store.db.freightListing.count({ where: { ...scope, status: 'ACTIVE' } }),
      this.store.db.$queryRaw<Array<{
        totalVehicles: number;
        totalTrailers: number;
        availableVehicles: number;
        availableTrailers: number;
        runningVehicles: number;
        runningTrailers: number;
      }>>`
        WITH busy AS (
          SELECT t."vehicleId" AS vid FROM "Trip" t
          WHERE t."organizationId" = ${orgId}::uuid AND t."status" IN ('LOADING', 'IN_TRANSIT', 'DELIVERED')
          UNION
          SELECT t."trailerId" AS vid FROM "Trip" t
          WHERE t."organizationId" = ${orgId}::uuid AND t."trailerId" IS NOT NULL AND t."status" IN ('LOADING', 'IN_TRANSIT', 'DELIVERED')
        )
        SELECT
          COUNT(*)::int AS "totalVehicles",
          COUNT(*) FILTER (WHERE v."type" = 'TRAILER')::int AS "totalTrailers",
          COUNT(*) FILTER (WHERE v."status" = 'AVAILABLE' AND b.vid IS NULL)::int AS "availableVehicles",
          COUNT(*) FILTER (WHERE v."type" = 'TRAILER' AND v."status" = 'AVAILABLE' AND b.vid IS NULL)::int AS "availableTrailers",
          COUNT(*) FILTER (WHERE b.vid IS NOT NULL)::int AS "runningVehicles",
          COUNT(*) FILTER (WHERE v."type" = 'TRAILER' AND b.vid IS NOT NULL)::int AS "runningTrailers"
        FROM "Vehicle" v
        LEFT JOIN busy b ON b.vid = v."id"
        WHERE v."organizationId" = ${orgId}::uuid AND v."archivedAt" IS NULL
          AND EXISTS (
            SELECT 1 FROM "OrganizationMembership" om
            WHERE om."organizationId" = ${orgId}::uuid AND om."userId" = ${userId}::uuid
          )
      `,
      this.store.db.driver.count({ where: { ...scope, archivedAt: null, ...driverIdle, status: 'AVAILABLE' } }),
      this.store.db.$queryRaw<Array<{
        plannedTrips: number;
        runningTrips: number;
        unreconciledCompletedTrips: number;
      }>>`
        SELECT
          COUNT(*) FILTER (WHERE t."status" = 'PLANNED')::int AS "plannedTrips",
          COUNT(*) FILTER (WHERE t."status" IN ('LOADING', 'IN_TRANSIT', 'DELIVERED'))::int AS "runningTrips",
          CASE WHEN ${isViewer}::boolean THEN 0 ELSE
            COUNT(*) FILTER (WHERE t."status" = 'COMPLETED' AND NOT EXISTS (
              SELECT 1 FROM "FinanceReconciliation" r
              WHERE r."organizationId" = t."organizationId" AND r."tripId" = t."id"
            ))::int
          END AS "unreconciledCompletedTrips"
        FROM "Trip" t
        WHERE t."organizationId" = ${orgId}::uuid
          AND EXISTS (
            SELECT 1 FROM "OrganizationMembership" om
            WHERE om."organizationId" = ${orgId}::uuid AND om."userId" = ${userId}::uuid
          )
      `,
      this.store.db.trip.findMany({ where: { ...scope, status: 'COMPLETED' }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 5 }),
      this.store.db.trip.findMany({ where: { ...scope, status: 'PLANNED', plannedPickup: { gte: now } },
        orderBy: [{ plannedPickup: 'asc' }, { id: 'asc' }], take: 5 }),
      this.store.db.$queryRaw<Array<{
        quarantinedDocuments: number;
        unverifiedDocuments: number;
        expiringSoonDocuments: number;
      }>>`
        SELECT
          COUNT(*) FILTER (WHERE EXISTS (
            SELECT 1 FROM "DocumentVersion" dv
            WHERE dv."organizationId" = d."organizationId" AND dv."documentId" = d."id" AND dv."quarantined" = true
          ))::int AS "quarantinedDocuments",
          COUNT(*) FILTER (WHERE d."verificationStatus" = 'UNVERIFIED')::int AS "unverifiedDocuments",
          COUNT(*) FILTER (WHERE d."validUntil" IS NOT NULL AND d."validUntil" <= ${soonIso}::date)::int AS "expiringSoonDocuments"
        FROM "Document" d
        WHERE d."organizationId" = ${orgId}::uuid
          AND d."status" = 'ACTIVE'
          AND (NOT ${isViewer}::boolean OR d."category"::text NOT IN ('INVOICE', 'FUEL_RECEIPT', 'TOLL_RECEIPT', 'TRANSPORT_CONTRACT'))
          AND EXISTS (
            SELECT 1 FROM "OrganizationMembership" om
            WHERE om."organizationId" = ${orgId}::uuid AND om."userId" = ${userId}::uuid
          )
      `,
      this.store.db.freightBid.count({
        where: {
          listing: { organizationId: orgId, status: 'PUBLISHED', organization: scope.organization },
          status: { in: ['SUBMITTED', 'REVISED'] },
        },
      }),
      this.store.db.transportBooking.count({
        where: {
          status: 'PENDING',
          OR: [
            { carrierId: orgId, carrier: scope.organization },
            { listing: { organizationId: orgId, organization: scope.organization } },
          ],
        },
      }),
    ], { isolationLevel: 'RepeatableRead' });
    if (!company) throw new NotFoundException();
    const vs = vehicleStatsRows[0] ?? {
      totalVehicles: 0, totalTrailers: 0, availableVehicles: 0, availableTrailers: 0, runningVehicles: 0, runningTrailers: 0,
    };
    const ts = tripStatsRows[0] ?? { plannedTrips: 0, runningTrips: 0, unreconciledCompletedTrips: 0 };
    const ds = docStatsRows[0] ?? { quarantinedDocuments: 0, unverifiedDocuments: 0, expiringSoonDocuments: 0 };
    return {
      ...company,
      activeFreight,
      totalVehicles: vs.totalVehicles,
      totalTrailers: vs.totalTrailers,
      availableVehicles: vs.availableVehicles,
      runningVehicles: vs.runningVehicles,
      availableDrivers,
      plannedTrips: ts.plannedTrips,
      runningTrips: ts.runningTrips,
      motorVehicles: vs.totalVehicles - vs.totalTrailers,
      availableMotorVehicles: vs.availableVehicles - vs.availableTrailers,
      runningMotorVehicles: vs.runningVehicles - vs.runningTrailers,
      recentCompleted: recentCompleted.map(tripItem),
      upcoming: upcoming.map(tripItem),
      actionSummary: {
        unreconciledCompletedTrips: ts.unreconciledCompletedTrips,
        quarantinedDocuments: ds.quarantinedDocuments,
        unverifiedDocuments: ds.unverifiedDocuments,
        expiringSoonDocuments: ds.expiringSoonDocuments,
        pendingMarketInboundBids,
        pendingMarketBookings,
      },
    };
  }

  async list(request: ApiRequest, query: TripQuery) {
    const search = query.search;
    const filters: Prisma.TripWhereInput[] = [];
    if (query.schedule) filters.push({ status: { in: ['PLANNED', 'LOADING', 'IN_TRANSIT', 'DELIVERED'] } });
    if (query.vehicleId) filters.push(usesVehicle([query.vehicleId]));
    if (search) filters.push({ OR: [
      { reference: { contains: search, mode: 'insensitive' } },
      { vehiclePlate: { contains: search, mode: 'insensitive' } },
      { trailerPlate: { contains: search, mode: 'insensitive' } },
      { driverName: { contains: search, mode: 'insensitive' } },
      ...(['cargo', 'originCity', 'destinationCity'].map(field => ({
        snapshot: { path: [field], string_contains: search, mode: 'insensitive' as const },
      }))),
    ] });
    const where: Prisma.TripWhereInput = { ...this.store.scoped(request), status: query.status, driverId: query.driverId,
      plannedPickup: query.before ? { lt: new Date(query.before) } : undefined,
      plannedDelivery: query.after ? { gt: new Date(query.after) } : undefined, AND: filters };
    const [rows, total] = await this.store.db.$transaction([
      this.store.db.trip.findMany({ where, orderBy: [orders[query.sort], { id: 'asc' }],
        skip: (query.page - 1) * query.limit, take: query.limit }),
      this.store.db.trip.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return { items: rows.map(tripItem), total, page: query.page, limit: query.limit };
  }

  async get(request: ApiRequest, id: string) {
    const row = await this.store.db.trip.findFirst({ where: { ...this.store.scoped(request), id },
      include: { events: { orderBy: eventOrder } } });
    if (!row) throw new NotFoundException();
    return detail(row);
  }

  check(request: ApiRequest, input: TripInput, id?: string) {
    return this.store.write(request, 'dispatch', async (tx, organizationId) => {
      if (!id) await enforce(tx, request, 'fleet', 0);
        const current = id ? await tx.trip.findFirst({ where: { organizationId, id } }) : null;
      if (id && !current) throw new NotFoundException();
      const weight = current?.freightId === input.freightId ? tripItem(current).snapshot.weightKg : undefined;
      const { warnings, payloadKg } = await verifyAssignment(
        tx,
        organizationId,
        input,
        id,
        weight,
        { enforceMandatoryDocuments: this.enforceMandatoryDocs() },
      );
      return { warnings, payloadKg };
    });
  }

  async save(request: ApiRequest, input: TripInput | TripPatch, id?: string) {
    try {
      return await this.store.write(request, 'dispatch', async (tx, organizationId) => {
        if (!id) await enforce(tx, request, 'fleet', 0);
        const current = id ? await tx.trip.findFirst({ where: { id, organizationId } }) : null;
        if (id && !current) throw new NotFoundException();
        if (current && await tx.sharedPlan.findUnique({where:{tripId:current.id}}))
          operationConflict('MANIFEST_LOCKED','Seferi çoklu yük planından yönetin.');
        if (current && (current.status !== 'DRAFT' && current.status !== 'PLANNED'
          || !('version' in input) || input.version !== current.version || input.status !== current.status)) {
          operationConflict('TRIP_EDIT_CONFLICT', 'Yalnızca güncel taslak ve planlanmış sefer düzenlenebilir. Durumu sefer işlemlerinden değiştirin.');
        }
        const { freight, vehicle, trailer, driver, warnings, plannedPickup, plannedDelivery } = await verifyAssignment(
          tx,
          organizationId,
          input,
          id,
          current?.freightId === input.freightId ? tripItem(current).snapshot.weightKg : undefined,
          { enforceMandatoryDocuments: this.enforceMandatoryDocs() },
        );
        const booking = await tx.transportBooking.findFirst({ where: { carrierId: organizationId, freightId: freight.id, status: 'CONFIRMED' },
          select: { snapshot: true, id: true, listing: { select: { organizationId: true } } } });
        if (booking) {
          const terms = marketBidTerms.parse((booking.snapshot as { terms: Prisma.JsonValue }).terms);
          if ((terms.vehicleType && terms.vehicleType !== vehicle.type) || Date.parse(terms.pickupAt) !== plannedPickup.getTime()
            || Date.parse(terms.deliveryAt) !== plannedDelivery.getTime()) {
            operationConflict('MARKET_TERMS_LOCKED', 'Sefer planı onaylanmış araç ve zaman şartlarına uymalı.');
          }
          if (terms.trailerKind) {
            const registered = trailer?.registeredTechnical as { trailerKind?: string } | null | undefined;
            const linked = trailer?.catalogVariantId ? await tx.catalogRecord.findUnique({ where: { id: trailer.catalogVariantId }, select: { payload: true } }) : null;
            const catalogue = linked?.payload as { trailerKind?: string } | null | undefined;
            if ((registered?.trailerKind ?? catalogue?.trailerKind) !== terms.trailerKind) {
              operationConflict('MARKET_EQUIPMENT', 'Dorse tipi onaylanmış taşıma şartına uymalı.');
            }
          }
          if (await tx.trip.findFirst({ where: { organizationId, freightId: freight.id,
            id: id ? { not: id } : undefined, status: { not: 'CANCELLED' } }, select: { id: true } })) {
            operationConflict('MARKET_TRIP_EXISTS', 'Bu taşıma işi zaten bir sefere bağlı.');
          }
        }
        const snapshot = current?.freightId === input.freightId ? storedTripSnapshotSchema.parse(current.snapshot) : {
          cargo: freight.cargo, originCity: freight.originCity, originCountry: freight.originCountry,
          destinationCity: freight.destinationCity, destinationCountry: freight.destinationCountry,
          weightKg: freight.weightKg, pickupDate: freight.pickupDate.toISOString().slice(0, 10),
          agreedFreight: { amount: freight.rateAmount.toFixed(2), currency: freight.currency, distanceKm: freight.distanceKm },
        };
        const data = { freightId: freight.id, vehicleId: vehicle.id, trailerId: trailer?.id ?? null, driverId: driver.id,
          vehiclePlate: vehicle.plate, trailerPlate: trailer?.plate ?? null, driverName: driver.firstName + ' ' + driver.lastName,
          snapshot, warnings, plannedPickup, plannedDelivery, requiredEquipment: input.requiredEquipment, note: input.note };
        const include = { events: { orderBy: eventOrder } };
        const row = current
          ? await tx.trip.update({ where: { id: current.id, organizationId }, data: { ...data, version: { increment: 1 } }, include })
          : await tx.trip.create({ data: { ...data, organizationId, reference: 'FR-' + randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase(),
            status: input.status, events: { create: { actorId: request.scope!.userId, next: input.status } } }, include });
        await this.audit.record(request, current ? 'TRIP_UPDATED' : 'TRIP_CREATED', { resourceId: row.id }, tx);
        if (booking && !current) await notice(tx, booking.listing.organizationId, 'TRANSPORT_STATUS', booking.id);
        return detail(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('OPERATIONS_CONCURRENT', 'Sefer kaydedilirken çakışma oluştu. Yenileyip tekrar deneyin.');
      }
      throw error;
    }
  }

  async transition(request: ApiRequest, id: string, input: TripTransition) {
    try {
      return await this.store.write(request, 'dispatch', async (tx, organizationId) => {
        const current = await tx.trip.findFirst({ where: { id, organizationId }, include: { events: { orderBy: eventOrder } } });
        if (!current) throw new NotFoundException();
        if (current && await tx.sharedPlan.findUnique({where:{tripId:current.id}}))
          operationConflict('MANIFEST_LOCKED','Seferi çoklu yük planından yönetin.');
        if (input.version !== current.version || !tripTransitions[current.status].includes(input.status)) {
          operationConflict('TRIP_TRANSITION_INVALID', 'Bu durum geçişi güncel sefer için geçerli değil.');
        }
        const status = input.status;
        if (status === 'PLANNED' || status === 'LOADING') {
          const planned = tripItem(current);
          await verifyAssignment(tx, organizationId, { ...planned, status: 'PLANNED' }, id, planned.snapshot.weightKg, {
            enforceMandatoryDocuments: this.enforceMandatoryDocs(),
          });
        }
        if (status === 'LOADING') {
          const ids = current.trailerId ? [current.vehicleId, current.trailerId] : [current.vehicleId];
          const running = await tx.trip.findFirst({
            where: { organizationId, id: { not: id }, ...runningTrip, OR: [{ driverId: current.driverId }, usesVehicle(ids)] },
            select: { id: true },
          });
          if (running) operationConflict('ASSIGNMENT_STILL_RUNNING', 'Atanan araç veya sürücünün devam eden seferi var.');
        }

        const lastEvent = current.events.at(-1);
        const time = new Date(Math.max(Date.now(), lastEvent ? lastEvent.recordedAt.getTime() + 1 : 0));
        if (input.km !== undefined) {
          const vehicle = await tx.vehicle.findUniqueOrThrow({
            where: { organizationId_id: { organizationId, id: current.vehicleId } },
          });
          if (input.km < (vehicle.odometerKm ?? 0) || input.km < (current.startKm ?? 0)) {
            operationConflict('ODOMETER_DECREASE', 'Sefer kilometresi kayıtlı kilometrenin altına düşemez.');
          }
          await tx.vehicle.update({ where: { id: vehicle.id, organizationId }, data: {
            odometerKm: input.km,
            readings: { create: { km: input.km, previousKm: vehicle.odometerKm, actorId: request.scope!.userId } },
          } });
          await this.audit.record(request, 'VEHICLE_ODOMETER_RECORDED', { resourceId: vehicle.id }, tx);
        }
        const row = await tx.trip.update({ where: { id, organizationId }, data: {
          status, version: { increment: 1 },
          ...(status === 'LOADING' && { startedAt: time, startKm: input.km }),
          ...(status === 'DELIVERED' && { deliveredAt: time, endKm: input.km }),
          events: { create: { actorId: request.scope!.userId, previous: current.status, next: status,
            reason: input.reason, recordedAt: time } },
        }, include: { events: { orderBy: eventOrder } } });
        await this.audit.record(request, 'TRIP_STATUS_CHANGED', { resourceId: row.id }, tx);
        const booked = await tx.transportBooking.findFirst({ where: { carrierId: organizationId, freightId: row.freightId, status: 'CONFIRMED' },
          select: { id: true, listing: { select: { organizationId: true } } } });
        if (booked) await notice(tx, booked.listing.organizationId, 'TRANSPORT_STATUS', booked.id);
        return detail(row);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        operationConflict('ASSIGNMENT_STILL_RUNNING', 'Atanan araç veya sürücünün devam eden seferi var.');
      }
      throw error;
    }
  }
}

const scoped = { auth: true, scoped: true };
const writes = { ...scoped, result: tripSchema, errors: [409, 413, 415] };
const idParam = { name: 'id', schema: { type: 'string', format: 'uuid' } };
const Id = () => Param('id', new SchemaPipe(idSchema));

@ApiTags('Seferler')
@Controller('trips')
class TripController {
  constructor(private readonly trips: Trips) {}

  @Get()
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripPageSchema, query: tripQuerySchema })
  list(@Req() request: ApiRequest, @Query(new SchemaPipe(tripQuerySchema)) query: TripQuery) {
    return this.trips.list(request, query);
  }

  @Get('context')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripContextSchema })
  context(@Req() request: ApiRequest) { return this.trips.context(request); }

  @Get('fleet-report')
  @OrganizationAccess('fleet-manage')
  @Contract({ ...scoped, result: fleetReportSchema })
  fleetReport(@Req() request: ApiRequest) { return this.trips.fleetReport(request); }

  @Get('overview')
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: operationsOverviewSchema })
  overview(@Req() request: ApiRequest) { return this.trips.overview(request); }

  @Post('check')
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, result: tripCheckSchema, body: tripInputSchema })
  check(@Req() request: ApiRequest, @Body(new SchemaPipe(tripInputSchema)) input: TripInput) {
    return this.trips.check(request, input);
  }

  @Post(':id/check')
  @ApiParam(idParam)
  @HttpCode(200)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, result: tripCheckSchema, body: tripInputSchema })
  checkEdit(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(tripInputSchema)) input: TripInput) {
    return this.trips.check(request, input, id);
  }

  @Get(':id/location')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripLocation, errors: [403, 404] })
  position(@Req() request: ApiRequest, @Id() id: string) { return this.trips.location(request, id); }

  @Post(':id/location')
  @HttpCode(200)
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, body: locationUpdate, result: tripLocation, errors: [403, 404, 409] })
  share(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(locationUpdate)) body: LocationUpdate) {
    return this.trips.location(request, id, body);
  }

  @Get(':id')
  @ApiParam(idParam)
  @OrganizationAccess('read')
  @Contract({ ...scoped, result: tripSchema })
  get(@Req() request: ApiRequest, @Id() id: string) { return this.trips.get(request, id); }

  @Post()
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, status: 201, body: tripInputSchema })
  create(@Req() request: ApiRequest, @Body(new SchemaPipe(tripInputSchema)) input: TripInput) {
    return this.trips.save(request, input);
  }

  @Patch(':id/status')
  @ApiParam(idParam)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, body: tripTransitionSchema })
  transition(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(tripTransitionSchema)) input: TripTransition) {
    return this.trips.transition(request, id, input);
  }

  @Patch(':id')
  @ApiParam(idParam)
  @OrganizationAccess('dispatch')
  @Contract({ ...writes, body: tripPatchSchema })
  update(@Req() request: ApiRequest, @Id() id: string, @Body(new SchemaPipe(tripPatchSchema)) input: TripPatch) {
    return this.trips.save(request, input, id);
  }
}

@Module({ imports: [ConfigModule, OperationsStoreModule, AuthorizationModule], controllers: [TripController], providers: [Trips] })
export class TripsModule {}

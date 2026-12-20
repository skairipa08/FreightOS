import { driverInputSchema, driverPatchSchema, freightInputSchema, freightPatchSchema, odometerCorrectionSchema, odometerInputSchema,
  tripInputSchema, tripPatchSchema, tripTransitionSchema, tripTransitions, vehicleInputSchema, vehiclePatchSchema,
  type Trip, type TripInput, type TripWarning } from '@freightos/contracts';
import { ApiError } from '../private-workspace/api-client';
import { demoTimeZone, type DemoState } from './fixtures';

export function pageOf<T>(items: T[], query: URLSearchParams) {
  const page = Number(query.get('page')) || 1;
  const limit = Number(query.get('limit')) || 20;
  return { items: items.slice((page - 1) * limit, page * limit), total: items.length, page, limit };
}

export function record<T>(row: T | undefined): T {
  if (!row) throw new ApiError(404, 'Demo record unavailable');
  return row;
}

export function check(value: unknown, code?: string): asserts value {
  if (!value) throw new ApiError(409, 'Demo operation conflicts with current data', undefined, code);
}

export type DemoRequest = { state: DemoState; query: URLSearchParams; area: string; id?: string; action?: string;
  detail?: string; entryId?: string; organizationId: string; body: unknown; method?: 'POST' | 'PATCH'; now: string };

const terminal = new Set(['COMPLETED', 'CANCELLED']);
const running = new Set(['LOADING', 'IN_TRANSIT']);
const overlaps = (trip: Trip, start: string, end: string) =>
  !terminal.has(trip.status) && trip.status !== 'DRAFT' &&
  Date.parse(trip.plannedPickup) < Date.parse(end) && Date.parse(trip.plannedDelivery) > Date.parse(start);
const contains = (value: string, search: string) => value.toLocaleLowerCase().includes(search.toLocaleLowerCase());

export function operations({ state, query, area, id, action, detail, organizationId, body, method, now }: DemoRequest): unknown {
  const scoped = <T extends { organizationId: string }>(items: T[]) => items.filter(item => item.organizationId === organizationId);
  const search = query.get('search') ?? '';
  const range = (filter: (trip: Trip) => boolean) => {
    const start = query.get('from'), end = query.get('to');
    return !(start && end && scoped(state.trips).some(trip =>
      trip.id !== query.get('excludeTripId') && filter(trip) && overlaps(trip, start, end)));
  };
  if (area === 'freight-listings') {
    const rows = scoped(state.freight);
    if (!id && method === 'POST') {
      const input = freightInputSchema.parse(body);
      const item = { ...input, distanceKm: input.distanceKm ?? null, id: crypto.randomUUID(), organizationId,
        status: 'ACTIVE' as const, archivedAt: null, version: 1, createdAt: now, updatedAt: now };
      state.freight.unshift(item);
      return item;
    }
    if (id) {
      const item = record(rows.find(row => row.id === id));
      if (method === 'PATCH') {
        const { version, ...input } = freightPatchSchema.parse(body);
        check(item.version === version);
        Object.assign(item, input, { version: version + 1, updatedAt: now,
          archivedAt: input.status === 'ARCHIVED' ? now : item.archivedAt });
      }
      return item;
    }
    const filtered = rows.filter(row => row.status === (query.get('status') ?? 'ACTIVE') &&
      (!query.has('originCountry') || row.originCountry === query.get('originCountry')) &&
      (!query.has('destinationCountry') || row.destinationCountry === query.get('destinationCountry')) &&
      contains([row.cargo, row.originCity, row.destinationCity].join(' '), search));
    if (query.get('sort') === 'pickup') filtered.sort((a, b) => a.pickupDate.localeCompare(b.pickupDate));
    if (query.get('sort') === 'oldest') filtered.reverse();
    return pageOf(filtered, query);
  }
  if (area === 'vehicles') {
    const rows = scoped(state.vehicles);
    if (!id && method === 'POST') {
      const input = vehicleInputSchema.parse(body);
      check(!rows.some(row => !row.archivedAt && row.plate === input.plate));
      const item = { ...input, id: crypto.randomUUID(), organizationId, baseStatus: input.status,
        activeTrip: null, archivedAt: null, createdAt: now, updatedAt: now };
      state.vehicles.unshift(item);
      return item;
    }
    if (id) {
      const row = record(rows.find(item => item.id === id));
      if (action === 'odometer') {
        const history = state.odometer[id] ?? [];
        if (!method) return pageOf(history, query);
        const correction = detail === 'correction' ? odometerCorrectionSchema.parse(body) : undefined;
        const { km } = correction ?? odometerInputSchema.parse(body);
        check(correction || row.odometerKm === null || km >= row.odometerKm);
        const reason = correction?.reason ?? null;
        state.odometer[id] = [{ id: crypto.randomUUID(), km, previousKm: row.odometerKm, reason, actorId: organizationId, createdAt: now }, ...history];
        row.odometerKm = km;
        row.updatedAt = now;
        return row;
      }
      if (method === 'PATCH') {
        const { archived, status, ...input } = vehiclePatchSchema.parse(body);
        check(!row.activeTrip || (!archived && !status));
        check(!input.plate || !rows.some(item => item.id !== id && !item.archivedAt && item.plate === input.plate));
        Object.assign(row, input, { updatedAt: now });
        if (archived) row.archivedAt = now;
        if (status) row.status = row.baseStatus = status;
      }
      return row;
    }
    const active = rows.filter(row => !row.archivedAt);
    const motors = active.filter(row => row.type !== 'TRAILER');
    const payload = motors.filter(row => row.type !== 'TRACTOR' && row.status === 'AVAILABLE');
    const knownPayload = payload.flatMap(row => row.payloadKg ?? []);
    const filtered = rows.filter(row => Boolean(row.archivedAt) === (query.get('archived') === 'true') &&
      (!query.has('motor') || row.type !== 'TRAILER') && (!query.has('type') || row.type === query.get('type')) &&
      (!query.has('status') || row.status === query.get('status')) &&
      contains([row.plate, row.make, row.model].join(' '), search) &&
      range(trip => trip.vehicleId === row.id || trip.trailerId === row.id));
    filtered.sort((a, b) => query.get('sort') === 'odometer' ? (b.odometerKm ?? 0) - (a.odometerKm ?? 0)
      : query.get('sort') === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.plate.localeCompare(b.plate));
    return { ...pageOf(filtered, query), metrics: { total: motors.length, available: motors.filter(row => row.status === 'AVAILABLE').length,
      onTrip: motors.filter(row => row.status === 'ON_TRIP').length, maintenance: motors.filter(row => row.status === 'MAINTENANCE').length,
      knownPayloadKg: knownPayload.length ? knownPayload.reduce((a, b) => a + b, 0) : null, unknownPayloadCount: payload.length - knownPayload.length } };
  }
  if (area === 'drivers') {
    const rows = scoped(state.drivers);
    if (!id && method === 'POST') {
      const input = driverInputSchema.parse(body);
      const row = { ...input, id: crypto.randomUUID(), organizationId, baseStatus: input.status,
        activeTrip: null, archivedAt: null, createdAt: now, updatedAt: now };
      state.drivers.unshift(row);
      return row;
    }
    if (id) {
      const row = record(rows.find(item => item.id === id));
      if (method === 'PATCH') {
        const { archived, status, ...input } = driverPatchSchema.parse(body);
        check(!row.activeTrip || (!archived && !status));
        Object.assign(row, input, { updatedAt: now });
        if (archived) row.archivedAt = now;
        if (status) row.status = row.baseStatus = status;
      }
      return row;
    }
    const filtered = rows.filter(row => Boolean(row.archivedAt) === (query.get('archived') === 'true') &&
      (!query.has('status') || row.status === query.get('status')) &&
      contains(row.firstName + ' ' + row.lastName, search) && range(trip => trip.driverId === row.id));
    filtered.sort((a, b) => query.get('sort') === 'newest' ? b.createdAt.localeCompare(a.createdAt) : a.firstName.localeCompare(b.firstName));
    return pageOf(filtered.map(({ workEmail: _email, workPhone: _phone, ...row }) => {
      void _email; void _phone;
      return row;
    }), query);
  }
  if (area === 'trips') {
    const rows = scoped(state.trips);
    if (id === 'context') return { timeZone: demoTimeZone };
    if (id === 'overview') {
      const vehicles = scoped(state.vehicles).filter(row => !row.archivedAt);
      const motors = vehicles.filter(row => row.type !== 'TRAILER');
      return { timeZone: demoTimeZone, activeFreight: scoped(state.freight).filter(row => row.status === 'ACTIVE').length,
        totalVehicles: vehicles.length, totalTrailers: vehicles.length - motors.length, motorVehicles: motors.length,
        availableVehicles: vehicles.filter(row => row.status === 'AVAILABLE').length, runningVehicles: vehicles.filter(row => row.status === 'ON_TRIP').length,
        availableMotorVehicles: motors.filter(row => row.status === 'AVAILABLE').length, runningMotorVehicles: motors.filter(row => row.status === 'ON_TRIP').length,
        availableDrivers: scoped(state.drivers).filter(row => row.status === 'AVAILABLE' && !row.archivedAt).length,
        plannedTrips: rows.filter(row => row.status === 'PLANNED').length, runningTrips: rows.filter(row => running.has(row.status)).length,
        upcoming: rows.filter(row => row.status === 'PLANNED').toSorted((a, b) => a.plannedPickup.localeCompare(b.plannedPickup)).slice(0, 5),
        recentCompleted: rows.filter(row => row.status === 'COMPLETED').slice(0, 5) };
    }
    const findTrip = () => record(rows.find(row => row.id === id));
    if (action === 'status' && method === 'PATCH') {
      const row = findTrip();
      const input = tripTransitionSchema.parse(body);
      check(input.version === row.version && tripTransitions[row.status].includes(input.status));
      const previous = row.status;
      row.status = input.status;
      row.version += 1;
      row.updatedAt = now;
      if (input.status === 'LOADING') { row.startedAt = now; row.startKm = input.km ?? null; }
      if (input.status === 'DELIVERED') { row.deliveredAt = now; row.endKm = input.km ?? null; }
      row.events.push({ id: crypto.randomUUID(), actorId: organizationId, previous, next: input.status, reason: input.reason ?? null, recordedAt: now });
      const vehicle = record(scoped(state.vehicles).find(item => item.id === row.vehicleId));
      const trailer = scoped(state.vehicles).find(item => item.id === row.trailerId);
      const driver = record(scoped(state.drivers).find(item => item.id === row.driverId));
      const moving = running.has(row.status);
      for (const asset of [vehicle, trailer, driver]) {
        if (!asset) continue;
        if (moving) {
          check(!asset.activeTrip || asset.activeTrip.id === row.id);
          asset.activeTrip = { id: row.id, reference: row.reference, plate: vehicle.plate };
          asset.status = 'ON_TRIP';
        } else if (asset.activeTrip?.id === row.id) {
          asset.activeTrip = null;
          asset.status = asset.baseStatus;
        }
      }
      const booking = state.bookings.find(item => item.freightId === row.freightId && item.carrier.id === organizationId);
      if (booking) booking.transportStatus = row.status;
      return row;
    }
    if (method) {
      const editing = Boolean(id && id !== 'check');
      const input = (method === 'PATCH' && action !== 'check') ? tripPatchSchema.parse(body) : tripInputSchema.parse(body);
      const current = editing ? findTrip() : undefined;
      if (current) check(['DRAFT', 'PLANNED'].includes(current.status) && (!('version' in input) || input.version === current.version));
      const assignment = validateAssignment(state, organizationId, input, current?.id);
      if (id === 'check' || action === 'check') return { warnings: assignment.warnings, payloadKg: assignment.payload };
      const { load, motor, trailer, driver, warnings } = assignment;
      const trip: Trip = { ...input, id: current?.id ?? crypto.randomUUID(), organizationId,
        reference: current?.reference ?? 'DEMO-T' + (state.trips.length + 1), snapshot: load,
        vehiclePlate: motor.plate, trailerPlate: trailer?.plate ?? null, driverName: driver.firstName + ' ' + driver.lastName,
        warnings, startedAt: null, deliveredAt: null, startKm: null, endKm: null,
        version: (current?.version ?? 0) + 1, createdAt: current?.createdAt ?? now, updatedAt: now, events: current?.events ?? [] };
      if (!current || current.status !== trip.status) trip.events.push({ id: crypto.randomUUID(), actorId: organizationId,
        previous: current?.status ?? null, next: trip.status, reason: null, recordedAt: now });
      if (current) Object.assign(current, trip);
      else state.trips.unshift(trip);
      const booking = state.bookings.find(item => item.freightId === trip.freightId && item.carrier.id === organizationId);
      if (booking) booking.transportStatus = trip.status;
      return trip;
    }
    if (id) return findTrip();
    const filtered = rows.filter(row => (!query.has('status') || row.status === query.get('status')) &&
      (!query.has('vehicleId') || [row.vehicleId, row.trailerId].includes(query.get('vehicleId'))) &&
      (!query.has('driverId') || row.driverId === query.get('driverId')) &&
      (!query.has('before') || row.plannedPickup < query.get('before')!) &&
      (!query.has('after') || row.plannedDelivery >= query.get('after')!) &&
      (!query.has('schedule') || (!terminal.has(row.status) && row.status !== 'DRAFT')) &&
      contains([row.reference, row.snapshot.cargo, row.snapshot.originCity, row.snapshot.destinationCity].join(' '), search));
    filtered.sort((a, b) => query.get('sort') === 'pickup' ? a.plannedPickup.localeCompare(b.plannedPickup)
      : query.get('sort') === 'delivery' ? a.plannedDelivery.localeCompare(b.plannedDelivery) : b.createdAt.localeCompare(a.createdAt));
    return pageOf(filtered, query);
  }
  return undefined;
}

function validateAssignment(state: DemoState, organizationId: string, input: TripInput, editId?: string) {
  const load = record(state.freight.find(row => row.id === input.freightId && row.organizationId === organizationId && row.status === 'ACTIVE'));
  const motor = record(state.vehicles.find(row => row.id === input.vehicleId && row.organizationId === organizationId && !row.archivedAt));
  const trailer = input.trailerId ? record(state.vehicles.find(row => row.id === input.trailerId && row.organizationId === organizationId && !row.archivedAt)) : null;
  const driver = record(state.drivers.find(row => row.id === input.driverId && row.organizationId === organizationId && !row.archivedAt));
  check(motor.type !== 'TRAILER' && (motor.type === 'TRACTOR' ? trailer?.type === 'TRAILER' : !trailer), 'TRIP_EQUIPMENT');
  check(motor.baseStatus === 'AVAILABLE' && (!trailer || trailer.baseStatus === 'AVAILABLE') && driver.baseStatus === 'AVAILABLE', 'TRIP_UNAVAILABLE');
  check(!driver.licenseExpires || driver.licenseExpires >= input.plannedDelivery.slice(0, 10), 'TRIP_LICENSE_EXPIRED');
  const payload = (trailer ?? motor).payloadKg;
  check(payload === null || payload >= load.weightKg, 'TRIP_CAPACITY');
  check(!state.trips.some(row => row.organizationId === organizationId && row.id !== editId &&
    (row.vehicleId === motor.id || (trailer && row.trailerId === trailer.id) || row.driverId === driver.id || row.freightId === load.id) &&
    overlaps(row, input.plannedPickup, input.plannedDelivery)), 'TRIP_CONFLICT');
  const warnings: TripWarning[] = [];
  if (payload === null) warnings.push('PAYLOAD_UNKNOWN');
  if (!driver.licenseExpires) warnings.push('LICENSE_EXPIRY_UNKNOWN');
  if (input.requiredEquipment && !(trailer ?? motor).equipment) warnings.push('EQUIPMENT_UNKNOWN');
  return { load, motor, trailer, driver, payload, warnings };
}

import { manifestView, planAction, planRequest, type ManifestView, type PlanAction } from '@freightos/contracts';
import { combinations, type SearchOptions, optimise, manifestProgress, type Job } from '@freightos/matching';
import { check, record, type DemoRequest } from './operations';

export type DemoManifest = {
  view: ManifestView;
  jobs: Job[];
  payloadKg?: number | null;
  events: NonNullable<PlanAction['event']>[];
};

export function demoManifest({ state, id, body, method, organizationId, now }: DemoRequest) {
  check(state.role === 'carrier');
  const plans = (state.manifests ??= []);
  if (!method) return plans.map((p) => p.view);
  if (!id) {
    const req = planRequest.parse(body);
    const unit = record(state.vehicles.find((v) => v.id === req.vehicleId && v.status === 'AVAILABLE'));
    check(unit.type === 'VAN' || unit.type === 'RIGID');
    const jobs: Job[] = req.bookingIds.map((key) => {
      const row = record(
        state.bookings.find((j) => j.id === key && j.carrier.id === organizationId && j.status === 'CONFIRMED'),
      );
      const l = row.listing;
      check(!l.vehicleType || l.vehicleType === unit.type);
      const p = Date.parse(row.terms.pickupAt),
        d = Date.parse(row.terms.deliveryAt);
      return {
        ...l,
        id: key,
        price: row.terms.price,
        currency: row.terms.currency,
        taxBasis: row.terms.taxBasis,
        pickup: [p, p],
        delivery: [d, d],
        from: l.originCity,
        to: l.destinationCity,
      };
    });
    const tech = unit.registeredTechnical;
    const capacity = {
      ...unit,
      space: tech?.space,
      tareKg: tech?.space?.operatingTareKg,
      grossKg: tech?.maxGrossKg,
    };
    const options: SearchOptions = {
      order: req.order,
      origin: 'Demo',
      start: Math.min(...jobs.map((j) => j.pickup[0])) - 3600000,
      road: () => ({ km: 22, minutes: 30, toll: '2', source: 'DEMO' }),
      overhead: '35',
      serviceCosts: '28',
      energy: unit.id.endsWith('000114')
        ? {
            day: now.slice(0, 10),
            unitPrice: '1.5',
            priceUnit: 'L',
            auxiliary: '0',
            configuration: 'VAN',
            curve: {
              source: { label: 'DEMO', evidence: 'C' },
              basis: 'PAYLOAD_KG',
              configuration: 'VAN',
              energy: 'DIESEL',
              unit: 'L_100KM',
              includesAdBlue: false,
              includesIdle: false,
              includesAuxiliary: false,
              points: [
                { kg: '0', consumption: '9' },
                { kg: '1000', consumption: '12' },
              ],
            },
          }
        : undefined,
    };
    const search = optimise(capacity, jobs, options);
    const chosen = search.best;
    const view = manifestView.parse({
      ...req,
      tripId: null,
      version: 1,
      state: 'DRAFT',
      expires: null,
      jobs,
      stops: chosen?.stops ?? [],
      review: chosen?.review ?? [],
      rejected: chosen ? [] : search.rejected,
      comparisons: jobs.length > 1 ? combinations(capacity, jobs, options) : [],
      alternatives: search.alternatives.map((a) => a.order),
      checked: search.checked,
      partial: search.partial,
      ...manifestProgress(jobs, chosen?.order ?? [], [], capacity.payloadKg),
      ...(chosen ?? search.baseline).economics,
      ledger: null,
    });
    plans.unshift({ view, jobs, events: [], payloadKg: capacity.payloadKg });
    return view;
  }
  const { view, jobs, events, payloadKg } = record(plans.find((p) => p.view.id === id));
  const cmd = planAction.parse(body);
  check(view.version === cmd.version);
  if (cmd.action === 'RESERVE' && view.state === 'DRAFT' && view.stops.length) {
    check(
      !plans.some(
        (p) =>
          p !== plans.find((x) => x.view.id === id) &&
          !['RELEASED', 'DRAFT'].includes(p.view.state) &&
          p.jobs.some((j) => jobs.some((a) => a.id === j.id)),
      ),
    );
    view.state = 'RESERVED';
  } else if (cmd.action === 'RELEASE' && view.state === 'RESERVED') view.state = 'RELEASED';
  else if (cmd.action === 'CONFIRM' && view.state === 'RESERVED' && cmd.review) {
    const unit = record(state.vehicles.find((v) => v.id === view.vehicleId));
    const driver = record(state.drivers.find((v) => v.id === view.driverId));
    view.state = 'CONFIRMED';
    view.tripId = crypto.randomUUID();
    const first = record(state.bookings.find((j) => j.id === jobs[0].id));
    const start = new Date(view.stops[0].arrival).toISOString();
    state.trips.unshift({
      id: view.tripId,
      organizationId,
      reference: 'ML-' + id.slice(0, 6),
      status: 'PLANNED',
      freightId: first.freightId!,
      vehicleId: unit.id,
      driverId: driver.id,
      trailerId: null,
      plannedPickup: start,
      plannedDelivery: new Date(view.stops.at(-1)!.departure).toISOString(),
      requiredEquipment: null,
      note: null,
      snapshot: {
        cargo: 'ML · Demo',
        originCity: view.stops[0].site,
        destinationCity: view.stops.at(-1)!.site,
        originCountry: first.listing.originCountry,
        destinationCountry: first.listing.destinationCountry,
        weightKg: Math.max(...view.stops.map((s) => s.after.kg)),
        pickupDate: start.slice(0, 10),
      },
      vehiclePlate: unit.plate,
      trailerPlate: null,
      driverName: driver.firstName + ' ' + driver.lastName,
      warnings: [],
      startedAt: null,
      deliveredAt: null,
      startKm: null,
      endKm: null,
      version: 1,
      createdAt: now,
      updatedAt: now,
      events: [],
    });
  } else if (cmd.action === 'DISPATCH' && view.state === 'CONFIRMED') view.state = 'RUNNING';
  else if (cmd.action === 'STOP' && view.state === 'RUNNING' && cmd.event) {
    if (cmd.event.stop.startsWith('D'))
      check(
        state.epods.some(
          (e) => e.tripId === view.tripId && e.stopSequence === view.next + 1 && e.id === cmd.event!.evidenceId,
        ),
      );
    check(cmd.event.outcome !== 'DAMAGED' || !!cmd.event.damaged);
    const next = manifestProgress(
      jobs,
      view.stops.map((s) => s.key),
      [...events, cmd.event],
      payloadKg,
    );
    check(cmd.event.outcome !== 'MISSING' || view.next === next.next);
    events.push(cmd.event);
    Object.assign(view, next, { attempts: next.attempts.map((item) => ({ ...item, source: 'DEMO' as const })) });
    if (view.next === view.stops.length) view.state = 'DELIVERED';
  } else if (cmd.action === 'CLOSE' && view.state === 'DELIVERED') view.state = 'COMPLETED';
  else check(false);
  const trip = state.trips.find((t) => t.id === view.tripId);
  if (trip) {
    trip.status =
      view.state === 'COMPLETED'
        ? 'COMPLETED'
        : view.state === 'DELIVERED'
          ? 'DELIVERED'
          : view.state === 'RUNNING'
            ? 'IN_TRANSIT'
            : 'PLANNED';
    for (const booking of state.bookings)
      if (jobs.some((j) => j.id === booking.id)) booking.transportStatus = trip.status;
  }
  view.version++;
  return view;
}

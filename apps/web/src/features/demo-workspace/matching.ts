import {
  matchingEvaluateInputSchema,
  matchingSearchInputSchema,
  returnLoadSearchInputSchema,
  type CostInput,
  type MatchingCandidate,
  type ReturnLoadCandidate,
} from '@freightos/contracts';
import { syntheticP02 } from '@freightos/cpie';
import {
  MATCHING_POLICY_VERSION,
  evaluateCandidatePair,
  evaluateReturnLoadCandidate,
  findAlternativeAssets,
  rankCandidates,
  rankReturnLoadCandidates,
  type MatchingDriverInput,
  type MatchingFinanceContext,
  type MatchingListingInput,
  type MatchingTripWindow,
  type MatchingVehicleInput,
} from '@freightos/matching';
import { demoCompanies, type DemoState } from './fixtures';
import { check, record, type DemoRequest } from './operations';

const DEMO_CITY_COORDS: Record<string, [number, number]> = {
  'i̇stanbul': [41.0082, 28.9784],
  'istanbul': [41.0082, 28.9784],
  'münchen': [48.1351, 11.582],
  'munich': [48.1351, 11.582],
  'bursa': [40.1885, 29.061],
  'milano': [45.4642, 9.19],
  'i̇zmir': [38.4237, 27.1428],
  'izmir': [38.4237, 27.1428],
  'lyon': [45.764, 4.8357],
  'tekirdağ': [40.9781, 27.5117],
  'wien': [48.2082, 16.3738],
  'sakarya': [40.7569, 30.3783],
  'poznań': [52.4064, 16.9252],
  'gebze': [40.8028, 29.4307],
  'rotterdam': [51.9244, 4.4777],
  'konya': [37.8746, 32.4932],
  'praha': [50.0755, 14.4378],
  'çorlu': [41.1592, 27.8001],
  'sofia': [42.6977, 23.3219],
  'edirne': [41.6771, 26.5557],
  'budapest': [47.4979, 19.0402],
};

function cityCoords(city: string): [number, number] | null {
  return DEMO_CITY_COORDS[city.trim().toLocaleLowerCase('tr-TR')]
    ?? DEMO_CITY_COORDS[city.trim().toLocaleLowerCase('en-US')]
    ?? null;
}

function toDomainListing(state: DemoState, organizationId: string, row: DemoState['listings'][number]): MatchingListingInput {
  const o = cityCoords(row.terms.originCity);
  const d = cityCoords(row.terms.destinationCity);
  return {
    id: row.id,
    organizationId: row.owner.id,
    recipientId: row.recipient?.id ?? null,
    owner: row.owner,
    ...(row.recipient ? { recipient: row.recipient } : {}),
    status: row.status,
    version: row.version,
    publishedAt: row.publishedAt,
    saved: row.savedBy.includes(organizationId),
    myBidStatus: state.bids.find(bid => bid.listingId === row.id && bid.carrier.id === organizationId)?.status,
    terms: row.terms,
    originLat: o?.[0] ?? null,
    originLng: o?.[1] ?? null,
    destinationLat: d?.[0] ?? null,
    destinationLng: d?.[1] ?? null,
  };
}

function toDomainVehicles(state: DemoState): MatchingVehicleInput[] {
  return state.vehicles.map(v => ({
    id: v.id,
    organizationId: v.organizationId,
    plate: v.plate,
    type: v.type,
    status: v.baseStatus,
    archivedAt: v.archivedAt,
    payloadKg: v.payloadKg,
    volumeM3: v.volumeM3,
    pallets: v.pallets,
    equipment: v.equipment,
    trailerKind: v.registeredTechnical?.trailerKind ?? null,
    lastKnownCity: v.lastKnownCity ?? null,
    lastKnownCountry: v.lastKnownCountry ?? null,
    lastKnownLat: v.lastKnownLat ?? null,
    lastKnownLng: v.lastKnownLng ?? null,
    locationRecordedAt: v.locationRecordedAt ?? null,
    locationSource: v.locationSource ?? null,
  }));
}

function toDomainDrivers(state: DemoState): MatchingDriverInput[] {
  return state.drivers.map(d => ({
    id: d.id,
    organizationId: d.organizationId,
    firstName: d.firstName,
    lastName: d.lastName,
    status: d.baseStatus,
    archivedAt: d.archivedAt,
    licenseClass: d.licenseClass,
    licenseExpires: d.licenseExpires,
  }));
}

function toDomainTrips(state: DemoState): MatchingTripWindow[] {
  return state.trips.map(t => ({
    id: t.id,
    vehicleId: t.vehicleId,
    trailerId: t.trailerId,
    driverId: t.driverId,
    status: t.status,
    plannedPickup: t.plannedPickup,
    plannedDelivery: t.plannedDelivery,
    deliveredAt: t.deliveredAt,
    destinationCity: t.snapshot.destinationCity,
    destinationCountry: t.snapshot.destinationCountry,
  }));
}

function buildDemoFinanceContext(params: {
  currency: MatchingFinanceContext['currency'];
  day: string;
  loadedKm?: string;
  emptyKm?: string;
  fuelPrice?: string;
  fuelPriceCurrency?: MatchingFinanceContext['fuelPriceCurrency'];
  exchange?: MatchingFinanceContext['exchange'];
}): MatchingFinanceContext {
  const source = { label: 'P02 · Kurgusal Demo', evidence: 'C' as const };
  const totalKm = (Number(params.loadedKm ?? 0) || 0) + (Number(params.emptyKm ?? 0) || 0);
  const lines: CostInput[] = [
    { category: 'ADBLUE', status: 'ESTIMATED', quantity: String(Math.max(1, Math.round(totalKm * 0.015))), unit: 'L', unitPrice: '0.60', currency: 'EUR', source },
    { category: 'TOLL', status: 'ESTIMATED', quantity: String(Math.max(1, totalKm)), unit: 'km', unitPrice: '0.16', currency: 'EUR', source },
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '3', unit: 'day', unitPrice: '155', currency: 'EUR', source },
    { category: 'MAINT', status: 'ESTIMATED', quantity: String(Math.max(1, totalKm)), unit: 'km', unitPrice: '0.09', currency: 'EUR', source },
    { category: 'TYRE', status: 'ESTIMATED', quantity: String(Math.max(1, totalKm)), unit: 'km', unitPrice: '0.04', currency: 'EUR', source },
    { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '85', currency: 'EUR', source },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '95', currency: 'EUR', source },
  ];
  return {
    currency: params.currency,
    date: params.day,
    curve: syntheticP02,
    fuelPrice: params.fuelPrice ?? '1.50',
    fuelPriceCurrency: params.fuelPriceCurrency ?? 'EUR',
    fuelSource: source,
    commission: '0.05',
    commissionSource: source,
    targetMargin: '0.15',
    lines,
    exchange: params.exchange ?? [],
  };
}

export function matching({ state, id: action, organizationId, body, method }: DemoRequest): unknown {
  check(organizationId === demoCompanies.carrier.id && method === 'POST');
  const nowIso = state.anchor;
  const day = nowIso.slice(0, 10);
  const vehicles = toDomainVehicles(state);
  const drivers = toDomainDrivers(state);
  const openTrips = toDomainTrips(state);
  const visibleListings = state.listings
    .filter(row => row.owner.id !== organizationId && row.status === 'PUBLISHED' && (!row.recipient || row.recipient.id === organizationId))
    .map(row => toDomainListing(state, organizationId, row));

  if (action === 'search') {
    const input = matchingSearchInputSchema.parse(body);
    const motorVehicles = vehicles.filter(v => v.type !== 'TRAILER' && v.archivedAt === null);
    const trailers = vehicles.filter(v => v.type === 'TRAILER' && v.archivedAt === null);
    const selectedVehicle = input.vehicleId ? record(motorVehicles.find(v => v.id === input.vehicleId)) : motorVehicles[0];
    const selectedTrailer = input.trailerId !== undefined
      ? (input.trailerId ? record(trailers.find(t => t.id === input.trailerId)) : null)
      : selectedVehicle.type === 'TRACTOR'
        ? trailers.find(t => t.status === 'AVAILABLE') ?? trailers[0] ?? null
        : null;
    const selectedDriver = input.driverId
      ? record(drivers.find(d => d.id === input.driverId))
      : drivers.find(d => d.status === 'AVAILABLE') ?? null;

    const filteredListings = visibleListings.filter(l =>
      (!input.originCountry || l.terms.originCountry === input.originCountry)
      && (!input.destinationCountry || l.terms.destinationCountry === input.destinationCountry)
      && (!input.originCity || l.terms.originCity.toLocaleLowerCase().includes(input.originCity.toLocaleLowerCase()))
      && (!input.destinationCity || l.terms.destinationCity.toLocaleLowerCase().includes(input.destinationCity.toLocaleLowerCase())),
    );

    const candidates: MatchingCandidate[] = filteredListings.map(listing => {
      const finance = buildDemoFinanceContext({
        currency: input.currency,
        day,
        loadedKm: input.manualLoadedKm,
        emptyKm: input.manualEmptyKm,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
      });
      const candidate = evaluateCandidatePair({
        listing,
        vehicle: selectedVehicle,
        trailer: selectedTrailer,
        driver: selectedDriver,
        openTrips,
        options: {
          nowIso,
          organizationId,
          organizationTimeZone: 'Europe/Istanbul',
          manualLocation: input.manualLocation,
          manualEmptyKm: input.manualEmptyKm,
          manualLoadedKm: input.manualLoadedKm,
          finance,
        },
        alternatives: [],
      });
      if (input.includeAlternatives && candidate.eligibility.status !== 'ELIGIBLE') {
        candidate.alternatives = findAlternativeAssets({
          listing,
          vehicles,
          drivers,
          openTrips,
          options: { nowIso, organizationId, organizationTimeZone: 'Europe/Istanbul', manualLocation: input.manualLocation },
          excludeVehicleId: selectedVehicle.id,
          limit: 3,
        });
      }
      return candidate;
    });

    const ranked = rankCandidates({
      candidates,
      sortBy: input.sortBy,
      includeConditional: input.includeConditional,
      includeIneligible: input.includeIneligible,
    });
    const start = (input.page - 1) * input.limit;
    return {
      policyVersion: MATCHING_POLICY_VERSION,
      evaluatedAt: nowIso,
      sortBy: input.sortBy,
      currency: input.currency,
      totalCandidatesEvaluated: candidates.length,
      counts: ranked.counts,
      items: ranked.items.slice(start, start + input.limit),
      page: input.page,
      limit: input.limit,
      total: ranked.items.length,
    };
  }

  if (action === 'evaluate') {
    const input = matchingEvaluateInputSchema.parse(body);
    const listing = record(visibleListings.find(l => l.id === input.listingId));
    const vehicle = record(vehicles.find(v => v.id === input.vehicleId));
    const trailer = input.trailerId ? record(trailersOrNull(vehicles, input.trailerId)) : null;
    const driver = input.driverId ? record(drivers.find(d => d.id === input.driverId)) : null;
    const candidate = evaluateCandidatePair({
      listing,
      vehicle,
      trailer,
      driver,
      openTrips,
      options: {
        nowIso,
        organizationId,
        organizationTimeZone: 'Europe/Istanbul',
        manualLocation: input.manualLocation,
        manualEmptyKm: input.manualEmptyKm,
        manualLoadedKm: input.manualLoadedKm,
        driveHours: input.driveHours,
        waitHours: input.waitHours,
        vehicleDays: input.vehicleDays,
        finance: buildDemoFinanceContext({
          currency: input.currency,
          day,
          loadedKm: input.manualLoadedKm,
          emptyKm: input.manualEmptyKm,
          fuelPrice: input.fuelPrice,
          fuelPriceCurrency: input.fuelPriceCurrency,
          exchange: input.exchange,
        }),
      },
      alternatives: [],
    });
    if (input.includeAlternatives && candidate.eligibility.status !== 'ELIGIBLE') {
      candidate.alternatives = findAlternativeAssets({
        listing,
        vehicles,
        drivers,
        openTrips,
        options: { nowIso, organizationId, organizationTimeZone: 'Europe/Istanbul', manualLocation: input.manualLocation },
        excludeVehicleId: vehicle.id,
        limit: 3,
      });
    }
    return {
      policyVersion: MATCHING_POLICY_VERSION,
      evaluatedAt: nowIso,
      snapshotId: null,
      staleListingWarning: input.listingVersion !== undefined && input.listingVersion !== listing.version,
      candidate,
    };
  }

  if (action === 'return-loads') {
    const input = returnLoadSearchInputSchema.parse(body);
    const trip = input.tripId ? record(state.trips.find(t => t.id === input.tripId)) : state.trips[0];
    const vehicle = input.vehicleId
      ? record(vehicles.find(v => v.id === input.vehicleId))
      : record(vehicles.find(v => v.id === (trip?.vehicleId ?? vehicles[0].id)));
    const trailers = vehicles.filter(v => v.type === 'TRAILER');
    const trailer = input.trailerId !== undefined
      ? (input.trailerId ? record(trailers.find(t => t.id === input.trailerId)) : null)
      : trip?.trailerId
        ? trailers.find(t => t.id === trip.trailerId) ?? null
        : vehicle.type === 'TRACTOR'
          ? trailers[0] ?? null
          : null;
    const driver = input.driverId
      ? record(drivers.find(d => d.id === input.driverId))
      : drivers.find(d => d.id === trip?.driverId) ?? drivers.find(d => d.status === 'AVAILABLE') ?? null;

    const originCity = input.originCity ?? trip?.snapshot.destinationCity ?? vehicle.lastKnownCity ?? 'München';
    const originCountry = input.originCountry ?? trip?.snapshot.destinationCountry ?? vehicle.lastKnownCountry ?? 'DE';
    const returnTargetCity = input.returnTargetCity ?? trip?.snapshot.originCity ?? 'İstanbul';
    const returnTargetCountry = input.returnTargetCountry ?? trip?.snapshot.originCountry ?? 'TR';
    const availableFrom = input.availableFrom ?? trip?.deliveredAt ?? trip?.plannedDelivery ?? nowIso;
    const originCoords = cityCoords(originCity);
    const targetCoords = cityCoords(returnTargetCity);

    const baselineTrip = trip
      ? {
          id: trip.id,
          originCity: trip.snapshot.originCity,
          originCountry: trip.snapshot.originCountry,
          destinationCity: trip.snapshot.destinationCity,
          destinationCountry: trip.snapshot.destinationCountry,
          plannedPickup: trip.plannedPickup,
          plannedDelivery: trip.plannedDelivery,
          revenue: '3000.00',
          currency: 'EUR' as const,
          loadedKm: input.baselineLoadedKm ?? '1800',
          emptyKm: input.baselineEmptyKm ?? '200',
          driveHours: '26',
          waitHours: '4',
          vehicleDays: '3.00',
        }
      : null;

    const results: ReturnLoadCandidate[] = [];
    for (const listing of visibleListings) {
      const candidate = evaluateReturnLoadCandidate({
        listing,
        vehicle,
        trailer,
        driver,
        openTrips,
        options: {
          nowIso,
          organizationId,
          organizationTimeZone: 'Europe/Istanbul',
          availableAfterIso: availableFrom,
          manualLocation: {
            city: originCity,
            country: originCountry,
            lat: input.originLat ?? originCoords?.[0] ?? null,
            lng: input.originLng ?? originCoords?.[1] ?? null,
            recordedAt: availableFrom,
            source: 'LAST_TRIP_DESTINATION',
          },
          manualLoadedKm: input.manualLoadedKm,
          manualEmptyKm: input.manualEmptyKm,
          returnTargetCity,
          returnTargetCountry,
          returnTargetLat: input.returnTargetLat ?? targetCoords?.[0] ?? null,
          returnTargetLng: input.returnTargetLng ?? targetCoords?.[1] ?? null,
          maxDetourKm: input.maxDetourKm,
          baselineTrip,
          baselineEmptyKm: input.baselineEmptyKm,
          baselineLoadedKm: input.baselineLoadedKm,
          finance: buildDemoFinanceContext({
            currency: input.currency,
            day,
            loadedKm: input.manualLoadedKm,
            emptyKm: input.manualEmptyKm,
            fuelPrice: input.fuelPrice,
            fuelPriceCurrency: input.fuelPriceCurrency,
            exchange: input.exchange,
          }),
        },
      });
      if (candidate.eligibility.status !== 'INELIGIBLE') results.push(candidate);
    }

    const ranked = rankReturnLoadCandidates(results);
    const start = (input.page - 1) * input.limit;
    return {
      policyVersion: MATCHING_POLICY_VERSION,
      evaluatedAt: nowIso,
      tripId: trip?.id ?? null,
      baselineOriginCity: originCity,
      baselineOriginCountry: originCountry,
      returnTargetCity,
      returnTargetCountry,
      availableFrom,
      currency: input.currency,
      items: ranked.slice(start, start + input.limit),
      page: input.page,
      limit: input.limit,
      total: ranked.length,
    };
  }

  return undefined;
}

function trailersOrNull(vehicles: readonly MatchingVehicleInput[], id: string) {
  return vehicles.find(v => v.id === id && v.type === 'TRAILER');
}

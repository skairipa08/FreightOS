import {
  matchingEvaluateInputSchema,
  matchingSearchInputSchema,
  returnLoadSearchInputSchema,
  type CandidateRoadDistanceInput,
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

/**
 * Fictional corridor road distances (km) strictly for interactive demo scenarios.
 * Never Haversine/straight-line and never broadcast across unrelated routes.
 */
const DEMO_FICTIONAL_CORRIDOR_KM: Record<string, string> = {
  'İstanbul->München': '1860',
  'Istanbul->Munich': '1860',
  'München->İstanbul': '1860',
  'Munich->Istanbul': '1860',
  'Bursa->Milano': '1790',
  'İzmir->Lyon': '2240',
  'Tekirdağ->Wien': '1340',
  'Sakarya->Poznań': '1980',
  'Gebze->Rotterdam': '2540',
  'Konya->Praha': '2160',
  'Çorlu->Sofia': '410',
  'Edirne->Budapest': '980',
  'İstanbul->Wien': '1490',
  'Milano->İstanbul': '1880',
};

const DEMO_FICTIONAL_APPROACH_KM: Record<string, string> = {
  'İstanbul->İstanbul': '18',
  'İstanbul->Gebze': '48',
  'İstanbul->Çorlu': '115',
  'İstanbul->Tekirdağ': '138',
  'İstanbul->Bursa': '155',
  'İstanbul->Sakarya': '152',
  'İstanbul->Edirne': '235',
  'İstanbul->İzmir': '480',
  'İstanbul->Konya': '660',
  'München->München': '24',
  'München->Milano': '495',
};

function fictionalDemoCorridorKm(originCity: string, destinationCity: string): string | undefined {
  return DEMO_FICTIONAL_CORRIDOR_KM[`${originCity}->${destinationCity}`];
}

function fictionalDemoApproachKm(vehicleCity: string | null | undefined, pickupCity: string): string | undefined {
  if (!vehicleCity) return undefined;
  return DEMO_FICTIONAL_APPROACH_KM[`${vehicleCity}->${pickupCity}`];
}

function resolveCandidateDistance(
  entries: readonly CandidateRoadDistanceInput[],
  listing: MatchingListingInput,
  vehicle: MatchingVehicleInput,
  trailer: MatchingVehicleInput | null,
): CandidateRoadDistanceInput | undefined {
  return entries.find(entry => {
    if (entry.listingId !== listing.id || entry.listingVersion !== listing.version) return false;
    if (entry.vehicleId !== undefined && entry.vehicleId !== vehicle.id) return false;
    if (entry.trailerId !== undefined && (entry.trailerId ?? null) !== (trailer?.id ?? null)) return false;
    return true;
  });
}

function toDomainListing(state: DemoState, organizationId: string, row: DemoState['listings'][number]): MatchingListingInput {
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
    originLat: null,
    originLng: null,
    destinationLat: null,
    destinationLng: null,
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
    space: v.registeredTechnical?.space,
    trailerKind: v.registeredTechnical?.trailerKind ?? null,
    technicalMaxCombinationKg: v.registeredTechnical?.maxCombinationKg ?? null,
    technicalMaxGrossKg: v.registeredTechnical?.maxGrossKg ?? null,
    lastKnownCity: v.lastKnownCity ?? null,
    lastKnownCountry: v.lastKnownCountry ?? null,
    lastKnownLat: null,
    lastKnownLng: null,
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
  variableOnly?: boolean;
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
    variableOnly: params.variableOnly,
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

    const sharedSynthetic = input.syntheticScenarioDistance
      ?? (input.manualLoadedKm !== undefined || input.manualEmptyKm !== undefined
        ? {
            loadedKm: input.manualLoadedKm ?? '0',
            emptyKm: input.manualEmptyKm ?? '0',
            label: 'SHARED_SYNTHETIC_DEMO',
          }
        : undefined);

    const candidates: MatchingCandidate[] = filteredListings.map(listing => {
      const scoped = resolveCandidateDistance(input.candidateDistances, listing, selectedVehicle, selectedTrailer);
      const demoLoadedKm = scoped?.loadedKm
        ?? (!sharedSynthetic ? fictionalDemoCorridorKm(listing.terms.originCity, listing.terms.destinationCity) : undefined);
      const demoEmptyKm = scoped?.emptyKm
        ?? (!sharedSynthetic ? fictionalDemoApproachKm(selectedVehicle.lastKnownCity, listing.terms.originCity) : undefined);

      const useSynthetic = !scoped && sharedSynthetic !== undefined;
      const effectiveLoadedKm = demoLoadedKm ?? sharedSynthetic?.loadedKm;
      const effectiveEmptyKm = demoEmptyKm ?? (sharedSynthetic && input.manualEmptyKm !== undefined
        ? sharedSynthetic.emptyKm
        : sharedSynthetic ? input.syntheticScenarioDistance?.emptyKm : undefined);

      const finance = buildDemoFinanceContext({
        currency: input.currency,
        day,
        loadedKm: effectiveLoadedKm,
        emptyKm: effectiveEmptyKm,
        fuelPrice: input.fuelPrice,
        fuelPriceCurrency: input.fuelPriceCurrency,
        exchange: input.exchange,
        variableOnly: input.variableOnly,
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
          manualEmptyKm: effectiveEmptyKm,
          manualLoadedKm: effectiveLoadedKm,
          distanceSource: scoped?.source ?? (effectiveLoadedKm && effectiveEmptyKm ? 'USER_PROVIDED' : undefined),
          syntheticDistanceUsed: useSynthetic,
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
      scanScope: {
        totalMatchingListings: filteredListings.length,
        scannedListings: filteredListings.length,
        economicallyEvaluatedListings: candidates.filter(c => c.economic.comparable).length,
        partialScan: false,
        budgetExhausted: false,
      },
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
        distanceSource: input.distanceSource,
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
          variableOnly: input.variableOnly,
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

    const baselinePayloadKg = input.baselinePayloadKg ?? trip?.snapshot.weightKg ?? 20000;
    const baselineLoadedKm = input.baselineLoadedKm ?? '1860';
    const baselineEmptyReturnKm = input.baselineEmptyReturnKm ?? fictionalDemoCorridorKm(originCity, returnTargetCity) ?? '1860';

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
          payloadKg: baselinePayloadKg,
          loadedKm: baselineLoadedKm,
          emptyKm: input.baselineEmptyKm ?? '18',
          emptyReturnKm: baselineEmptyReturnKm,
          driveHours: '26',
          waitHours: '4',
          vehicleDays: '3.00',
        }
      : null;

    const results: ReturnLoadCandidate[] = [];
    for (const listing of visibleListings) {
      const scoped = resolveCandidateDistance(input.candidateDistances, listing, vehicle, trailer);
      const effectiveLoadedKm = scoped?.loadedKm ?? fictionalDemoCorridorKm(listing.terms.originCity, listing.terms.destinationCity) ?? input.manualLoadedKm;
      const effectiveEmptyKm = scoped?.emptyKm ?? fictionalDemoApproachKm(originCity, listing.terms.originCity) ?? input.manualEmptyKm;
      const effectivePostEmptyKm = scoped?.postEmptyKm ?? input.returnPostEmptyKm
        ?? (listing.terms.destinationCity === returnTargetCity ? '0' : undefined);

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
            lat: null,
            lng: null,
            recordedAt: availableFrom,
            source: 'LAST_TRIP_DESTINATION',
          },
          manualLoadedKm: effectiveLoadedKm,
          manualEmptyKm: effectiveEmptyKm,
          returnTargetCity,
          returnTargetCountry,
          maxDetourKm: input.maxDetourKm,
          baselineTrip,
          baselinePayloadKg,
          baselineEmptyKm: input.baselineEmptyKm ?? '18',
          baselineLoadedKm,
          baselineEmptyReturnKm,
          returnPostEmptyKm: effectivePostEmptyKm,
          finance: buildDemoFinanceContext({
            currency: input.currency,
            day,
            loadedKm: effectiveLoadedKm,
            emptyKm: effectiveEmptyKm,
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
      scanScope: {
        totalMatchingListings: visibleListings.length,
        scannedListings: visibleListings.length,
        economicallyEvaluatedListings: ranked.filter(r => r.returnEconomics.comparable).length,
        partialScan: false,
        budgetExhausted: false,
      },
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

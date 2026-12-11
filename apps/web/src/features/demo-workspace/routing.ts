import {
  geocodeRequestSchema,
  routeCalculateRequestSchema,
  routeManualTollOverrideRequestSchema,
  routeReturnCompareRequestSchema,
  type CostInput,
  type RouteCalculateResponse,
} from '@freightos/contracts';
import { syntheticP02 } from '@freightos/cpie';
import {
  FixtureRoutingAdapter,
  FixtureTrafficProvider,
  FixtureWeatherAdapter,
  QuotaTracker,
  TruckRoutingEngine,
  applyManualTollOverride,
  type RoutingFinanceContext,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import { demoCompanies, type DemoState } from './fixtures';
import { check, type DemoRequest } from './operations';

const demoFixtureAdapter = new FixtureRoutingAdapter();
const demoTrafficProvider = new FixtureTrafficProvider();
const demoWeatherProvider = new FixtureWeatherAdapter();
const demoQuota = new QuotaTracker(2000);
const demoEngine = new TruckRoutingEngine({
  adapters: [demoFixtureAdapter],
  primaryProvider: 'FIXTURE',
  fallbackProvider: null,
  quota: demoQuota,
  trafficProvider: demoTrafficProvider,
  weatherProvider: demoWeatherProvider,
});

const demoSnapshots = new Map<string, RouteCalculateResponse>();

function buildDemoVehicleAsset(state: DemoState, vehicleId?: string, trailerId?: string | null, payloadKg = 0): VehicleProfileAssetInput {
  const vehicle = vehicleId ? state.vehicles.find(v => v.id === vehicleId) : state.vehicles.find(v => v.type === 'TRACTOR');
  const trailer = trailerId ? state.vehicles.find(v => v.id === trailerId) : state.vehicles.find(v => v.type === 'TRAILER');
  return {
    vehicleId: vehicle?.id ?? null,
    vehicleType: vehicle?.type ?? 'TRACTOR',
    trailerId: trailer?.id ?? null,
    tractorCurbKg: vehicle?.registeredTechnical?.curbKg ?? 7800,
    trailerCurbKg: trailer ? 6700 : null,
    tractorMaxGrossKg: vehicle?.registeredTechnical?.maxGrossKg ?? 18000,
    technicalMaxCombinationKg: vehicle?.registeredTechnical?.maxCombinationKg ?? 40000,
    totalLengthMm: trailer ? 16500 : 8500,
    totalWidthMm: 2550,
    totalHeightMm: vehicle?.registeredTechnical?.heightMm ?? 3950,
    axleCount: trailer ? 5 : 2,
    axleLoadsKg: trailer ? [7500, 11500, 8000, 8000, 8000] : [7500, 10500],
    euroClass: 'EURO_6',
    co2Class: 'CLASS_1',
    fuelEnergyType: 'DIESEL',
    payloadKg,
  };
}

function buildDemoFinanceContext(params: {
  currency: 'EUR' | 'TRY' | 'USD' | 'GBP';
  day: string;
  fuelPrice?: string;
  fuelPriceCurrency?: 'EUR' | 'TRY' | 'USD' | 'GBP';
  exchange?: RoutingFinanceContext['exchange'];
  variableOnly?: boolean;
  configuration: RoutingFinanceContext['configuration'];
}): RoutingFinanceContext {
  const source = { label: 'P02 · Kurgusal Demo', evidence: 'C' as const };
  const lines: CostInput[] = [
    { category: 'DRIVER', status: 'ESTIMATED', quantity: '1', unit: 'day', unitPrice: '155.00', currency: 'EUR', source },
    { category: 'MAINT', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.09', currency: 'EUR', source },
    { category: 'TYRE', status: 'ESTIMATED', quantity: '1', unit: 'km', unitPrice: '0.04', currency: 'EUR', source },
    { category: 'INSURANCE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '85.00', currency: 'EUR', source },
    { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '95.00', currency: 'EUR', source },
  ];
  return {
    currency: params.currency,
    date: params.day,
    configuration: params.configuration,
    curve: syntheticP02,
    fuelPrice: params.fuelPrice ?? '1.50',
    fuelPriceCurrency: params.fuelPriceCurrency ?? 'EUR',
    fuelSource: source,
    adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR', source },
    commission: '0.05',
    commissionSource: source,
    targetMargin: '0.15',
    lines,
    exchange: params.exchange ?? [],
    variableOnly: params.variableOnly,
  };
}

export async function routing({ state, id: action, action: subId, detail: subAction, entryId, organizationId, body, method }: DemoRequest): Promise<unknown> {
  check(organizationId === demoCompanies.carrier.id);
  const nowIso = state.anchor;
  const day = nowIso.slice(0, 10);

  if (action === 'providers' && method === undefined) {
    const status = demoEngine.getStatus();
    const usedToday = demoQuota.getUsed(organizationId, day);
    return {
      primaryProvider: status.primaryProvider,
      fallbackProvider: status.fallbackProvider,
      allowFixtureInEnv: true,
      singleflightScope: status.singleflightScope,
      trafficProviderConfigured: status.trafficProviderConfigured,
      weatherProviderConfigured: status.weatherProviderConfigured,
      providers: status.providers,
      countryTollMatrix: status.countryTollMatrix,
      tenantQuota: {
        dailyBudget: 2000,
        usedToday,
        remainingToday: Math.max(0, 2000 - usedToday),
        dayUtc: day,
        billingBreakdown: demoQuota.getBreakdown(organizationId, day),
      },
    };
  }

  if (action === 'geocode' && method === 'POST') {
    const input = geocodeRequestSchema.parse(body);
    return demoEngine.geocodeLocation(input, { tenantId: organizationId, nowIso, dailyBudget: 2000 });
  }

  if (action === 'calculate' && method === 'POST') {
    const input = routeCalculateRequestSchema.parse(body);
    const vehicleAsset = buildDemoVehicleAsset(state, input.vehicleId, input.trailerId, input.payloadKg);
    const configType =
      vehicleAsset.vehicleType === 'TRACTOR'
        ? (vehicleAsset.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
        : vehicleAsset.vehicleType === 'RIGID'
          ? 'RIGID'
          : 'VAN';
    const finance = buildDemoFinanceContext({
      currency: input.currency,
      day,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      variableOnly: input.variableOnly,
      configuration: configType,
    });
    const res = await demoEngine.calculateRoutes(input, {
      tenantId: organizationId,
      nowIso,
      vehicleAsset,
      finance,
      dailyBudget: 2000,
    });
    if (input.persistSnapshot && res.alternatives.length > 0) {
      const snapId = crypto.randomUUID();
      const withSnap: RouteCalculateResponse = { ...res, snapshotId: snapId, requestId: crypto.randomUUID() };
      demoSnapshots.set(snapId, withSnap);
      return withSnap;
    }
    return res;
  }

  if (action === 'return-compare' && method === 'POST') {
    const input = routeReturnCompareRequestSchema.parse(body);
    const vehicleAsset = buildDemoVehicleAsset(state, input.vehicleId, input.trailerId, input.outboundPayloadKg);
    const configType = vehicleAsset.trailerId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO';
    const finance = buildDemoFinanceContext({
      currency: input.currency,
      day,
      fuelPrice: input.fuelPrice,
      fuelPriceCurrency: input.fuelPriceCurrency,
      exchange: input.exchange,
      configuration: configType,
    });
    return demoEngine.compareReturnLoads(input, {
      tenantId: organizationId,
      nowIso,
      vehicleAsset,
      finance,
      dailyBudget: 2000,
    });
  }

  if (action === 'snapshots' && method === undefined && !subId) {
    const items = Array.from(demoSnapshots.entries()).map(([id, s]) => {
      const sel = s.alternatives.find(a => a.alternativeId === s.selectedAlternativeId) ?? s.alternatives[0];
      return {
        id,
        requestId: s.requestId,
        vehicleId: s.vehicleProfile.vehicleId,
        trailerId: s.vehicleProfile.trailerId,
        listingId: null,
        tripId: null,
        providerId: s.providerUsed,
        dataSourceKind: s.dataSourceKind,
        routeStatus: s.status,
        totalDistanceKm: sel ? sel.totalDistanceKm.toFixed(2) : null,
        tollAmount: sel?.tollSummary.completeTotalAmount ?? null,
        currency: sel?.tollSummary.currency ?? 'EUR',
        cpieEngineVersion: s.cpieEngineVersion,
        createdAt: s.evaluatedAt,
      };
    });
    return { page: 1, limit: 20, total: items.length, items };
  }

  if (action === 'snapshots' && subId && method === undefined) {
    return demoSnapshots.get(subId);
  }

  if (action === 'snapshots' && subId && subAction === 'tolls' && entryId && method === 'PATCH') {
    const snap = demoSnapshots.get(subId);
    if (!snap) return undefined;
    const overrideInput = routeManualTollOverrideRequestSchema.parse(body);
    const ev = snap.alternatives.flatMap(a => a.tollSummary.events).find(e => e.chargeEventId === entryId);
    if (!ev) return undefined;
    return applyManualTollOverride({
      event: ev,
      amount: overrideInput.amount,
      currency: overrideInput.currency,
      targetCurrency: ev.normalizedCurrency,
      day,
      exchange: [],
      actorId: organizationId,
      nowIso,
      reason: overrideInput.reason,
      sourceLabel: overrideInput.sourceLabel,
    });
  }

  return undefined;
}

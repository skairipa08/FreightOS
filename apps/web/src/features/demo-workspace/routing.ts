import {
  geocodeRequestSchema,
  routeCalculateRequestSchema,
  routeManualTollOverrideRequestSchema,
  routeReturnCompareRequestSchema,
  type RouteCalculateResponse,
} from '@freightos/contracts';
import {
  applyManualTollOverride,
  type VehicleProfileAssetInput,
} from '@freightos/routing';
import { demoCompanies, type DemoState } from './fixtures';
import { check, type DemoRequest } from './operations';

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

async function callUnifiedRoutingApi<T>(body: Record<string, unknown>): Promise<T> {
  const res = await fetch('/api/routing/demo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as T & { error?: string; message?: string };
  if (!res.ok) {
    throw new Error(json.message || json.error || `HTTP ${res.status}`);
  }
  return json;
}

/**
 * Unified operational routing adapter for demo workspaces.
 * Uses the real server-side TruckRoutingEngine + CustomRoutingAdapter (Valhalla 3.9.3 + TR/BG OSM)
 * via same-origin `/api/routing/demo`. Synthetic/fixture adapters are prohibited in runtime paths.
 */
export async function routing({ state, id: action, action: subId, detail: subAction, entryId, organizationId, body, method }: DemoRequest): Promise<unknown> {
  check(organizationId === demoCompanies.carrier.id);
  const nowIso = state.anchor;
  const day = nowIso.slice(0, 10);

  if (action === 'providers' && method === undefined) {
    const res = await fetch('/api/routing/demo', { cache: 'no-store' });
    if (!res.ok) {
      return {
        primaryProvider: 'CUSTOM',
        fallbackProvider: null,
        allowFixtureInEnv: false,
        singleflightScope: 'PROCESS_LOCAL_SINGLEFLIGHT',
        trafficProviderConfigured: false,
        weatherProviderConfigured: false,
        providers: [],
        countryTollMatrix: [],
        tenantQuota: {
          dailyBudget: 5000,
          usedToday: 0,
          remainingToday: 5000,
          dayUtc: day,
          billingBreakdown: {},
        },
      };
    }
    return res.json();
  }

  if (action === 'geocode' && method === 'POST') {
    const input = geocodeRequestSchema.parse(body);
    return callUnifiedRoutingApi({
      action: 'geocode',
      nowIso,
      payload: input,
    });
  }

  if (action === 'calculate' && method === 'POST') {
    const input = routeCalculateRequestSchema.parse(body);
    const vehicleAsset = buildDemoVehicleAsset(state, input.vehicleId, input.trailerId, input.payloadKg);
    const res = await callUnifiedRoutingApi<RouteCalculateResponse>({
      action: 'calculate',
      nowIso,
      vehicleAsset,
      payload: input,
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
    return callUnifiedRoutingApi({
      action: 'return-compare',
      nowIso,
      vehicleAsset,
      payload: input,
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

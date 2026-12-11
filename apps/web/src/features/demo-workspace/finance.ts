import { calculateTrip, CalculationError, decimal, money, syntheticP02, type EngineInput } from '@freightos/cpie';
import { calculationInput, curveSchema, entryInput, finalizeInput, marketQuoteInput, profileInput, reversalInput, scenariosInput,
  type CostInput } from '@freightos/contracts';
import type { DemoState } from './fixtures';
import { demoCompanies, demoId } from './fixtures';
import { check, record, type DemoRequest } from './operations';

const source = { label: 'P02 · Demo', evidence: 'C' as const };
const costs: readonly [CostInput['category'], string][] = [
  ['TOLL', '310'], ['BRIDGE_TUNNEL', '50'], ['DRIVER', '390'], ['ALLOWANCE', '160'], ['MAINT', '154'], ['TYRE', '66'],
  ['TRACTOR_DEPRECIATION', '190'], ['TRAILER_DEPRECIATION', '60'], ['INSURANCE', '90'], ['OFFICE', '100'], ['PARK', '25'], ['CUSTOMS', '35'],
];

export function p02(date: string): EngineInput {
  return { date, currency: 'EUR', configuration: 'TRACTOR_TRAILER', revenue: '3000', loadedKm: '1800', emptyKm: '400',
    payloadKg: '20000', driveHours: '28', waitHours: '4', vehicleDays: '4', curve: syntheticP02, fuelPrice: '1.50', fuelSource: source,
    commission: '0.05', commissionSource: source, targetMargin: '0.15', exchange: [], tollIncludesCrossings: false,
    adBlue: { ratio: '0.053', price: '0.59445', currency: 'EUR', source },
    lines: costs.map(([category, unitPrice]) => ({ category, unitPrice, currency: 'EUR', quantity: '1', unit: 'trip', source, status: 'ESTIMATED' })) };
}

export function seedDemoEstimate(state: DemoState) {
  const trip = state.trips[0];
  const input = p02(state.anchor.slice(0, 10));
  state.estimates.push({ id: demoId(950), title: 'P02 · Demo', tripId: trip.id, freightId: trip.freightId,
    createdAt: state.anchor, result: calculateTrip(input), snapshot: input });
}

export function finance({ state, query, area, id, action, detail, entryId, organizationId, body, method, now }: DemoRequest): unknown {
  check(organizationId === demoCompanies.carrier.id);
  const trip = (value: string | undefined) => record(state.trips.find(row => row.id === value && row.organizationId === organizationId));
  const load = (value: string | undefined) => record(state.freight.find(row => row.id === value && row.organizationId === organizationId));
  const privateResult = (input: ReturnType<typeof calculationInput.parse>) => {
    const selectedTrip = input.tripId ? trip(input.tripId) : null;
    const selected = load(selectedTrip?.freightId ?? input.freightId);
    return { selected, result: estimate(input, selected.rateAmount, selected.weightKg, selectedTrip?.vehicleId) };
  };
  const estimate = (input: ReturnType<typeof marketQuoteInput.parse> | ReturnType<typeof calculationInput.parse>,
    rate: string, weight: number, vehicleId?: string) => {
    const vehicle = state.vehicles.find(row => row.id === (input.vehicleId ?? vehicleId) && row.organizationId === organizationId);
    const curve = state.profiles.find(row => row.id === input.curveProfileId);
    const configuration = vehicle?.type === 'TRACTOR' ? (input.trailerId || vehicleId ? 'TRACTOR_TRAILER' : 'TRACTOR_SOLO')
      : vehicle?.type === 'VAN' ? 'VAN' : 'RIGID';
    const realCurve = curve?.kind === 'CONSUMPTION' ? curveSchema.safeParse(curve.configuration).data : undefined;
    const sample = input.exampleP02 && configuration === 'TRACTOR_TRAILER' && input.currency === 'EUR' ? p02(input.date) : undefined;
    try {
      return calculateTrip({ ...sample, ...input, revenue: input.revenue ?? rate, payloadKg: String(weight), configuration,
        emptyConfiguration: input.emptyConfiguration === 'TRACTOR_SOLO' ? 'TRACTOR_SOLO' : undefined,
        lines: sample ? [...sample.lines.filter(row => !input.lines.some(line => line.category === row.category)), ...input.lines] : input.lines,
        fuelPrice: input.fuelPrice ?? sample?.fuelPrice,
        commission: input.commission ?? sample?.commission,
        targetMargin: input.targetMargin ?? sample?.targetMargin,
        curve: realCurve ?? (configuration === 'TRACTOR_TRAILER' ? syntheticP02 : undefined),
        fuelSource: input.fuelPrice || sample ? source : undefined, commissionSource: input.commission || sample ? source : undefined,
        variableOnly: input.costContext?.scope === 'VARIABLE' });
    } catch (error) {
      if (error instanceof CalculationError) check(false, error.code);
      throw error;
    }
  };
  if (area === 'marketplace') {
    const listing = record(state.listings.find(row => row.id === action &&
      row.status === 'PUBLISHED' && (!row.recipient || row.recipient.id === organizationId)));
    const input = marketQuoteInput.parse(body);
    check(input.listingVersion === listing.version);
    const row = { id: input.id, listingId: listing.id, listingVersion: listing.version,
      result: estimate(input, listing.terms.price ?? '0', listing.terms.weightKg) };
    state.quotes.unshift(row);
    return row;
  }
  if (id === 'estimates') {
    if (!method) return state.estimates.filter(row => (!query.has('tripId') || row.tripId === query.get('tripId')) &&
      (!query.has('freightId') || row.freightId === query.get('freightId')));
    const input = calculationInput.parse(body);
    const { result, selected } = privateResult(input);
    if (action === 'calculate') return result;
    const row = { id: input.id ?? crypto.randomUUID(), title: input.title, result, snapshot: input,
      tripId: input.tripId ?? null, freightId: selected.id, createdAt: now };
    state.estimates.unshift(row);
    return row;
  }
  if (id === 'scenarios' && action === 'compare' && method === 'POST') {
    return scenariosInput.parse(body).scenarios.map(input => ({ title: input.title, result: privateResult(input).result }));
  }
  if (id === 'cost-profiles') {
    if (!method) return state.profiles;
    const input = profileInput.parse(body);
    const row = { id: crypto.randomUUID(), name: input.name, version: 1, kind: input.kind,
      effectiveOn: input.effectiveOn, vehicleId: 'vehicleId' in input ? input.vehicleId ?? null : null,
      driverId: 'driverId' in input ? input.driverId : null, configuration: input.configuration, createdAt: now };
    state.profiles.unshift(row);
    return row;
  }
  const sum = (rows: DemoState['entries'], kind: 'COST' | 'REVENUE') =>
    rows.filter(row => row.kind === kind && !row.reversedAt && row.details.classification === 'ECONOMIC')
      .reduce((total, row) => total.plus(row.amount), decimal(0));
  const actuals = (tripId: string, currency: 'EUR' | 'TRY' | 'USD' | 'GBP' = 'EUR') => {
    const entries = state.entries.filter(row => row.tripId === tripId && row.currency === currency);
    const revenue = sum(entries, 'REVENUE'), cost = sum(entries, 'COST');
    const complete = entries.some(row => row.kind === 'COST' && !row.reversedAt) && entries.some(row => row.kind === 'REVENUE' && !row.reversedAt);
    return { currency, entries, knownCosts: money(cost), knownRevenue: money(revenue),
      cost: complete ? money(cost) : null, profit: complete ? money(revenue.minus(cost)) : null,
      missing: complete ? [] : ['MISSING_CORE_COSTS'] };
  };
  if (id === 'overview') {
    const completed = state.trips.filter(row => row.organizationId === organizationId && row.status === 'COMPLETED');
    const currencies = [...new Set(state.entries.map(row => row.currency))];
    return { costs: state.entries.filter(row => row.kind === 'COST'), revenue: state.entries.filter(row => row.kind === 'REVENUE'),
      incompleteTrips: completed.filter(row => actuals(row.id).profit === null).length,
      completeTrips: completed.filter(row => actuals(row.id).profit !== null).length,
      totals: currencies.map(currency => {
        const entries = state.entries.filter(row => row.currency === currency);
        const revenue = sum(entries, 'REVENUE'), cost = sum(entries, 'COST'), profit = revenue.minus(cost);
        return { currency, revenue: money(revenue), cost: money(cost), profit: money(profit), margin: revenue.isZero() ? null : profit.div(revenue).toFixed(6),
          costPerKm: null, withDistance: 0, profitable: completed.filter(row => Number(actuals(row.id, currency).profit) > 0).length,
          loss: completed.filter(row => Number(actuals(row.id, currency).profit) < 0).length };
      }) };
  }
  if (id === 'trips') {
    const selected = trip(action);
    const rows = state.entries.filter(row => row.tripId === selected.id);
    if (detail === 'reconcile' && method === 'POST') {
      const input = finalizeInput.parse(body);
      check(state.estimates.some(row => row.id === input.estimateId && row.tripId === selected.id));
      return actuals(selected.id, input.currency);
    }
    if (detail === 'actual') return actuals(selected.id);
    if (detail === 'variance') {
      const baseline = state.estimates.find(row => row.tripId === selected.id) ?? null;
      const actual = actuals(selected.id, baseline?.result.currency);
      const delta = actual.profit !== null && baseline?.result.profit ? decimal(actual.profit).minus(baseline.result.profit) : null;
      const categories = [...new Set(rows.filter(row => row.kind === 'COST').map(row => row.category))].map(category => {
        const estimated = baseline?.result.lines.find(row => row.category === category)?.amount ?? null;
        const value = money(sum(rows.filter(row => row.category === category && row.currency === actual.currency), 'COST'));
        return { category, estimated, actual: value, difference: estimated === null ? null : money(decimal(value).minus(estimated)), ratio: null };
      });
      return { actual, estimate: baseline, delta: delta === null ? null : money(delta), deltaRatio: null, revenueEffect: null,
        costEffect: null, categories, operations: { warnings: [], hours: null,
          km: selected.startKm !== null && selected.endKm !== null ? selected.endKm - selected.startKm : null } };
    }
    if (detail === 'entries' && method === 'POST') {
      const entry = record(rows.find(row => row.id === entryId));
      const input = reversalInput.parse(body);
      check(!entry.reversedAt);
      entry.reversedAt = now;
      entry.reversalReason = input.reason;
      return entry;
    }
    if (detail === 'costs' || detail === 'revenue') {
      const kind = detail === 'costs' ? 'COST' : 'REVENUE';
      if (!method) return rows.filter(row => row.kind === kind);
      const input = entryInput.parse(body);
      check(selected.status === 'COMPLETED');
      const row: DemoState['entries'][number] = { id: input.id, tripId: selected.id, kind, category: input.category, currency: input.currency,
        amount: money(decimal(input.quantity).times(input.unitPrice)), transactionOn: input.transactionOn, details: input,
        reversedAt: null, reversalReason: null };
      state.entries.unshift(row);
      return row;
    }
  }
  return undefined;
}

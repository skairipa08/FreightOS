import {
  appliedCalibrationSchema,
  calibrationAccuracySummarySchema,
  calculationResult,
  entryInput,
  minimumCalibrationTrips,
  type AppliedCalibration,
  type CalibrationAccuracySummary,
  type CalculationResult,
  type Curve,
} from '@freightos/contracts';
import type { CpieCalibrationProposal, Prisma } from '@prisma/client';
import { decimal, money } from './cpie';
import { basisOf } from './finance-actuals';
import { entrySignature, ledgerTotals } from './finance-ledger';

export type CalibrationScope = 'CONSUMPTION_MULTIPLIER' | 'TOLL_FACTOR' | 'WAIT_BASELINE';

const CALIBRATION_SCOPES: readonly CalibrationScope[] = [
  'CONSUMPTION_MULTIPLIER',
  'TOLL_FACTOR',
  'WAIT_BASELINE',
];

const TOLL_CATEGORIES = new Set(['TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL']);

export interface ActiveCalibrationEntry extends AppliedCalibration {
  evidenceCount: number;
}

export interface ActiveCalibrationCatalog {
  proposals: ActiveCalibrationEntry[];
}

export interface ResolvedVehicleCalibrations {
  applied: AppliedCalibration[];
  byScope: Partial<Record<CalibrationScope, AppliedCalibration>>;
}

export interface NormalizedBaseline {
  estimatedLitres: string | null;
  rawTractionLitres: string | null;
  nonTractionLitres: string | null;
  estimatedTollAmount: string | null;
  estimatedWaitHours: string | null;
}

function parseCalibrationMeta(row: CpieCalibrationProposal) {
  return (row.snapshotDetails ?? {}) as {
    vehicleId?: string | null;
    samples?: Array<{ closureId?: string; view?: unknown }>;
    rollback?: { actorId: string; at: string; reason: string };
  };
}

async function loadValidClosuresMap(
  tx: Pick<Prisma.TransactionClient, 'trip'>,
  organizationId: string,
  tripIds: readonly string[],
): Promise<Map<string, string>> {
  if (tripIds.length === 0) return new Map();
  const trips = await tx.trip.findMany({
    where: {
      organizationId,
      status: 'COMPLETED',
      id: { in: [...tripIds] },
    },
    select: {
      id: true,
      financeEntries: { where: { reversedAt: null }, select: { id: true, reversedAt: true } },
      financeReconciliations: {
        take: 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { id: true, details: true },
      },
    },
  });
  const result = new Map<string, string>();
  for (const trip of trips) {
    const closure = trip.financeReconciliations[0];
    if (closure && (closure.details as { signature?: string })?.signature === entrySignature(trip.financeEntries)) {
      result.set(trip.id, closure.id);
    }
  }
  return result;
}

export async function loadActiveCalibrationCatalog(
  tx: Pick<Prisma.TransactionClient, 'cpieCalibrationProposal' | 'trip'>,
  organizationId: string,
): Promise<ActiveCalibrationCatalog> {
  const rows = await tx.cpieCalibrationProposal.findMany({
    where: { organizationId, status: 'APPROVED' },
    orderBy: [{ versionNumber: 'desc' }, { id: 'asc' }],
  });
  if (rows.length === 0) {
    return { proposals: [] };
  }

  const evidenceTripIds = [...new Set(rows.flatMap(r => r.evidenceTripIds))];
  const closures = await loadValidClosuresMap(tx, organizationId, evidenceTripIds);
  const seenKeys = new Set<string>();
  const proposals: ActiveCalibrationEntry[] = [];

  for (const row of rows) {
    const meta = parseCalibrationMeta(row);
    const scope = row.targetScope as CalibrationScope;
    if (!CALIBRATION_SCOPES.includes(scope)) continue;
    const vehicleId = meta.vehicleId ?? null;
    const key = `${scope}/${vehicleId ?? 'company'}`;
    if (seenKeys.has(key)) continue;
    if (meta.rollback || !Array.isArray(meta.samples) || row.evidenceCount < minimumCalibrationTrips) continue;
    const allClosuresValid =
      row.evidenceTripIds.length >= minimumCalibrationTrips
      && row.evidenceTripIds.every((id, idx) => closures.has(id) && closures.get(id) === meta.samples?.[idx]?.closureId);
    if (!allClosuresValid) continue;

    seenKeys.add(key);
    proposals.push({
      proposalId: row.id,
      versionNumber: row.versionNumber,
      targetScope: scope,
      value: row.proposedValue.toString(),
      vehicleId,
      evidenceCount: row.evidenceCount,
    });
  }

  return { proposals };
}

export function pickCalibrationsForVehicle(
  catalog: ActiveCalibrationCatalog,
  vehicleId?: string | null,
): ResolvedVehicleCalibrations {
  const applied: AppliedCalibration[] = [];
  const byScope: Partial<Record<CalibrationScope, AppliedCalibration>> = {};

  for (const scope of CALIBRATION_SCOPES) {
    const vehicleSpecific = vehicleId
      ? catalog.proposals.find(p => p.targetScope === scope && p.vehicleId === vehicleId)
      : undefined;
    const companyWide = catalog.proposals.find(p => p.targetScope === scope && p.vehicleId === null);
    const chosen = vehicleSpecific ?? companyWide;
    if (!chosen) continue;

    const entry: AppliedCalibration = {
      proposalId: chosen.proposalId,
      versionNumber: chosen.versionNumber,
      targetScope: chosen.targetScope,
      value: chosen.value,
      vehicleId: chosen.vehicleId,
    };
    byScope[scope] = entry;
    applied.push(entry);
  }

  return { applied, byScope };
}

export async function resolveActiveCalibrations(
  tx: Pick<Prisma.TransactionClient, 'cpieCalibrationProposal' | 'trip'>,
  organizationId: string,
  vehicleId?: string | null,
): Promise<ResolvedVehicleCalibrations> {
  const catalog = await loadActiveCalibrationCatalog(tx, organizationId);
  return pickCalibrationsForVehicle(catalog, vehicleId);
}

export function applyConsumptionCalibrationToCurve(
  curve: Curve | undefined,
  multiplierStr: string,
): Curve | undefined {
  if (!curve) return undefined;
  const mult = decimal(multiplierStr);
  if (mult.eq(1)) return curve;
  return {
    ...curve,
    points: curve.points.map(point => ({
      ...point,
      consumption: decimal(point.consumption).mul(mult).toFixed(6),
    })),
  };
}

export function canonicalAppliedCalibrations(list: readonly AppliedCalibration[] | undefined): string {
  const items = (list ?? [])
    .map(c => `${c.proposalId}:${c.versionNumber}:${c.targetScope}:${decimal(c.value).toString()}:${c.vehicleId ?? ''}`)
    .sort();
  return JSON.stringify(items);
}

export function normalizeBaselineForSample(params: {
  estimateResult: CalculationResult | null;
  estimateInput: Record<string, unknown> | null;
  estimateSnapshot: Record<string, unknown> | null;
  estimatedTollAmount: string | null;
  estimatedWaitHours: string | null;
}): NormalizedBaseline {
  const { estimateResult, estimateInput, estimateSnapshot, estimatedTollAmount, estimatedWaitHours } = params;

  const rawCalList = estimateSnapshot?.appliedCalibrations ?? estimateResult?.appliedCalibrations ?? [];
  const parsedCals = appliedCalibrationSchema.array().safeParse(rawCalList);
  const applied = parsedCals.success ? parsedCals.data : [];

  let estimatedLitres: string | null = null;
  let rawTractionLitres: string | null = null;
  let nonTractionLitres: string | null = null;

  if (estimateResult?.fuelLitres !== null && estimateResult?.fuelLitres !== undefined) {
    const estTotal = decimal(estimateResult.fuelLitres);
    const cm = applied.find(c => c.targetScope === 'CONSUMPTION_MULTIPLIER');
    const fuelLegs = estimateResult.fuelLegs;

    let calTraction: ReturnType<typeof decimal>;
    let nonTraction: ReturnType<typeof decimal>;
    if (Array.isArray(fuelLegs) && fuelLegs.length > 0) {
      calTraction = fuelLegs.reduce((sum, leg) => sum.add(leg.litres), decimal(0));
      const diff = estTotal.sub(calTraction);
      nonTraction = diff.lt(0) ? decimal(0) : diff;
    } else {
      const idle = estimateInput?.idleLitres !== undefined ? decimal(String(estimateInput.idleLitres)) : decimal(0);
      const aux = estimateInput?.auxiliaryLitres !== undefined ? decimal(String(estimateInput.auxiliaryLitres)) : decimal(0);
      nonTraction = idle.add(aux);
      const diff = estTotal.sub(nonTraction);
      calTraction = diff.lt(0) ? estTotal : diff;
    }

    if (cm && decimal(cm.value).gt(0)) {
      const rawTraction = calTraction.div(cm.value);
      const rawTotal = rawTraction.add(nonTraction);
      estimatedLitres = rawTotal.toFixed(2);
      rawTractionLitres = rawTraction.toFixed(6);
      nonTractionLitres = nonTraction.toFixed(6);
    } else {
      estimatedLitres = estTotal.toFixed(2);
      rawTractionLitres = calTraction.toFixed(6);
      nonTractionLitres = nonTraction.toFixed(6);
    }
  }

  let normalizedToll = estimatedTollAmount;
  const tf = applied.find(c => c.targetScope === 'TOLL_FACTOR');
  if (tf && decimal(tf.value).gt(0) && estimateResult) {
    const scaledCatsRaw = estimateSnapshot?.calibrationScaledTollCategories;
    const scaledCats = Array.isArray(scaledCatsRaw)
      ? new Set(scaledCatsRaw.map(v => String(v)))
      : null;

    const manualLinesRaw = Array.isArray(estimateInput?.lines) ? estimateInput.lines : [];
    const manualCategories = new Set(
      manualLinesRaw
        .filter((l): l is { category?: string; status?: string } => Boolean(l && typeof l === 'object'))
        .filter(l => l.status !== 'NOT_APPLICABLE' && l.status !== 'MISSING' && typeof l.category === 'string')
        .map(l => l.category!),
    );

    const tollLines = estimateResult.lines.filter(
      l => TOLL_CATEGORIES.has(l.category) && l.status !== 'NOT_APPLICABLE',
    );
    if (tollLines.length > 0 && tollLines.every(l => l.amount !== null)) {
      let sum = decimal(0);
      for (const line of tollLines) {
        const amt = decimal(line.amount!);
        const wasScaled =
          line.source?.evidence !== 'A'
          && (scaledCats ? scaledCats.has(line.category) : !manualCategories.has(line.category));
        sum = sum.add(wasScaled ? amt.div(tf.value) : amt);
      }
      normalizedToll = money(sum);
    }
  }

  return {
    estimatedLitres,
    rawTractionLitres,
    nonTractionLitres,
    estimatedTollAmount: normalizedToll,
    estimatedWaitHours,
  };
}

export async function summarizeCalibrationAccuracy(
  tx: Prisma.TransactionClient,
  organizationId: string,
  redactedByRole = false,
): Promise<CalibrationAccuracySummary> {
  const catalog = await loadActiveCalibrationCatalog(tx, organizationId);

  const activeByScope: CalibrationAccuracySummary['activeByScope'] = [];
  for (const scope of CALIBRATION_SCOPES) {
    const matching = catalog.proposals.filter(p => p.targetScope === scope);
    if (matching.length === 0) {
      activeByScope.push({
        targetScope: scope,
        proposalId: null,
        versionNumber: null,
        vehicleId: null,
        activeValue: scope === 'WAIT_BASELINE' ? '2.00' : '1.000000',
        isBaselineDefault: true,
        evidenceCount: 0,
      });
    } else {
      for (const entry of matching) {
        activeByScope.push({
          targetScope: entry.targetScope,
          proposalId: entry.proposalId,
          versionNumber: entry.versionNumber,
          vehicleId: entry.vehicleId,
          activeValue: entry.value,
          isBaselineDefault: false,
          evidenceCount: entry.evidenceCount,
        });
      }
    }
  }

  if (redactedByRole) {
    return calibrationAccuracySummarySchema.parse({
      activeByScope,
      overallMaePct: null,
      overallMapePct: null,
      overallBiasPct: null,
      beforeVsAfter: CALIBRATION_SCOPES.map(targetScope => ({
        targetScope,
        sampleCount: 0,
        maeBeforePct: null,
        maeAfterPct: null,
        biasPct: null,
      })),
      sampleCount: 0,
      redactedByRole: true,
    });
  }

  const trips = await tx.trip.findMany({
    where: { organizationId, status: 'COMPLETED' },
    orderBy: [{ deliveredAt: 'desc' }, { createdAt: 'desc' }],
    take: 100,
    include: {
      financeEntries: { where: { reversedAt: null } },
      financeReconciliations: {
        take: 1,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: { estimate: true },
      },
      estimates: {
        take: 1,
        orderBy: [{ createdAt: 'desc' }],
      },
      waitDisputeCases: {
        select: { totalRecordedWaitMinutes: true },
      },
    },
  });

  const org = await tx.organization.findUnique({
    where: { id: organizationId },
    select: { currency: true },
  });
  const orgCurrency = (org?.currency ?? 'EUR') as 'EUR' | 'TRY' | 'USD' | 'GBP';

  type ScopeMetrics = {
    beforeAbsPct: ReturnType<typeof decimal>[];
    afterAbsPct: ReturnType<typeof decimal>[];
    afterBiasPct: ReturnType<typeof decimal>[];
  };
  const metricsByScope: Record<CalibrationScope, ScopeMetrics> = {
    CONSUMPTION_MULTIPLIER: { beforeAbsPct: [], afterAbsPct: [], afterBiasPct: [] },
    TOLL_FACTOR: { beforeAbsPct: [], afterAbsPct: [], afterBiasPct: [] },
    WAIT_BASELINE: { beforeAbsPct: [], afterAbsPct: [], afterBiasPct: [] },
  };
  const overallAfterAbsPct: ReturnType<typeof decimal>[] = [];
  const overallAfterBiasPct: ReturnType<typeof decimal>[] = [];
  let sampleCount = 0;

  for (const trip of trips) {
    const closure = trip.financeReconciliations[0];
    if (!closure) continue;
    const details = closure.details as {
      signature?: string;
      input?: { exchange?: Array<{ from: 'EUR' | 'TRY' | 'USD' | 'GBP'; to: 'EUR' | 'TRY' | 'USD' | 'GBP'; rate: string; date: string; source: { label: string; evidence: 'A' | 'B' | 'C' | 'U' }; kind: 'MANUAL' | 'TEST' }> };
      cost?: string;
      revenue?: string;
    } | undefined;
    if (!details || details.signature !== entrySignature(trip.financeEntries)) continue;

    const estimate = closure.estimate ?? trip.estimates[0] ?? null;
    const parsedResult = estimate ? calculationResult.safeParse(estimate.result) : null;
    const estResult = parsedResult?.success ? parsedResult.data : null;
    const estInput = (estimate?.input ?? null) as Record<string, unknown> | null;
    const estSnapshot = (estimate?.snapshot ?? null) as Record<string, unknown> | null;
    const currency = (estResult?.currency ?? orgCurrency) as 'EUR' | 'TRY' | 'USD' | 'GBP';
    const basis = ((estSnapshot?.taxBasis as 'NET' | 'GROSS' | undefined) ?? 'NET');
    const totals = ledgerTotals(trip.financeEntries, currency, details.input?.exchange ?? [], basis);
    const hasReconciledActuals =
      totals.warnings.size === 0
      && details.cost !== undefined
      && details.revenue !== undefined
      && totals.knownCosts.eq(details.cost)
      && totals.knownRevenue.eq(details.revenue);
    if (!hasReconciledActuals) continue;

    const verified = (category: string) =>
      totals.groups.get(category)?.every(e => e.source.evidence === 'A' && basisOf(e) === 'MEASURED' && !!e.externalRef);

    const fuelEntries = trip.financeEntries.filter(
      e => e.kind === 'COST' && e.category === 'FUEL' && entryInput.parse(e.details).classification === 'ECONOMIC',
    );
    let measuredLitres = decimal(0);
    let hasMeasuredFuel = false;
    for (const row of fuelEntries) {
      const det = entryInput.parse(row.details);
      if (det.unit === 'L_MEASURED') {
        measuredLitres = measuredLitres.add(det.quantity);
        hasMeasuredFuel = true;
      }
    }

    const tollLines = estResult?.lines.filter(l => TOLL_CATEGORIES.has(l.category) && l.status !== 'NOT_APPLICABLE') ?? [];
    const estTollDec =
      tollLines.length > 0 && tollLines.every(l => l.amount !== null)
        ? tollLines.reduce((sum, l) => sum.add(l.amount!), decimal(0))
        : null;
    const tollAmounts = [...totals.costs].filter(([cat]) => TOLL_CATEGORIES.has(cat));
    const actualTollDec =
      tollAmounts.length > 0 && !totals.warnings.has('FX_MISSING') && !totals.warnings.has('TAX_MISSING')
        ? tollAmounts.reduce((sum, [, val]) => sum.add(val), decimal(0))
        : null;

    const recordedWaitMinutes = trip.waitDisputeCases.reduce((s, w) => s + w.totalRecordedWaitMinutes, 0);
    const recordedWaitHours = trip.waitDisputeCases.length > 0 ? decimal(recordedWaitMinutes).div(60) : null;

    const rawBaseline = normalizeBaselineForSample({
      estimateResult: estResult,
      estimateInput: estInput,
      estimateSnapshot: estSnapshot,
      estimatedTollAmount: estTollDec ? money(estTollDec) : null,
      estimatedWaitHours: estInput?.waitHours !== undefined ? String(estInput.waitHours) : null,
    });
    const activeForVehicle = pickCalibrationsForVehicle(catalog, trip.vehicleId).byScope;

    let tripUsed = false;

    if (
      verified('FUEL')
      && hasMeasuredFuel
      && measuredLitres.gt(0)
      && rawBaseline.estimatedLitres !== null
      && rawBaseline.rawTractionLitres !== null
    ) {
      const beforePred = decimal(rawBaseline.estimatedLitres);
      const mult = activeForVehicle.CONSUMPTION_MULTIPLIER
        ? decimal(activeForVehicle.CONSUMPTION_MULTIPLIER.value)
        : decimal(1);
      const afterPred = decimal(rawBaseline.rawTractionLitres)
        .mul(mult)
        .add(rawBaseline.nonTractionLitres ?? '0');

      const beforeErr = beforePred.sub(measuredLitres).abs().div(measuredLitres).mul(100);
      const afterErr = afterPred.sub(measuredLitres).abs().div(measuredLitres).mul(100);
      const afterBias = afterPred.sub(measuredLitres).div(measuredLitres).mul(100);
      metricsByScope.CONSUMPTION_MULTIPLIER.beforeAbsPct.push(beforeErr);
      metricsByScope.CONSUMPTION_MULTIPLIER.afterAbsPct.push(afterErr);
      metricsByScope.CONSUMPTION_MULTIPLIER.afterBiasPct.push(afterBias);
      overallAfterAbsPct.push(afterErr);
      overallAfterBiasPct.push(afterBias);
      tripUsed = true;
    }

    if (
      tollAmounts.length > 0
      && tollAmounts.every(([cat]) => verified(cat))
      && actualTollDec !== null
      && actualTollDec.gt(0)
      && rawBaseline.estimatedTollAmount !== null
    ) {
      const beforePred = decimal(rawBaseline.estimatedTollAmount);
      const factor = activeForVehicle.TOLL_FACTOR ? decimal(activeForVehicle.TOLL_FACTOR.value) : decimal(1);
      let afterPred = beforePred;
      if (estResult && factor.gt(0) && !factor.eq(1)) {
        const manualLinesRaw = Array.isArray(estInput?.lines) ? estInput.lines : [];
        const manualCategories = new Set(
          manualLinesRaw
            .filter((l): l is { category?: string; status?: string } => Boolean(l && typeof l === 'object'))
            .filter(l => l.status !== 'NOT_APPLICABLE' && l.status !== 'MISSING' && typeof l.category === 'string')
            .map(l => l.category!),
        );
        const calList = (estSnapshot?.appliedCalibrations ?? estResult.appliedCalibrations ?? []) as AppliedCalibration[];
        const existingTf = calList.find(c => c.targetScope === 'TOLL_FACTOR');
        afterPred = tollLines.reduce((sum, l) => {
          const lineAmt = decimal(l.amount!);
          const isNonA = l.source?.evidence !== 'A' && !manualCategories.has(l.category);
          const rawLine = isNonA && existingTf && decimal(existingTf.value).gt(0) ? lineAmt.div(existingTf.value) : lineAmt;
          return sum.add(isNonA ? rawLine.mul(factor) : rawLine);
        }, decimal(0));
      }
      const beforeErr = beforePred.sub(actualTollDec).abs().div(actualTollDec).mul(100);
      const afterErr = afterPred.sub(actualTollDec).abs().div(actualTollDec).mul(100);
      const afterBias = afterPred.sub(actualTollDec).div(actualTollDec).mul(100);
      metricsByScope.TOLL_FACTOR.beforeAbsPct.push(beforeErr);
      metricsByScope.TOLL_FACTOR.afterAbsPct.push(afterErr);
      metricsByScope.TOLL_FACTOR.afterBiasPct.push(afterBias);
      overallAfterAbsPct.push(afterErr);
      overallAfterBiasPct.push(afterBias);
      tripUsed = true;
    }

    if (
      verified('WAIT')
      && trip.waitDisputeCases.length === 1
      && recordedWaitHours !== null
      && recordedWaitHours.gt(0)
      && rawBaseline.estimatedWaitHours !== null
    ) {
      const beforePred = decimal(rawBaseline.estimatedWaitHours);
      const afterPred = activeForVehicle.WAIT_BASELINE
        ? decimal(activeForVehicle.WAIT_BASELINE.value)
        : beforePred;
      const beforeErr = beforePred.sub(recordedWaitHours).abs().div(recordedWaitHours).mul(100);
      const afterErr = afterPred.sub(recordedWaitHours).abs().div(recordedWaitHours).mul(100);
      const afterBias = afterPred.sub(recordedWaitHours).div(recordedWaitHours).mul(100);
      metricsByScope.WAIT_BASELINE.beforeAbsPct.push(beforeErr);
      metricsByScope.WAIT_BASELINE.afterAbsPct.push(afterErr);
      metricsByScope.WAIT_BASELINE.afterBiasPct.push(afterBias);
      overallAfterAbsPct.push(afterErr);
      overallAfterBiasPct.push(afterBias);
      tripUsed = true;
    }

    if (tripUsed) sampleCount += 1;
  }

  const meanPct = (values: readonly ReturnType<typeof decimal>[]): string | null => {
    if (values.length === 0) return null;
    const sum = values.reduce((acc, v) => acc.add(v), decimal(0));
    return sum.div(values.length).toFixed(2);
  };

  const beforeVsAfter = CALIBRATION_SCOPES.map(targetScope => {
    const m = metricsByScope[targetScope];
    return {
      targetScope,
      sampleCount: m.afterAbsPct.length,
      maeBeforePct: meanPct(m.beforeAbsPct),
      maeAfterPct: meanPct(m.afterAbsPct),
      biasPct: meanPct(m.afterBiasPct),
    };
  });

  const overallMae = meanPct(overallAfterAbsPct);
  return calibrationAccuracySummarySchema.parse({
    activeByScope,
    overallMaePct: overallMae,
    overallMapePct: overallMae,
    overallBiasPct: meanPct(overallAfterBiasPct),
    beforeVsAfter,
    sampleCount,
    redactedByRole: false,
  });
}

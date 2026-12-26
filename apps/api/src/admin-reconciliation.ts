import { financeCurrency } from '@freightos/contracts';
import { Prisma } from '@prisma/client';

export interface ReconciledBucket {
  currency: string;
  basis: string;
  engineVersion: string;
  n: number;
  estimated: string;
  actual: string;
  mae: string;
  bias: string;
}

export interface ReconciliationExcludedReasons {
  missingCost: number;
  malformedNumber: number;
  missingTaxBasis: number;
  mismatchedTaxBasis: number;
  missingCurrency: number;
  unsupportedCurrency: number;
  mismatchedCurrency: number;
}

const NUMERIC_RE = /^-?\d+(?:\.\d+)?$/;
const CURRENCY_RE = /^[A-Z]{3}$/;

/**
 * F02/F06/F11: Single authoritative, Decimal-accurate reconciliation calibration validator.
 * Reused across both /admin/geospatial/cpie-calibration and /admin/overview.
 * Rejects missing/malformed numbers, absent or mismatched taxBasis, missing/malformed currency,
 * unsupported currencies outside @freightos/contracts financeCurrency (EUR, TRY, USD, GBP),
 * and mismatched currency. Never infers an actual currency.
 */
export async function queryValidatedReconciliation(
  tx: Prisma.TransactionClient,
  organizationId: string,
  minSample = 5,
): Promise<{
  status: 'COMPUTED' | 'UNAVAILABLE';
  minSampleThreshold: number;
  excludedReasons: ReconciliationExcludedReasons;
  excludedMalformedCount: number;
  rows: ReconciledBucket[];
}> {
  const raw = (await tx.$queryRaw`
    WITH latest AS (
      SELECT DISTINCT ON ("tripId") "estimateId", details
      FROM "FinanceReconciliation"
      WHERE "organizationId" = ${organizationId}::uuid
      ORDER BY "tripId", "createdAt" DESC, id DESC
    )
    SELECT
      e.currency AS "estCurrency",
      e."engineVersion",
      e."totalCost"::text AS "estCost",
      e.snapshot->>'taxBasis' AS "estBasis",
      l.details->>'cost' AS "actCost",
      l.details->>'basis' AS "actBasis",
      l.details->'input'->>'currency' AS "actCurrency"
    FROM latest l
    JOIN "FinancialEstimate" e ON e.id = l."estimateId"
    WHERE e."organizationId" = ${organizationId}::uuid
  `) as Array<{
    estCurrency: string;
    engineVersion: string;
    estCost: string | null;
    estBasis: string | null;
    actCost: string | null;
    actBasis: string | null;
    actCurrency: string | null;
  }>;

  const excludedReasons: ReconciliationExcludedReasons = {
    missingCost: 0,
    malformedNumber: 0,
    missingTaxBasis: 0,
    mismatchedTaxBasis: 0,
    missingCurrency: 0,
    unsupportedCurrency: 0,
    mismatchedCurrency: 0,
  };

  const groups = new Map<
    string,
    { currency: string; basis: string; engineVersion: string; n: number; estSum: Prisma.Decimal; actSum: Prisma.Decimal; absErrSum: Prisma.Decimal; biasSum: Prisma.Decimal }
  >();

  for (const r of raw) {
    if (r.estCost === null || r.actCost === null) {
      excludedReasons.missingCost += 1;
      continue;
    }
    if (!NUMERIC_RE.test(r.estCost) || !NUMERIC_RE.test(r.actCost)) {
      excludedReasons.malformedNumber += 1;
      continue;
    }
    if (!r.estBasis || !r.actBasis) {
      excludedReasons.missingTaxBasis += 1;
      continue;
    }
    if (r.estBasis !== r.actBasis) {
      excludedReasons.mismatchedTaxBasis += 1;
      continue;
    }
    const estCurrency = typeof r.estCurrency === 'string' ? r.estCurrency.trim().toUpperCase() : '';
    const actCurrency = typeof r.actCurrency === 'string' ? r.actCurrency.trim().toUpperCase() : '';
    if (!CURRENCY_RE.test(actCurrency) || !CURRENCY_RE.test(estCurrency)) {
      excludedReasons.missingCurrency += 1;
      continue;
    }
    // F11: Authoritative financeCurrency contract enum (EUR, TRY, USD, GBP) on BOTH sides
    if (!financeCurrency.safeParse(estCurrency).success || !financeCurrency.safeParse(actCurrency).success) {
      excludedReasons.unsupportedCurrency += 1;
      continue;
    }
    if (actCurrency !== estCurrency) {
      excludedReasons.mismatchedCurrency += 1;
      continue;
    }

    const est = new Prisma.Decimal(r.estCost);
    const act = new Prisma.Decimal(r.actCost);
    const err = est.minus(act);
    const absErr = err.abs();
    const key = `${estCurrency}|${r.estBasis}|${r.engineVersion}`;
    const g = groups.get(key);
    if (g) {
      g.n += 1;
      g.estSum = g.estSum.plus(est);
      g.actSum = g.actSum.plus(act);
      g.absErrSum = g.absErrSum.plus(absErr);
      g.biasSum = g.biasSum.plus(err);
    } else {
      groups.set(key, {
        currency: estCurrency,
        basis: r.estBasis,
        engineVersion: r.engineVersion,
        n: 1,
        estSum: est,
        actSum: act,
        absErrSum: absErr,
        biasSum: err,
      });
    }
  }

  const rows: ReconciledBucket[] = Array.from(groups.values())
    .filter((g) => g.n >= minSample)
    .map((g) => ({
      currency: g.currency,
      basis: g.basis,
      engineVersion: g.engineVersion,
      n: g.n,
      estimated: g.estSum.toFixed(2),
      actual: g.actSum.toFixed(2),
      mae: g.absErrSum.div(g.n).toFixed(2),
      bias: g.biasSum.div(g.n).toFixed(2),
    }));

  const excludedMalformedCount =
    excludedReasons.missingCost +
    excludedReasons.malformedNumber +
    excludedReasons.missingTaxBasis +
    excludedReasons.mismatchedTaxBasis +
    excludedReasons.missingCurrency +
    excludedReasons.unsupportedCurrency +
    excludedReasons.mismatchedCurrency;

  return {
    status: rows.length > 0 ? 'COMPUTED' : 'UNAVAILABLE',
    minSampleThreshold: minSample,
    excludedReasons,
    excludedMalformedCount,
    rows,
  };
}

import { catalogCurve, catalogVariant, registeredTechnical, type CalculationResult, type CatalogItem, type Curve, type RegisteredTechnical } from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { catalogProvenance, showCatalog } from './catalog';
import { decimal, validSource } from './cpie';

type Choice = NonNullable<CalculationResult['curveSelection']>;
type Context = {
  day: string; mission?: string; configuration: Curve['configuration']; energy?: Curve['energy'] | null;
  trailer?: RegisteredTechnical['trailerKind']; axle?: string | null; gross?: string; emptyGross?: string; variantKey?: string;
};
type CurveOption = { item: CatalogItem; curve: Curve };

export function catalogCompatibility(item: CatalogItem, context: Context): CurveOption | null {
  const parsed = catalogCurve.safeParse(item.data);
  if (!parsed.success || item.source.permission === 'UNCONFIRMED') return null;
  const data = parsed.data;
  const source = { label: data.name + ' · ' + item.source.publisher, evidence: data.evidence,
    validOn: data.validFrom, expiresOn: data.validTo };
  if (!validSource(source, context.day) || data.mission !== context.mission
    || data.configuration.configuration !== context.configuration || data.configuration.energy !== context.energy
    || (data.trailerKind && data.trailerKind !== context.trailer)
    || (data.variantKey && data.variantKey !== context.variantKey)
    || (data.axleConfiguration && data.axleConfiguration !== context.axle)
    || (data.maxGrossKg && (!context.gross || decimal(context.gross).gt(data.maxGrossKg)))
    || (data.approximateCurbKg && (!context.emptyGross || decimal(context.emptyGross).sub(data.approximateCurbKg).abs().gt(data.approximateCurbKg * 0.1)))) {
    return null;
  }
  return { item, curve: { ...data.configuration, source } };
}

export async function findCatalogCurve(tx: Prisma.TransactionClient, id: string | undefined, p02: boolean, context: Context) {
  const candidates = id || p02
    ? await tx.catalogRecord.findMany({
      where: { kind: 'CURVE', ...(id ? { id } : { key: 'p02' }) },
      include: catalogProvenance, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1,
    })
    : context.variantKey && context.mission ? await tx.catalogRecord.findMany({
      where: { kind: 'CURVE', variantKey: context.variantKey, evidence: { in: ['A', 'B'] } },
      include: catalogProvenance, orderBy: [{ evidence: 'asc' }, { createdAt: 'desc' }], take: 40,
    }) : [];
  for (const row of candidates) {
    const match = catalogCompatibility(showCatalog(row), context);
    if (match) return match;
  }
  return null;
}

export function variantTechnical(item?: CatalogItem | null) {
  const parsed = catalogVariant.safeParse(item?.data);
  return parsed.success ? parsed.data : undefined;
}

export const confirmed = (technical: unknown) => registeredTechnical.safeParse(technical).data;

export function catalogSelection(option: CurveOption, variant?: CatalogItem | null): Choice {
  const data = catalogCurve.parse(option.item.data);
  return {
    name: data.name, evidence: data.evidence, revision: option.item.revision, sourceVersion: option.item.source.version,
    catalogVersion: variant?.source.version ?? null, catalogVariantName: variant?.data.name ?? null,
    reason: data.review === 'RESEARCH' ? 'RESEARCH_CURVE_SELECTED' : 'CATALOG_CURVE_MATCHED',
    assumptions: [data.mission, data.configuration.basis, ...(data.trailerKind ? [data.trailerKind] : []),
      ...(data.axleConfiguration ? [data.axleConfiguration] : []),
      ...(data.approximateCurbKg ? [String(data.approximateCurbKg) + ' kg'] : [])],
  };
}

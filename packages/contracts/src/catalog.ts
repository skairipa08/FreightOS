import { cargoSpace } from './consolidation';
import { z } from 'zod';
import { idSchema } from './index';
import { curveSchema, decimalInput, energySchema, evidenceClass } from './finance';

const name = z.string().trim().min(1).max(80);
const key = z.string().regex(/^[a-z0-9][a-z0-9-]{0,119}$/);
const mass = z.number().int().positive().max(150000).nullable().default(null);
const dimension = z.number().int().positive().max(50000).nullable().default(null);
const number = z.number().positive().max(100000).nullable().default(null);
const year = z.number().int().min(1900).max(2100).nullable().default(null);
const text = name.nullable().default(null);
export const catalogCategory = z.enum(['TRACTOR', 'RIGID', 'VAN', 'TRAILER']);
export const trailerKind = z.enum(['CURTAINSIDER', 'MEGA', 'BOX', 'REEFER', 'TANKER', 'TIPPER', 'LOWBED',
  'CONTAINER', 'SILO', 'FLATBED', 'CAR_CARRIER']);
export const catalogMission = z.enum(['LONG_HAUL', 'REGIONAL', 'URBAN', 'MIXED']);
export const consumptionUnit = curveSchema.shape.unit;
export const unitForEnergy: Record<z.infer<typeof energySchema>, z.infer<typeof consumptionUnit>> = {
  DIESEL: 'L_100KM', HVO: 'L_100KM', B100: 'L_100KM', LNG: 'KG_100KM', CNG: 'KG_100KM', ELECTRIC: 'KWH_100KM', HYDROGEN: 'KG_100KM',
};
export const vehicleTechnical = z.strictObject({
  bodyKind: z.enum(['PICKUP','PANEL']).optional(), runningOrderKg: mass.optional(),
  declaredCapacityExDriverKg: mass.optional(), bayWidthMm: dimension.optional(),
  brakedTowKg: mass.optional(), unbrakedTowKg: mass.optional(),
  chassisPayloadKg: mass.optional(), maxBodyLengthMm: dimension.optional(),
  technicalGrossKg: mass.optional(), declaredLegalKg: mass.optional(),
  wheelbaseMm: dimension.optional(), bayLengthMm: dimension.optional(), bayHeightMm: dimension.optional(), betweenArchesMm: dimension.optional(),
  rearDoorHeightMm: dimension.optional(), batteryNominalKwh: number.optional(), batteryUsableKwh: number.optional(),
  lngTankKg: number.optional(), cngTankKg: number.optional(), massBasis: text.optional(),
  payloadBasis: z.enum(['NET_BODY', 'CHASSIS_PRE_BODY', 'EX_DRIVER_75KG', 'UNKNOWN']).optional(),
  curbKg: mass, maxGrossKg: mass, maxCombinationKg: mass, payloadKg: mass,
  axleConfiguration: text, axleCount: z.number().int().min(1).max(20).nullable().default(null),
  lengthMm: dimension, widthMm: dimension, heightMm: dimension, transmission: text,
  euroClass: text, co2Class: text, dieselTankL: number, adBlueTankL: number, vectoGroup: text,
  volumeM3: number, pallets: z.number().int().min(1).max(200).nullable().default(null),
  auxiliaryEnergy: energySchema.nullable().default(null),
}).refine(row => !row.maxGrossKg || !row.curbKg || row.maxGrossKg > row.curbKg);
export const registeredTechnical = z.strictObject({
  space: cargoSpace.optional(),
  energy: energySchema.nullable().default(null), curbKg: mass, maxGrossKg: mass, maxCombinationKg: mass,
  heightMm: dimension, axleConfiguration: text, trailerKind: trailerKind.nullable().default(null),
}).refine(row => !row.energy || !row.space?.powertrain).refine(row => !row.maxGrossKg || !row.curbKg || row.maxGrossKg > row.curbKg);

export const catalogSourceInput = z.strictObject({
  key, publisher: name, url: z.url({ protocol: /^https$/ }).optional(),
  version: name, license: name, permission: z.enum(['AUTHORIZED', 'FACTS_ONLY', 'UNCONFIRMED']),
  scope: z.string().trim().min(1).max(240), retrievedOn: z.iso.date(),
  referenceHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});
const base = { key, name, evidence: evidenceClass, sourceRef: z.string().trim().min(1).max(160),
  observedOn: z.iso.date().optional(), validFrom: z.iso.date().optional(), validTo: z.iso.date().optional() };
export const catalogVariant = z.strictObject({
  ...base, kind: z.literal('VARIANT'), manufacturer: name, family: name, category: catalogCategory,
  powertrainLabel: text.optional(), fromYear: year, toYear: year, market: text,
  engine: z.strictObject({ family: name, energy: energySchema, displacementL: number, powerKw: number, powerPs: number }).nullable().default(null),
  trailerKind: trailerKind.nullable().default(null), technical: vehicleTechnical.optional(),
});
// Preserve unsupported propulsion on light vehicles instead of implicitly treating liquid fuel as a diesel model.
export function catalogPowertrain(variant?: z.infer<typeof catalogVariant>) {
  if (variant?.powertrainLabel === 'Petrol') return 'PETROL';
  if (variant?.powertrainLabel?.split(/\s+/).includes('MHEV')) return 'HYBRID';
  return undefined;
}
export const catalogCandidate = z.strictObject({
  ...base, kind: z.literal('CANDIDATE'), manufacturer: name, family: name, historic: z.boolean(),
});
export const catalogCurve = z.strictObject({
  ...base, kind: z.literal('CURVE'), variantKey: key.optional(), mission: catalogMission,
  trailerKind: trailerKind.optional(), axleConfiguration: text, approximateCurbKg: mass, maxGrossKg: mass,
  review: z.enum(['RESEARCH', 'CERTIFIED', 'TEST_DERIVED']),
  configuration: curveSchema.omit({ source: true }),
});
export const catalogObservation = z.strictObject({
  ...base, kind: z.literal('OBSERVATION'), variantKey: key.optional(), mission: catalogMission.optional(),
  context: z.enum(['ROAD_TEST', 'CONTROLLED_TEST', 'SIMULATION', 'FLEET_STUDY']), energy: energySchema, unit: consumptionUnit,
  upperConsumption: decimalInput.optional(), consumption: decimalInput, distanceKm: number, payloadKg: mass, grossKg: mass, speedKmh: number,
  includesAdBlue: z.boolean().nullable().default(null), conditions: z.string().trim().min(1).max(200),
});
export const catalogRange = z.strictObject({
  ...base, kind: z.literal('RANGE'), configuration: curveSchema.shape.configuration,
  emptyMin: decimalInput, emptyMax: decimalInput, loadedMin: decimalInput.nullable(), loadedMax: decimalInput.nullable(),
});
export const catalogEntry = z.discriminatedUnion('kind', [
  catalogVariant, catalogCandidate, catalogCurve, catalogObservation, catalogRange,
]).superRefine((entry, ctx) => {
  const fail = (field: string) => ctx.addIssue({ code: 'custom', path: [field], message: 'Catalog compatibility' });
  if (entry.validFrom && entry.validTo && entry.validFrom > entry.validTo) fail('validTo');
  if (entry.kind === 'CURVE') {
    const { energy, unit, points } = entry.configuration;
    if (unitForEnergy[energy] !== unit) fail('unit');
    if (points.some((point, i) => i > 0 && Number(point.kg) <= Number(points[i - 1].kg))) fail('points');
    if ((entry.review === 'CERTIFIED' && entry.evidence !== 'A')
      || (entry.review === 'TEST_DERIVED' && entry.evidence !== 'B')
      || (entry.review === 'RESEARCH' && entry.evidence !== 'C')) fail('evidence');
  }
  if (entry.kind === 'OBSERVATION' && unitForEnergy[entry.energy] !== entry.unit) fail('unit');
  if (entry.kind === 'VARIANT') {
    if (entry.fromYear !== null && entry.toYear !== null && entry.fromYear > entry.toYear) fail('toYear');
    if ((entry.category === 'TRAILER') !== Boolean(entry.trailerKind) || (entry.trailerKind && entry.engine)) fail('category');
    const tech = entry.technical;
    if (tech && tech.maxGrossKg !== null && tech.curbKg !== null && tech.payloadKg !== null) {
      if (Math.abs(tech.payloadKg - (tech.maxGrossKg - tech.curbKg)) > 5) fail('technical');
    }
  }
  if (entry.kind === 'RANGE' && (Number(entry.emptyMin) > Number(entry.emptyMax)
    || (entry.loadedMin === null) !== (entry.loadedMax === null)
    || (entry.loadedMin !== null && Number(entry.loadedMin) > Number(entry.loadedMax)))) fail('emptyMin');
});
export const catalogItem = z.object({
  id: idSchema, revision: z.string(), data: catalogEntry, source: catalogSourceInput,
  importedAt: z.iso.datetime(),
});
export const catalogQuery = z.object({
  search: z.string().trim().max(80).optional(), category: catalogCategory.optional(),
  kind: z.enum(['VARIANT', 'CANDIDATE', 'CURVE', 'OBSERVATION', 'RANGE']).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(30),
});
export const catalogPage = z.object({ items: catalogItem.array(), total: z.number().int() });
export const catalogQuality = z.object({
  manufacturers: z.number(), families: z.number(), variants: z.number(), technical: z.number(), observations: z.number(), curves: z.number(),
  quarantined: z.number(), duplicates: z.number(), missingLicense: z.number(), coverage: z.number().nullable(),
  motorCoverage: z.number().nullable().optional(), trailerCoverage: z.number().nullable().optional(),
  missingHashSources: z.number().int().nonnegative().optional(),
  evidence: z.record(evidenceClass, z.number()), lastImportedAt: z.iso.datetime().nullable(), version: z.string().nullable(),
});
export type CatalogEntry = z.infer<typeof catalogEntry>;
export type CatalogItem = z.infer<typeof catalogItem>;
export type CatalogSourceInput = z.infer<typeof catalogSourceInput>;
export type RegisteredTechnical = z.infer<typeof registeredTechnical>;

export type VehicleRouteSpecification = Pick<z.infer<typeof vehicleTechnical>,
  'curbKg' | 'maxGrossKg' | 'maxCombinationKg' | 'heightMm' | 'widthMm' | 'lengthMm' | 'axleCount' | 'euroClass' | 'co2Class'>;

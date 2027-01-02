import { Injectable } from '@nestjs/common';
import {
  appliedCalibrationSchema,
  calculationResult,
  catalogVariant,
  exchangeInput,
  financeCurrency,
  marketTerms,
  profileInput,
  publicMarketTerms,
  registeredTechnical,
  type AppliedCalibration,
  type CostInput,
  type Curve,
  type FinanceProfileInput,
} from '@freightos/contracts';
import type {
  MatchingDriverInput,
  MatchingFinanceContext,
  MatchingListingInput,
  MatchingTripWindow,
  MatchingVehicleInput,
} from '@freightos/matching';
import type { FinanceProfile, MarketEstimate, Prisma } from '@prisma/client';
import {
  applyConsumptionCalibrationToCurve,
  canonicalAppliedCalibrations,
  loadActiveCalibrationCatalog,
  pickCalibrationsForVehicle,
  type ActiveCalibrationCatalog,
} from './calibration-resolver';
import { decimal, engineVersion, validSource } from './cpie';
import { canonical } from './finance-estimates';
import { company, companyFields, availableListing } from './marketplace-access';
import { openTrip } from './trip-rules';

type ProfileData = FinanceProfileInput;

export interface MatchingScanScope {
  totalMatchingListings: number;
  scannedListings: number;
  economicallyEvaluatedListings: number;
  partialScan: boolean;
  budgetExhausted: boolean;
}

export interface LoadedMatchingBatch {
  organizationTimeZone: string;
  listings: MatchingListingInput[];
  totalMatchingListings: number;
  scannedListings: number;
  partialScan: boolean;
  budgetExhausted: boolean;
  vehicles: MatchingVehicleInput[];
  drivers: MatchingDriverInput[];
  openTrips: MatchingTripWindow[];
  lastTripByVehicle: Map<string, { city: string; country: string; recordedAt: string }>;
  companyProfile: Extract<ProfileData, { kind: 'COMPANY' }>['configuration'] | null;
  companyProfileVersion: number | null;
  vehicleProfiles: Map<string, { config: Extract<ProfileData, { kind: 'VEHICLE' }>['configuration']; version: number }>;
  driverProfiles: Map<string, { config: Extract<ProfileData, { kind: 'DRIVER' }>['configuration']; version: number }>;
  consumptionCurves: Map<string, { curve: Curve; version: number }>;
  estimatesByListing: Map<string, MarketEstimate[]>;
  calibrationCatalog: ActiveCalibrationCatalog;
}

const DEFAULT_BATCH_SIZE = 200;
const DEFAULT_MAX_SCAN_BUDGET = 2000;

function parseProfile(row: FinanceProfile): ProfileData | null {
  const parsed = profileInput.safeParse({
    name: row.name,
    effectiveOn: row.effectiveOn.toISOString().slice(0, 10),
    kind: row.kind,
    ...(row.vehicleId ? { vehicleId: row.vehicleId } : {}),
    ...(row.driverId ? { driverId: row.driverId } : {}),
    configuration: row.configuration,
  });
  return parsed.success ? parsed.data : null;
}

@Injectable()
export class CandidateFinder {
  async loadSearchBatch(
    tx: Prisma.TransactionClient,
    params: {
      organizationId: string;
      now: Date;
      day: string;
      originCountry?: string;
      destinationCountry?: string;
      originCity?: string;
      destinationCity?: string;
      pickupFrom?: string;
      pickupTo?: string;
      listingId?: string;
      canViewFinance?: boolean;
      maxScanBudget?: number;
      batchSize?: number;
    },
  ): Promise<LoadedMatchingBatch> {
    const {
      organizationId,
      now,
      day,
      originCountry,
      destinationCountry,
      originCity,
      destinationCity,
      pickupFrom,
      pickupTo,
      listingId,
      canViewFinance = true,
      maxScanBudget = DEFAULT_MAX_SCAN_BUDGET,
      batchSize = DEFAULT_BATCH_SIZE,
    } = params;

    const listingWhere: Prisma.MarketplaceListingWhereInput = listingId
      ? {
          id: listingId,
          OR: [
            availableListing(organizationId, now),
            { recipientId: organizationId, publishedAt: { not: null } },
          ],
        }
      : {
          ...availableListing(organizationId, now),
          ...(originCountry ? { originCountry } : {}),
          ...(destinationCountry ? { destinationCountry } : {}),
          ...(originCity ? { originCity: { contains: originCity, mode: 'insensitive' } } : {}),
          ...(destinationCity ? { destinationCity: { contains: destinationCity, mode: 'insensitive' } } : {}),
          ...(pickupFrom || pickupTo
            ? {
                pickupStart: {
                  ...(pickupFrom ? { gte: new Date(pickupFrom) } : {}),
                  ...(pickupTo ? { lte: new Date(pickupTo) } : {}),
                },
              }
            : {}),
        };

    const [orgRow, totalMatchingListings, vehicleRows, driverRows, openTripRows, completedTripRows, profileRows, complianceDocs, calibrationCatalog] = await Promise.all([
      tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timeZone: true } }),
      tx.marketplaceListing.count({ where: listingWhere }),
      tx.vehicle.findMany({
        where: { organizationId, archivedAt: null },
        orderBy: [{ plate: 'asc' }, { id: 'asc' }],
        include: { catalogVariant: { select: { payload: true } } },
      }),
      tx.driver.findMany({
        where: { organizationId, archivedAt: null },
        orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }],
      }),
      tx.trip.findMany({
        where: { organizationId, ...openTrip },
        select: {
          id: true,
          vehicleId: true,
          trailerId: true,
          driverId: true,
          status: true,
          plannedPickup: true,
          plannedDelivery: true,
          deliveredAt: true,
          snapshot: true,
        },
      }),
      tx.trip.findMany({
        where: { organizationId, status: { in: ['DELIVERED', 'COMPLETED'] } },
        orderBy: [{ deliveredAt: 'desc' }, { plannedDelivery: 'desc' }],
        take: 100,
        select: {
          vehicleId: true,
          deliveredAt: true,
          plannedDelivery: true,
          snapshot: true,
        },
      }),
      canViewFinance
        ? tx.financeProfile.findMany({
            where: { organizationId, effectiveOn: { lte: new Date(day) } },
            orderBy: [{ effectiveOn: 'desc' }, { version: 'desc' }],
          })
        : Promise.resolve([] as FinanceProfile[]),
      tx.document.findMany({
        where: {
          organizationId,
          status: 'ACTIVE',
          category: { in: ['ADR_CERTIFICATE', 'DRIVER_LICENSE'] },
          links: {
            some: {
              organizationId,
              entityKind: { in: ['VEHICLE', 'TRAILER', 'DRIVER'] },
            },
          },
        },
        select: {
          id: true,
          category: true,
          verificationStatus: true,
          validUntil: true,
          links: {
            where: { entityKind: { in: ['VEHICLE', 'TRAILER', 'DRIVER'] } },
            select: { entityKind: true, entityId: true },
          },
        },
      }),
      canViewFinance
        ? loadActiveCalibrationCatalog(tx, organizationId)
        : Promise.resolve({ proposals: [] } as ActiveCalibrationCatalog),
    ]);

    const listingInclude = {
      organization: { select: companyFields },
      recipient: { select: companyFields },
      saves: { where: { organizationId }, select: { organizationId: true }, take: 1 },
      bids: { where: { carrierId: organizationId }, select: { status: true }, take: 1 },
    } as const;

    // Cursor-based multi-batch scanning across matching listings within safe compute budget
    type ListingRowWithIncludes = Prisma.MarketplaceListingGetPayload<{ include: typeof listingInclude }>;
    const listingRows: ListingRowWithIncludes[] = [];
    if (listingId) {
      const single = await tx.marketplaceListing.findMany({
        where: listingWhere,
        take: 1,
        include: listingInclude,
      });
      listingRows.push(...single);
    } else {
      let cursorId: string | undefined;
      while (listingRows.length < maxScanBudget) {
        const remaining = maxScanBudget - listingRows.length;
        const take = Math.min(batchSize, remaining);
        const pageRows = await tx.marketplaceListing.findMany({
          where: listingWhere,
          orderBy: [{ deadline: 'asc' }, { id: 'asc' }],
          take,
          ...(cursorId ? { cursor: { id: cursorId }, skip: 1 } : {}),
          include: listingInclude,
        });
        listingRows.push(...pageRows);
        if (pageRows.length < take) break;
        cursorId = pageRows[pageRows.length - 1].id;
      }
    }

    const scannedListings = listingRows.length;
    const partialScan = scannedListings < totalMatchingListings;
    const budgetExhausted = scannedListings >= maxScanBudget && scannedListings < totalMatchingListings;

    const listingIds = listingRows.map(l => l.id);
    const estimateRows = canViewFinance && listingIds.length
      ? await tx.marketEstimate.findMany({
          where: { organizationId, listingId: { in: listingIds } },
          orderBy: [{ createdAt: 'desc' }],
        })
      : [];

    const estimatesByListing = new Map<string, MarketEstimate[]>();
    for (const est of estimateRows) {
      const list = estimatesByListing.get(est.listingId);
      if (list) list.push(est);
      else estimatesByListing.set(est.listingId, [est]);
    }

    const listings: MatchingListingInput[] = listingRows.map(row => {
      const parsedTerms = marketTerms.parse(row.terms);
      const safeTerms = publicMarketTerms.parse(parsedTerms);
      // Strip private shipper notes/addresses when transforming into carrier-facing domain input
      const carrierSafeTerms = {
        ...safeTerms,
        originAddress: null,
        destinationAddress: null,
        contact: null,
        privateNote: null,
      };
      return {
        id: row.id,
        organizationId: row.organizationId,
        recipientId: row.recipientId,
        owner: company(row.organization),
        ...(row.recipient ? { recipient: company(row.recipient) } : {}),
        status: row.status,
        version: row.version,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        saved: row.saves.length > 0,
        myBidStatus: row.bids[0]?.status,
        terms: carrierSafeTerms,
      };
    });

    // Pre-index complianceDocs by (category:entityKind:entityId) to avoid O(N*M) scans on 1k+ fleets
    const complianceDocsByKey = new Map<string, typeof complianceDocs>();
    for (const d of complianceDocs) {
      for (const l of d.links) {
        const idxKey = `${d.category}:${l.entityKind}:${l.entityId}`;
        const bucket = complianceDocsByKey.get(idxKey);
        if (bucket) bucket.push(d);
        else complianceDocsByKey.set(idxKey, [d]);
      }
    }

    const evaluateDocFlags = (
      entityKinds: readonly ('VEHICLE' | 'TRAILER' | 'DRIVER')[],
      entityId: string,
      category: 'ADR_CERTIFICATE' | 'DRIVER_LICENSE',
    ) => {
      const seen = new Set<string>();
      const matched: typeof complianceDocs = [];
      for (const kind of entityKinds) {
        const bucket = complianceDocsByKey.get(`${category}:${kind}:${entityId}`);
        if (!bucket) continue;
        for (const d of bucket) {
          if (!seen.has(d.id)) {
            seen.add(d.id);
            matched.push(d);
          }
        }
      }
      if (matched.length === 0) return { hasAny: false, verified: false, expiredOrRejected: false };
      const isDocExpiredOrRejected = (d: (typeof matched)[number]) =>
        d.verificationStatus === 'EXPIRED'
        || d.verificationStatus === 'REJECTED'
        || (d.validUntil !== null && d.validUntil.toISOString().slice(0, 10) < day);
      const validNonExpired = matched.filter(d => !isDocExpiredOrRejected(d));
      return {
        hasAny: true,
        verified: validNonExpired.some(d => d.verificationStatus === 'VERIFIED'),
        expiredOrRejected: validNonExpired.length === 0,
      };
    };

    const vehicles: MatchingVehicleInput[] = vehicleRows.map(row => {
      const tech = registeredTechnical.safeParse(row.registeredTechnical).data;
      const cat = catalogVariant.safeParse(row.catalogVariant?.payload).data;
      const trailerKind = tech?.trailerKind ?? cat?.trailerKind ?? null;
      const adrDocs = evaluateDocFlags(['VEHICLE', 'TRAILER'], row.id, 'ADR_CERTIFICATE');
      return {
        id: row.id,
        organizationId: row.organizationId,
        plate: row.plate,
        type: row.type,
        status: row.status,
        archivedAt: row.archivedAt?.toISOString() ?? null,
        payloadKg: row.payloadKg,
        volumeM3: row.volumeM3,
        pallets: row.pallets,
        equipment: row.equipment,
        trailerKind,
        technicalMaxCombinationKg: tech?.maxCombinationKg ?? cat?.technical?.maxCombinationKg ?? null,
        space: tech?.space,
        energy: tech?.space?.powertrain ?? tech?.energy ?? cat?.engine?.energy,
        technicalMaxGrossKg: tech?.maxGrossKg ?? cat?.technical?.maxGrossKg ?? null,
        ...(adrDocs.hasAny ? {
          adrCertified: !adrDocs.expiredOrRejected,
          adrVerifiedCertificate: adrDocs.verified,
          adrCertificateExpired: adrDocs.expiredOrRejected,
        } : {}),
        lastKnownCity: row.lastKnownCity,
        lastKnownCountry: row.lastKnownCountry,
        lastKnownLat: null,
        lastKnownLng: null,
        locationRecordedAt: row.locationRecordedAt?.toISOString() ?? null,
        locationSource:
          row.locationSource === 'MANUAL' || row.locationSource === 'LAST_TRIP_DESTINATION'
            ? row.locationSource
            : null,
      };
    });

    const drivers: MatchingDriverInput[] = driverRows.map(row => {
      const adrDocs = evaluateDocFlags(['DRIVER'], row.id, 'ADR_CERTIFICATE');
      const licenseDocs = evaluateDocFlags(['DRIVER'], row.id, 'DRIVER_LICENSE');
      return {
        id: row.id,
        organizationId: row.organizationId,
        firstName: row.firstName,
        lastName: row.lastName,
        status: row.status,
        archivedAt: row.archivedAt?.toISOString() ?? null,
        shiftWindow: row.shiftWindow,
        licenseClass: row.licenseClass,
        licenseExpires: row.licenseExpires?.toISOString().slice(0, 10) ?? null,
        ...(adrDocs.hasAny ? {
          adrCertified: !adrDocs.expiredOrRejected,
          adrVerifiedCertificate: adrDocs.verified,
          adrCertificateExpired: adrDocs.expiredOrRejected,
        } : {}),
        ...(licenseDocs.hasAny ? {
          licenseDocumentExpired: licenseDocs.expiredOrRejected,
        } : {}),
      };
    });

    const openTrips: MatchingTripWindow[] = openTripRows.map(row => {
      const snap = row.snapshot as { destinationCity?: string; destinationCountry?: string } | null;
      return {
        id: row.id,
        vehicleId: row.vehicleId,
        trailerId: row.trailerId,
        driverId: row.driverId,
        status: row.status,
        plannedPickup: row.plannedPickup.toISOString(),
        plannedDelivery: row.plannedDelivery.toISOString(),
        deliveredAt: row.deliveredAt?.toISOString() ?? null,
        destinationCity: snap?.destinationCity ?? null,
        destinationCountry: snap?.destinationCountry ?? null,
      };
    });

    const lastTripByVehicle = new Map<string, { city: string; country: string; recordedAt: string }>();
    for (const row of completedTripRows) {
      if (lastTripByVehicle.has(row.vehicleId)) continue;
      const snap = row.snapshot as { destinationCity?: string; destinationCountry?: string } | null;
      if (snap?.destinationCity && snap?.destinationCountry) {
        lastTripByVehicle.set(row.vehicleId, {
          city: snap.destinationCity,
          country: snap.destinationCountry,
          recordedAt: (row.deliveredAt ?? row.plannedDelivery).toISOString(),
        });
      }
    }

    let companyProfile: LoadedMatchingBatch['companyProfile'] = null;
    let companyProfileVersion: number | null = null;
    const vehicleProfiles = new Map<string, { config: Extract<ProfileData, { kind: 'VEHICLE' }>['configuration']; version: number }>();
    const driverProfiles = new Map<string, { config: Extract<ProfileData, { kind: 'DRIVER' }>['configuration']; version: number }>();
    const consumptionCurves = new Map<string, { curve: Curve; version: number }>();

    for (const row of profileRows) {
      const parsed = parseProfile(row);
      if (!parsed) continue;
      if (parsed.kind === 'COMPANY' && !companyProfile) {
        companyProfile = parsed.configuration;
        companyProfileVersion = row.version;
      } else if (parsed.kind === 'VEHICLE' && row.vehicleId && !vehicleProfiles.has(row.vehicleId)) {
        vehicleProfiles.set(row.vehicleId, { config: parsed.configuration, version: row.version });
      } else if (parsed.kind === 'DRIVER' && row.driverId && !driverProfiles.has(row.driverId)) {
        driverProfiles.set(row.driverId, { config: parsed.configuration, version: row.version });
      } else if (parsed.kind === 'CONSUMPTION') {
        const key = row.vehicleId ?? '__ORG__';
        if (!consumptionCurves.has(key)) {
          consumptionCurves.set(key, { curve: parsed.configuration, version: row.version });
        }
      }
    }

    return {
      organizationTimeZone: orgRow.timeZone,
      listings,
      totalMatchingListings,
      scannedListings,
      partialScan,
      budgetExhausted,
      vehicles,
      drivers,
      openTrips,
      lastTripByVehicle,
      companyProfile,
      companyProfileVersion,
      vehicleProfiles,
      driverProfiles,
      consumptionCurves,
      estimatesByListing,
      calibrationCatalog,
    };
  }

  buildFinanceContext(
    batch: LoadedMatchingBatch,
    params: {
      listing: MatchingListingInput;
      vehicle: MatchingVehicleInput;
      trailer: MatchingVehicleInput | null;
      driver: MatchingDriverInput | null;
      currency: MatchingFinanceContext['currency'];
      day: string;
      canViewFinance?: boolean;
      loadedKm?: string;
      emptyKm?: string;
      driveHours?: string;
      waitHours?: string;
      vehicleDays?: string;
      fuelPrice?: string;
      fuelPriceCurrency?: MatchingFinanceContext['fuelPriceCurrency'];
      exchange?: MatchingFinanceContext['exchange'];
      variableOnly?: boolean;
      syntheticDistanceUsed?: boolean;
      tollCostInputs?: CostInput[];
    },
  ): MatchingFinanceContext {
    if (params.canViewFinance === false) {
      return {
        currency: params.currency,
        date: params.day,
        restrictedByRole: true,
      };
    }

    const { listing, vehicle, trailer, driver, currency, day, loadedKm, emptyKm, driveHours, waitHours, vehicleDays } = params;
    const company = batch.companyProfile;
    const motor = batch.vehicleProfiles.get(vehicle.id);
    const driverProf = driver ? batch.driverProfiles.get(driver.id) : undefined;
    const selectedCurve = batch.consumptionCurves.get(vehicle.id) ?? batch.consumptionCurves.get('__ORG__');
    const energy = vehicle.energy ?? motor?.config.energy;
    const curveEntry = energy && selectedCurve?.curve.energy !== energy ? undefined : selectedCurve;

    const activeCal = pickCalibrationsForVehicle(batch.calibrationCatalog, vehicle.id);
    const appliedCalibrations: AppliedCalibration[] = [];

    const effectiveCurve =
      curveEntry && activeCal.byScope.CONSUMPTION_MULTIPLIER
        ? applyConsumptionCalibrationToCurve(curveEntry.curve, activeCal.byScope.CONSUMPTION_MULTIPLIER.value)
        : curveEntry?.curve;
    if (curveEntry && activeCal.byScope.CONSUMPTION_MULTIPLIER) {
      appliedCalibrations.push(activeCal.byScope.CONSUMPTION_MULTIPLIER);
    }

    const tollCats = new Set(['TOLL', 'BRIDGE_TUNNEL', 'FERRY_RAIL']);
    let tollFactorApplied = false;
    const calibratedTollInputs = (params.tollCostInputs ?? []).map(line => {
      if (
        activeCal.byScope.TOLL_FACTOR
        && tollCats.has(line.category)
        && line.status === 'ESTIMATED'
        && line.unitPrice !== undefined
        && line.source?.evidence !== 'A'
      ) {
        tollFactorApplied = true;
        return {
          ...line,
          unitPrice: decimal(line.unitPrice).mul(activeCal.byScope.TOLL_FACTOR.value).toFixed(6),
        };
      }
      return line;
    });
    if (tollFactorApplied && activeCal.byScope.TOLL_FACTOR) {
      appliedCalibrations.push(activeCal.byScope.TOLL_FACTOR);
    }

    const effectiveWaitHours =
      waitHours !== undefined
        ? waitHours
        : activeCal.byScope.WAIT_BASELINE
          ? activeCal.byScope.WAIT_BASELINE.value
          : undefined;
    if (waitHours === undefined && activeCal.byScope.WAIT_BASELINE) {
      appliedCalibrations.push(activeCal.byScope.WAIT_BASELINE);
    }

    const hasKnownKm = loadedKm !== undefined && emptyKm !== undefined;
    const totalKmDec = hasKnownKm ? decimal(loadedKm).add(emptyKm) : decimal(0);
    const totalKmStr = totalKmDec.toString();
    const lines: CostInput[] = [...calibratedTollInputs];
    const maint = motor?.config.maintenancePerKm ?? company?.maintenancePerKm;
    if (maint !== undefined && hasKnownKm && totalKmDec.gt(0)) {
      const policy = motor?.config.maintenancePerKm !== undefined ? motor.config : company!;
      lines.push({
        category: 'MAINT',
        status: 'ESTIMATED',
        quantity: totalKmStr,
        unit: 'km',
        unitPrice: maint,
        currency: policy.currency,
        source: policy.source,
      });
    }
    const tyres = motor?.config.tyresPerKm ?? company?.tyresPerKm;
    if (tyres !== undefined && hasKnownKm && totalKmDec.gt(0)) {
      const policy = motor?.config.tyresPerKm !== undefined ? motor.config : company!;
      lines.push({
        category: 'TYRE',
        status: 'ESTIMATED',
        quantity: totalKmStr,
        unit: 'km',
        unitPrice: tyres,
        currency: policy.currency,
        source: policy.source,
      });
    }
    if (driverProf?.config.perDay !== undefined && vehicleDays) {
      lines.push({
        category: 'DRIVER',
        status: 'ESTIMATED',
        quantity: vehicleDays,
        unit: 'day',
        unitPrice: driverProf.config.perDay,
        currency: driverProf.config.currency,
        source: driverProf.config.source,
      });
    } else if ((driverProf?.config.perHour !== undefined || company?.driverPerHour !== undefined) && hasKnownKm) {
      const autoDrive = totalKmDec.div(72);
      const driveH = driveHours !== undefined ? decimal(driveHours) : (autoDrive.gte(1) ? decimal(autoDrive.toFixed(2)) : decimal(1));
      const hrs = driveH.add(effectiveWaitHours ?? '2');
      const rate = driverProf?.config.perHour ?? company!.driverPerHour!;
      const policy = driverProf?.config.perHour !== undefined ? driverProf.config : company!;
      lines.push({
        category: 'DRIVER',
        status: 'ESTIMATED',
        quantity: hrs.toFixed(2),
        unit: 'h',
        unitPrice: rate,
        currency: policy.currency,
        source: policy.source,
      });
    }

    const manualFuelPrice = params.fuelPrice;
    const manualFuelCurrency = params.fuelPriceCurrency ?? currency;
    const validCurrency = financeCurrency.safeParse(company?.currency).data ?? currency;
    const effectiveFuelPrice = manualFuelPrice ?? company?.fuelPrice;
    const requestedScope = params.variableOnly ? 'VARIABLE' : 'FULL';

    // 13-point strict MarketEstimate freshness validation:
    // Missing snapshot or profile references NEVER default to fresh!
    let existingEstimate: MatchingFinanceContext['existingEstimate'] = null;
    if (!params.syntheticDistanceUsed) {
      const candidates = batch.estimatesByListing.get(listing.id) ?? [];
      for (const est of candidates) {
        const estInput = est.input as {
          vehicleId?: string | null;
          trailerId?: string | null;
          driverId?: string | null;
          currency?: string;
          date?: string;
          loadedKm?: string;
          emptyKm?: string;
          driveHours?: string;
          waitHours?: string;
          vehicleDays?: string;
          fuelPrice?: string;
          exchange?: unknown[];
          costContext?: { scope?: string };
        } | null;
        const estSnap = est.snapshot as {
          profiles?: Array<{ kind: string; id?: string; version: number }>;
          policy?: { company?: { fuelPrice?: string; source?: { validOn?: string; expiresOn?: string } } };
          revenueSource?: { label?: string; agreed?: { amount?: string; currency?: string } };
          taxBasis?: string;
          appliedCalibrations?: AppliedCalibration[];
        } | null;

        if (!estInput || !estSnap || !Array.isArray(estSnap.profiles)) continue;

        // 1. Listing revision
        if (est.listingVersion !== listing.version) continue;
        // 2. Vehicle & trailer match
        if (estInput.vehicleId !== vehicle.id || (estInput.trailerId ?? null) !== (trailer?.id ?? null)) continue;
        // 3. Driver & driver profile version match
        if ((estInput.driverId ?? null) !== (driver?.id ?? null)) continue;
        const snapDriver = estSnap.profiles.find(p => p.kind === 'DRIVER');
        if (driverProf && (!snapDriver || snapDriver.version !== driverProf.version)) continue;
        // 4. Company profile match
        const snapCompany = estSnap.profiles.find(p => p.kind === 'COMPANY');
        if (batch.companyProfileVersion !== null && (!snapCompany || snapCompany.version !== batch.companyProfileVersion)) continue;
        // 5. Vehicle profile match
        const snapVehicle = estSnap.profiles.find(p => p.kind === 'VEHICLE');
        if (motor && (!snapVehicle || snapVehicle.version !== motor.version)) continue;
        // 6. Consumption curve version & validity date match
        const snapCurve = estSnap.profiles.find(p => p.kind === 'CONSUMPTION');
        if (curveEntry && (!snapCurve || snapCurve.version !== curveEntry.version || !validSource(curveEntry.curve.source, day))) {
          continue;
        }
        // 7. Fuel price & date validity match
        if (!estInput.currency || estInput.currency !== currency || estInput.date !== day) continue;
        if (effectiveFuelPrice !== undefined && estInput.fuelPrice !== undefined && !decimal(estInput.fuelPrice).eq(effectiveFuelPrice)) {
          continue;
        }
        if (manualFuelPrice !== undefined && (estInput.fuelPrice === undefined || !decimal(estInput.fuelPrice).eq(manualFuelPrice))) {
          continue;
        }
        // 8. FX rates match
        const parsedFx = exchangeInput.array().safeParse(estInput.exchange ?? []);
        if (!parsedFx.success) continue;
        if (canonical(parsedFx.data) !== canonical(params.exchange ?? [])) continue;
        // 9. Distances match current request inputs
        if (loadedKm !== undefined && (estInput.loadedKm === undefined || !decimal(estInput.loadedKm).eq(loadedKm))) continue;
        if (emptyKm !== undefined && (estInput.emptyKm === undefined || !decimal(estInput.emptyKm).eq(emptyKm))) continue;
        // 10. Duration inputs match
        if (driveHours !== undefined && (estInput.driveHours === undefined || !decimal(estInput.driveHours).eq(driveHours))) continue;
        if (effectiveWaitHours !== undefined && (estInput.waitHours === undefined || !decimal(estInput.waitHours).eq(effectiveWaitHours))) continue;
        if (vehicleDays !== undefined && (estInput.vehicleDays === undefined || !decimal(estInput.vehicleDays).eq(vehicleDays))) continue;
        // 11. Revenue & taxBasis match current listing terms
        if (
          estSnap.revenueSource?.label === 'MARKETPLACE_LISTING'
          && (estSnap.revenueSource.agreed?.amount !== listing.terms.price
            || estSnap.revenueSource.agreed?.currency !== listing.terms.currency)
        ) {
          continue;
        }
        if (estSnap.taxBasis && estSnap.taxBasis !== listing.terms.taxBasis) continue;
        // 12. Calculation scope match
        const estScope = estInput.costContext?.scope ?? 'FULL';
        if (estScope !== requestedScope) continue;

        const parsedResult = calculationResult.safeParse(est.result);
        if (!parsedResult.success) continue;
        // 13. CPIE engine version, currency, and active calibration match
        if (parsedResult.data.engineVersion !== engineVersion) continue;
        if (parsedResult.data.currency !== currency || parsedResult.data.currency !== estInput.currency) continue;
        if ((parsedResult.data.coverage ?? 'PARTIAL') !== requestedScope) continue;
        const estAppliedRaw = estSnap.appliedCalibrations ?? parsedResult.data.appliedCalibrations ?? [];
        const parsedEstApplied = appliedCalibrationSchema.array().safeParse(estAppliedRaw);
        if (!parsedEstApplied.success) continue;
        if (canonicalAppliedCalibrations(parsedEstApplied.data) !== canonicalAppliedCalibrations(appliedCalibrations)) {
          continue;
        }

        existingEstimate = {
          id: est.id,
          listingVersion: est.listingVersion,
          vehicleId: vehicle.id,
          trailerId: trailer?.id ?? null,
          currency: parsedResult.data.currency,
          fxSnapshot: parsedFx.data,
          fuelLitres: parsedResult.data.fuelLitres,
          profit: parsedResult.data.profit,
          totalCost: parsedResult.data.totalCost,
          margin: parsedResult.data.margin,
          breakEven: parsedResult.data.breakEven,
          targetRevenue: parsedResult.data.targetRevenue,
          costPerKm: parsedResult.data.costPerKm,
          profitPerKm: parsedResult.data.profitPerKm,
          profitPerDay: parsedResult.data.profitPerDay,
          coverage: parsedResult.data.coverage ?? 'PARTIAL',
          evidence: parsedResult.data.evidence,
          fresh: true,
          appliedCalibrations: parsedEstApplied.data,
          decisionIntelligence: parsedResult.data.decisionIntelligence ?? null,
        };
        break;
      }
    }

    return {
      currency,
      date: day,
      curve: effectiveCurve,
      fuelPrice: effectiveFuelPrice,
      fuelPriceCurrency: manualFuelPrice !== undefined ? manualFuelCurrency : validCurrency,
      fuelSource: manualFuelPrice !== undefined
        ? { label: 'MANUAL_MATCHING_INPUT', evidence: 'C' }
        : company?.source,
      commission: company?.commission,
      commissionSource: company?.source,
      targetMargin: company?.targetMargin,
      lines,
      exchange: params.exchange ?? [],
      variableOnly: params.variableOnly,
      appliedCalibrations,
      existingEstimate,
    };
  }
}

import { Injectable } from '@nestjs/common';
import {
  calculationResult,
  catalogVariant,
  financeCurrency,
  marketTerms,
  profileInput,
  publicMarketTerms,
  registeredTechnical,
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
import { company, companyFields, availableListing } from './marketplace-access';
import { openTrip } from './trip-rules';

type ProfileData = FinanceProfileInput;

export interface LoadedMatchingBatch {
  organizationTimeZone: string;
  listings: MatchingListingInput[];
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
}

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
      limitCandidates?: number;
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
      limitCandidates = 200,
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

    const [orgRow, listingRows, vehicleRows, driverRows, openTripRows, completedTripRows, profileRows] = await Promise.all([
      tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { timeZone: true } }),
      tx.marketplaceListing.findMany({
        where: listingWhere,
        orderBy: [{ deadline: 'asc' }, { publishedAt: 'desc' }, { id: 'asc' }],
        take: limitCandidates,
        include: {
          organization: { select: companyFields },
          recipient: { select: companyFields },
          saves: { where: { organizationId }, select: { organizationId: true }, take: 1 },
          bids: { where: { carrierId: organizationId }, select: { status: true }, take: 1 },
        },
      }),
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
      tx.financeProfile.findMany({
        where: { organizationId, effectiveOn: { lte: new Date(day) } },
        orderBy: [{ effectiveOn: 'desc' }, { version: 'desc' }],
      }),
    ]);

    const listingIds = listingRows.map(l => l.id);
    const estimateRows = listingIds.length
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

    const vehicles: MatchingVehicleInput[] = vehicleRows.map(row => {
      const tech = registeredTechnical.safeParse(row.registeredTechnical).data;
      const cat = catalogVariant.safeParse(row.catalogVariant?.payload).data;
      const trailerKind = tech?.trailerKind ?? cat?.trailerKind ?? null;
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
        lastKnownCity: row.lastKnownCity,
        lastKnownCountry: row.lastKnownCountry,
        lastKnownLat: row.lastKnownLat,
        lastKnownLng: row.lastKnownLng,
        locationRecordedAt: row.locationRecordedAt?.toISOString() ?? null,
        locationSource:
          row.locationSource === 'MANUAL' || row.locationSource === 'LAST_TRIP_DESTINATION'
            ? row.locationSource
            : null,
      };
    });

    const drivers: MatchingDriverInput[] = driverRows.map(row => ({
      id: row.id,
      organizationId: row.organizationId,
      firstName: row.firstName,
      lastName: row.lastName,
      status: row.status,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      licenseClass: row.licenseClass,
      licenseExpires: row.licenseExpires?.toISOString().slice(0, 10) ?? null,
    }));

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
      loadedKm?: string;
      emptyKm?: string;
      driveHours?: string;
      waitHours?: string;
      vehicleDays?: string;
      fuelPrice?: string;
      fuelPriceCurrency?: MatchingFinanceContext['fuelPriceCurrency'];
      exchange?: MatchingFinanceContext['exchange'];
    },
  ): MatchingFinanceContext {
    const { listing, vehicle, trailer, driver, currency, day, loadedKm, emptyKm, driveHours, waitHours, vehicleDays } = params;
    const company = batch.companyProfile;
    const motor = batch.vehicleProfiles.get(vehicle.id);
    const driverProf = driver ? batch.driverProfiles.get(driver.id) : undefined;
    const curveEntry = batch.consumptionCurves.get(vehicle.id) ?? batch.consumptionCurves.get('__ORG__');

    const totalKmNum = (Number(loadedKm ?? 0) || 0) + (Number(emptyKm ?? 0) || 0);
    const lines: CostInput[] = [];
    const maint = motor?.config.maintenancePerKm ?? company?.maintenancePerKm;
    if (maint !== undefined && totalKmNum > 0) {
      const policy = motor?.config.maintenancePerKm !== undefined ? motor.config : company!;
      lines.push({
        category: 'MAINT',
        status: 'ESTIMATED',
        quantity: String(totalKmNum),
        unit: 'km',
        unitPrice: maint,
        currency: policy.currency,
        source: policy.source,
      });
    }
    const tyres = motor?.config.tyresPerKm ?? company?.tyresPerKm;
    if (tyres !== undefined && totalKmNum > 0) {
      const policy = motor?.config.tyresPerKm !== undefined ? motor.config : company!;
      lines.push({
        category: 'TYRE',
        status: 'ESTIMATED',
        quantity: String(totalKmNum),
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
    } else if (driverProf?.config.perHour !== undefined || company?.driverPerHour !== undefined) {
      const hrs = Number(driveHours ?? Math.max(1, totalKmNum / 72).toFixed(2)) + Number(waitHours ?? 2);
      const rate = driverProf?.config.perHour ?? company!.driverPerHour!;
      const policy = driverProf?.config.perHour !== undefined ? driverProf.config : company!;
      lines.push({
        category: 'DRIVER',
        status: 'ESTIMATED',
        quantity: String(hrs),
        unit: 'h',
        unitPrice: rate,
        currency: policy.currency,
        source: policy.source,
      });
    }

    // Check existing MarketEstimate freshness against listing version and latest profile versions
    let existingEstimate: MatchingFinanceContext['existingEstimate'] = null;
    const candidates = batch.estimatesByListing.get(listing.id) ?? [];
    for (const est of candidates) {
      const estInput = est.input as { vehicleId?: string; trailerId?: string; currency?: string } | null;
      const estSnap = est.snapshot as { profiles?: Array<{ kind: string; version: number }> } | null;
      const sameAssets = estInput?.vehicleId === vehicle.id && (estInput?.trailerId ?? null) === (trailer?.id ?? null);
      const sameCurrency = (estInput?.currency ?? null) === currency;
      if (!sameAssets || !sameCurrency) continue;

      const parsedResult = calculationResult.safeParse(est.result);
      if (!parsedResult.success) continue;

      const snapCompany = estSnap?.profiles?.find(p => p.kind === 'COMPANY');
      const snapVehicle = estSnap?.profiles?.find(p => p.kind === 'VEHICLE');
      const snapCurve = estSnap?.profiles?.find(p => p.kind === 'CONSUMPTION');
      const profileStale =
        (batch.companyProfileVersion !== null && snapCompany && snapCompany.version !== batch.companyProfileVersion)
        || (motor && snapVehicle && snapVehicle.version !== motor.version)
        || (curveEntry && snapCurve && snapCurve.version !== curveEntry.version);

      const fresh = est.listingVersion === listing.version && !profileStale;
      if (fresh) {
        existingEstimate = {
          id: est.id,
          listingVersion: est.listingVersion,
          vehicleId: vehicle.id,
          trailerId: trailer?.id ?? null,
          profit: parsedResult.data.profit,
          totalCost: parsedResult.data.totalCost,
          margin: parsedResult.data.margin,
          profitPerDay: parsedResult.data.profitPerDay,
          evidence: parsedResult.data.evidence,
          fresh: true,
        };
        break;
      }
    }

    const manualFuelPrice = params.fuelPrice;
    const manualFuelCurrency = params.fuelPriceCurrency ?? currency;
    const validCurrency = financeCurrency.safeParse(company?.currency).data ?? currency;

    return {
      currency,
      date: day,
      curve: curveEntry?.curve,
      fuelPrice: manualFuelPrice ?? company?.fuelPrice,
      fuelPriceCurrency: manualFuelPrice !== undefined ? manualFuelCurrency : validCurrency,
      fuelSource: manualFuelPrice !== undefined
        ? { label: 'MANUAL_MATCHING_INPUT', evidence: 'C' }
        : company?.source,
      commission: company?.commission,
      commissionSource: company?.source,
      targetMargin: company?.targetMargin,
      lines,
      exchange: params.exchange ?? [],
      existingEstimate,
    };
  }
}

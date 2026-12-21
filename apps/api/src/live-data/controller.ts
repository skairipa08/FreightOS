import { Body, Controller, ForbiddenException, Get, Inject, Module, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  liveDataSyncRequestSchema,
  manualFuelImportRequestSchema,
  type LiveDataSyncRequest,
  type ManualFuelImportRequest,
} from '@freightos/contracts';
import {
  evaluateBorderWaitImpact,
  evaluateRouteRestAndParkingStops,
  rankVerifiedRefuelStops,
} from '@freightos/routing';
import { z } from 'zod';
import { AuditLogs, AuditLogsModule } from '../audit-logs';
import { AuthorizationModule, OrganizationAccess } from '../authorization';
import { ConfigModule } from '../config';
import { Database, DatabaseModule } from '../database';
import { SchemaPipe, type ApiRequest } from '../http';
import { requireTrustAdmin } from '../trust-security';
import { LiveDataService } from './service';

const isPlatformAdmin = (id: string) =>
  Boolean(process.env.BILLING_ADMIN_USER_IDS?.split(',').map((x) => x.trim()).includes(id));

@ApiTags('live-data')
@Controller('live-data')
class LiveDataController {
  constructor(
    @Inject(LiveDataService) private readonly service: LiveDataService,
    @Inject(Database) private readonly db: Database,
    @Inject(AuditLogs) private readonly audit: AuditLogs,
  ) {}

  @Get('status')
  @OrganizationAccess('settings')
  async status(@Req() req: ApiRequest) {
    if (!req.scope?.userId || !isPlatformAdmin(req.scope.userId)) {
      await this.audit.denied(req);
      throw new ForbiddenException();
    }
    await requireTrustAdmin(this.db, req);
    return this.service.getSnapshot();
  }

  @Post('sync')
  @OrganizationAccess('settings')
  async sync(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(liveDataSyncRequestSchema)) input: LiveDataSyncRequest,
  ) {
    if (!req.scope?.userId || !isPlatformAdmin(req.scope.userId)) {
      await this.audit.denied(req);
      throw new ForbiddenException();
    }
    await requireTrustAdmin(this.db, req);
    const runs = await this.service.syncAll(input.providers);
    return {
      runs,
      snapshot: await this.service.getSnapshot(),
    };
  }

  @Get('fx')
  @OrganizationAccess('read')
  fx() {
    return this.service.getLatestFxRates();
  }

  @Get('fuel')
  @OrganizationAccess('read')
  fuel(@Query('province') province?: string) {
    const plate = province && /^\d{1,2}$/.test(province) ? Number(province) : undefined;
    return this.service.getLatestFuelPrices(plate);
  }

  @Get('tolls')
  @OrganizationAccess('read')
  tolls(
    @Query('vehicleClass') vehicleClass?: string,
    @Query('corridor') corridor?: string,
  ) {
    const cls = vehicleClass && /^[1-6]$/.test(vehicleClass) ? Number(vehicleClass) : undefined;
    return this.service.getTollTariffs(cls, corridor?.trim().slice(0, 80) || undefined);
  }

  @Get('datasets')
  @OrganizationAccess('read')
  datasets() {
    return this.service.getDatasetSnapshots();
  }

  @Get('toll-assets')
  @OrganizationAccess('read')
  tollAssets(@Query('corridor') corridor?: string) {
    return this.service.getTollAssets(corridor?.trim().slice(0, 64) || undefined);
  }

  @Get('toll-gaps')
  @OrganizationAccess('read')
  tollGaps() {
    return this.service.getTollOsmGaps();
  }

  @Get('traffic')
  @OrganizationAccess('read')
  traffic(@Query('region') region?: string) {
    return this.service.getTrafficSummary(region?.trim().slice(0, 64) || undefined);
  }

  @Get('weather')
  @OrganizationAccess('read')
  weather() {
    return this.service.getWeatherSummary();
  }

  @Get('fuel-coverage')
  @OrganizationAccess('read')
  fuelCoverage() {
    return this.service.getFuelCoverageSummary();
  }

  @Get('reference-bundle')
  @OrganizationAccess('read')
  referenceBundle(
    @Query('date') date?: string,
    @Query('currency') currency?: string,
    @Query('province') province?: string,
    @Query('provinces') provinces?: string,
  ) {
    const day = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : new Date().toISOString().slice(0, 10);
    const cur = currency && ['EUR', 'TRY', 'USD', 'GBP'].includes(currency)
      ? (currency as 'EUR' | 'TRY' | 'USD' | 'GBP')
      : 'TRY';
    const plate = province && /^\d{1,2}$/.test(province) ? Number(province) : undefined;
    const plateList = provinces
      ? provinces
          .split(',')
          .map((s) => s.trim())
          .filter((s) => /^\d{1,2}$/.test(s))
          .map(Number)
          .filter((n) => n >= 1 && n <= 81)
      : undefined;
    return this.service.getReferenceBundle({
      date: day,
      targetCurrency: cur,
      provincePlateCode: plate,
      provincePlateCodes: plateList,
    });
  }

  @Post('refuel-stops/evaluate')
  @OrganizationAccess('read')
  evaluateRefuelStops(
    @Body(new SchemaPipe(z.object({
      baselinePriceTryPerLitre: z.string().regex(/^(?:[0-9]{1,5})(?:\.[0-9]{1,4})?$/),
      litresPer100Km: z.number().finite().positive().max(200),
      tankCapacityLitres: z.number().finite().positive().max(5000),
      remainingFuelLitres: z.number().finite().min(0).max(5000).nullable().default(null),
      driverCostPerHourTry: z.string().regex(/^(?:[0-9]{1,6})(?:\.[0-9]{1,2})?$/).nullable().default(null),
      candidates: z.array(z.object({
        station: z.object({
          stationId: z.string().min(1).max(80),
          brand: z.string().min(1).max(80),
          stationName: z.string().max(120).nullable().optional(),
          provincePlateCode: z.number().int().min(1).max(81),
          lat: z.number().finite().nullable(),
          lng: z.number().finite().nullable(),
          fuelCategory: z.enum(['DIESEL', 'GASOLINE_95', 'LPG_AUTOGAS', 'LPG_BULK', 'LPG_CYLINDER', 'OTHER']),
          unit: z.string().min(1).max(20),
          currency: z.string().min(1).max(10),
          pricePerUnit: z.string().min(1).max(20),
          effectiveDate: z.string().min(1).max(20),
          granularity: z.enum(['STATION', 'DISTRICT', 'PROVINCE', 'NATIONAL']),
          isAuthorizedCommercial: z.boolean(),
          provenanceNote: z.string().max(200).nullable().optional(),
        }),
        distanceToStopKm: z.number().finite().nullable(),
        detourKm: z.number().finite().nullable(),
        detourTollCostTry: z.string().nullable(),
        detourTimeMinutes: z.number().finite().nullable(),
      })).max(50),
    }))) input: Parameters<typeof rankVerifiedRefuelStops>[0],
  ) {
    const nowDateIso = new Date().toISOString().slice(0, 10);
    return {
      evaluatedAtDate: nowDateIso,
      liveStationFeedAvailable: false as const,
      disclaimerTr: 'Canlı ulusal istasyon fiyat API’si yoktur; yalnızca doğrulanmış istasyon gözlemleri hesaplanır.',
      items: rankVerifiedRefuelStops({ ...input, nowDateIso }),
    };
  }

  @Post('parking-border/evaluate')
  @OrganizationAccess('read')
  evaluateParkingAndBorder(
    @Body(new SchemaPipe(z.object({
      maxDetourKm: z.number().finite().min(0).max(200).default(15),
      hasVerifiedDriverHistory: z.boolean().default(false),
      facilities: z.array(z.object({
        facilityId: z.string().min(1).max(80),
        name: z.string().min(1).max(160),
        lat: z.number().finite(),
        lng: z.number().finite(),
        countryCode: z.string().regex(/^[A-Z]{2}$/),
        sourceKind: z.enum(['STATIC_OSM', 'LIVE_NAP']),
        hgvSuitable: z.boolean(),
        capacityTotal: z.number().int().nonnegative().nullable().default(null),
        availableSpaces: z.number().int().nonnegative().nullable().default(null),
        availabilityStatus: z.enum(['AVAILABLE', 'FULL', 'UNAVAILABLE']),
        reservationSupported: z.literal(false).default(false),
        detourKm: z.number().finite().nullable(),
        observedAtIso: z.string().min(1).max(40),
        amenities: z.array(z.string().max(40)).default([]),
      })).max(50).default([]),
      borderObservation: z.object({
        gateCode: z.string().min(1).max(40),
        gateName: z.string().min(1).max(120),
        direction: z.enum(['EXPORT', 'IMPORT', 'BOTH']),
        waitKind: z.enum(['MEASURED', 'FORECAST', 'UNAVAILABLE']),
        waitMinutes: z.number().finite().nullable(),
        sourceProvider: z.string().min(1).max(80),
        observedAtIso: z.string().min(1).max(40),
      }).nullable().default(null),
      borderAlreadyIncludedInRoute: z.boolean().default(false),
    }))) body: {
      maxDetourKm: number;
      hasVerifiedDriverHistory: boolean;
      facilities: Parameters<typeof evaluateRouteRestAndParkingStops>[0]['facilities'];
      borderObservation: Parameters<typeof evaluateBorderWaitImpact>[0]['observation'];
      borderAlreadyIncludedInRoute: boolean;
    },
  ) {
    const nowIso = new Date().toISOString();
    return {
      evaluatedAtIso: nowIso,
      liveParkingFeedAvailable: false as const,
      liveBorderFeedAvailable: false as const,
      parking: evaluateRouteRestAndParkingStops({
        facilities: body.facilities,
        maxDetourKm: body.maxDetourKm,
        nowIso,
        hasVerifiedDriverHistory: body.hasVerifiedDriverHistory,
      }),
      border: evaluateBorderWaitImpact({
        observation: body.borderObservation,
        alreadyIncludedInRouteMinutes: body.borderAlreadyIncludedInRoute,
        nowIso,
      }),
    };
  }

  @Post('fuel/import')
  @OrganizationAccess('settings')
  async importFuel(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(manualFuelImportRequestSchema)) input: ManualFuelImportRequest,
  ) {
    if (!req.scope?.userId || !isPlatformAdmin(req.scope.userId)) {
      await this.audit.denied(req);
      throw new ForbiddenException();
    }
    await requireTrustAdmin(this.db, req);
    return this.service.importOfficialFuelPrices(input);
  }
}

@Module({
  imports: [DatabaseModule, ConfigModule, AuditLogsModule, AuthorizationModule],
  controllers: [LiveDataController],
  providers: [LiveDataService],
  exports: [LiveDataService],
})
export class LiveDataModule {}

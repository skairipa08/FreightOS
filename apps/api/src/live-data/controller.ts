import { Body, Controller, ForbiddenException, Get, Inject, Module, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  liveDataSyncRequestSchema,
  manualFuelImportRequestSchema,
  type LiveDataSyncRequest,
  type ManualFuelImportRequest,
} from '@freightos/contracts';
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

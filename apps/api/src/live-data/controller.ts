import { Body, Controller, ForbiddenException, Get, Inject, Module, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { liveDataSyncRequestSchema, type LiveDataSyncRequest } from '@freightos/contracts';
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
}

@Module({
  imports: [DatabaseModule, ConfigModule, AuditLogsModule, AuthorizationModule],
  controllers: [LiveDataController],
  providers: [LiveDataService],
  exports: [LiveDataService],
})
export class LiveDataModule {}

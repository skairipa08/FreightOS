import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  applicationStatusSchema,
  driverJobApplicationInputSchema,
  driverJobPostingInputSchema,
  driverMarketplaceProfileInputSchema,
  vehicleRentalInquiryInputSchema,
  type ApplicationStatus,
  type DriverJobApplication,
  type DriverJobApplicationInput,
  type DriverJobPosting,
  type DriverJobPostingInput,
  type DriverMarketplaceProfile,
  type DriverMarketplaceProfileInput,
  type Role,
  type VehicleRentalInquiry,
  type VehicleRentalInquiryInput,
} from '@freightos/contracts';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';

const CAN_MANAGE_MARKETPLACE: ReadonlySet<Role> = new Set(['OWNER', 'ADMIN', 'DISPATCHER']);

@Injectable()
export class DriverMarketplaceService {
  private readonly profiles = new Map<string, DriverMarketplaceProfile>();
  private readonly jobs = new Map<string, DriverJobPosting>();
  private readonly applications = new Map<string, DriverJobApplication>();
  private readonly rentals = new Map<string, VehicleRentalInquiry>();

  private assertCanManage(role: Role): void {
    if (!CAN_MANAGE_MARKETPLACE.has(role)) throw new ForbiddenException();
  }

  getGateStatus() {
    return {
      publicReleaseGated: true as const,
      marketplaceScope: 'PILOT_GATED_PRIVATE_ONLY' as const,
      automaticHiring: false as const,
      paymentEnabled: false as const,
    };
  }

  createProfile(
    organizationId: string,
    role: Role,
    input: DriverMarketplaceProfileInput,
    nowIso = new Date().toISOString(),
  ): DriverMarketplaceProfile {
    this.assertCanManage(role);
    const parsed = driverMarketplaceProfileInputSchema.parse(input);
    const profile: DriverMarketplaceProfile = {
      ...parsed,
      id: randomUUID(),
      organizationId,
      publicReleaseGated: true,
      marketplaceScope: 'PILOT_GATED_PRIVATE_ONLY',
      createdAtIso: nowIso,
    };
    this.profiles.set(profile.id, profile);
    return profile;
  }

  listVisibleProfiles(viewerOrgId: string): Array<Omit<DriverMarketplaceProfile, 'createdAtIso'> & { redactedCrossTenant: boolean }> {
    return Array.from(this.profiles.values())
      .filter(p => p.organizationId === viewerOrgId || p.visibility === 'VERIFIED_PARTNERS')
      .map(p => {
        const isOwner = p.organizationId === viewerOrgId;
        return {
          ...p,
          displayAlias: isOwner ? p.displayAlias : `Aday-${p.id.slice(0, 6)}`,
          organizationId: isOwner ? p.organizationId : 'REDACTED_TENANT',
          redactedCrossTenant: !isOwner,
        };
      });
  }

  createJobPosting(
    organizationId: string,
    role: Role,
    input: DriverJobPostingInput,
    nowIso = new Date().toISOString(),
  ): DriverJobPosting {
    this.assertCanManage(role);
    const parsed = driverJobPostingInputSchema.parse(input);
    const job: DriverJobPosting = {
      ...parsed,
      id: randomUUID(),
      organizationId,
      status: 'OPEN',
      publicReleaseGated: true,
      automaticHiring: false,
      paymentEnabled: false,
      createdAtIso: nowIso,
    };
    this.jobs.set(job.id, job);
    return job;
  }

  submitApplication(
    applicantOrgId: string,
    role: Role,
    input: DriverJobApplicationInput,
    nowIso = new Date().toISOString(),
  ): DriverJobApplication {
    this.assertCanManage(role);
    const parsed = driverJobApplicationInputSchema.parse(input);
    const job = this.jobs.get(parsed.jobPostingId);
    if (!job || job.status !== 'OPEN' || (job.organizationId !== applicantOrgId && job.visibility !== 'VERIFIED_PARTNERS')) {
      throw new NotFoundException();
    }
    const profile = this.profiles.get(parsed.driverProfileId);
    if (!profile || profile.organizationId !== applicantOrgId) {
      throw new ForbiddenException();
    }
    const app: DriverJobApplication = {
      ...parsed,
      id: randomUUID(),
      applicantOrganizationId: applicantOrgId,
      postingOrganizationId: job.organizationId,
      status: 'SUBMITTED',
      createdAtIso: nowIso,
      updatedAtIso: nowIso,
    };
    this.applications.set(app.id, app);
    return app;
  }

  updateApplicationStatus(
    actorOrgId: string,
    role: Role,
    applicationId: string,
    nextStatus: ApplicationStatus,
    nowIso = new Date().toISOString(),
  ): DriverJobApplication {
    this.assertCanManage(role);
    const parsedStatus = applicationStatusSchema.parse(nextStatus);
    const app = this.applications.get(applicationId);
    if (!app) throw new NotFoundException();
    if (parsedStatus === 'WITHDRAWN') {
      if (app.applicantOrganizationId !== actorOrgId) throw new ForbiddenException();
    } else if (app.postingOrganizationId !== actorOrgId) {
      throw new ForbiddenException();
    }
    const updated: DriverJobApplication = { ...app, status: parsedStatus, updatedAtIso: nowIso };
    this.applications.set(updated.id, updated);
    return updated;
  }

  createRentalInquiry(
    organizationId: string,
    role: Role,
    input: VehicleRentalInquiryInput,
    nowIso = new Date().toISOString(),
  ): VehicleRentalInquiry {
    this.assertCanManage(role);
    const parsed = vehicleRentalInquiryInputSchema.parse(input);
    const inquiry: VehicleRentalInquiry = {
      ...parsed,
      id: randomUUID(),
      organizationId,
      status: 'INQUIRY_OPEN',
      paymentEnabled: false,
      publicReleaseGated: true,
      createdAtIso: nowIso,
    };
    this.rentals.set(inquiry.id, inquiry);
    return inquiry;
  }

  listRentalInquiries(organizationId: string): VehicleRentalInquiry[] {
    return Array.from(this.rentals.values()).filter(r => r.organizationId === organizationId);
  }
}

@ApiTags('driver-marketplace')
@Controller('driver-marketplace')
class DriverMarketplaceController {
  constructor(
    private readonly service: DriverMarketplaceService,
    private readonly audit: AuditLogs,
  ) {}

  @Get('gate-status')
  @OrganizationAccess('read')
  gateStatus() {
    return this.service.getGateStatus();
  }

  @Get('profiles')
  @OrganizationAccess('read')
  listProfiles(@Req() req: ApiRequest) {
    return this.service.listVisibleProfiles(req.scope!.organizationId);
  }

  @Post('profiles')
  @OrganizationAccess('write')
  async createProfile(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverMarketplaceProfileInputSchema)) body: DriverMarketplaceProfileInput,
  ) {
    const profile = this.service.createProfile(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: profile.id });
    return profile;
  }

  @Post('jobs')
  @OrganizationAccess('write')
  async createJob(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverJobPostingInputSchema)) body: DriverJobPostingInput,
  ) {
    const job = this.service.createJobPosting(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: job.id });
    return job;
  }

  @Post('applications')
  @OrganizationAccess('write')
  async apply(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverJobApplicationInputSchema)) body: DriverJobApplicationInput,
  ) {
    const app = this.service.submitApplication(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: app.id });
    return app;
  }

  @Post('applications/:id/withdraw')
  @OrganizationAccess('write')
  async withdraw(@Req() req: ApiRequest, @Param('id') id: string) {
    const updated = this.service.updateApplicationStatus(req.scope!.organizationId, req.scope!.role, id, 'WITHDRAWN');
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: updated.id });
    return updated;
  }

  @Get('rentals')
  @OrganizationAccess('read')
  listRentals(@Req() req: ApiRequest) {
    return this.service.listRentalInquiries(req.scope!.organizationId);
  }

  @Post('rentals')
  @OrganizationAccess('write')
  async createRental(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(vehicleRentalInquiryInputSchema)) body: VehicleRentalInquiryInput,
  ) {
    const inquiry = this.service.createRentalInquiry(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: inquiry.id });
    return inquiry;
  }
}

@Module({
  imports: [AuthorizationModule, AuditLogsModule],
  controllers: [DriverMarketplaceController],
  providers: [DriverMarketplaceService],
  exports: [DriverMarketplaceService],
})
export class DriverMarketplaceModule {}

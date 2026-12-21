import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  ConflictException,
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
import type {
  DriverJobApplicationRecord,
  DriverJobPostingRecord,
  DriverMarketplaceProfileRecord,
  VehicleRentalInquiryRecord,
} from '@prisma/client';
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
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';

const CAN_MANAGE_MARKETPLACE: ReadonlySet<Role> = new Set(['OWNER', 'ADMIN', 'DISPATCHER']);

const ALLOWED_TRANSITIONS: Record<ApplicationStatus, ReadonlySet<ApplicationStatus>> = {
  SUBMITTED: new Set(['REVIEWING', 'SHORTLISTED', 'REJECTED', 'WITHDRAWN']),
  REVIEWING: new Set(['SHORTLISTED', 'REJECTED', 'WITHDRAWN']),
  SHORTLISTED: new Set(['REJECTED', 'WITHDRAWN']),
  REJECTED: new Set([]),
  WITHDRAWN: new Set([]),
};

function mapProfile(row: DriverMarketplaceProfileRecord): DriverMarketplaceProfile {
  return {
    id: row.id,
    organizationId: row.organizationId,
    displayAlias: row.displayAlias,
    regionCity: row.regionCity,
    countryCode: row.countryCode,
    licenseClasses: row.licenseClasses as DriverMarketplaceProfile['licenseClasses'],
    availableFromDate: row.availableFromDate,
    yearsExperience: row.yearsExperience,
    consentGranted: true,
    visibility: row.visibility as DriverMarketplaceProfile['visibility'],
    publicReleaseGated: true,
    marketplaceScope: 'PILOT_GATED_PRIVATE_ONLY',
    createdAtIso: row.createdAt.toISOString(),
  };
}

function mapJob(row: DriverJobPostingRecord): DriverJobPosting {
  return {
    id: row.id,
    organizationId: row.organizationId,
    title: row.title,
    corridorLabel: row.corridorLabel,
    requiredLicenses: row.requiredLicenses as DriverJobPosting['requiredLicenses'],
    visibility: row.visibility as DriverJobPosting['visibility'],
    expiresAtDate: row.expiresAtDate,
    status: row.status as DriverJobPosting['status'],
    publicReleaseGated: true,
    automaticHiring: false,
    paymentEnabled: false,
    createdAtIso: row.createdAt.toISOString(),
  };
}

function mapApplication(row: DriverJobApplicationRecord): DriverJobApplication {
  return {
    id: row.id,
    jobPostingId: row.jobPostingId,
    driverProfileId: row.driverProfileId,
    applicantOrganizationId: row.applicantOrganizationId,
    postingOrganizationId: row.postingOrganizationId,
    status: row.status as ApplicationStatus,
    note: row.note ?? undefined,
    createdAtIso: row.createdAt.toISOString(),
    updatedAtIso: row.updatedAt.toISOString(),
  };
}

function mapRental(row: VehicleRentalInquiryRecord): VehicleRentalInquiry {
  return {
    id: row.id,
    organizationId: row.organizationId,
    vehicleCategory: row.vehicleCategory as VehicleRentalInquiry['vehicleCategory'],
    regionCity: row.regionCity,
    countryCode: row.countryCode,
    startDate: row.startDate,
    endDate: row.endDate,
    notes: row.notes ?? undefined,
    status: row.status as VehicleRentalInquiry['status'],
    paymentEnabled: false,
    publicReleaseGated: true,
    createdAtIso: row.createdAt.toISOString(),
  };
}

@Injectable()
export class DriverMarketplaceService {
  constructor(private readonly db: Database) {}

  private assertCanManage(role: Role): void {
    if (!CAN_MANAGE_MARKETPLACE.has(role)) throw new ForbiddenException();
  }

  private async assertPilotEligible(organizationId: string): Promise<void> {
    const org = await this.db.organization.findUnique({
      where: { id: organizationId },
      select: { marketplacePilot: true },
    });
    if (!org || !org.marketplacePilot) {
      throw new ForbiddenException('PILOT_ELIGIBILITY_REQUIRED');
    }
  }

  private async isVerifiedPartner(orgA: string, orgB: string): Promise<boolean> {
    if (orgA === orgB) return true;
    const rel = await this.db.verifiedPartnerRelationRecord.findFirst({
      where: {
        status: 'VERIFIED',
        OR: [
          { organizationAId: orgA, organizationBId: orgB },
          { organizationAId: orgB, organizationBId: orgA },
        ],
      },
    });
    return Boolean(rel);
  }

  getGateStatus() {
    return {
      publicReleaseGated: true as const,
      marketplaceScope: 'PILOT_GATED_PRIVATE_ONLY' as const,
      automaticHiring: false as const,
      paymentEnabled: false as const,
    };
  }

  async createProfile(
    organizationId: string,
    userId: string,
    role: Role,
    input: DriverMarketplaceProfileInput,
  ): Promise<DriverMarketplaceProfile> {
    this.assertCanManage(role);
    await this.assertPilotEligible(organizationId);
    const parsed = driverMarketplaceProfileInputSchema.parse(input);
    const row = await this.db.driverMarketplaceProfileRecord.create({
      data: {
        id: randomUUID(),
        organizationId,
        displayAlias: parsed.displayAlias,
        regionCity: parsed.regionCity,
        countryCode: parsed.countryCode,
        licenseClasses: parsed.licenseClasses,
        availableFromDate: parsed.availableFromDate,
        yearsExperience: parsed.yearsExperience,
        consentGranted: true,
        consentOwnerUserId: userId,
        visibility: parsed.visibility,
        publicReleaseGated: true,
      },
    });
    return mapProfile(row);
  }

  async revokeConsent(organizationId: string, userId: string, role: Role, profileId: string) {
    this.assertCanManage(role);
    const row = await this.db.driverMarketplaceProfileRecord.findFirst({
      where: { id: profileId, organizationId },
    });
    if (!row) throw new NotFoundException();
    if (row.consentOwnerUserId !== userId && role !== 'OWNER' && role !== 'ADMIN') {
      throw new ForbiddenException();
    }
    const updated = await this.db.driverMarketplaceProfileRecord.update({
      where: { id: row.id },
      data: { consentGranted: false, consentRevokedAt: new Date(), visibility: 'TENANT_ONLY' },
    });
    return { id: updated.id, consentRevokedAt: updated.consentRevokedAt?.toISOString() ?? null };
  }

  async listVisibleProfiles(viewerOrgId: string) {
    await this.assertPilotEligible(viewerOrgId);
    const partnerRows = await this.db.verifiedPartnerRelationRecord.findMany({
      where: {
        status: 'VERIFIED',
        OR: [{ organizationAId: viewerOrgId }, { organizationBId: viewerOrgId }],
      },
    });
    const partnerOrgIds = Array.from(
      new Set(
        partnerRows.map(r => (r.organizationAId === viewerOrgId ? r.organizationBId : r.organizationAId)),
      ),
    );
    const rows = await this.db.driverMarketplaceProfileRecord.findMany({
      where: {
        consentGranted: true,
        consentRevokedAt: null,
        OR: [
          { organizationId: viewerOrgId },
          ...(partnerOrgIds.length > 0
            ? [{ organizationId: { in: partnerOrgIds }, visibility: 'VERIFIED_PARTNERS' }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(row => {
      const isOwner = row.organizationId === viewerOrgId;
      return {
        ...mapProfile(row),
        displayAlias: isOwner ? row.displayAlias : `Aday-${row.id.slice(0, 6)}`,
        organizationId: isOwner ? row.organizationId : 'REDACTED_TENANT',
        redactedCrossTenant: !isOwner,
      };
    });
  }

  async createJobPosting(
    organizationId: string,
    role: Role,
    input: DriverJobPostingInput,
  ): Promise<DriverJobPosting> {
    this.assertCanManage(role);
    await this.assertPilotEligible(organizationId);
    const parsed = driverJobPostingInputSchema.parse(input);
    const today = new Date().toISOString().slice(0, 10);
    if (parsed.expiresAtDate < today) {
      throw new BadRequestException('JOB_POSTING_EXPIRED_DATE');
    }
    const row = await this.db.driverJobPostingRecord.create({
      data: {
        id: randomUUID(),
        organizationId,
        title: parsed.title,
        corridorLabel: parsed.corridorLabel,
        requiredLicenses: parsed.requiredLicenses,
        visibility: parsed.visibility,
        expiresAtDate: parsed.expiresAtDate,
        status: 'OPEN',
        publicReleaseGated: true,
      },
    });
    return mapJob(row);
  }

  async submitApplication(
    applicantOrgId: string,
    role: Role,
    input: DriverJobApplicationInput,
    nowDate = new Date().toISOString().slice(0, 10),
  ): Promise<DriverJobApplication> {
    this.assertCanManage(role);
    await this.assertPilotEligible(applicantOrgId);
    const parsed = driverJobApplicationInputSchema.parse(input);
    const job = await this.db.driverJobPostingRecord.findUnique({ where: { id: parsed.jobPostingId } });
    if (!job || job.status !== 'OPEN' || job.expiresAtDate < nowDate) {
      throw new NotFoundException();
    }
    if (job.organizationId !== applicantOrgId) {
      if (job.visibility !== 'VERIFIED_PARTNERS' || !(await this.isVerifiedPartner(applicantOrgId, job.organizationId))) {
        throw new NotFoundException();
      }
    }
    const profile = await this.db.driverMarketplaceProfileRecord.findFirst({
      where: {
        id: parsed.driverProfileId,
        organizationId: applicantOrgId,
        consentGranted: true,
        consentRevokedAt: null,
      },
    });
    if (!profile) throw new ForbiddenException();

    try {
      const row = await this.db.driverJobApplicationRecord.create({
        data: {
          id: randomUUID(),
          jobPostingId: job.id,
          driverProfileId: profile.id,
          applicantOrganizationId: applicantOrgId,
          postingOrganizationId: job.organizationId,
          status: 'SUBMITTED',
          note: parsed.note ?? null,
        },
      });
      return mapApplication(row);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
        throw new ConflictException('DUPLICATE_APPLICATION');
      }
      throw err;
    }
  }

  async updateApplicationStatus(
    actorOrgId: string,
    role: Role,
    applicationId: string,
    nextStatus: ApplicationStatus,
  ): Promise<DriverJobApplication> {
    this.assertCanManage(role);
    const parsedStatus = applicationStatusSchema.parse(nextStatus);
    const app = await this.db.driverJobApplicationRecord.findUnique({ where: { id: applicationId } });
    if (!app) throw new NotFoundException();
    if (parsedStatus === 'WITHDRAWN') {
      if (app.applicantOrganizationId !== actorOrgId) throw new ForbiddenException();
    } else if (app.postingOrganizationId !== actorOrgId) {
      throw new ForbiddenException();
    }
    const current = app.status as ApplicationStatus;
    if (!ALLOWED_TRANSITIONS[current].has(parsedStatus)) {
      throw new ConflictException(`INVALID_TRANSITION:${current}->${parsedStatus}`);
    }
    const claim = await this.db.driverJobApplicationRecord.updateMany({
      where: { id: app.id, status: current },
      data: { status: parsedStatus },
    });
    if (claim.count === 0) {
      throw new ConflictException('CONCURRENT_STATUS_CHANGE_RETRY');
    }
    const updated = await this.db.driverJobApplicationRecord.findUniqueOrThrow({ where: { id: app.id } });
    return mapApplication(updated);
  }

  async createRentalInquiry(
    organizationId: string,
    role: Role,
    input: VehicleRentalInquiryInput,
  ): Promise<VehicleRentalInquiry> {
    this.assertCanManage(role);
    await this.assertPilotEligible(organizationId);
    const parsed = vehicleRentalInquiryInputSchema.parse(input);
    const row = await this.db.vehicleRentalInquiryRecord.create({
      data: {
        id: randomUUID(),
        organizationId,
        vehicleCategory: parsed.vehicleCategory,
        regionCity: parsed.regionCity,
        countryCode: parsed.countryCode,
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        notes: parsed.notes ?? null,
        status: 'INQUIRY_OPEN',
        publicReleaseGated: true,
      },
    });
    return mapRental(row);
  }

  async listRentalInquiries(organizationId: string): Promise<VehicleRentalInquiry[]> {
    await this.assertPilotEligible(organizationId);
    const rows = await this.db.vehicleRentalInquiryRecord.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(mapRental);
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
    const profile = await this.service.createProfile(req.scope!.organizationId, req.scope!.userId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: profile.id });
    return profile;
  }

  @Post('profiles/:id/revoke-consent')
  @OrganizationAccess('write')
  async revokeConsent(@Req() req: ApiRequest, @Param('id') id: string) {
    const res = await this.service.revokeConsent(req.scope!.organizationId, req.scope!.userId, req.scope!.role, id);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: res.id });
    return res;
  }

  @Post('jobs')
  @OrganizationAccess('write')
  async createJob(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverJobPostingInputSchema)) body: DriverJobPostingInput,
  ) {
    const job = await this.service.createJobPosting(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: job.id });
    return job;
  }

  @Post('applications')
  @OrganizationAccess('write')
  async apply(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(driverJobApplicationInputSchema)) body: DriverJobApplicationInput,
  ) {
    const app = await this.service.submitApplication(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: app.id });
    return app;
  }

  @Post('applications/:id/withdraw')
  @OrganizationAccess('write')
  async withdraw(@Req() req: ApiRequest, @Param('id') id: string) {
    const updated = await this.service.updateApplicationStatus(req.scope!.organizationId, req.scope!.role, id, 'WITHDRAWN');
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
    const inquiry = await this.service.createRentalInquiry(req.scope!.organizationId, req.scope!.role, body);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: inquiry.id });
    return inquiry;
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, AuditLogsModule],
  controllers: [DriverMarketplaceController],
  providers: [DriverMarketplaceService],
  exports: [DriverMarketplaceService],
})
export class DriverMarketplaceModule {}

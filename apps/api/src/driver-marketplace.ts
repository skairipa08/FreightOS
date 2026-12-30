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
  Patch,
  Post,
  Req,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type {
  DriverJobApplicationRecord,
  DriverJobPostingRecord,
  DriverMarketplaceProfileRecord,
  Prisma,
  VehicleRentalInquiryRecord,
} from '@prisma/client';
import {
  applicationStatusSchema,
  applicationStatusUpdateInputSchema,
  driverJobApplicationInputSchema,
  driverJobPostingInputSchema,
  driverMarketplaceProfileInputSchema,
  driverMarketplaceProfilePatchSchema,
  rentalInquiryStatusUpdateInputSchema,
  vehicleRentalInquiryInputSchema,
  type ApplicationStatus,
  type ApplicationStatusUpdateInput,
  type DriverJobApplication,
  type DriverJobApplicationInput,
  type DriverJobPosting,
  type DriverJobPostingInput,
  type DriverMarketplaceProfile,
  type DriverMarketplaceProfileInput,
  type DriverMarketplaceProfilePatch,
  type RentalInquiryStatus,
  type RentalInquiryStatusUpdateInput,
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
  SHORTLISTED: new Set(['OFFERED', 'REJECTED', 'WITHDRAWN']),
  OFFERED: new Set(['REJECTED', 'WITHDRAWN']),
  REJECTED: new Set([]),
  WITHDRAWN: new Set([]),
};

const ALLOWED_RENTAL_TRANSITIONS: Record<RentalInquiryStatus, ReadonlySet<RentalInquiryStatus>> = {
  INQUIRY_OPEN: new Set(['REVIEWING', 'CLOSED']),
  REVIEWING: new Set(['CLOSED']),
  CLOSED: new Set([]),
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
    availableUntilDate: row.availableUntilDate ?? null,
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

function mapApplication(row: DriverJobApplicationRecord, viewerOrgId: string): DriverJobApplication {
  return {
    id: row.id,
    jobPostingId: row.jobPostingId,
    driverProfileId: row.driverProfileId,
    applicantOrganizationId: row.applicantOrganizationId === viewerOrgId ? viewerOrgId : 'REDACTED_TENANT',
    postingOrganizationId: row.postingOrganizationId === viewerOrgId ? viewerOrgId : 'REDACTED_TENANT',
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
    shareCapacity: row.shareCapacity,
    vehicleCategory: row.vehicleCategory as VehicleRentalInquiry['vehicleCategory'],
    regionCity: row.regionCity,
    countryCode: row.countryCode,
    startDate: row.startDate,
    endDate: row.endDate,
    notes: row.notes ?? undefined,
    status: row.status as RentalInquiryStatus,
    paymentEnabled: false,
    publicReleaseGated: true,
    createdAtIso: row.createdAt.toISOString(),
  };
}

function partnerPairKey(a: string, b: string): string {
  return a < b ? `drv:partner:${a}:${b}` : `drv:partner:${b}:${a}`;
}

@Injectable()
export class DriverMarketplaceService {
  constructor(private readonly db: Database) {}

  private assertCanManage(role: Role): void {
    if (!CAN_MANAGE_MARKETPLACE.has(role)) throw new ForbiddenException();
  }

  private async assertPilotEligible(
    organizationId: string,
    tx: Prisma.TransactionClient | Database = this.db,
  ): Promise<void> {
    const org = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { marketplacePilot: true },
    });
    if (!org || !org.marketplacePilot) {
      throw new ForbiddenException('PILOT_ELIGIBILITY_REQUIRED');
    }
  }

  private async isVerifiedPartner(
    orgA: string,
    orgB: string,
    tx: Prisma.TransactionClient | Database = this.db,
  ): Promise<boolean> {
    if (orgA === orgB) return true;
    const rel = await tx.verifiedPartnerRelationRecord.findFirst({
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

  private async listVerifiedPartnerIds(viewerOrgId: string): Promise<string[]> {
    const partnerRows = await this.db.verifiedPartnerRelationRecord.findMany({
      where: {
        status: 'VERIFIED',
        OR: [{ organizationAId: viewerOrgId }, { organizationBId: viewerOrgId }],
      },
    });
    return Array.from(
      new Set(
        partnerRows.map(r => (r.organizationAId === viewerOrgId ? r.organizationBId : r.organizationAId)),
      ),
    );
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
        availableUntilDate: parsed.availableUntilDate ?? null,
        yearsExperience: parsed.yearsExperience,
        consentGranted: true,
        consentOwnerUserId: userId,
        visibility: parsed.visibility,
        publicReleaseGated: true,
      },
    });
    return mapProfile(row);
  }

  async updateProfile(
    organizationId: string,
    role: Role,
    profileId: string,
    input: DriverMarketplaceProfilePatch,
  ): Promise<DriverMarketplaceProfile> {
    this.assertCanManage(role);
    await this.assertPilotEligible(organizationId);
    const parsed = driverMarketplaceProfilePatchSchema.parse(input);
    const existing = await this.db.driverMarketplaceProfileRecord.findFirst({
      where: { id: profileId, organizationId },
    });
    if (!existing) throw new NotFoundException();
    if (!existing.consentGranted || existing.consentRevokedAt) {
      throw new ForbiddenException('REVOKED_CONSENT_PROFILE_LOCKED');
    }
    const until = parsed.availableUntilDate === undefined ? existing.availableUntilDate : parsed.availableUntilDate;
    if (until && until < (parsed.availableFromDate ?? existing.availableFromDate)) {
      throw new BadRequestException('INVALID_AVAILABILITY_WINDOW');
    }
    const updated = await this.db.driverMarketplaceProfileRecord.update({
      where: { id: existing.id },
      data: {
        ...(parsed.displayAlias !== undefined ? { displayAlias: parsed.displayAlias } : {}),
        ...(parsed.regionCity !== undefined ? { regionCity: parsed.regionCity } : {}),
        ...(parsed.countryCode !== undefined ? { countryCode: parsed.countryCode } : {}),
        ...(parsed.licenseClasses !== undefined ? { licenseClasses: parsed.licenseClasses } : {}),
        ...(parsed.availableFromDate !== undefined ? { availableFromDate: parsed.availableFromDate } : {}),
        ...(parsed.availableUntilDate !== undefined ? { availableUntilDate: parsed.availableUntilDate } : {}),
        ...(parsed.yearsExperience !== undefined ? { yearsExperience: parsed.yearsExperience } : {}),
        ...(parsed.visibility !== undefined ? { visibility: parsed.visibility } : {}),
      },
    });
    return mapProfile(updated);
  }

  /**
   * Preserves consent withdrawal rights REGARDLESS of pilot eligibility changes.
   * Acquires advisory lock per profile to prevent race with concurrent job application submission.
   */
  async revokeConsent(organizationId: string, userId: string, role: Role, profileId: string) {
    this.assertCanManage(role);
    return this.db.$transaction(async tx => {
      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`drv:profile:${profileId}`}))`;
      }
      const row = await tx.driverMarketplaceProfileRecord.findFirst({
        where: { id: profileId, organizationId },
      });
      if (!row) throw new NotFoundException();
      if (row.consentOwnerUserId !== userId && role !== 'OWNER' && role !== 'ADMIN') {
        throw new ForbiddenException();
      }
      const updated = await tx.driverMarketplaceProfileRecord.update({
        where: { id: row.id },
        data: { consentGranted: false, consentRevokedAt: new Date(), visibility: 'TENANT_ONLY' },
      });
      return { id: updated.id, consentRevokedAt: updated.consentRevokedAt?.toISOString() ?? null };
    });
  }

  async listVisibleProfiles(viewerOrgId: string) {
    await this.assertPilotEligible(viewerOrgId);
    const partnerOrgIds = await this.listVerifiedPartnerIds(viewerOrgId);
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

  async listVisibleJobs(viewerOrgId: string, nowDate = new Date().toISOString().slice(0, 10)) {
    await this.assertPilotEligible(viewerOrgId);
    const partnerOrgIds = await this.listVerifiedPartnerIds(viewerOrgId);
    const rows = await this.db.driverJobPostingRecord.findMany({
      where: {
        status: 'OPEN',
        expiresAtDate: { gte: nowDate },
        OR: [
          { organizationId: viewerOrgId },
          ...(partnerOrgIds.length > 0
            ? [{ organizationId: { in: partnerOrgIds }, visibility: 'VERIFIED_PARTNERS' }]
            : []),
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(row => ({
      ...mapJob(row),
      isOwnOrg: row.organizationId === viewerOrgId,
      organizationId: row.organizationId === viewerOrgId ? row.organizationId : 'REDACTED_TENANT',
    }));
  }

  async closeJobPosting(organizationId: string, role: Role, jobId: string): Promise<DriverJobPosting> {
    this.assertCanManage(role);
    await this.assertPilotEligible(organizationId);
    const existing = await this.db.driverJobPostingRecord.findFirst({
      where: { id: jobId, organizationId },
    });
    if (!existing) throw new NotFoundException();
    if (existing.status === 'CLOSED') return mapJob(existing);
    const updated = await this.db.driverJobPostingRecord.update({
      where: { id: existing.id },
      data: { status: 'CLOSED' },
    });
    return mapJob(updated);
  }

  /**
   * Race-safe application submission verifying:
   * - Pilot eligibility for BOTH applicant AND posting organizations
   * - Active, non-expired job posting
   * - Verified partner relationship (locked with advisory lock against concurrent revocation)
   * - Active, non-revoked driver consent (locked with advisory lock against concurrent revocation)
   */
  async submitApplication(
    applicantOrgId: string,
    role: Role,
    input: DriverJobApplicationInput,
    nowDate = new Date().toISOString().slice(0, 10),
  ): Promise<DriverJobApplication> {
    this.assertCanManage(role);
    const parsed = driverJobApplicationInputSchema.parse(input);
    return this.db.$transaction(async tx => {
      await this.assertPilotEligible(applicantOrgId, tx);

      if (typeof tx.$executeRaw === 'function') {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`drv:profile:${parsed.driverProfileId}`}))`;
      }

      const job = await tx.driverJobPostingRecord.findUnique({ where: { id: parsed.jobPostingId } });
      if (!job || job.status !== 'OPEN' || job.expiresAtDate < nowDate) {
        throw new NotFoundException();
      }
      // Verify BOTH participating organizations are pilot-eligible!
      await this.assertPilotEligible(job.organizationId, tx);

      if (job.organizationId !== applicantOrgId) {
        if (typeof tx.$executeRaw === 'function') {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${partnerPairKey(applicantOrgId, job.organizationId)}))`;
        }
        if (job.visibility !== 'VERIFIED_PARTNERS' || !(await this.isVerifiedPartner(applicantOrgId, job.organizationId, tx))) {
          throw new NotFoundException();
        }
      }

      const profile = await tx.driverMarketplaceProfileRecord.findFirst({
        where: {
          id: parsed.driverProfileId,
          organizationId: applicantOrgId,
          consentGranted: true,
          consentRevokedAt: null,
        },
      });
      if (!profile) throw new ForbiddenException('CONSENT_REQUIRED_OR_REVOKED');
      if (profile.availableUntilDate && profile.availableUntilDate < nowDate) throw new ConflictException('AVAILABILITY_EXPIRED');
      if (job.organizationId !== applicantOrgId && profile.visibility !== 'VERIFIED_PARTNERS') {
        throw new ForbiddenException('PROFILE_NOT_SHARED');
      }
      if (!job.requiredLicenses.every(code => profile.licenseClasses.includes(code))) {
        throw new ConflictException('REQUIRED_LICENSE_MISSING');
      }

      try {
        const row = await tx.driverJobApplicationRecord.create({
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
        return mapApplication(row, applicantOrgId);
      } catch (err) {
        if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === 'P2002') {
          throw new ConflictException('DUPLICATE_APPLICATION');
        }
        throw err;
      }
    });
  }

  async listApplications(viewerOrgId: string) {
    await this.assertPilotEligible(viewerOrgId);
    const rows = await this.db.driverJobApplicationRecord.findMany({
      where: {
        OR: [
          { applicantOrganizationId: viewerOrgId },
          { postingOrganizationId: viewerOrgId },
        ],
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(row => ({
      ...mapApplication(row, viewerOrgId),
      isApplicant: row.applicantOrganizationId === viewerOrgId,
      isPoster: row.postingOrganizationId === viewerOrgId,
    }));
  }

  async updateApplicationStatus(
    actorOrgId: string,
    role: Role,
    applicationId: string,
    nextStatus: ApplicationStatus,
  ): Promise<DriverJobApplication> {
    this.assertCanManage(role);
    const parsedStatus = applicationStatusSchema.parse(nextStatus);
    return this.db.$transaction(async tx => {
      const app = await tx.driverJobApplicationRecord.findUnique({ where: { id: applicationId } });
      if (!app) throw new NotFoundException();
      if (parsedStatus === 'WITHDRAWN') {
        // Applicant can withdraw even if pilot eligibility changed later.
        if (app.applicantOrganizationId !== actorOrgId) throw new ForbiddenException();
      } else {
        if (app.postingOrganizationId !== actorOrgId) throw new ForbiddenException();
        if (parsedStatus === 'OFFERED') {
          await tx.$executeRaw`SELECT id FROM "Organization"
            WHERE id IN (${app.postingOrganizationId}::uuid, ${app.applicantOrganizationId}::uuid)
            ORDER BY id FOR SHARE`;
        }
        await this.assertPilotEligible(app.postingOrganizationId, tx);
        await this.assertPilotEligible(app.applicantOrganizationId, tx);
      }
      const current = app.status as ApplicationStatus;
      if (!ALLOWED_TRANSITIONS[current].has(parsedStatus)) {
        throw new ConflictException(`INVALID_TRANSITION:${current}->${parsedStatus}`);
      }
      const offer = parsedStatus === 'OFFERED';
      const today = new Date().toISOString().slice(0, 10);
      const external = app.applicantOrganizationId !== actorOrgId;
      if (offer) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`drv:profile:${app.driverProfileId}`}))`;
        if (external) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${partnerPairKey(actorOrgId, app.applicantOrganizationId)}))`;
      }
      if (offer && external && !await this.isVerifiedPartner(actorOrgId, app.applicantOrganizationId, tx)) {
        throw new ForbiddenException();
      }
      const job = offer ? await tx.driverJobPostingRecord.findUnique({ where: { id: app.jobPostingId } }) : null;
      if (offer && (!job || job.status !== 'OPEN' || job.expiresAtDate < today)) throw new ConflictException('JOB_CLOSED');
      const claim = await tx.driverJobApplicationRecord.updateMany({
        where: { id: app.id, status: current, ...(offer && job && {
          jobPosting: { organizationId: actorOrgId, status: 'OPEN', expiresAtDate: { gte: today },
            ...(external && { visibility: 'VERIFIED_PARTNERS' }) },
          driverProfile: { organizationId: app.applicantOrganizationId, consentGranted: true, consentRevokedAt: null,
            licenseClasses: { hasEvery: job.requiredLicenses },
            OR: [{ availableUntilDate: null }, { availableUntilDate: { gte: today } }],
            ...(external && { visibility: 'VERIFIED_PARTNERS' }) },
        }) },
        data: { status: parsedStatus },
      });
      if (claim.count === 0) {
        throw new ConflictException('CONCURRENT_STATUS_CHANGE_RETRY');
      }
      const updated = await tx.driverJobApplicationRecord.findUniqueOrThrow({ where: { id: app.id } });
      return mapApplication(updated, actorOrgId);
    });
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
        shareCapacity: parsed.shareCapacity ?? false,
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

  async updateRentalInquiryStatus(
    organizationId: string,
    role: Role,
    inquiryId: string,
    nextStatus: RentalInquiryStatus,
  ): Promise<VehicleRentalInquiry> {
    this.assertCanManage(role);
    await this.assertPilotEligible(organizationId);
    const existing = await this.db.vehicleRentalInquiryRecord.findFirst({
      where: { id: inquiryId, organizationId },
    });
    if (!existing) throw new NotFoundException();
    const current = existing.status as RentalInquiryStatus;
    if (!ALLOWED_RENTAL_TRANSITIONS[current].has(nextStatus)) {
      throw new ConflictException(`INVALID_TRANSITION:${current}->${nextStatus}`);
    }
    const claim = await this.db.vehicleRentalInquiryRecord.updateMany({
      where: { id: existing.id, organizationId, status: current },
      data: { status: nextStatus },
    });
    if (claim.count === 0) throw new ConflictException('CONCURRENT_STATUS_CHANGE_RETRY');
    const updated = await this.db.vehicleRentalInquiryRecord.findUniqueOrThrow({ where: { id: existing.id } });
    return mapRental(updated);
  }

  async listRentalInquiries(organizationId: string, role?: Role): Promise<VehicleRentalInquiry[]> {
    await this.assertPilotEligible(organizationId);
    const rows = await this.db.vehicleRentalInquiryRecord.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    const own = rows.map(mapRental);
    if (!role || !CAN_MANAGE_MARKETPLACE.has(role)) return own;
    const partners = await this.listVerifiedPartnerIds(organizationId);
    if (!partners.length) return own;
    const offers = await this.db.vehicleRentalInquiryRecord.findMany({
      where: {
        organizationId: { in: partners, not: organizationId }, shareCapacity: true,
        status: 'INQUIRY_OPEN', endDate: { gte: new Date().toISOString().slice(0, 10) },
      },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    return [...own, ...offers.map(row => ({
      ...mapRental(row), organizationId: '', notes: undefined, partnerListing: true,
    }))];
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

  @Patch('profiles/:id')
  @OrganizationAccess('write')
  async updateProfile(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body(new SchemaPipe(driverMarketplaceProfilePatchSchema)) body: DriverMarketplaceProfilePatch,
  ) {
    const profile = await this.service.updateProfile(req.scope!.organizationId, req.scope!.role, id, body);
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

  @Get('jobs')
  @OrganizationAccess('read')
  listJobs(@Req() req: ApiRequest) {
    return this.service.listVisibleJobs(req.scope!.organizationId);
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

  @Post('jobs/:id/close')
  @OrganizationAccess('write')
  async closeJob(@Req() req: ApiRequest, @Param('id') id: string) {
    const job = await this.service.closeJobPosting(req.scope!.organizationId, req.scope!.role, id);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: job.id });
    return job;
  }

  @Get('applications')
  @OrganizationAccess('read')
  listApplications(@Req() req: ApiRequest) {
    return this.service.listApplications(req.scope!.organizationId);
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

  @Patch('applications/:id/status')
  @OrganizationAccess('write')
  async updateApplicationStatus(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body(new SchemaPipe(applicationStatusUpdateInputSchema)) body: ApplicationStatusUpdateInput,
  ) {
    const updated = await this.service.updateApplicationStatus(req.scope!.organizationId, req.scope!.role, id, body.status);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: updated.id });
    return updated;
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
    return this.service.listRentalInquiries(req.scope!.organizationId, req.scope!.role);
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

  @Patch('rentals/:id/status')
  @OrganizationAccess('write')
  async updateRentalStatus(
    @Req() req: ApiRequest,
    @Param('id') id: string,
    @Body(new SchemaPipe(rentalInquiryStatusUpdateInputSchema)) body: RentalInquiryStatusUpdateInput,
  ) {
    const updated = await this.service.updateRentalInquiryStatus(req.scope!.organizationId, req.scope!.role, id, body.status);
    await this.audit.record(req, 'MARKETPLACE_CHANGED', { resourceId: updated.id });
    return updated;
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, AuditLogsModule],
  controllers: [DriverMarketplaceController],
  providers: [DriverMarketplaceService],
  exports: [DriverMarketplaceService],
})
export class DriverMarketplaceModule {}

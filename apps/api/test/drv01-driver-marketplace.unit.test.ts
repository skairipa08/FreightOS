import assert from 'node:assert/strict';
import test from 'node:test';
import { coversDriverWindow } from '@freightos/contracts';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Database } from '../src/database.js';
import { DriverMarketplaceService } from '../src/driver-marketplace.js';

test('temporary assignments need confirmed coverage through the last day', () => {
  const window = { availableFromDate: '2027-01-10', availableUntilDate: '2027-01-14' };
  assert.ok(coversDriverWindow(window, '2027-01-10', '2027-01-14'));
  assert.ok(coversDriverWindow(window, '2027-01-14', '2027-01-14'));
  assert.ok(!coversDriverWindow(window, '2027-01-09', '2027-01-11'));
  assert.ok(!coversDriverWindow(window, '2027-01-10', '2027-01-15'));
  assert.ok(!coversDriverWindow(window, '2027-01-14', '2027-01-13'));
  assert.ok(!coversDriverWindow({ ...window, availableUntilDate: null }, '2027-01-10', '2027-01-11'));
});

function createFakeDrvDb() {
  const profiles = new Map<string, Record<string, unknown>>();
  const jobs = new Map<string, Record<string, unknown>>();
  const applications = new Map<string, Record<string, unknown>>();
  const rentals = new Map<string, Record<string, unknown>>();
  const partners: Array<{ organizationAId: string; organizationBId: string; status: string }> = [];

  const pilotOrgs = new Set(['org-1', 'org-2']);
  const db = {
    organization: {
      findUnique: async ({ where }: { where: { id: string } }) => ({ marketplacePilot: pilotOrgs.has(where.id) }),
    },
    verifiedPartnerRelationRecord: {
      findFirst: async ({ where }: { where: { status: string; OR: Array<{ organizationAId: string; organizationBId: string }> } }) =>
        partners.find(p => p.status === where.status && where.OR.some(o => o.organizationAId === p.organizationAId && o.organizationBId === p.organizationBId)) ?? null,
      findMany: async ({ where }: { where: { status: string; OR: Array<{ organizationAId?: string; organizationBId?: string }> } }) =>
        partners.filter(p => p.status === where.status && where.OR.some(o => (o.organizationAId && p.organizationAId === o.organizationAId) || (o.organizationBId && p.organizationBId === o.organizationBId))),
    },
    driverMarketplaceProfileRecord: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, consentRevokedAt: null, createdAt: new Date(), updatedAt: new Date() };
        profiles.set(String(row.id), row);
        return row;
      },
      findFirst: async ({ where }: { where: { id: string; organizationId: string; consentGranted?: boolean; consentRevokedAt?: null } }) => {
        const p = profiles.get(where.id);
        if (!p || p.organizationId !== where.organizationId) return null;
        if (where.consentGranted === true && p.consentGranted !== true) return null;
        if (where.consentRevokedAt === null && p.consentRevokedAt !== null) return null;
        return p;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...profiles.get(where.id)!, ...data, updatedAt: new Date() };
        profiles.set(where.id, row);
        return row;
      },
      findMany: async ({ where }: { where: { OR: Array<{ organizationId?: string | { in: string[] }; visibility?: string }> } }) =>
        Array.from(profiles.values()).filter(p =>
          p.consentGranted === true && p.consentRevokedAt === null
          && where.OR.some(cond => {
            if (typeof cond.organizationId === 'string') return p.organizationId === cond.organizationId;
            if (cond.organizationId && 'in' in cond.organizationId) {
              return cond.organizationId.in.includes(String(p.organizationId)) && p.visibility === cond.visibility;
            }
            return false;
          }),
        ),
    },
    driverJobPostingRecord: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, createdAt: new Date(), updatedAt: new Date() };
        jobs.set(String(row.id), row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => jobs.get(where.id) ?? null,
    },
    driverJobApplicationRecord: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const dup = Array.from(applications.values()).find(a => a.jobPostingId === data.jobPostingId && a.driverProfileId === data.driverProfileId);
        if (dup) throw Object.assign(new Error('Unique violation'), { code: 'P2002' });
        const row: Record<string, unknown> = { ...data, createdAt: new Date(), updatedAt: new Date() };
        applications.set(String(row.id), row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => applications.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = { ...applications.get(where.id)!, ...data, updatedAt: new Date() };
        applications.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }: { where: { id: string; status: string }; data: Record<string, unknown> }) => {
        const row = applications.get(where.id);
        if (!row || row.status !== where.status) return { count: 0 };
        applications.set(where.id, { ...row, ...data, updatedAt: new Date() });
        return { count: 1 };
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => applications.get(where.id)!,
    },
    vehicleRentalInquiryRecord: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { ...data, createdAt: new Date(), updatedAt: new Date() };
        rentals.set(String(row.id), row);
        return row;
      },
      findMany: async ({ where }: { where: { organizationId: string | { in: string[] }; shareCapacity?: boolean; status?: string; endDate?: { gte: string } } }) =>
        Array.from(rentals.values()).filter(r => typeof where.organizationId === 'string'
          ? r.organizationId === where.organizationId
          : where.organizationId.in.includes(String(r.organizationId)) && r.shareCapacity === where.shareCapacity &&
            r.status === where.status && String(r.endDate) >= String(where.endDate?.gte)),
    },
    $executeRaw: async () => 1,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };

  return { db: db as unknown as Database, partners };
}

test('DRV-01: only opt-in open capacity is visible to verified partners without private notes', async () => {
  const { db, partners } = createFakeDrvDb();
  const svc = new DriverMarketplaceService(db);
  const input = { vehicleCategory: 'SEMI_TRAILER' as const, regionCity: 'Bursa', countryCode: 'TR',
    startDate: '2099-02-01', endDate: '2099-03-01', notes: 'internal' };
  await svc.createRentalInquiry('org-1', 'OWNER', input);
  const listing = await svc.createRentalInquiry('org-1', 'OWNER', { ...input, shareCapacity: true });
  assert.deepEqual(await svc.listRentalInquiries('org-2', 'OWNER'), []);
  partners.push({ organizationAId: 'org-1', organizationBId: 'org-2', status: 'VERIFIED' });
  const rows = await svc.listRentalInquiries('org-2', 'OWNER');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, listing.id);
  assert.equal(rows[0].organizationId, '');
  assert.equal(rows[0].notes, undefined);
  assert.deepEqual(await svc.listRentalInquiries('org-2'), []);
});

test('DRV-01: enforces verified partner visibility, consent ownership and revocation', async () => {
  const { db, partners } = createFakeDrvDb();
  const svc = new DriverMarketplaceService(db);

  const p1 = await svc.createProfile('org-1', 'owner-1', 'DISPATCHER', {
    displayAlias: 'Ali R.',
    regionCity: 'Istanbul',
    countryCode: 'TR',
    licenseClasses: ['CE'],
    availableFromDate: '2026-12-23',
    yearsExperience: 9,
    consentGranted: true,
    visibility: 'VERIFIED_PARTNERS',
  });

  // Unverified org-2 must NOT see org-1 profile
  assert.equal((await svc.listVisibleProfiles('org-2')).length, 0);

  // Once verified partner relation exists, org-2 sees redacted alias
  partners.push({ organizationAId: 'org-1', organizationBId: 'org-2', status: 'VERIFIED' });
  const partnerView = await svc.listVisibleProfiles('org-2');
  assert.equal(partnerView.length, 1);
  assert.equal(partnerView[0]?.redactedCrossTenant, true);
  assert.match(partnerView[0]?.displayAlias ?? '', /^Aday-/);

  // Non-owner dispatcher cannot revoke consent
  await assert.rejects(() => svc.revokeConsent('org-1', 'other-disp', 'DISPATCHER', p1.id), ForbiddenException);
  // Owner user can revoke consent; profile immediately hidden from partners
  await svc.revokeConsent('org-1', 'owner-1', 'DISPATCHER', p1.id);
  assert.equal((await svc.listVisibleProfiles('org-2')).length, 0);
});

test('DRV-01: duplicate application protection, partner gate and terminal transitions', async () => {
  const { db, partners } = createFakeDrvDb();
  const svc = new DriverMarketplaceService(db);
  partners.push({ organizationAId: 'org-1', organizationBId: 'org-2', status: 'VERIFIED' });

  const job = await svc.createJobPosting('org-1', 'ADMIN', {
    title: 'Partner CE Driver',
    corridorLabel: 'TR-BG',
    requiredLicenses: ['CE'],
    visibility: 'VERIFIED_PARTNERS',
    expiresAtDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
  });
  const profile = await svc.createProfile('org-2', 'u-2', 'DISPATCHER', {
    displayAlias: 'Driver Two',
    regionCity: 'Edirne',
    countryCode: 'TR',
    licenseClasses: ['CE'],
    availableFromDate: '2026-12-24',
    yearsExperience: 6,
    consentGranted: true,
    visibility: 'VERIFIED_PARTNERS',
  });

  const internal = await svc.createProfile('org-2', 'u-2', 'DISPATCHER', {
    displayAlias: 'Private', regionCity: 'Edirne', countryCode: 'TR', licenseClasses: ['CE'],
    availableFromDate: '2026-12-24', yearsExperience: 6, consentGranted: true, visibility: 'TENANT_ONLY',
  });
  await assert.rejects(() => svc.submitApplication('org-2', 'DISPATCHER', {
    jobPostingId: job.id, driverProfileId: internal.id,
  }), /PROFILE_NOT_SHARED/);

  const tanker = await svc.createJobPosting('org-1', 'ADMIN', {
    title: 'Tanker', corridorLabel: 'TR-BG', requiredLicenses: ['CE', 'ADR_TANK'],
    visibility: 'VERIFIED_PARTNERS', expiresAtDate: job.expiresAtDate,
  });
  await assert.rejects(() => svc.submitApplication('org-2', 'DISPATCHER', {
    jobPostingId: tanker.id, driverProfileId: profile.id,
  }), /REQUIRED_LICENSE_MISSING/);

  await assert.rejects(() => svc.submitApplication('org-3', 'DISPATCHER', {
    jobPostingId: job.id,
    driverProfileId: profile.id,
  }), ForbiddenException);

  const app = await svc.submitApplication('org-2', 'DISPATCHER', {
    jobPostingId: job.id,
    driverProfileId: profile.id,
  });
  // Duplicate application rejected with ConflictException
  await assert.rejects(() => svc.submitApplication('org-2', 'DISPATCHER', {
    jobPostingId: job.id,
    driverProfileId: profile.id,
  }), ConflictException);

  await assert.rejects(() => svc.updateApplicationStatus('org-1', 'ADMIN', app.id, 'OFFERED'), ConflictException);
  await svc.updateApplicationStatus('org-1', 'ADMIN', app.id, 'SHORTLISTED');
  await assert.rejects(() => svc.updateApplicationStatus('org-2', 'ADMIN', app.id, 'OFFERED'), ForbiddenException);
  const offered = await svc.updateApplicationStatus('org-1', 'ADMIN', app.id, 'OFFERED');
  assert.equal(offered.status, 'OFFERED');
  assert.equal(offered.applicantOrganizationId, 'REDACTED_TENANT');
  assert.equal(app.postingOrganizationId, 'REDACTED_TENANT');
  // Valid transition -> WITHDRAWN (terminal)
  await svc.updateApplicationStatus('org-2', 'DISPATCHER', app.id, 'WITHDRAWN');
  await assert.rejects(() => svc.updateApplicationStatus('org-1', 'ADMIN', app.id, 'SHORTLISTED'), ConflictException);
});

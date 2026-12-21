import assert from 'node:assert/strict';
import test from 'node:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { ZodError } from 'zod';
import { DriverMarketplaceService } from '../src/driver-marketplace.js';

test('DRV-01: enforces explicit consent, PII minimization and cross-tenant isolation', () => {
  const svc = new DriverMarketplaceService();
  assert.equal(svc.getGateStatus().publicReleaseGated, true);
  assert.equal(svc.getGateStatus().marketplaceScope, 'PILOT_GATED_PRIVATE_ONLY');
  assert.equal(svc.getGateStatus().automaticHiring, false);
  assert.equal(svc.getGateStatus().paymentEnabled, false);

  assert.throws(() => svc.createProfile('org-1', 'OWNER', {
    displayAlias: 'Ahmet K.',
    regionCity: 'Istanbul',
    countryCode: 'TR',
    licenseClasses: ['CE'],
    availableFromDate: '2026-12-22',
    yearsExperience: 8,
    consentGranted: false as unknown as true,
    visibility: 'VERIFIED_PARTNERS',
  }), ZodError);

  svc.createProfile('org-1', 'OWNER', {
    displayAlias: 'Mehmet S. Private',
    regionCity: 'Bursa',
    countryCode: 'TR',
    licenseClasses: ['CE'],
    availableFromDate: '2026-12-22',
    yearsExperience: 5,
    consentGranted: true,
    visibility: 'TENANT_ONLY',
  });

  svc.createProfile('org-1', 'OWNER', {
    displayAlias: 'Ali R. Partner',
    regionCity: 'Istanbul',
    countryCode: 'TR',
    licenseClasses: ['CE', 'ADR_DRY'],
    availableFromDate: '2026-12-23',
    yearsExperience: 10,
    consentGranted: true,
    visibility: 'VERIFIED_PARTNERS',
  });

  const ownView = svc.listVisibleProfiles('org-1');
  assert.equal(ownView.length, 2);
  assert.ok(ownView.every(p => !p.redactedCrossTenant));

  const otherView = svc.listVisibleProfiles('org-2');
  assert.equal(otherView.length, 1);
  assert.equal(otherView[0]?.redactedCrossTenant, true);
  assert.equal(otherView[0]?.organizationId, 'REDACTED_TENANT');
  assert.match(otherView[0]?.displayAlias ?? '', /^Aday-/);
});

test('DRV-01: job posting, application lifecycle, RBAC and rental inquiries stay gated', () => {
  const svc = new DriverMarketplaceService();
  assert.throws(() => svc.createJobPosting('org-1', 'VIEWER', {
    title: 'Driver Needed',
    corridorLabel: 'TR-DE',
    requiredLicenses: ['CE'],
    visibility: 'TENANT_ONLY',
    expiresAtDate: '2027-01-31',
  }), ForbiddenException);

  const privateJob = svc.createJobPosting('org-1', 'ADMIN', {
    title: 'Internal CE Driver',
    corridorLabel: 'IST-ANK',
    requiredLicenses: ['CE'],
    visibility: 'TENANT_ONLY',
    expiresAtDate: '2027-01-31',
  });
  const partnerJob = svc.createJobPosting('org-1', 'ADMIN', {
    title: 'Partner CE Driver',
    corridorLabel: 'TR-BG',
    requiredLicenses: ['CE'],
    visibility: 'VERIFIED_PARTNERS',
    expiresAtDate: '2027-01-31',
  });
  const org2Profile = svc.createProfile('org-2', 'DISPATCHER', {
    displayAlias: 'Driver Two',
    regionCity: 'Edirne',
    countryCode: 'TR',
    licenseClasses: ['CE'],
    availableFromDate: '2026-12-24',
    yearsExperience: 6,
    consentGranted: true,
    visibility: 'VERIFIED_PARTNERS',
  });

  // Cannot apply to another tenant's TENANT_ONLY job
  assert.throws(() => svc.submitApplication('org-2', 'DISPATCHER', {
    jobPostingId: privateJob.id,
    driverProfileId: org2Profile.id,
  }), NotFoundException);

  const app = svc.submitApplication('org-2', 'DISPATCHER', {
    jobPostingId: partnerJob.id,
    driverProfileId: org2Profile.id,
    note: 'Available for Kapikule corridor',
  });
  assert.equal(app.status, 'SUBMITTED');

  // Applicant cannot shortlist themselves
  assert.throws(() => svc.updateApplicationStatus('org-2', 'DISPATCHER', app.id, 'SHORTLISTED'), ForbiddenException);
  // Posting org can shortlist
  const shortlisted = svc.updateApplicationStatus('org-1', 'ADMIN', app.id, 'SHORTLISTED');
  assert.equal(shortlisted.status, 'SHORTLISTED');
  // Applicant can withdraw
  const withdrawn = svc.updateApplicationStatus('org-2', 'DISPATCHER', app.id, 'WITHDRAWN');
  assert.equal(withdrawn.status, 'WITHDRAWN');

  const rental = svc.createRentalInquiry('org-1', 'DISPATCHER', {
    vehicleCategory: 'SEMI_TRAILER',
    regionCity: 'Kocaeli',
    countryCode: 'TR',
    startDate: '2027-01-01',
    endDate: '2027-01-15',
  });
  assert.equal(rental.paymentEnabled, false);
  assert.equal(rental.publicReleaseGated, true);
  assert.equal(svc.listRentalInquiries('org-2').length, 0);
});

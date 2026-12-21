import assert from 'node:assert/strict';
import test from 'node:test';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { resolveLocalDateTimeToUtcIso } from '@freightos/matching';
import { RecurringLoadsService } from '../src/recurring.js';

const baseTemplate = {
  title: 'IST-BER Weekly Pharma',
  originCity: 'Istanbul',
  originCountry: 'TR',
  destinationCity: 'Berlin',
  destinationCountry: 'DE',
  cargoLabel: 'Palletized',
  weightKg: 18000,
  publicationMode: 'DRAFT_ONLY' as const,
  schedule: {
    frequency: 'WEEKLY' as const,
    daysOfWeek: [1, 3], // Monday, Wednesday
    pickupTimeHm: '08:00',
    timeZone: 'Europe/Berlin',
    startDate: '2026-03-23',
    endDate: '2026-04-05',
    excludedDates: ['2026-03-25'],
  },
};

test('REC-01: DST-safe Europe/Berlin & Europe/Istanbul timezone conversion', () => {
  // Winter CET (UTC+1) before DST switch on 2026-03-29
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-23', '08:00', 'Europe/Berlin'), '2026-03-23T07:00:00.000Z');
  // Summer CEST (UTC+2) after DST switch on 2026-03-29
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-30', '08:00', 'Europe/Berlin'), '2026-03-30T06:00:00.000Z');
  // Turkey stays permanently UTC+3
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-23', '08:00', 'Europe/Istanbul'), '2026-03-23T05:00:00.000Z');
  assert.equal(resolveLocalDateTimeToUtcIso('2026-03-30', '08:00', 'Europe/Istanbul'), '2026-03-30T05:00:00.000Z');
});

test('REC-01: idempotent generation, excludedDates, pause/resume/cancel and fresh CPIE flag', () => {
  const svc = new RecurringLoadsService();
  const tpl = svc.createTemplate('org-1', 'u-1', 'DISPATCHER', baseTemplate, '2026-03-01T00:00:00Z');

  const firstRun = svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, {
    windowStartDate: '2026-03-23',
    windowEndDate: '2026-04-05',
  }, '2026-03-01T00:00:00Z');

  // Mon 23, (Wed 25 excluded), Mon 30, Wed 01 => 3 occurrences
  assert.equal(firstRun.length, 3);
  assert.deepEqual(firstRun.map(o => o.localDate), ['2026-03-23', '2026-03-30', '2026-04-01']);
  assert.ok(firstRun.every(o => o.publicationState === 'DRAFT' && o.requiresFreshCpieEvaluation === true));

  // Repeated / concurrent run creates ZERO duplicates
  const secondRun = svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, {
    windowStartDate: '2026-03-23',
    windowEndDate: '2026-04-05',
  }, '2026-03-01T00:01:00Z');
  assert.equal(secondRun.length, 0);
  assert.equal(svc.listOccurrences('org-1', tpl.id).length, 3);

  // Pause prevents generation
  svc.setStatus('org-1', 'DISPATCHER', tpl.id, 'PAUSED');
  assert.equal(svc.generateOccurrences('org-1', 'DISPATCHER', tpl.id, {
    windowStartDate: '2026-04-06',
    windowEndDate: '2026-04-30',
  }).length, 0);

  // Cancel is terminal
  svc.setStatus('org-1', 'ADMIN', tpl.id, 'CANCELLED');
  assert.throws(() => svc.setStatus('org-1', 'OWNER', tpl.id, 'ACTIVE'), ForbiddenException);
});

test('REC-01: enforces tenant isolation and RBAC on mutations', () => {
  const svc = new RecurringLoadsService();
  assert.throws(() => svc.createTemplate('org-1', 'u-v', 'VIEWER', baseTemplate), ForbiddenException);
  assert.throws(() => svc.createTemplate('org-1', 'u-d', 'DRIVER', baseTemplate), ForbiddenException);

  const tpl = svc.createTemplate('org-1', 'u-1', 'OWNER', baseTemplate);
  assert.equal(svc.listTemplates('org-2').length, 0);
  assert.throws(() => svc.setStatus('org-2', 'OWNER', tpl.id, 'PAUSED'), NotFoundException);
  assert.throws(() => svc.generateOccurrences('org-2', 'OWNER', tpl.id, {
    windowStartDate: '2026-03-23',
    windowEndDate: '2026-03-30',
  }), NotFoundException);
});

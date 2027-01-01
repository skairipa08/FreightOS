import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { evaluateRequirementRules } from '@freightos/documents';
import {
  evaluateTurkishTariffValidity,
  evaluateTurkishTariffValidityForEvents,
  formatLocalIsoInTimeZone,
  simulateDriverHours,
} from '@freightos/routing';
import { generateRecurringOccurrences } from '@freightos/matching';
import { computeInvoicePaymentStatus } from '@freightos/documents';
import {
  istanbulDate,
  istanbulMonthStartUtc,
  istanbulNextMonthStartUtc,
  istanbulParts,
  istanbulPeriod,
} from '../src/istanbul-time';
import { defaultDateRange } from '../src/finance-intelligence-rules';
import { contractEnd, inLaunchYear } from '../src/billing-policy';

describe('WP3 · 2026-12-31 -> 2027-01-01 Calendar Rollover (Europe/Istanbul)', () => {
  const preMidnightTrt = new Date('2026-12-31T20:59:59.000Z'); // 2026-12-31T23:59:59+03:00
  const postMidnightTrt = new Date('2026-12-31T21:00:01.000Z'); // 2027-01-01T00:00:01+03:00
  const earlyJanUtc = new Date('2027-01-01T00:00:01.000Z'); // 2027-01-01T03:00:01+03:00

  it('istanbulDate / istanbulPeriod roll over at 21:00:00Z (midnight TRT), not 00:00:00Z', () => {
    assert.equal(istanbulDate(preMidnightTrt), '2026-12-31');
    assert.equal(istanbulPeriod(preMidnightTrt), '2026-12');
    assert.equal(istanbulDate(postMidnightTrt), '2027-01-01');
    assert.equal(istanbulPeriod(postMidnightTrt), '2027-01');
    assert.equal(istanbulDate(earlyJanUtc), '2027-01-01');
    assert.equal(istanbulPeriod(earlyJanUtc), '2027-01');

    const parts = istanbulParts(postMidnightTrt);
    assert.deepEqual(parts, { year: 2027, month: 1, day: 1, hour: 0, minute: 0, second: 1 });

    // Month UTC boundaries for 2026-12 and 2027-01 in Europe/Istanbul
    assert.equal(istanbulMonthStartUtc('2026-12').toISOString(), '2026-11-30T21:00:00.000Z');
    assert.equal(istanbulNextMonthStartUtc('2026-12').toISOString(), '2026-12-31T21:00:00.000Z');
    assert.equal(istanbulMonthStartUtc('2027-01').toISOString(), '2026-12-31T21:00:00.000Z');
    assert.equal(istanbulNextMonthStartUtc('2027-01').toISOString(), '2027-01-31T21:00:00.000Z');
  });

  it('defaultDateRange rolls cleanly to 2027-01-01 across midnight TRT', () => {
    assert.deepEqual(defaultDateRange(preMidnightTrt), { from: '2026-07-01', to: '2026-12-31' });
    assert.deepEqual(defaultDateRange(postMidnightTrt), { from: '2026-08-01', to: '2027-01-01' });
  });

  it('billing contractEnd & inLaunchYear handle year-end rollover cleanly', () => {
    assert.equal(contractEnd(new Date('2026-12-31T10:00:00Z'), false).toISOString(), '2027-01-31T10:00:00.000Z');
    assert.equal(contractEnd(new Date('2026-12-31T10:00:00Z'), true).toISOString(), '2027-12-31T10:00:00.000Z');
    assert.equal(inLaunchYear('2026-01-01T00:00:00Z', preMidnightTrt), true);
    assert.equal(inLaunchYear('2026-01-01T00:00:00Z', earlyJanUtc), false);
  });

  it('invoice overdue check rolls over at midnight TRT', () => {
    assert.equal(computeInvoicePaymentStatus({
      grossAmount: '1000.00',
      paidAmount: '0.00',
      dueDate: '2026-12-31',
      todayUtc: istanbulDate(preMidnightTrt),
    }), 'UNPAID');
    assert.equal(computeInvoicePaymentStatus({
      grossAmount: '1000.00',
      paidAmount: '0.00',
      dueDate: '2026-12-31',
      todayUtc: istanbulDate(postMidnightTrt),
    }), 'OVERDUE');
  });

  it('H-11: document requirements reject expired 2026 docs AND future validFrom 2027 docs', () => {
    const rule = {
      id: '10000000-0000-4000-8000-000000000001',
      organizationId: null,
      ruleKey: 'SRC_CERT',
      ruleVersion: 1,
      scopeKind: 'COMPANY' as const,
      countryCode: 'TR',
      requiredCategory: 'TRANSPORT_CONTRACT' as const,
      conditionExpr: {},
      expiringWarningDays: 15,
      legalSource: 'KTK',
      effectiveFrom: '2026-01-01',
      isActive: true,
    };
    const orgId = '20000000-0000-4000-8000-000000000001';

    // Document validUntil 2026-12-31 -> expired on 2027-01-01
    const expRes = evaluateRequirementRules({
      rules: [rule],
      documents: [{
        id: '30000000-0000-4000-8000-000000000001',
        category: 'TRANSPORT_CONTRACT',
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        validFrom: '2026-01-01',
        validUntil: '2026-12-31',
        currentVersionNumber: 1,
        latestScanStatus: 'CLEAN',
        links: [{ entityKind: 'ORGANIZATION', entityId: orgId }],
      }],
      context: {
        organizationId: orgId,
        todayUtc: '2027-01-01',
        plannedTransportDate: '2027-01-01',
        routeCountries: ['TR'],
        adrRequired: false,
        isInternational: false,
      },
      evaluatedAtUtc: earlyJanUtc.toISOString(),
    });
    assert.equal(expRes.items[0].complianceStatus, 'EXPIRED');

    // Document validFrom 2027-01-02 -> NOT yet effective on 2027-01-01 (must NOT be VERIFIED!)
    const futRes = evaluateRequirementRules({
      rules: [rule],
      documents: [{
        id: '30000000-0000-4000-8000-000000000002',
        category: 'TRANSPORT_CONTRACT',
        status: 'ACTIVE',
        verificationStatus: 'VERIFIED',
        verificationSourceLevel: 'MANUAL_INTERNAL_REVIEW',
        validFrom: '2027-01-02',
        validUntil: '2027-12-31',
        currentVersionNumber: 1,
        latestScanStatus: 'CLEAN',
        links: [{ entityKind: 'ORGANIZATION', entityId: orgId }],
      }],
      context: {
        organizationId: orgId,
        todayUtc: '2027-01-01',
        plannedTransportDate: '2027-01-01',
        routeCountries: ['TR'],
        adrRequired: false,
        isInternational: false,
      },
      evaluatedAtUtc: earlyJanUtc.toISOString(),
    });
    assert.equal(futRes.items[0].complianceStatus, 'PENDING_REVIEW');
    assert.equal(futRes.items[0].reasonCode, 'DOCUMENT_NOT_YET_EFFECTIVE_TRANSPORT_CONTRACT');
  });

  it('2026 KGM/BOT tariffs expire strictly after 2026-12-31 (never claimed verified for 2027)', () => {
    assert.equal(evaluateTurkishTariffValidity('2026-12-31', 'KGM_2026_01'), 'VALID');
    assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'KGM_2026_01'), 'EXPIRED_AFTER_CHECKED_UNTIL');
    assert.equal(evaluateTurkishTariffValidity('2026-12-31', 'BOT_2026_07'), 'VALID');
    assert.equal(evaluateTurkishTariffValidity('2027-01-01', 'BOT_2026_07'), 'EXPIRED_AFTER_CHECKED_UNTIL');
    assert.equal(evaluateTurkishTariffValidity('2027-01-01'), 'EXPIRED_AFTER_CHECKED_UNTIL');
  });

  it('Wave 1: 2027 KGM/BOT tariffs activate at midnight TRT (21:00Z), stay pinned to checkedUntil 2027-01-01, and validate mixed midnight events', () => {
    assert.equal(evaluateTurkishTariffValidity('2026-12-31T20:59:59Z', 'KGM_2027_01'), 'NOT_YET_EFFECTIVE');
    assert.equal(evaluateTurkishTariffValidity('2026-12-31T21:00:00Z', 'KGM_2027_01'), 'VALID');
    assert.equal(evaluateTurkishTariffValidity('2027-01-01T20:59:59Z', 'BOT_2027_01'), 'VALID');
    assert.equal(evaluateTurkishTariffValidity('2027-01-01T21:00:00Z', 'KGM_2027_01'), 'EXPIRED_AFTER_CHECKED_UNTIL');
    assert.equal(evaluateTurkishTariffValidity('2027-01-01T21:00:00Z', 'BOT_2027_01'), 'EXPIRED_AFTER_CHECKED_UNTIL');

    const rolloverEvents = evaluateTurkishTariffValidityForEvents([
      { crossingAtIso: '2026-12-31T20:30:00Z', tariffVersion: 'KGM_2026_01', sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf' },
      { crossingAtIso: '2026-12-31T21:30:00Z', tariffVersion: 'KGM_2027_01', sourceDocument: '5-AnadoluOtoyoluCamlica-Akinci.pdf' },
    ]);
    assert.equal(rolloverEvents.status, 'VALID');
    assert.equal(rolloverEvents.transitionDetected, true);
    assert.deepEqual(rolloverEvents.checkedDates, ['2026-12-31', '2027-01-01']);
    assert.equal(rolloverEvents.matrixIngested, true);
  });

  it('driver-hour window across Thu 2026-12-31 -> Fri 2027-01-01 enforces 54h weekly & 90h fortnightly limits without premature reset', () => {
    const depUtc = '2026-12-31T19:00:00.000Z'; // 2026-12-31T22:00+03:00
    assert.equal(formatLocalIsoInTimeZone(depUtc, 'Europe/Istanbul').slice(0, 10), '2026-12-31');
    const baseDriverState = {
      regime: 'TR_KTY_M98' as const,
      regimeSelected: true,
      historyKnown: true,
      multiManning: false,
      multiManningKnown: true,
      drivingSinceLastBreakMinutes: 0,
      dailyDrivingUsedMinutes: 0,
      weeklyDrivingUsedMinutes: 3060, // 51h used out of 54h KTY Md.98 cycle ceiling
      fortnightlyDrivingUsedMinutes: 5160, // 86h used out of 90h fortnightly ceiling
      fortnightlyDrivingKnown: true,
      extendedDailyDrivingUsedThisWeek: 0,
      reducedDailyRestsUsedSinceWeeklyRest: 0,
      hoursSinceLastWeeklyRest: 120,
      lastWeeklyRestWasReduced: false,
      weeklyRestCompensationKnown: true,
      weeklyRestCompensationOwedMinutes: 0,
      allowSplitBreak15Plus30: false,
    };

    // (a) 86h + 4h = 90h (240 min): weekly rest runs across New Year boundary and remaining 1h completes on 2027-01-02 (Europe/Istanbul)
    const res90h = simulateDriverHours({
      departureAtUtc: depUtc,
      driverState: baseDriverState,
      segments: [
        { segmentId: 's1', countryCode: 'TR', drivingMinutes: 240, trafficDelayMinutes: 0, waitMinutes: 0 },
      ],
    });
    assert.ok(res90h.summary.totalWeeklyRestMinutes >= 1440, 'weekly rest must trigger across New Year boundary');
    assert.ok(
      formatLocalIsoInTimeZone(res90h.estimatedArrivalUtc, 'Europe/Istanbul').startsWith('2027-01-02'),
      '86h + 4h = 90h arrival reflects mandatory 24h weekly rest in Europe/Istanbul',
    );
    assert.equal(res90h.summary.totalDrivingMinutes, 240);

    // (b) 86h + 5h = 91h (300 min): 5th hour exceeds 90h fortnightly cap -> weekly rest alone MUST NOT reset fortnightlyDrive;
    // simulation completes past Monday 2027-01-04 00:00 (Europe/Istanbul) rollover with FORTNIGHTLY_DRIVING_LIMIT_REQUIRES_MULTI_WEEK_REST.
    const res91h = simulateDriverHours({
      departureAtUtc: depUtc,
      driverState: baseDriverState,
      segments: [
        { segmentId: 's1', countryCode: 'TR', drivingMinutes: 300, trafficDelayMinutes: 0, waitMinutes: 0 },
      ],
    });
    assert.ok(res91h.summary.warnings.includes('FORTNIGHTLY_DRIVING_LIMIT_REQUIRES_MULTI_WEEK_REST'));
    assert.ok(
      formatLocalIsoInTimeZone(res91h.estimatedArrivalUtc, 'Europe/Istanbul').startsWith('2027-01-04'),
      '5th hour (91h) must roll past Monday 2027-01-04 00:00 Europe/Istanbul',
    );
    assert.equal(res91h.summary.totalDrivingMinutes, 300);
  });

  it('recurring load generator handles 2026-12-31 -> 2027-01-01 transition in Europe/Istanbul', () => {
    const occs = generateRecurringOccurrences({
      template: {
        id: '50000000-0000-4000-8000-000000000001',
        organizationId: '20000000-0000-4000-8000-000000000001',
        templateKind: 'LOAD',
        title: 'Istanbul-Bursa Daily',
        originCity: 'Istanbul',
        originCountry: 'TR',
        originLat: null,
        originLng: null,
        destinationCity: 'Bursa',
        destinationCountry: 'TR',
        destinationLat: null,
        destinationLng: null,
        vehicleType: 'TRACTOR',
        waypoints: [],
        cargoLabel: 'General',
        weightKg: 15000,
        defaultRateAmount: null,
        defaultCurrency: null,
        routeCorridorCode: null,
        publicationMode: 'DRAFT_ONLY',
        status: 'ACTIVE',
        version: 1,
        schedulerLastRunAtIso: null,
        schedulerLastWindowEnd: null,
        createdByUserId: '60000000-0000-4000-8000-000000000001',
        createdAtIso: '2026-12-01T00:00:00.000Z',
        updatedAtIso: '2026-12-01T00:00:00.000Z',
        schedule: {
          frequency: 'DAILY',
          daysOfWeek: [],
          pickupTimeHm: '00:30',
          timeZone: 'Europe/Istanbul',
          startDate: '2026-12-30',
          endDate: '2027-01-03',
          excludedDates: [],
        },
      },
      windowStartDate: '2026-12-31',
      windowEndDate: '2027-01-02',
      existingKeys: new Set<string>(),
      nowIso: '2026-12-30T10:00:00.000Z',
    });
    assert.equal(occs.length, 3);
    assert.equal(occs[0].localDate, '2026-12-31');
    assert.equal(occs[0].pickupAtUtcIso, '2026-12-30T21:30:00.000Z');
    assert.equal(occs[1].localDate, '2027-01-01');
    assert.equal(occs[1].pickupAtUtcIso, '2026-12-31T21:30:00.000Z');
    assert.equal(occs[2].localDate, '2027-01-02');
    assert.equal(occs[2].pickupAtUtcIso, '2027-01-01T21:30:00.000Z');
  });
});

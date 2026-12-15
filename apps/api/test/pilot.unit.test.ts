import assert from 'node:assert/strict';
import { TomtomEconomics } from '../src/tomtom-economics';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { pilotDecisionEvaluateInputSchema } from '@freightos/contracts';
import { syntheticP02 } from '@freightos/cpie';
import { evaluatePilotDecision, type MatchingVehicleInput } from '@freightos/matching';
import { meanRatio } from '../src/pilot';
import { readConfig } from '../src/config';
import { DocumentsService } from '../src/documents';
import { LocalPrivateStorageProvider, UnconfiguredMalwareScanner } from '../src/storage-provider';

const TRACTOR: MatchingVehicleInput = {
  id: '11111111-1111-4111-8111-111111111111',
  organizationId: '99999999-9999-4999-8999-999999999999',
  plate: '34PLT11',
  type: 'TRACTOR',
  status: 'AVAILABLE',
  archivedAt: null,
  payloadKg: 24000,
  volumeM3: null,
  pallets: null,
  equipment: 'CURTAINSIDER',
};

const TRAILER: MatchingVehicleInput = {
  id: '22222222-2222-4222-8222-222222222222',
  organizationId: '99999999-9999-4999-8999-999999999999',
  plate: '34TRL11',
  type: 'TRAILER',
  status: 'AVAILABLE',
  archivedAt: null,
  payloadKg: 26000,
  volumeM3: 90,
  pallets: 33,
  equipment: 'CURTAINSIDER',
  trailerKind: 'CURTAINSIDER',
};

function basePilotInput(overrides: Record<string, unknown> = {}) {
  return pilotDecisionEvaluateInputSchema.parse({
    corridorPreset: 'GEMLIK_GEBZE',
    vehicleId: TRACTOR.id,
    trailerId: TRAILER.id,
    startingCity: 'Gemlik',
    startingCountry: 'TR',
    finalDestinationCity: 'Gebze',
    finalDestinationCountry: 'TR',
    horizonStartAt: '2026-12-15T08:00:00Z',
    horizonEndAt: '2026-12-15T20:00:00Z',
    currency: 'EUR',
    taxBasis: 'NET',
    fuelPrice: '1.45',
    driverHourlyCost: '18.00',
    outboundTrip: {
      label: 'Gemlik -> Gebze Gidiş',
      pickupCity: 'Gemlik',
      pickupCountry: 'TR',
      deliveryCity: 'Gebze',
      deliveryCountry: 'TR',
      payloadKg: 18000,
      revenue: '420.00',
      currency: 'EUR',
      pickupWindowStart: '2026-12-15T08:00:00Z',
      deliveryWindowEnd: '2026-12-15T11:00:00Z',
      approachRoadKm: '0',
      loadedRoadKm: '108',
      postDeliveryEmptyRoadKm: '0',
      driveHours: '1.8',
      waitHours: '0.5',
      tollAmount: '14.50',
      isConfirmedContract: true,
      adr: false,
    },
    emptyReturnRoadKm: '112',
    emptyReturnDriveHours: '1.9',
    emptyReturnTollAmount: '14.50',
    returnOffer: {
      label: 'Dilovası -> Orhangazi',
      pickupCity: 'Gebze',
      pickupCountry: 'TR',
      deliveryCity: 'Orhangazi',
      deliveryCountry: 'TR',
      payloadKg: 16000,
      revenue: '360.00',
      currency: 'EUR',
      pickupWindowStart: '2026-12-15T11:30:00Z',
      deliveryWindowEnd: '2026-12-15T15:00:00Z',
      approachRoadKm: '12',
      loadedRoadKm: '88',
      postDeliveryEmptyRoadKm: '16',
      driveHours: '1.8',
      waitHours: '0.5',
      tollAmount: '14.50',
      isConfirmedContract: false,
      adr: false,
    },
    alternativeOffer: {
      label: 'Tuzla -> Gemlik Alternatif',
      pickupCity: 'Tuzla',
      pickupCountry: 'TR',
      deliveryCity: 'Gemlik',
      deliveryCountry: 'TR',
      payloadKg: 17000,
      revenue: '410.00',
      currency: 'EUR',
      pickupWindowStart: '2026-12-15T11:30:00Z',
      deliveryWindowEnd: '2026-12-15T16:00:00Z',
      approachRoadKm: '26',
      loadedRoadKm: '116',
      postDeliveryEmptyRoadKm: '10',
      driveHours: '2.3',
      waitHours: '0.5',
      tollAmount: '14.50',
      isConfirmedContract: false,
      adr: false,
    },
    nextConfirmedJob: {
      label: 'Gemlik Liman Yüklemesi',
      originCity: 'Gemlik',
      originCountry: 'TR',
      pickupEarliestAt: '2026-12-15T14:00:00Z',
      pickupLatestAt: '2026-12-15T16:30:00Z',
      approachFromFinalDestKm: '8',
      approachDriveHours: '0.5',
    },
    driverHistoryKnown: true,
    ...overrides,
  });
}

test('Sprint 11 · Pilot Decision Flow compares scenarios, separates incremental vs total profit, withholds on missing costs, and redacts VIEWER', () => {
  const ctx = {
    vehicle: TRACTOR,
    trailer: TRAILER,
    vehiclePlate: TRACTOR.plate,
    trailerPlate: TRAILER.plate,
    curve: syntheticP02,
    evaluatedAtIso: '2026-12-15T07:50:00Z',
    decisionId: '33333333-3333-4333-8333-333333333333',
  };

  // 1. Full valid scenario comparison on shared context
  const fullSrc = { label: 'FULL_PILOT_POLICY', evidence: 'C' as const };
  const fullRes = evaluatePilotDecision(basePilotInput(), {
    ...ctx,
    adBlue: { ratio: '0.05', price: '0.60', currency: 'EUR', source: fullSrc },
    maintenancePerKm: '0.09',
    tyresPerKm: '0.04',
    commission: '0',
    commissionSource: fullSrc,
    companyFixedLines: [
      { category: 'OFFICE', status: 'ESTIMATED', quantity: '1', unit: 'trip', unitPrice: '20.00', currency: 'EUR', source: fullSrc },
    ],
  });
  assert.equal(fullRes.scenarios.length, 3);
  assert.equal(fullRes.unbookedFutureRevenueExcluded, true);
  assert.equal(fullRes.recommendationStatus, 'CLEAR_ECONOMIC_LEADER');
  const emptySc = fullRes.scenarios.find(s => s.scenarioKey === 'RETURN_EMPTY')!;
  assert.ok(emptySc.driveAndWaitMinutes !== undefined && emptySc.driveAndWaitMinutes > 0);
  const retSc = fullRes.scenarios.find(s => s.scenarioKey === 'ACCEPT_RETURN_OFFER')!;
  const altSc = fullRes.scenarios.find(s => s.scenarioKey === 'ALTERNATIVE_OFFER')!;
  assert.equal(emptySc.incrementalContributionProfit, '0.00');
  assert.ok(Number(retSc.totalTripProfit) > Number(emptySc.totalTripProfit));
  assert.notEqual(retSc.totalTripProfit, retSc.incrementalContributionProfit);
  assert.ok(Number(altSc.incrementalContributionProfit) > 0);
  assert.equal(retSc.nextJobFeasibility.status, 'FEASIBLE_VERIFIED');

  // 2. Missing toll / fuel cost withholds definitive positive recommendation
  const missingCostRes = evaluatePilotDecision(
    basePilotInput({ fuelPrice: undefined }),
    ctx,
  );
  assert.equal(missingCostRes.recommendationStatus, 'INCOMPLETE_DATA_WITHHELD');
  assert.equal(missingCostRes.recommendedScenarioKey, null);
  assert.ok(missingCostRes.missingInformation.includes('FUEL_PRICE'));

  // 3. Tight / infeasible next confirmed job flagged
  const lateNextJob = evaluatePilotDecision(
    basePilotInput({
      nextConfirmedJob: {
        label: 'Acil Yük',
        originCity: 'Gemlik',
        originCountry: 'TR',
        pickupEarliestAt: '2026-12-15T09:00:00Z',
        pickupLatestAt: '2026-12-15T10:30:00Z',
        approachFromFinalDestKm: '12',
        approachDriveHours: '0.5',
      },
    }),
    ctx,
  );
  assert.equal(lateNextJob.scenarios[1].nextJobFeasibility.status, 'INFEASIBLE');

  // 4. VIEWER redaction hides all monetary values while preserving operational distance & feasibility
  const viewerRes = evaluatePilotDecision(basePilotInput(), { ...ctx, restrictedByRole: true });
  assert.equal(viewerRes.redactedByRole, true);
  assert.equal(viewerRes.scenarios[0].totalTripProfit, null);
  assert.equal(viewerRes.scenarios[1].incrementalContributionProfit, null);
  assert.equal(viewerRes.scenarios[0].revenue, '0.00');
  assert.equal(viewerRes.decisionChangingCosts.length, 0);
});

test('Sprint 11 · Production fail-closed blocks operational document upload when malware scanner is UNCONFIGURED', () => {
  const prevEnv = process.env.NODE_ENV;
  const root = mkdtempSync(join(tmpdir(), 'freightos-sec-unit-'));
  try {
    const prodConfig = readConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@127.0.0.1:5432/freightos',
      WEB_ORIGINS: 'https://app.freightos.test',
      DOCUMENT_STORAGE_ROOT: root,
      MALWARE_SCANNER_MODE: 'UNCONFIGURED',
    });
    assert.equal(prodConfig.documents.operationalDocumentsEnabled, false);
    assert.equal(prodConfig.documents.allowUnscannedQuarantineRelease, false);

    const svc = new DocumentsService(
      {} as never,
      {} as never,
      {} as never,
      LocalPrivateStorageProvider.forRoot(root),
      new UnconfiguredMalwareScanner(),
      prodConfig,
    );
    assert.throws(
      () => (svc as unknown as { assertOperationalUploadAllowed: () => void }).assertOperationalUploadAllowed(),
      (err: unknown) => err instanceof ForbiddenException,
    );
  } finally {
    process.env.NODE_ENV = prevEnv;
    rmSync(root, { recursive: true, force: true });
  }
});

test('calibration preserves equal trip weights and rounds decimal ties once', () => {
  assert.equal(meanRatio([['1', '2'], ['9', '3']]), '1.750000');
  assert.equal(meanRatio([['1', '2000000']]), '0.000001');
  assert.throws(() => meanRatio([]));
  assert.throws(() => meanRatio([['1', '0']]));
});

test('TomTom requires two scoped truck legs and a compatible listing', () => {
  const service = new TomtomEconomics();
  const now = Date.now() + 3600000;
  const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
  const input = { vehicleId: 'v', origin: 'A', destination: 'B', payloadKg: 0, departureAt: at(0),
    shortest: false, avoidTolls: false, maxAxleKg: 5000 };
  const route = { distanceMetres: 12345, seconds: 900, geometry: [], truckStatus: 'TRUCK_MODE' as const,
    blocked: [], ferry: false, tollSections: 0, tollAvoidanceIncomplete: false };
  assert.equal(service.record('s', input, 'v', route, false), undefined);
  assert.equal(service.record('s', input, 'v', { ...route, truckStatus: 'BLOCKED' }, true), undefined);
  const empty = service.record('s', input, 'v', route, true)!;
  const loaded = service.record('s', { ...input, origin: 'B', destination: 'C', payloadKg: 1000,
    departureAt: at(900) }, 'v', { ...route, distanceMetres: 45678 }, true)!;
  assert.equal(service.select('foreign', empty, loaded, true), undefined);
  const totals = { emptyKm: '12.345', loadedKm: '45.678', driveHours: '0.500000' };
  assert.deepEqual(service.select('s', empty, loaded, true), totals);
  const match = service.lookup('s', 'v', null, 'A')!;
  const terms = { originCity: 'B', destinationCity: 'C', originCountry: 'TR', destinationCountry: 'TR',
    weightKg: 1000, adr: false, pickup: { start: at(800), end: at(1800) } };
  assert.deepEqual(match(terms), totals);
  assert.equal(match({ ...terms, weightKg: 2000 }), undefined);
  assert.equal(match({ ...terms, adr: true }), undefined);
  assert.equal(match({ ...terms, originAddress: 'Different gate' }), undefined);
});

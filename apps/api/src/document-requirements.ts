import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreateRequirementRuleInput,
  DocumentRequirementRuleView,
  EvaluateRequirementsInput,
  RequirementScopeKind,
} from '@freightos/contracts';
import { storedTripSnapshotSchema } from '@freightos/contracts';
import {
  evaluateRequirementRules,
  type EvaluableDocumentRecord,
  type RequirementTargetContext,
} from '@freightos/documents';
import type { DocumentRequirementRule, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { ApiRequest } from './http';
import { operationConflict, OperationsStore } from './operations-store';
import { istanbulDate } from './istanbul-time';

function serializeRule(row: DocumentRequirementRule): DocumentRequirementRuleView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    ruleKey: row.ruleKey,
    ruleVersion: row.ruleVersion,
    scopeKind: row.scopeKind as RequirementScopeKind,
    countryCode: row.countryCode,
    requiredCategory: row.requiredCategory,
    conditionExpr: (row.conditionExpr ?? {}) as Record<string, unknown>,
    expiringWarningDays: row.expiringWarningDays,
    legalSource: row.legalSource,
    effectiveFrom: row.effectiveFrom.toISOString().slice(0, 10),
    isActive: row.isActive,
  };
}

@Injectable()
export class DocumentRequirementsService {
  constructor(private readonly store: OperationsStore) {}

  async listRules(request: ApiRequest) {
    const scope = request.scope!;
    const rows = await this.store.db.documentRequirementRule.findMany({
      where: {
        OR: [{ organizationId: null }, { organizationId: scope.organizationId }],
        isActive: true,
      },
      orderBy: [{ scopeKind: 'asc' }, { ruleKey: 'asc' }, { ruleVersion: 'desc' }],
    });
    return rows.map(serializeRule);
  }

  async createRule(request: ApiRequest, input: CreateRequirementRuleInput) {
    return this.store.write(request, 'documents-verify', async (tx, organizationId) => {
      const conflict = await tx.documentRequirementRule.findUnique({
        where: { ruleKey_ruleVersion: { ruleKey: input.ruleKey, ruleVersion: input.ruleVersion } },
      });
      if (conflict) {
        operationConflict('RULE_VERSION_EXISTS', 'Bu kural anahtarı ve sürümü zaten kayıtlı.');
      }
      const created = await tx.documentRequirementRule.create({
        data: {
          id: randomUUID(),
          organizationId,
          ruleKey: input.ruleKey,
          ruleVersion: input.ruleVersion,
          scopeKind: input.scopeKind,
          countryCode: input.countryCode?.toUpperCase() ?? null,
          requiredCategory: input.requiredCategory,
          conditionExpr: input.conditionExpr as Prisma.InputJsonValue,
          expiringWarningDays: input.expiringWarningDays,
          legalSource: input.legalSource,
          effectiveFrom: new Date(input.effectiveFrom),
          isActive: input.isActive,
        },
      });
      return serializeRule(created);
    });
  }

  async evaluate(request: ApiRequest, input: EvaluateRequirementsInput) {
    const scope = request.scope!;
    const now = new Date();
    const todayUtc = input.todayUtc ?? istanbulDate(now);

    return this.store.db.$transaction(async tx => {
      const trip = input.tripId
        ? await tx.trip.findUnique({
            where: { organizationId_id: { organizationId: scope.organizationId, id: input.tripId } },
            include: { freight: true },
          })
        : null;
      if (input.tripId && !trip) throw new NotFoundException();

      const vehicleId = input.vehicleId ?? trip?.vehicleId;
      const trailerId = input.trailerId ?? trip?.trailerId ?? undefined;
      const driverId = input.driverId ?? trip?.driverId;
      const freightId = input.freightId ?? trip?.freightId;

      const [vehicle, trailer, driver, freight, ruleRows, docRows] = await Promise.all([
        vehicleId
          ? tx.vehicle.findUnique({
              where: { organizationId_id: { organizationId: scope.organizationId, id: vehicleId } },
              select: { id: true, type: true },
            })
          : null,
        trailerId
          ? tx.vehicle.findUnique({
              where: { organizationId_id: { organizationId: scope.organizationId, id: trailerId } },
              select: { id: true, type: true },
            })
          : null,
        driverId
          ? tx.driver.findUnique({
              where: { organizationId_id: { organizationId: scope.organizationId, id: driverId } },
              select: { id: true },
            })
          : null,
        freightId
          ? tx.freightListing.findUnique({
              where: { organizationId_id: { organizationId: scope.organizationId, id: freightId } },
            })
          : null,
        tx.documentRequirementRule.findMany({
          where: {
            OR: [{ organizationId: null }, { organizationId: scope.organizationId }],
            isActive: true,
          },
          orderBy: [{ ruleKey: 'asc' }, { ruleVersion: 'desc' }],
        }),
        tx.document.findMany({
          where: {
            organizationId: scope.organizationId,
            status: { in: ['ACTIVE', 'PENDING_UPLOAD'] },
          },
          include: {
            links: true,
            versions: { orderBy: { versionNumber: 'desc' }, take: 1, select: { quarantined: true, scanStatus: true } },
          },
        }),
      ]);

      if ((vehicleId && !vehicle) || (trailerId && !trailer) || (driverId && !driver) || (freightId && !freight)) {
        throw new NotFoundException();
      }
      if (trailer && trailer.type !== 'TRAILER') throw new NotFoundException();

      const tripSnap = trip ? storedTripSnapshotSchema.parse(trip.snapshot) : null;
      const routeCountries = input.routeCountries
        ?? (tripSnap
          ? [...new Set([tripSnap.originCountry.toUpperCase(), tripSnap.destinationCountry.toUpperCase()])]
          : freight
            ? [...new Set([freight.originCountry.toUpperCase(), freight.destinationCountry.toUpperCase()])]
            : []);

      const isInternational = input.isInternational
        ?? (routeCountries.length >= 2
          ? routeCountries[0] !== routeCountries[routeCountries.length - 1]
          : false);

      const plannedTransportDate =
        input.plannedTransportDate
        ?? (trip ? trip.plannedDelivery.toISOString().slice(0, 10) : null)
        ?? (freight ? freight.pickupDate.toISOString().slice(0, 10) : null)
        ?? todayUtc;

      // Deduplicate ruleKey: tenant-specific rule or highest ruleVersion wins
      const byKey = new Map<string, DocumentRequirementRuleView>();
      for (const row of ruleRows) {
        const existing = byKey.get(row.ruleKey);
        if (!existing || (row.organizationId !== null && existing.organizationId === null)) {
          byKey.set(row.ruleKey, serializeRule(row));
        }
      }

      const evaluableDocs: EvaluableDocumentRecord[] = docRows.map(d => ({
        id: d.id,
        category: d.category,
        status: d.status,
        verificationStatus: d.verificationStatus,
        verificationSourceLevel: d.verificationSourceLevel,
        validFrom: d.validFrom ? d.validFrom.toISOString().slice(0, 10) : null,
        validUntil: d.validUntil ? d.validUntil.toISOString().slice(0, 10) : null,
        currentVersionNumber: d.currentVersionNumber,
        latestVersionQuarantined: d.versions[0]?.quarantined ?? false,
        latestScanStatus: d.versions[0]?.scanStatus,
        links: d.links.map(l => ({ entityKind: l.entityKind, entityId: l.entityId })),
      }));

      const context: RequirementTargetContext = {
        organizationId: scope.organizationId,
        todayUtc,
        plannedTransportDate,
        vehicle: vehicle ? { id: vehicle.id, type: vehicle.type } : null,
        trailer: trailer ? { id: trailer.id, type: 'TRAILER' } : null,
        driver: driver ? { id: driver.id } : null,
        freight: freight ? { id: freight.id, adrRequired: input.adrRequired ?? false, isInternational } : null,
        routeCountries,
        adrRequired: input.adrRequired ?? false,
        isInternational,
      };

      return evaluateRequirementRules({
        rules: [...byKey.values()],
        documents: evaluableDocs,
        context,
        evaluatedAtUtc: now.toISOString(),
      });
    }, { isolationLevel: 'RepeatableRead' });
  }
}

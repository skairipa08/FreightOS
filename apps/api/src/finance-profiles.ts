import { Injectable, NotFoundException } from '@nestjs/common';
import { profileInput, type FinanceProfileInput } from '@freightos/contracts';
import { Prisma, type FinanceProfile } from '@prisma/client';
import { AuditLogs } from './audit-logs';
import { permits } from './authorization';
import { CalculationError, curveConsumption, decimal, isFixed, validSource } from './cpie';
import type { ApiRequest } from './http';
import { operationConflict, OperationsStore } from './operations-store';

export function showProfile(row: FinanceProfile, includeConfiguration: boolean) {
  const { id, kind, name, effectiveOn, version, vehicleId, driverId, configuration } = row;
  return { id, kind, name, effectiveOn: effectiveOn.toISOString().slice(0, 10), version, vehicleId, driverId,
    ...(includeConfiguration && { configuration }) };
}

@Injectable()
export class FinanceProfiles {
  constructor(private readonly store: OperationsStore, private readonly audit: AuditLogs) {}

  async list(request: ApiRequest) {
    const rows = await this.store.db.financeProfile.findMany({
      where: this.store.scoped(request), orderBy: [{ effectiveOn: 'desc' }, { version: 'desc' }, { id: 'desc' }],
    });
    return rows.map(row => showProfile(row, permits(request.scope!.role, 'finance-read')));
  }

  async create(request: ApiRequest, input: FinanceProfileInput) {
    const vehicleId = 'vehicleId' in input ? input.vehicleId : undefined;
    const driverId = 'driverId' in input ? input.driverId : undefined;
    const settings = input.configuration;
    if (input.kind === 'CONSUMPTION') {
      try { curveConsumption(input.configuration, input.configuration.points[0].kg); }
      catch (error) {
        if (error instanceof CalculationError) operationConflict(error.code, 'Tüketim eğrisinde ağırlıklar artan ve benzersiz olmalı.');
        throw error;
      }
    }
    if (input.kind === 'COMPANY') {
      const company = input.configuration;
      if (decimal(company.commission).add(company.targetMargin ?? '0').gte(1) || decimal(company.adBlueRatio).gt(1)
        || company.fixed.some(item => !isFixed(item.category)) || new Set(company.fixed.map(item => item.category)).size !== company.fixed.length) {
        operationConflict('PROFILE_POLICY', 'Gider kategorilerini ve oranları kontrol edin.');
      }
    }
    if (input.kind === 'VEHICLE') {
      const vehicle = input.configuration;
      if ((vehicle.leasePerMonth !== undefined && (vehicle.purchase !== undefined || vehicle.residual !== undefined || vehicle.lifeYears !== undefined))
        || ((vehicle.purchase !== undefined || vehicle.residual !== undefined || vehicle.lifeYears !== undefined)
          && (vehicle.purchase === undefined || decimal(vehicle.lifeYears).lte(0) || decimal(vehicle.residual).gt(vehicle.purchase)))
        || decimal(vehicle.adBlueRatio).gt(1)) operationConflict('PROFILE_POLICY', 'Araç için kiralama veya geçerli amortisman alanlarını kullanın.');
    }
    return this.store.write(request, 'finance-profile', async (tx, organizationId) => {
      if (vehicleId && !await tx.vehicle.findFirst({ where: { id: vehicleId, organizationId, archivedAt: null } })) throw new NotFoundException();
      if (driverId && !await tx.driver.findFirst({ where: { id: driverId, organizationId, archivedAt: null } })) throw new NotFoundException();
      const scopeKey = vehicleId ?? driverId ?? input.name.toLowerCase();
      const latest = await tx.financeProfile.findFirst({
        where: { organizationId, kind: input.kind, scopeKey }, orderBy: { version: 'desc' }, select: { version: true },
      });
      const row = await tx.financeProfile.create({ data: {
        organizationId, kind: input.kind, name: input.name, version: (latest?.version ?? 0) + 1, scopeKey, vehicleId, driverId,
        effectiveOn: new Date(input.effectiveOn), configuration: settings as Prisma.InputJsonValue, actorId: request.scope!.userId,
      } });
      await this.audit.record(request, 'FINANCE_PROFILE_CREATED', { resourceId: row.id }, tx);
      return showProfile(row, true);
    });
  }
}

export async function resolveProfile(tx: Prisma.TransactionClient, input: {
  organizationId: string; day: string; kind: FinanceProfile['kind']; id?: string; vehicleId?: string; driverId?: string;
}) {
  if ((input.kind === 'DRIVER' && !input.driverId) || (input.kind === 'VEHICLE' && !input.vehicleId)) {
    if (input.id) throw new NotFoundException();
    return null;
  }
  const row = await tx.financeProfile.findFirst({ where: {
    organizationId: input.organizationId, kind: input.kind, id: input.id,
    ...(input.kind === 'CONSUMPTION' && input.id ? { OR: [{ vehicleId: input.vehicleId }, { vehicleId: null }] }
      : { vehicleId: input.vehicleId, driverId: input.driverId }),
    effectiveOn: { lte: new Date(input.day) },
  }, orderBy: [{ effectiveOn: 'desc' }, { version: 'desc' }, { id: 'desc' }] });
  if (input.id && !row) throw new NotFoundException();
  if (!row) return null;
  const data = profileInput.parse({
    kind: row.kind, name: row.name, effectiveOn: row.effectiveOn.toISOString().slice(0, 10),
    ...(row.vehicleId && { vehicleId: row.vehicleId }), ...(row.driverId && { driverId: row.driverId }), configuration: row.configuration,
  });
  if (data.kind !== 'CONSUMPTION' && !validSource(data.configuration.source, input.day)) return null;
  return { row, data };
}

import type { CalculationInput, CostInput, FinanceProfileInput } from '@freightos/contracts';
import type { Prisma } from '@prisma/client';
import { decimal } from './cpie';

type Company = Extract<FinanceProfileInput, { kind: 'COMPANY' }>['configuration'];
type Allocation = NonNullable<Company['fixed'][number]['allocation']>;
type Category = CostInput['category'];

export function allocateFixed(annual: Prisma.Decimal, plan: Allocation, km: Prisma.Decimal, days: Prisma.Decimal) {
  const units = decimal(plan.annualUnits);
  if (units.lte(0)) return null;
  if (plan.basis === 'ASSET_DAY') return { amount: annual.mul(days).div(units), unit: 'day' };
  if (plan.basis === 'PER_VEHICLE') {
    const annualKm = decimal(plan.annualAssetKm);
    return annualKm.gt(0) ? { amount: annual.div(units).mul(km).div(annualKm), unit: 'km' } : null;
  }
  return { amount: plan.basis === 'MANUAL_KM' ? units.mul(km) : annual.mul(km).div(units), unit: 'km' };
}

export function requiredCosts(input: CalculationInput, configuration: string, international: boolean, lines: CostInput[]) {
  const context = input.costContext;
  if (context?.scope === 'VARIABLE') return;
  function require(category: Category, reason = 'APPLICABLE_COST_MISSING', confirmedApplicable = false) {
    const index = lines.findIndex(row => row.category === category);
    if (index === -1) lines.push({ category, status: 'MISSING', reason });
    else if (confirmedApplicable && lines[index].status === 'NOT_APPLICABLE') {
      lines[index] = { category, status: 'MISSING', reason: 'COST_POLICY_CONFLICT' };
    }
  }
  function asset(ownership: 'OWNED' | 'LEASED' | undefined, depreciation: Category, lease: Category) {
    const hasValue = (category: Category) => lines.some(row => row.category === category && row.status !== 'NOT_APPLICABLE');
    if (ownership === 'LEASED') require(lease, 'ASSET_COST_POLICY', true);
    else if (ownership === 'OWNED' || !hasValue(lease)) require(depreciation, 'ASSET_COST_POLICY', ownership === 'OWNED');
  }
  for (const category of ['OFFICE', 'INSURANCE'] as const) require(category);
  asset(context?.motorOwnership, 'TRACTOR_DEPRECIATION', 'TRACTOR_LEASE');
  if (configuration === 'TRACTOR_TRAILER') asset(context?.trailerOwnership, 'TRAILER_DEPRECIATION', 'TRAILER_LEASE');
  const groupedCrossings = input.tollIncludesCrossings && lines.some(row => row.category === 'TOLL' && row.status !== 'NOT_APPLICABLE');
  if (international) {
    require('ALLOWANCE');
    require('CUSTOMS');
    if (!groupedCrossings) require('BRIDGE_TUNNEL');
  }
  if (!groupedCrossings && context?.ferry !== false) require('FERRY_RAIL', undefined, context?.ferry === true);
  if (context?.refrigerated !== false) require('REEFER_PTO', undefined, context?.refrigerated === true);
}

import type {
  DocumentCategory,
  DocumentEntityKind,
  DocumentLifecycleStatus,
  DocumentRequirementRuleView,
  DocumentVerificationSourceLevel,
  DocumentVerificationStatus,
  EvaluatedRequirementItem,
  RequirementComplianceStatus,
  RequirementScopeKind,
  RequirementsEvaluationResult,
} from '@freightos/contracts';

export interface RequirementTargetContext {
  organizationId: string;
  todayUtc: string; // YYYY-MM-DD
  plannedTransportDate: string; // YYYY-MM-DD
  vehicle?: { id: string; type: 'TRACTOR' | 'RIGID' | 'VAN' | 'TRAILER' } | null;
  trailer?: { id: string; type: 'TRAILER' } | null;
  driver?: { id: string } | null;
  freight?: { id: string; adrRequired?: boolean; isInternational?: boolean } | null;
  routeCountries: readonly string[];
  adrRequired: boolean;
  isInternational: boolean;
}

export interface EvaluableDocumentRecord {
  id: string;
  category: DocumentCategory;
  status: DocumentLifecycleStatus;
  verificationStatus: DocumentVerificationStatus;
  verificationSourceLevel: DocumentVerificationSourceLevel;
  validFrom: string | null; // YYYY-MM-DD
  validUntil: string | null; // YYYY-MM-DD
  currentVersionNumber: number;
  latestVersionQuarantined?: boolean;
  latestScanStatus?: 'QUARANTINED' | 'SCAN_UNAVAILABLE' | 'CLEAN' | 'INFECTED';
  links: ReadonlyArray<{ entityKind: DocumentEntityKind; entityId: string }>;
}

function diffDaysUtc(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toYmd}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

function matchesCondition(
  rule: DocumentRequirementRuleView,
  ctx: RequirementTargetContext,
): boolean {
  const expr = rule.conditionExpr as {
    adrRequired?: boolean;
    internationalOnly?: boolean;
    vehicleTypes?: string[];
    requiresTrailer?: boolean;
  };
  if (expr.adrRequired === true && !ctx.adrRequired) return false;
  if (expr.internationalOnly === true && !ctx.isInternational) return false;
  if (expr.requiresTrailer === true && !ctx.trailer) return false;
  if (expr.vehicleTypes && expr.vehicleTypes.length > 0) {
    if (!ctx.vehicle || !expr.vehicleTypes.includes(ctx.vehicle.type)) {
      return false;
    }
  }
  return true;
}

function resolveScopeTargets(
  scopeKind: RequirementScopeKind,
  countryCode: string | null,
  ctx: RequirementTargetContext,
): Array<{ entityKind: DocumentEntityKind; entityId: string | null; countryCode: string | null }> {
  switch (scopeKind) {
    case 'COMPANY':
      return [{ entityKind: 'ORGANIZATION', entityId: ctx.organizationId, countryCode: null }];
    case 'VEHICLE':
      return ctx.vehicle ? [{ entityKind: 'VEHICLE', entityId: ctx.vehicle.id, countryCode: null }] : [];
    case 'TRAILER':
      return ctx.trailer ? [{ entityKind: 'TRAILER', entityId: ctx.trailer.id, countryCode: null }] : [];
    case 'DRIVER':
      return ctx.driver ? [{ entityKind: 'DRIVER', entityId: ctx.driver.id, countryCode: null }] : [];
    case 'FREIGHT':
      return ctx.freight ? [{ entityKind: 'FREIGHT', entityId: ctx.freight.id, countryCode: null }] : [];
    case 'ROUTE_COUNTRY': {
      const upperCountries = ctx.routeCountries.map(c => c.toUpperCase());
      if (countryCode && !upperCountries.includes(countryCode.toUpperCase())) {
        return [];
      }
      return [{ entityKind: 'ORGANIZATION', entityId: ctx.organizationId, countryCode: countryCode?.toUpperCase() ?? upperCountries[0] ?? null }];
    }
  }
}

function pickBestMatchingDocument(
  docs: readonly EvaluableDocumentRecord[],
  category: DocumentCategory,
  entityKind: DocumentEntityKind,
  entityId: string | null,
): EvaluableDocumentRecord | null {
  const candidates = docs.filter(d => {
    if (d.category !== category) return false;
    if (d.status !== 'ACTIVE' && d.status !== 'PENDING_UPLOAD') return false;
    if (!entityId) return true;
    return d.links.some(l => l.entityKind === entityKind && l.entityId === entityId)
      || (entityKind === 'ORGANIZATION' && d.links.length === 0);
  });
  if (candidates.length === 0) return null;

  const rankStatus = (d: EvaluableDocumentRecord): number => {
    if (d.status === 'PENDING_UPLOAD') return 1;
    if (d.verificationStatus === 'VERIFIED') return 5;
    if (d.verificationStatus === 'PENDING_REVIEW') return 4;
    if (d.verificationStatus === 'UNVERIFIED') return 3;
    if (d.verificationStatus === 'EXPIRED') return 2;
    return 0;
  };
  return [...candidates].sort((a, b) => {
    const rDiff = rankStatus(b) - rankStatus(a);
    if (rDiff !== 0) return rDiff;
    return (b.validUntil ?? '').localeCompare(a.validUntil ?? '');
  })[0];
}

/**
 * Evaluates versioned document requirement rules against BOTH `todayUtc` AND `plannedTransportDate`.
 * Never auto-marks uploaded documents as VERIFIED (`UPLOADED` / `PENDING_REVIEW` stay distinct).
 */
export function evaluateRequirementRules(params: {
  rules: readonly DocumentRequirementRuleView[];
  documents: readonly EvaluableDocumentRecord[];
  context: RequirementTargetContext;
  evaluatedAtUtc: string;
}): RequirementsEvaluationResult {
  const { rules, documents, context, evaluatedAtUtc } = params;
  const items: EvaluatedRequirementItem[] = [];

  for (const rule of rules) {
    if (!rule.isActive) continue;
    if (rule.effectiveFrom > context.plannedTransportDate && rule.effectiveFrom > context.todayUtc) {
      continue;
    }

    if (!matchesCondition(rule, context)) {
      items.push({
        ruleKey: rule.ruleKey,
        ruleVersion: rule.ruleVersion,
        scopeKind: rule.scopeKind,
        targetEntityId: null,
        countryCode: rule.countryCode,
        requiredCategory: rule.requiredCategory,
        complianceStatus: 'NOT_APPLICABLE',
        verificationSourceLevel: 'NONE',
        documentId: null,
        validUntil: null,
        daysRemainingFromToday: null,
        daysRemainingAtTransport: null,
        legalSource: rule.legalSource,
        effectiveFrom: rule.effectiveFrom,
        reasonCode: 'CONDITION_NOT_APPLICABLE',
      });
      continue;
    }

    const targets = resolveScopeTargets(rule.scopeKind, rule.countryCode, context);
    for (const target of targets) {
      const doc = pickBestMatchingDocument(documents, rule.requiredCategory, target.entityKind, target.entityId);

      if (!doc || doc.status === 'PENDING_UPLOAD' || doc.currentVersionNumber < 1) {
        items.push({
          ruleKey: rule.ruleKey,
          ruleVersion: rule.ruleVersion,
          scopeKind: rule.scopeKind,
          targetEntityId: target.entityId,
          countryCode: target.countryCode,
          requiredCategory: rule.requiredCategory,
          complianceStatus: 'MISSING',
          verificationSourceLevel: 'NONE',
          documentId: doc?.id ?? null,
          validUntil: null,
          daysRemainingFromToday: null,
          daysRemainingAtTransport: null,
          legalSource: rule.legalSource,
          effectiveFrom: rule.effectiveFrom,
          reasonCode: `DOCUMENT_MISSING_${rule.requiredCategory}`,
        });
        continue;
      }

      const daysToday = doc.validUntil ? diffDaysUtc(context.todayUtc, doc.validUntil) : null;
      const daysTransport = doc.validUntil ? diffDaysUtc(context.plannedTransportDate, doc.validUntil) : null;

      let complianceStatus: RequirementComplianceStatus;
      let reasonCode = 'OK';

      if (doc.verificationStatus === 'REJECTED' || doc.latestScanStatus === 'INFECTED') {
        complianceStatus = 'REJECTED';
        reasonCode = doc.latestScanStatus === 'INFECTED'
          ? `DOCUMENT_INFECTED_${rule.requiredCategory}`
          : `DOCUMENT_REJECTED_${rule.requiredCategory}`;
      } else if (
        doc.verificationStatus === 'EXPIRED'
        || (daysToday !== null && daysToday < 0)
        || (daysTransport !== null && daysTransport < 0)
      ) {
        complianceStatus = 'EXPIRED';
        reasonCode =
          daysToday !== null && daysToday >= 0 && daysTransport !== null && daysTransport < 0
            ? `DOCUMENT_EXPIRES_BEFORE_PLANNED_TRANSPORT_${rule.requiredCategory}`
            : `DOCUMENT_EXPIRED_${rule.requiredCategory}`;
      } else if (doc.validFrom !== null && doc.validFrom > context.plannedTransportDate) {
        complianceStatus = 'PENDING_REVIEW';
        reasonCode = `DOCUMENT_NOT_YET_EFFECTIVE_${rule.requiredCategory}`;
      } else if (doc.verificationStatus === 'VERIFICATION_UNAVAILABLE') {
        complianceStatus = 'VERIFICATION_UNAVAILABLE';
        reasonCode = `VERIFICATION_UNAVAILABLE_${rule.requiredCategory}`;
      } else if (doc.latestVersionQuarantined === true) {
        complianceStatus = 'PENDING_REVIEW';
        reasonCode = `DOCUMENT_QUARANTINED_${rule.requiredCategory}`;
      } else if (
        (daysToday !== null && daysToday <= rule.expiringWarningDays)
        || (daysTransport !== null && daysTransport <= rule.expiringWarningDays)
      ) {
        complianceStatus = 'EXPIRING_SOON';
        reasonCode = `DOCUMENT_EXPIRING_SOON_${rule.requiredCategory}`;
      } else if (doc.verificationStatus === 'VERIFIED') {
        complianceStatus = 'VERIFIED';
        reasonCode = `VERIFIED_${doc.verificationSourceLevel}`;
      } else if (doc.verificationStatus === 'PENDING_REVIEW') {
        complianceStatus = 'PENDING_REVIEW';
        reasonCode = `PENDING_REVIEW_${rule.requiredCategory}`;
      } else {
        complianceStatus = 'UPLOADED';
        reasonCode = `UPLOADED_UNVERIFIED_${rule.requiredCategory}`;
      }

      items.push({
        ruleKey: rule.ruleKey,
        ruleVersion: rule.ruleVersion,
        scopeKind: rule.scopeKind,
        targetEntityId: target.entityId,
        countryCode: target.countryCode,
        requiredCategory: rule.requiredCategory,
        complianceStatus,
        verificationSourceLevel: doc.verificationSourceLevel,
        documentId: doc.id,
        validUntil: doc.validUntil,
        daysRemainingFromToday: daysToday,
        daysRemainingAtTransport: daysTransport,
        legalSource: rule.legalSource,
        effectiveFrom: rule.effectiveFrom,
        reasonCode,
      });
    }
  }

  const missingCount = items.filter(i => i.complianceStatus === 'MISSING').length;
  const expiredCount = items.filter(i => i.complianceStatus === 'EXPIRED' || i.complianceStatus === 'REJECTED').length;
  const expiringSoonCount = items.filter(i => i.complianceStatus === 'EXPIRING_SOON').length;
  const pendingVerificationCount = items.filter(
    i => i.complianceStatus === 'UPLOADED' || i.complianceStatus === 'PENDING_REVIEW' || i.complianceStatus === 'VERIFICATION_UNAVAILABLE',
  ).length;

  const applicable = items.filter(i => i.complianceStatus !== 'NOT_APPLICABLE');
  const overallStatus: RequirementsEvaluationResult['overallStatus'] =
    expiredCount > 0
      ? 'BLOCKED_EXPIRED_OR_REJECTED'
      : missingCount > 0 || expiringSoonCount > 0
        ? 'ACTION_REQUIRED'
        : applicable.length > 0 && applicable.every(i => i.complianceStatus === 'VERIFIED')
          ? 'COMPLIANT_VERIFIED'
          : 'UNVERIFIED';

  return {
    evaluatedAtUtc,
    todayUtc: context.todayUtc,
    plannedTransportDate: context.plannedTransportDate,
    overallStatus,
    items,
    missingCount,
    expiredCount,
    expiringSoonCount,
    pendingVerificationCount,
  };
}

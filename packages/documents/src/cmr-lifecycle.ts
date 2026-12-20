import type {
  CmrLifecycleStatus,
  CmrParticulars,
  SignerPartyRole,
} from '@freightos/contracts';
import { canonicalJson, sha256Hex } from './hash';

export const CMR_ALLOWED_TRANSITIONS: Record<CmrLifecycleStatus, readonly CmrLifecycleStatus[]> = {
  DRAFT: ['ISSUED', 'CANCELLED'],
  ISSUED: ['PARTIALLY_SIGNED', 'SIGNED', 'AMENDED', 'CANCELLED'],
  PARTIALLY_SIGNED: ['PARTIALLY_SIGNED', 'SIGNED', 'AMENDED', 'CANCELLED'],
  SIGNED: ['AMENDED', 'CANCELLED'],
  AMENDED: ['ISSUED', 'PARTIALLY_SIGNED', 'SIGNED', 'AMENDED', 'CANCELLED'],
  CANCELLED: [],
};

export function canTransitionCmrStatus(from: CmrLifecycleStatus, to: CmrLifecycleStatus): boolean {
  return CMR_ALLOWED_TRANSITIONS[from].includes(to);
}

export function assertCmrTransition(from: CmrLifecycleStatus, to: CmrLifecycleStatus): void {
  if (!canTransitionCmrStatus(from, to)) {
    throw new Error(`INVALID_CMR_TRANSITION:${from}->${to}`);
  }
}

export function cloneCmrParticularsSnapshot(particulars: CmrParticulars): CmrParticulars {
  return JSON.parse(JSON.stringify(particulars)) as CmrParticulars;
}

export function computeCmrRevisionContentHash(particulars: CmrParticulars): string {
  return sha256Hex(canonicalJson(particulars));
}

export function computeCmrSignedLifecycleStatus(params: {
  currentStatus: CmrLifecycleStatus;
  signaturesOnCurrentRevision: ReadonlyArray<{ signerPartyRole: SignerPartyRole }>;
}): CmrLifecycleStatus {
  if (params.currentStatus === 'CANCELLED' || params.currentStatus === 'DRAFT') {
    return params.currentStatus;
  }
  const roles = new Set(params.signaturesOnCurrentRevision.map(s => s.signerPartyRole));
  const hasConsignor = roles.has('CONSIGNOR');
  const hasCarrier = roles.has('CARRIER');
  if (hasConsignor && hasCarrier) {
    return 'SIGNED';
  }
  if (roles.size > 0) {
    return 'PARTIALLY_SIGNED';
  }
  return params.currentStatus;
}

export interface NewCmrRevisionDraft {
  revisionNumber: number;
  particulars: CmrParticulars;
  contentHash: string;
  amendmentReason: string;
  nextStatus: CmrLifecycleStatus;
  carriedSignatureCount: 0;
}

/**
 * Creates a brand-new immutable CMR revision when modifying an ISSUED/PARTIALLY_SIGNED/SIGNED/AMENDED CMR.
 * Never mutates earlier revisions and NEVER carries prior signatures onto the new revision (`carriedSignatureCount = 0`).
 */
export function buildAmendedCmrRevision(params: {
  currentStatus: CmrLifecycleStatus;
  currentRevision: number;
  nextParticulars: CmrParticulars;
  amendmentReason: string;
}): NewCmrRevisionDraft {
  if (params.currentStatus === 'DRAFT' || params.currentStatus === 'CANCELLED') {
    throw new Error(`CMR_CANNOT_AMEND_IN_STATUS:${params.currentStatus}`);
  }
  assertCmrTransition(params.currentStatus, 'AMENDED');
  const cloned = cloneCmrParticularsSnapshot(params.nextParticulars);
  return {
    revisionNumber: params.currentRevision + 1,
    particulars: cloned,
    contentHash: computeCmrRevisionContentHash(cloned),
    amendmentReason: params.amendmentReason.trim(),
    nextStatus: 'AMENDED',
    carriedSignatureCount: 0,
  };
}

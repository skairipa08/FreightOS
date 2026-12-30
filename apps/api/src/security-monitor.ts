import { logger } from './http';

// Observations may precede transaction commit. Only the database establishes final state.
const thresholds = {
  auth: 5, privilege: 1, denial: 5, export: 10, finance: 20,
  quarantine: 1, provider: 3, audit_failure: 1,
};
type Category = keyof typeof thresholds;
const actions = {
  LOGIN_FAILED: 'auth', MFA_FAILED: 'auth', ACCESS_DENIED: 'denial',
  MEMBERSHIP_ROLE_CHANGED: 'privilege', MEMBERSHIP_REMOVED: 'privilege',
  INVITATION_ACCEPTED: 'privilege', MFA_OK: 'privilege', RECOVERED: 'privilege',
  FACTOR_REPLACED: 'privilege', SESSION_REVOKED: 'privilege',
  DATA_EXPORT_REQUESTED: 'export', DATA_EXPORT_READY: 'export', DATA_EXPORT_FAILED: 'export',
  DATA_EXPORT_DOWNLOADED: 'export', TRUST_EXPORTED: 'export', CMR_PDF_EXPORTED: 'export',
  INVOICE_PAYMENT_REVERSED: 'finance',
  INVOICE_PAYMENT_REFUNDED: 'finance',
  INVOICE_LEGACY_PAYMENT_RESOLVED: 'finance',
  BUDGET_CREATED: 'finance',
  BUDGET_UPDATED: 'finance',
  BUDGET_ARCHIVED: 'finance',
  FIXED_COST_CREATED: 'finance',
  FIXED_COST_REVISED: 'finance',
  FIXED_COST_REVERSED: 'finance',
  SHIPMENT_COST_UPSERTED: 'finance',
  VALUE_EVENT_RECORDED: 'finance',
  VALUE_EVENT_VERIFIED: 'finance',
  VALUE_EVENT_REVERSED: 'finance',
  FINANCE_PROFILE_CREATED: 'finance', FINANCE_ESTIMATE_CREATED: 'finance',
  FINANCE_ENTRY_CREATED: 'finance', FINANCE_ENTRY_REVERSED: 'finance',
  FINANCE_RECONCILED: 'finance', BILLING_CHANGED: 'finance', INVOICE_RECONCILED: 'finance',
  INVOICE_PAYMENT_RECORDED: 'finance', INVOICE_VOIDED: 'finance',
  RECEIVABLE_CREATED: 'finance', RECEIVABLE_PAYMENT_RECORDED: 'finance',
  RECEIVABLE_CANCELLED: 'finance', SMS_DISPATCH_FAILED: 'provider',
  ROUTING_UNAVAILABLE: 'provider', SCAN_UNAVAILABLE: 'provider',
  MALWARE_DETECTED: 'quarantine', AUDIT_WRITE_FAILED: 'audit_failure',
} as const satisfies Record<string, Category>;

export function createMonitor(sink: Pick<typeof logger, 'info' | 'warn'>, now = () => performance.now()) {
  const windows = new Map<Category, { start: number; count: number; lastAlert: number }>();
  const activity = new Map<string, { start: number; count: number; lastAlert: number }>();
  return (action: string, requestId: string, actorId?: string | null, organizationId?: string | null) => {
    if (!Object.hasOwn(actions, action)) return;
    const category = actions[action as keyof typeof actions];
    const correlation = typeof requestId === 'string' &&
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId) ? requestId : undefined;
    const fields = { category, action, requestId: correlation };
    sink.info({ event: 'security.observed', ...fields });
    const time = now();
    const signal = action === 'ACCESS_DENIED' ? 'REPEATED_DENIAL'
      : action === 'INVOICE_PAYMENT_REFUNDED' || action === 'INVOICE_PAYMENT_REVERSED' ? 'PAYMENT_ADJUSTMENTS' : null;
    if (signal && actorId && (organizationId || signal === 'REPEATED_DENIAL')) {
      // Keep correlation keys in bounded process memory only, never in log fields.
      const key = JSON.stringify([organizationId ?? null, actorId, signal]);
      const bucket = activity.get(key) ?? { start: time, count: 0, lastAlert: -Infinity };
      if (time - bucket.start >= 60000) { bucket.start = time; bucket.count = 0; }
      activity.delete(key);
      if (activity.size >= 4096) activity.delete(activity.keys().next().value!);
      activity.set(key, bucket);
      if (++bucket.count >= (signal === 'REPEATED_DENIAL' ? 5 : 3) && time - bucket.lastAlert >= 60000) {
        bucket.lastAlert = time;
        sink.warn({ event: 'security.alert', ...fields, signal, count: bucket.count, severity: 'ticket',
          runbook: 'docs/security/SEC10.md' });
      }
    }
    const state = windows.get(category) ?? { start: time, count: 0, lastAlert: -Infinity };
    if (time - state.start >= 60000) {
      state.start = time;
      state.count = 0;
    }
    windows.set(category, state);
    if (++state.count >= thresholds[category] && time - state.lastAlert >= 60000) {
      state.lastAlert = time;
      sink.warn({ event: 'security.alert', ...fields, count: state.count,
        severity: category === 'audit_failure' || category === 'quarantine' ? 'page' : 'ticket',
        runbook: 'docs/security/SEC10.md' });
    }
  };
}

export const observe = createMonitor(logger);

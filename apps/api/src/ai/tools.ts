import type { Role } from '@freightos/contracts';
import { permits } from '../authorization';
import type { Database } from '../database';
import { redactSensitiveDataForRemote } from './safety';

export interface AssistantToolScope {
  organizationId: string;
  userId: string;
  role: Role;
}

export interface AssistantToolResult {
  toolsUsed: string[];
  factsForLocal: string[];
  factsForRemoteRedacted: string[];
  citations: string[];
  redactedAny: boolean;
}

/**
 * Deterministic, server-authorized, strictly READ-ONLY tools.
 * - Never executes mutations or accepts arbitrary LLM tool calls.
 * - Strictly enforces `scope.organizationId` and `permits(scope.role, permission)`.
 * - Redacts identifiers/PII before building context for remote Colab Ollama.
 */
export async function executeAuthorizedReadOnlyTools(params: {
  question: string;
  scope?: AssistantToolScope;
  db?: Database;
  listActiveExceptionCount?: (organizationId: string) => Promise<{ total: number; high: number }>;
}): Promise<AssistantToolResult> {
  const qTr = params.question.toLocaleLowerCase('tr-TR');
  const qAscii = params.question.toLowerCase();

  const toolsUsed: string[] = [];
  const factsForLocal: string[] = [];
  const citations: string[] = [];

  // 1. Always-safe non-secret system gates status
  toolsUsed.push('get_system_gates_status');
  factsForLocal.push(
    'Sistem kapıları: LIVE_DATA_PRODUCTION_GATE=false, ticari karar NO-GO, ödeme kapalı, otonom işlem kapalı, uzak AI deneysel ve yalnız sentetik veri içindir.',
  );
  citations.push('TOOL:get_system_gates_status');

  // 2. Deterministic CPIE policy tool
  if (/(cpie|maliyet|kar|kâr|fiyat|yakıt|toll|gişe|köprü|hesap)/i.test(qTr) || /cpie|cost|toll/i.test(qAscii)) {
    toolsUsed.push('get_cpie_policy_summary');
    factsForLocal.push(
      'CPIE kuralı: Deterministik Decimal.js hesabı; bilinmeyen maliyet asla 0 kabul edilmez; eksik bileşenli rotalar PARTIAL/UNAVAILABLE olur ve LOWEST_ECONOMIC_COST yarışından çıkarılır.',
    );
    citations.push('TOOL:get_cpie_policy_summary');
  }

  // 3. Role-gated finance access summary (no private amounts sent to remote!)
  if (
    params.scope
    && (/(finans|maliyet|cpie|viewer|driver|sürücü|yetki|rol|rbac|anlık görüntü|snapshot)/i.test(qTr)
      || /(finance|viewer|driver|rbac)/i.test(qAscii))
  ) {
    toolsUsed.push('get_finance_access_status');
    const canReadFinance = permits(params.scope.role, 'finance-read');
    const canEstimate = permits(params.scope.role, 'finance-estimate');
    if (canReadFinance || canEstimate) {
      let snapshotNote = '';
      if (params.db && canReadFinance) {
        try {
          const count = await params.db.marketEstimate.count({
            where: { organizationId: params.scope.organizationId },
          });
          snapshotNote = ` Aktif organizasyonda kayıtlı finansal tahmin sayısı: ${count}.`;
        } catch {
          snapshotNote = '';
        }
      }
      factsForLocal.push(
        `Yetki kontrolü (${params.scope.role}): finance-read=${canReadFinance ? 'İZİNLİ' : 'KISITLI'}, finance-estimate=${canEstimate ? 'İZİNLİ' : 'KISITLI'}.${snapshotNote} VIEWER ve DRIVER finansal anlık görüntü oluşturamaz.`,
      );
    } else {
      factsForLocal.push(
        `Yetki kontrolü (${params.scope.role}): FINANCE_ACCESS_RESTRICTED — Bu rol finansal kayıt okuyamaz veya finansal anlık görüntü oluşturamaz.`,
      );
    }
    citations.push('TOOL:get_finance_access_status');
  }

  // 4. Tenant-scoped active exception counts (read-only aggregate only)
  if (
    params.scope
    && params.listActiveExceptionCount
    && /(istisna|gecik|eksik|belge|evrak|e-cmr|cmr|karantina|durum|özet)/i.test(qTr)
  ) {
    try {
      const counts = await params.listActiveExceptionCount(params.scope.organizationId);
      toolsUsed.push('get_tenant_exception_summary');
      factsForLocal.push(
        `Aktif organizasyon istisna özeti (salt okunur): toplam ${counts.total} aktif istisna (${counts.high} yüksek öncelikli). Hiçbiri otomatik kapatılmadı.`,
      );
      citations.push('TOOL:get_tenant_exception_summary');
    } catch {
      // Fail safely without leaking internals
    }
  }

  // 5. Tenant-scoped routing coverage aggregate (counts only, zero fabricated distances/tolls)
  if (
    params.scope
    && params.db
    && /(rota|mesafe|kapsam|snapshot|partial|unavailable|tamam)/i.test(qTr)
  ) {
    try {
      const rows = await params.db.routeSnapshot.findMany({
        where: { organizationId: params.scope.organizationId },
        select: { routeStatus: true },
        take: 200,
      });
      const counts = { COMPLETE: 0, PARTIAL: 0, UNAVAILABLE: 0 };
      for (const r of rows) {
        if (r.routeStatus === 'COMPLETE') counts.COMPLETE += 1;
        else if (r.routeStatus === 'PARTIAL') counts.PARTIAL += 1;
        else if (r.routeStatus === 'UNAVAILABLE') counts.UNAVAILABLE += 1;
      }
      toolsUsed.push('get_routing_coverage_summary');
      factsForLocal.push(
        `Aktif organizasyon rota kapsamı özeti (son ${rows.length} kayıt): COMPLETE=${counts.COMPLETE}, PARTIAL=${counts.PARTIAL}, UNAVAILABLE=${counts.UNAVAILABLE}.`,
      );
      citations.push('TOOL:get_routing_coverage_summary');
    } catch {
      // Fail safely without leaking internals
    }
  }

  let redactedAny = false;
  const factsForRemoteRedacted = factsForLocal.map(fact => {
    const res = redactSensitiveDataForRemote(fact);
    if (res.changed) redactedAny = true;
    return res.redacted;
  });

  return {
    toolsUsed,
    factsForLocal,
    factsForRemoteRedacted,
    citations,
    redactedAny,
  };
}

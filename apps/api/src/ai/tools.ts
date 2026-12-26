import type { Role } from '@freightos/contracts';
import { permits, type Permission } from '../authorization';
import type { Database } from '../database';
import { redactSensitiveDataForRemote } from './safety';

/**
 * Canonical RouteSnapshot.routeStatus values matching `packages/contracts/src/routing.ts`.
 */
export const CANONICAL_ROUTE_STATUSES = [
  'OK',
  'PARTIAL',
  'UNAVAILABLE',
  'PROVIDER_UNCONFIGURED',
  'AMBIGUOUS_LOCATION',
  'BUDGET_EXHAUSTED',
] as const;

export type CanonicalRouteStatus = (typeof CANONICAL_ROUTE_STATUSES)[number];

export interface AssistantToolScope {
  organizationId: string;
  userId: string;
  role: Role;
}

export interface AssistantToolResult {
  toolsUsed: string[];
  deniedTools: string[];
  factsForLocal: string[];
  citations: string[];
}

const TOOL_REQUIRED_PERMISSION = {
  get_system_gates_status: 'trust-self',
  get_cpie_policy_summary: 'trust-self',
  get_finance_access_status: 'read',
  get_tenant_exception_summary: 'read',
  get_routing_coverage_summary: 'read',
} as const satisfies Record<string, Permission>;

type ReadOnlyToolName = keyof typeof TOOL_REQUIRED_PERMISSION;

function authorizeTool(toolName: ReadOnlyToolName, scope?: AssistantToolScope): boolean {
  if (!scope) {
    return TOOL_REQUIRED_PERMISSION[toolName] === 'trust-self';
  }
  return permits(scope.role, TOOL_REQUIRED_PERMISSION[toolName]);
}

export function aggregateCanonicalRouteStatuses(
  rows: ReadonlyArray<{ routeStatus: string }>,
): Record<CanonicalRouteStatus | 'UNKNOWN_OTHER', number> {
  const counts: Record<CanonicalRouteStatus | 'UNKNOWN_OTHER', number> = {
    OK: 0,
    PARTIAL: 0,
    UNAVAILABLE: 0,
    PROVIDER_UNCONFIGURED: 0,
    AMBIGUOUS_LOCATION: 0,
    BUDGET_EXHAUSTED: 0,
    UNKNOWN_OTHER: 0,
  };
  const canonicalSet = new Set<string>(CANONICAL_ROUTE_STATUSES);
  for (const row of rows) {
    if (canonicalSet.has(row.routeStatus)) {
      counts[row.routeStatus as CanonicalRouteStatus] += 1;
    } else {
      counts.UNKNOWN_OTHER += 1;
    }
  }
  return counts;
}

/**
 * Deterministic, server-authorized, strictly READ-ONLY LOCAL tools.
 * - Every tool checks its explicit required permission via `permits(scope.role, perm)`.
 * - Route coverage uses canonical enums and deterministic ordering (`createdAt DESC, id DESC`).
 * - Tool outputs are NEVER transmitted to remote Colab Ollama (AI-AUD-01).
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
  const deniedTools: string[] = [];
  const factsForLocal: string[] = [];
  const citations: string[] = [];

  // 1. Non-secret system gates status (requires `trust-self`)
  if (authorizeTool('get_system_gates_status', params.scope)) {
    toolsUsed.push('get_system_gates_status');
    factsForLocal.push(
      'Sistem kapıları: LIVE_DATA_PRODUCTION_GATE=false, AI_REMOTE_PRODUCTION_GATE=false, ticari karar NO-GO, ödeme kapalı, otonom işlem kapalı.',
    );
    citations.push('TOOL:get_system_gates_status');
  } else {
    deniedTools.push('get_system_gates_status');
  }

  // 2. Deterministic CPIE policy tool (requires `trust-self`)
  if (/(cpie|maliyet|kar|kâr|fiyat|yakıt|toll|gişe|köprü|hesap)/i.test(qTr) || /cpie|cost|toll/i.test(qAscii)) {
    if (authorizeTool('get_cpie_policy_summary', params.scope)) {
      toolsUsed.push('get_cpie_policy_summary');
      factsForLocal.push(
        'CPIE kuralı: Deterministik Decimal.js hesabı; bilinmeyen maliyet asla 0 kabul edilmez; eksik bileşenli rotalar PARTIAL/UNAVAILABLE olur ve LOWEST_ECONOMIC_COST yarışından çıkarılır.',
      );
      citations.push('TOOL:get_cpie_policy_summary');
    } else {
      deniedTools.push('get_cpie_policy_summary');
    }
  }

  // 3. Role-gated finance access summary (explicit `read` + `finance-read` check)
  if (
    params.scope
    && (/(finans|maliyet|cpie|viewer|driver|sürücü|yetki|rol|rbac|anlık görüntü|snapshot)/i.test(qTr)
      || /(finance|viewer|driver|rbac)/i.test(qAscii))
  ) {
    if (!authorizeTool('get_finance_access_status', params.scope)) {
      deniedTools.push('get_finance_access_status');
      factsForLocal.push(
        `Yetki kontrolü (${params.scope.role}): TOOL_ACCESS_DENIED (read/finance-read) — Bu rol finansal verilere erişemez ve finansal anlık görüntü oluşturamaz.`,
      );
    } else {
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
  }

  // 4. Tenant-scoped active exception counts (explicit `read` check)
  if (
    params.scope
    && params.listActiveExceptionCount
    && /(istisna|gecik|eksik|belge|evrak|e-cmr|cmr|karantina|durum|özet)/i.test(qTr)
  ) {
    if (!authorizeTool('get_tenant_exception_summary', params.scope)) {
      deniedTools.push('get_tenant_exception_summary');
    } else {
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
  }

  // 5. Tenant-scoped routing coverage aggregate (canonical enums + deterministic order + explicit `read` check)
  if (
    params.scope
    && params.db
    && /(rota|mesafe|kapsam|snapshot|partial|unavailable|ok|tamam)/i.test(qTr)
  ) {
    if (!authorizeTool('get_routing_coverage_summary', params.scope)) {
      deniedTools.push('get_routing_coverage_summary');
    } else {
      try {
        const rows = await params.db.routeSnapshot.findMany({
          where: { organizationId: params.scope.organizationId },
          select: { id: true, routeStatus: true, createdAt: true },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: 200,
        });
        const counts = aggregateCanonicalRouteStatuses(rows);
        toolsUsed.push('get_routing_coverage_summary');
        const orderedSummary = CANONICAL_ROUTE_STATUSES.map(k => `${k}=${counts[k]}`).join(', ');
        const otherPart = counts.UNKNOWN_OTHER > 0 ? `, UNKNOWN_OTHER=${counts.UNKNOWN_OTHER}` : '';
        factsForLocal.push(
          `Aktif organizasyon rota kapsamı özeti (son ${rows.length} kayıt, createdAt DESC/id DESC): ${orderedSummary}${otherPart}.`,
        );
        citations.push('TOOL:get_routing_coverage_summary');
      } catch {
        // Fail safely without leaking internals
      }
    }
  }

  return {
    toolsUsed,
    deniedTools,
    factsForLocal: factsForLocal.map(f => redactSensitiveDataForRemote(f).redacted),
    citations,
  };
}

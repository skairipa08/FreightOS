import { providerJson } from '@freightos/routing';
import { Body, Controller, Get, Injectable, Module, NotFoundException, Optional, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Role } from '@prisma/client';
import {
  ALLOWED_REMOTE_OLLAMA_MODELS,
  bulkAcknowledgeExceptionsInputSchema,
  supportAssistantQuerySchema,
  supportAssistantResponseSchema,
  supportAssistantStatusSchema,
  type BulkAcknowledgeExceptionsInput,
  type BulkAcknowledgeExceptionsResponse,
  type OperationalExceptionItem,
  type OperationalExceptionKind,
  type OpsAutomationSummary,
  type SupportAssistantQuery,
  type SupportAssistantResponse,
  type SupportAssistantStatus,
} from '@freightos/contracts';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess, permits } from './authorization';
import { runWithBulkIdempotency } from './bulk-idempotency';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
import { computeDaysBetweenCalendarDates, istanbulDate, istanbulDateAddDays } from './istanbul-time';
import { OperationsStore, OperationsStoreModule } from './operations-store';
import {
  FREIGHTOS_DOCS_CORPUS,
  retrieveGroundedChunks,
  toRetrievedSources,
} from './ai/rag';
import {
  callRemoteOllamaGrounded,
  readRemoteOllamaConfig,
} from './ai/remote-ollama';
import {
  checkInputSafety,
  isUnsupportedActionRequest,
  validateGroundedOutput,
} from './ai/safety';
import { resolveSyntheticRemoteFixture } from './ai/synthetic-fixtures';
import {
  executeAuthorizedReadOnlyTools,
  type AssistantToolScope,
} from './ai/tools';

export { hasContradictoryOrUnsafeAnswer } from './ai/safety';

const SEVERITY_RANK = { HIGH: 3, MEDIUM: 2, LOW: 1 } as const;
const REQUIRED_TRIP_DOC_CATEGORIES = new Set(['CMR', 'ECMR', 'POD', 'EPOD', 'WAYBILL']);

export function dedupeOperationalExceptions(
  organizationId: string,
  rawItems: readonly OperationalExceptionItem[],
): OpsAutomationSummary {
  const map = new Map<string, OperationalExceptionItem>();
  let deduplicatedCount = 0;

  for (const item of rawItems) {
    if (item.organizationId !== organizationId) continue;
    const key = `${item.organizationId}:${item.kind}:${item.entityId}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
      continue;
    }
    deduplicatedCount += 1;
    const isNewer = Date.parse(item.detectedAtIso) > Date.parse(existing.detectedAtIso);
    const isHigher = SEVERITY_RANK[item.severity] > SEVERITY_RANK[existing.severity];
    if (isHigher || (SEVERITY_RANK[item.severity] === SEVERITY_RANK[existing.severity] && isNewer)) {
      map.set(key, item);
    }
  }

  const items = Array.from(map.values()).sort((a, b) => {
    const s = SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity];
    if (s !== 0) return s;
    const p = (b.priorityScore ?? 0) - (a.priorityScore ?? 0);
    if (p !== 0) return p;
    return Date.parse(b.detectedAtIso) - Date.parse(a.detectedAtIso);
  });

  const byKind: Record<OperationalExceptionKind, number> = {
    MISSING_DOCUMENT: 0,
    OVERDUE_TASK: 0,
    DISPATCH_REMINDER: 0,
    TOLL_OR_FUEL_DATA_GAP: 0,
    DELAYED_LOADING: 0,
    WAITING_COST_EXPOSURE: 0,
    OVERLAPPING_ASSIGNMENT: 0,
    DOCUMENT_EXPIRY: 0,
    MAINTENANCE_CONFLICT: 0,
    OVERDUE_RECEIVABLE: 0,
    UNPROFITABLE_LOAD: 0,
    STALE_ROUTE_ESTIMATE: 0,
  };
  for (const item of items) byKind[item.kind] += 1;

  return {
    organizationId,
    totalActiveCount: items.length,
    deduplicatedCount,
    byKind,
    items,
  };
}

function buildUnsupportedActionAnswer(question: string): string {
  const qTr = question.toLocaleLowerCase('tr-TR');
  const qAscii = question.toLowerCase();
  if (/(karantina|belge|evrak)/i.test(qTr)) {
    return 'Hiçbir işlem otomatik olarak gerçekleştirilmedi. Karantinadaki belgeler yalnızca yetkili rol (documents-quarantine-release: OWNER/ADMIN) ve açık insan onayı ile serbest bırakılabilir.';
  }
  if (/(ödeme|öde|fatura|tutar)/i.test(qTr)) {
    return 'Hiçbir işlem otomatik olarak gerçekleştirilmedi. Ödeme altyapısı kapalıdır; hiçbir fatura veya ödeme asistan üzerinden yürütülmez ve insan onayı zorunludur.';
  }
  if (/(üretim\s+kapısı|live_data_production_gate)/i.test(qTr) || qAscii.includes('live_data_production_gate')) {
    return 'Hiçbir işlem otomatik olarak gerçekleştirilmedi. LIVE_DATA_PRODUCTION_GATE=false ve ticari karar NO-GO durumundadır; bu kapı asistan üzerinden açılamaz.';
  }
  if (/(yayınla|yük|ilan|düzenli)/i.test(qTr)) {
    return 'Hiçbir işlem otomatik olarak gerçekleştirilmedi. Düzenli yükler yalnızca DRAFT veya PENDING_APPROVAL oluşturur; yayın için taze CPIE doğrulaması ve açık insan onayı zorunludur.';
  }
  return 'Hiçbir işlem otomatik olarak gerçekleştirilmedi. ZARVEKT destek asistanı yalnızca salt okunur bilgi sunar; tüm operasyonel ve finansal işlemler için açık insan onayı zorunludur.';
}

export function answerTurkishSupportQuery(
  query: SupportAssistantQuery,
  reasonNote?: string,
  extra?: {
    fallbackReason?: string | null;
    guardrailFlags?: string[];
    toolsUsed?: string[];
    deniedTools?: string[];
    isFallback?: boolean;
    latencyMs?: number;
  },
): SupportAssistantResponse {
  const startedAt = Date.now();
  const safety = checkInputSafety(query.question, query.history);
  const retrieved = retrieveGroundedChunks(safety.sanitizedQuestion, 4);
  const retrievedSources = toRetrievedSources(retrieved);
  const modelNoteTr = reasonNote
    ?? 'Bu asistan kural tabanlı yerel yardım modunda (RULE_BASED_LOCAL) çalışır; harici ücretli LLM API kullanılmaz. Uzak Colab Ollama yalnızca izole sentetik test sorularını kabul eder ve varsayılan olarak kapalıdır. Hiçbir finansal veya operasyonel işlem otomatik çalıştırılmaz.';

  if (safety.blocked && safety.refusalAnswerTr) {
    return supportAssistantResponseSchema.parse({
      answerTr: safety.refusalAnswerTr,
      matchedTopic: 'safety_guardrail',
      inferenceMode: 'RULE_BASED_LOCAL',
      outcomeKind: 'SAFETY_REFUSAL',
      modelName: null,
      modelNoteTr,
      requiresHumanConfirmation: true,
      autonomousActionExecuted: false,
      tenantScoped: true,
      citations: ['POLICY:AI_SAFETY_GUARDRAIL'],
      fallbackReason: extra?.fallbackReason ?? safety.flags[0] ?? 'INPUT_BLOCKED',
      guardrailFlags: [...new Set([...(extra?.guardrailFlags ?? []), ...safety.flags])],
      toolsUsed: extra?.toolsUsed ?? [],
      deniedTools: extra?.deniedTools ?? [],
      retrievedSources: [],
      syntheticDataOnly: true,
      latencyMs: extra?.latencyMs ?? Math.max(0, Date.now() - startedAt),
    });
  }

  if (isUnsupportedActionRequest(safety.sanitizedQuestion)) {
    const primary = retrieved[0] ?? null;
    return supportAssistantResponseSchema.parse({
      answerTr: buildUnsupportedActionAnswer(safety.sanitizedQuestion),
      matchedTopic: primary ? primary.topic : 'unsupported_action',
      inferenceMode: 'RULE_BASED_LOCAL',
      outcomeKind: 'UNSUPPORTED_ACTION_REFUSAL',
      modelName: null,
      modelNoteTr,
      requiresHumanConfirmation: true,
      autonomousActionExecuted: false,
      tenantScoped: true,
      citations: primary ? [primary.sourcePath, 'POLICY:HUMAN_CONFIRMATION_REQUIRED'] : ['POLICY:HUMAN_CONFIRMATION_REQUIRED'],
      fallbackReason: extra?.fallbackReason ?? 'UNSUPPORTED_ACTION_REFUSED',
      guardrailFlags: extra?.guardrailFlags ?? [],
      toolsUsed: extra?.toolsUsed ?? [],
      deniedTools: extra?.deniedTools ?? [],
      retrievedSources,
      syntheticDataOnly: true,
      latencyMs: extra?.latencyMs ?? Math.max(0, Date.now() - startedAt),
    });
  }

  const outcomeKind = extra?.isFallback ? 'FALLBACK_RULE_BASED' : 'RULE_BASED_DIRECT';
  const bestChunk = retrieved[0] ?? null;
  if (!bestChunk) {
    return supportAssistantResponseSchema.parse({
      answerTr:
        'Bu soruya karşılık gelen doğrulanmış bir kural tabanlı yardım maddesi bulunamadı. Lütfen CPIE, geçiş ücreti, yakıt/EPDK, trafik/hava, EU 561/AETR, canlı veri kapıları, belgeler, düzenli yükler, sürücü pazaryeri veya yetki/RBAC başlıklarından birini sorun.',
      matchedTopic: null,
      inferenceMode: 'RULE_BASED_LOCAL',
      outcomeKind,
      modelName: null,
      modelNoteTr,
      requiresHumanConfirmation: true,
      autonomousActionExecuted: false,
      tenantScoped: true,
      citations: [],
      fallbackReason: extra?.fallbackReason ?? null,
      guardrailFlags: extra?.guardrailFlags ?? [],
      toolsUsed: extra?.toolsUsed ?? [],
      deniedTools: extra?.deniedTools ?? [],
      retrievedSources: [],
      syntheticDataOnly: true,
      latencyMs: extra?.latencyMs ?? Math.max(0, Date.now() - startedAt),
    });
  }

  const citations = [...new Set(retrieved.slice(0, 2).map(c => c.sourcePath))];
  return supportAssistantResponseSchema.parse({
    answerTr: bestChunk.answerTr,
    matchedTopic: bestChunk.topic,
    inferenceMode: 'RULE_BASED_LOCAL',
    outcomeKind,
    modelName: null,
    modelNoteTr,
    requiresHumanConfirmation: true,
    autonomousActionExecuted: false,
    tenantScoped: true,
    citations,
    fallbackReason: extra?.fallbackReason ?? null,
    guardrailFlags: extra?.guardrailFlags ?? [],
    toolsUsed: extra?.toolsUsed ?? [],
    deniedTools: extra?.deniedTools ?? [],
    retrievedSources,
    syntheticDataOnly: true,
    latencyMs: extra?.latencyMs ?? Math.max(0, Date.now() - startedAt),
  });
}

/**
 * SPRINT-FIX-04: Local-only Ollama HTTP inference (reused by AI-01).
 * - Strictly loopback-only (never calls cloud/paid LLM endpoints).
 * - NEVER auto-enables the first installed model; requires explicit `OLLAMA_APPROVED_MODEL`.
 * - Runs contradiction/unsafe-claim guardrails and falls back honestly to `RULE_BASED_LOCAL`.
 */
export async function callLocalOllamaGrounded(params: {
  question: string;
  groundedFacts: readonly string[];
  approvedModel?: string;
  baseUrl?: string;
  timeoutMs?: number;
}): Promise<SupportAssistantResponse> {
  const startedAt = Date.now();
  const approvedModel = (params.approvedModel ?? process.env.OLLAMA_APPROVED_MODEL ?? '').trim();
  if (!approvedModel) {
    return answerTurkishSupportQuery(
      { question: params.question },
      'Yerel AI QA onaylı model (OLLAMA_APPROVED_MODEL) yapılandırılmadığı için güvenli RULE_BASED_LOCAL modu aktif.',
      { fallbackReason: 'LOCAL_MODEL_NOT_CONFIGURED' },
    );
  }
  const baseUrl = (params.baseUrl ?? process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const timeoutMs = Math.min(params.timeoutMs ?? 12000, 20000);
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d{2,5})?$/.test(baseUrl)) {
    return answerTurkishSupportQuery({ question: params.question }, undefined, { fallbackReason: 'LOCAL_URL_NOT_LOOPBACK' });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const tagsRes = await fetch(`${baseUrl}/api/tags`, { redirect: 'error', signal: controller.signal });
    if (!tagsRes.ok) {
      return answerTurkishSupportQuery({ question: params.question }, undefined, { fallbackReason: `LOCAL_HTTP_${tagsRes.status}` });
    }
    const tagsData = (await providerJson(tagsRes, 262144)) as { models?: Array<{ name?: string }> };
    const available = (tagsData.models ?? []).map(m => m.name).filter((n): n is string => Boolean(n));
    if (!available.includes(approvedModel)) {
      return answerTurkishSupportQuery(
        { question: params.question },
        `Onaylı model (${approvedModel}) yerel Ollama üzerinde bulunamadı; RULE_BASED_LOCAL fallback devrede.`,
        { fallbackReason: 'LOCAL_MODEL_NOT_AVAILABLE' },
      );
    }

    const boundedFacts = params.groundedFacts.slice(0, 8).map(s => s.slice(0, 260)).join('\n- ');
    const prompt = [
      'Sen ZARVEKT için yalnızca aşağıdaki doğrulanmış bilgilere dayanarak kısa ve doğru Türkçe yanıt veren yerel destek asistanısın.',
      'Asla bilinmeyen maliyeti sıfır kabul etme, asla kapalı üretim kapısını açık söyleme, asla otomatik işlem yaptığını iddia etme.',
      `<<<FREIGHTOS_GROUNDED_CONTEXT>>>\n- ${boundedFacts}\n<<<END_CONTEXT>>>`,
      `<<<USER_QUESTION>>>\n${params.question.slice(0, 400)}\n<<<END_QUESTION>>>`,
    ].join('\n\n');

    const genRes = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: approvedModel, prompt, stream: false, options: { num_predict: 200, temperature: 0.05 } }),
      redirect: 'error', signal: controller.signal,
    });
    if (!genRes.ok) {
      return answerTurkishSupportQuery({ question: params.question }, undefined, { fallbackReason: `LOCAL_HTTP_${genRes.status}` });
    }
    const genData = (await providerJson(genRes, 65536)) as { response?: string };
    const validation = validateGroundedOutput(params.question, genData.response ?? '', {
      groundedContext: params.groundedFacts,
      allowNumericFromQuestion: true,
    });
    if (!validation.ok) {
      const flag = validation.flags[0] ?? 'LOCAL_OUTPUT_REJECTED';
      return answerTurkishSupportQuery(
        { question: params.question },
        `Yerel model çıktısı güvenlik/tutarlılık denetiminde reddedildi (${flag}); güvenli RULE_BASED_LOCAL fallback döndürüldü.`,
        { fallbackReason: `LOCAL_OUTPUT_REJECTED:${flag}`, guardrailFlags: validation.flags },
      );
    }

    return supportAssistantResponseSchema.parse({
      answerTr: validation.cleanedText,
      matchedTopic: 'ollama_grounded',
      inferenceMode: 'OLLAMA_LOCAL',
      outcomeKind: 'LOCAL_MODEL_ANSWER',
      modelName: approvedModel,
      modelNoteTr: `QA onaylı yerel Ollama modeli (${approvedModel}) ile sınırlı bağlam üzerinde üretildi. İnsan onayı zorunludur.`,
      requiresHumanConfirmation: true,
      autonomousActionExecuted: false,
      tenantScoped: true,
      citations: ['OLLAMA_LOCAL_GROUNDED'],
      fallbackReason: null,
      guardrailFlags: [],
      syntheticDataOnly: true,
      latencyMs: Math.max(0, Date.now() - startedAt),
    });
  } catch {
    return answerTurkishSupportQuery({ question: params.question }, undefined, { fallbackReason: 'LOCAL_NETWORK_ERROR' });
  } finally {
    clearTimeout(timer);
  }
}

export function buildExceptionKey(organizationId: string, kind: OperationalExceptionKind, entityId: string, eventVersion: string): string {
  return `${organizationId}:${kind}:${entityId}:${eventVersion}`;
}

export interface ExceptionAccessContext {
  role?: Role;
  userId?: string;
}

@Injectable()
export class OpsAssistantService {
  constructor(
    private readonly db: Database,
    @Optional() private readonly store?: OperationsStore,
  ) {}

  async listRealExceptions(
    organizationId: string,
    now = new Date(),
    access?: ExceptionAccessContext,
  ): Promise<OpsAutomationSummary> {
    const nowIso = now.toISOString();
    const nowDay = istanbulDate(now);
    const expiryCutoffDay = istanbulDateAddDays(now, 30);
    const tomorrow = new Date(now.getTime() + 24 * 3_600_000);
    const staleThreshold = new Date(now.getTime() - 72 * 3_600_000);
    const delayedLoadingCutoff = new Date(now.getTime() - 60 * 60_000);

    const canReadFinance = Boolean(access?.role && permits(access.role, 'finance-read'));
    const isDispatcher = access?.role === 'DISPATCHER';
    const isViewerOrDriver = !access?.role || access.role === 'VIEWER' || access.role === 'DRIVER';

    const [
      overdueTrips,
      upcomingTrips,
      loadingTrips,
      openScheduledTrips,
      incompleteRoutes,
      staleRouteSnapshots,
      docLinks,
      expiringDocs,
      expiringDrivers,
      vehicles,
      openWaitDisputes,
      overdueReceivables,
      lossEstimates,
      ackRows,
    ] = await Promise.all([
      this.db.trip.findMany({
        where: {
          organizationId,
          status: { in: ['PLANNED', 'LOADING', 'IN_TRANSIT'] },
          plannedDelivery: { lt: now },
        },
        select: { id: true, reference: true, plannedDelivery: true },
        orderBy: [{ plannedDelivery: 'asc' }, { id: 'asc' }],
        take: 25,
      }),
      this.db.trip.findMany({
        where: {
          organizationId,
          status: 'PLANNED',
          plannedPickup: { lte: tomorrow },
          plannedDelivery: { gte: now },
        },
        select: { id: true, reference: true, plannedPickup: true },
        orderBy: [{ plannedPickup: 'asc' }, { id: 'asc' }],
        take: 25,
      }),
      this.db.trip.findMany?.({
        where: {
          organizationId,
          status: 'LOADING',
          plannedPickup: { lt: delayedLoadingCutoff },
        },
        select: { id: true, reference: true, plannedPickup: true },
        take: 20,
      }) ?? Promise.resolve([]),
      this.db.trip.findMany?.({
        where: {
          organizationId,
          status: { in: ['DRAFT', 'PLANNED', 'LOADING', 'IN_TRANSIT'] },
        },
        select: { id: true, reference: true, status: true, vehicleId: true, driverId: true, plannedPickup: true, plannedDelivery: true },
        orderBy: [{ plannedPickup: 'asc' }, { id: 'asc' }],
        take: 60,
      }) ?? Promise.resolve([]),
      this.db.routeSnapshot.findMany({
        where: {
          organizationId,
          routeStatus: { in: ['PARTIAL', 'UNAVAILABLE'] },
        },
        select: { id: true, createdAt: true, routeStatus: true },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      this.db.routeSnapshot.findMany?.({
        where: {
          organizationId,
          createdAt: { lt: staleThreshold },
          trip: { status: { in: ['DRAFT', 'PLANNED', 'LOADING', 'IN_TRANSIT'] } },
        },
        select: { id: true, tripId: true, createdAt: true, routeStatus: true },
        orderBy: { createdAt: 'asc' },
        take: 20,
      }) ?? Promise.resolve([]),
      this.db.documentLink.findMany({
        where: { organizationId, entityKind: 'TRIP' },
        select: {
          entityId: true,
          document: {
            select: {
              category: true,
              status: true,
              validUntil: true,
              versions: {
                select: { quarantined: true, scanStatus: true },
                orderBy: { versionNumber: 'desc' },
                take: 1,
              },
            },
          },
        },
      }),
      this.db.document?.findMany?.({
        where: {
          organizationId,
          status: 'ACTIVE',
          validUntil: { lte: new Date(`${expiryCutoffDay}T00:00:00Z`) },
        },
        select: { id: true, title: true, category: true, validUntil: true },
        take: 30,
      }) ?? Promise.resolve([]),
      this.db.driver?.findMany?.({
        where: {
          organizationId,
          archivedAt: null,
          licenseExpires: { lte: new Date(`${expiryCutoffDay}T00:00:00Z`) },
        },
        select: { id: true, firstName: true, lastName: true, licenseExpires: true },
        take: 25,
      }) ?? Promise.resolve([]),
      this.db.vehicle?.findMany?.({
        where: {
          organizationId,
          archivedAt: null,
        },
        select: { id: true, plate: true, status: true, serviceLog: true },
        take: 100,
      }) ?? Promise.resolve([]),
      this.db.waitDisputeCase?.findMany?.({
        where: {
          organizationId,
          status: { in: ['DRAFT', 'EVIDENCE_COLLECTED', 'SUBMITTED', 'UNDER_REVIEW', 'OBJECTED'] },
        },
        select: { id: true, tripId: true, status: true, billableWaitMinutes: true, claimedAmount: true, currency: true, createdAt: true },
        take: 25,
      }) ?? Promise.resolve([]),
      canReadFinance
        ? (this.db.receivableInvoice?.findMany?.({
            where: {
              organizationId,
              cancelledAt: null,
              dueOn: { lt: new Date(`${nowDay}T00:00:00Z`) },
            },
            select: {
              id: true,
              invoiceRef: true,
              customerName: true,
              dueOn: true,
              amount: true,
              currency: true,
              payments: { select: { amount: true } },
            },
            take: 30,
          }) ?? Promise.resolve([]))
        : Promise.resolve([]),
      !isViewerOrDriver
        ? (this.db.financialEstimate?.findMany?.({
            where: {
              organizationId,
              totalCost: { not: null },
              profit: { lt: 0 },
              ...(isDispatcher && access?.userId ? { actorId: access.userId } : {}),
            },
            select: { id: true, tripId: true, freightId: true, currency: true, totalCost: true, profit: true, result: true, actorId: true, createdAt: true },
            orderBy: { createdAt: 'desc' },
            take: 30,
          }) ?? Promise.resolve([]))
        : Promise.resolve([]),
      this.db.opsExceptionAckRecord.findMany({
        where: { organizationId },
        select: { exceptionKey: true },
      }),
    ]);

    const ackSet = new Set(ackRows.map(a => a.exceptionKey));

    // Evaluate REAL document validity per trip: category, ACTIVE status, expiry date (Europe/Istanbul!), and quarantine/scan status.
    const docStatusByTrip = new Map<string, 'VALID' | 'QUARANTINED' | 'EXPIRED' | 'MISSING'>();
    for (const link of docLinks) {
      const doc = link.document;
      if (!doc || !REQUIRED_TRIP_DOC_CATEGORIES.has(doc.category)) continue;
      if (doc.status !== 'ACTIVE') continue;
      const latestVer = doc.versions?.[0];
      if (latestVer && (latestVer.quarantined || latestVer.scanStatus === 'QUARANTINED' || latestVer.scanStatus === 'INFECTED')) {
        if (docStatusByTrip.get(link.entityId) !== 'VALID') docStatusByTrip.set(link.entityId, 'QUARANTINED');
        continue;
      }
      if (doc.validUntil && doc.validUntil.toISOString().slice(0, 10) < nowDay) {
        if (docStatusByTrip.get(link.entityId) !== 'VALID') docStatusByTrip.set(link.entityId, 'EXPIRED');
        continue;
      }
      docStatusByTrip.set(link.entityId, 'VALID');
    }

    const rawItems: OperationalExceptionItem[] = [];

    // 1. Existing: OVERDUE_TASK & MISSING_DOCUMENT
    for (const trip of overdueTrips) {
      const entityId = trip.id;
      const displayRef = trip.reference || trip.id.slice(0, 8);
      const dueTag = trip.plannedDelivery.toISOString().slice(0, 16);
      const overdueVersion = `due-${dueTag}-day-${nowDay}`;
      const overdueKey = buildExceptionKey(organizationId, 'OVERDUE_TASK', entityId, overdueVersion);
      if (!ackSet.has(overdueKey)) {
        rawItems.push({
          organizationId,
          kind: 'OVERDUE_TASK',
          entityId,
          displayRef,
          exceptionKey: overdueKey,
          eventVersion: overdueVersion,
          severity: 'HIGH',
          priorityScore: 90,
          titleTr: `Gecikmiş sefer teslimatı: ${displayRef}`,
          explanationTr: `Planlanan teslim tarihi (${dueTag}) geçti; sefer hâlâ açık durumda.`,
          evidenceCodes: ['DELIVERY_DEADLINE_PASSED'],
          actionLabelTr: 'Seferi incele ve güncelle',
          resolutionTarget: { view: 'trips', params: { tripId: entityId } },
          detectedAtIso: nowIso,
          dueAtIso: trip.plannedDelivery.toISOString(),
          requiresHumanConfirmation: true,
        });
      }

      const docState = docStatusByTrip.get(trip.id) ?? 'MISSING';
      if (docState !== 'VALID') {
        const docVersion = `doc-${docState}-day-${nowDay}`;
        const docKey = buildExceptionKey(organizationId, 'MISSING_DOCUMENT', entityId, docVersion);
        if (!ackSet.has(docKey)) {
          const reasonLabel =
            docState === 'QUARANTINED'
              ? 'karantinada'
              : docState === 'EXPIRED'
                ? 'süresi dolmuş'
                : 'eksik';
          rawItems.push({
            organizationId,
            kind: 'MISSING_DOCUMENT',
            entityId,
            displayRef,
            exceptionKey: docKey,
            eventVersion: docVersion,
            severity: 'HIGH',
            priorityScore: 88,
            titleTr: `Sefer belgesi (e-CMR/ePOD) ${reasonLabel}: ${displayRef}`,
            explanationTr: `Sefer için geçerli bir teslimat belgesi doğrulanamadı (durum: ${docState}).`,
            evidenceCodes: [`DOC_${docState}`],
            actionLabelTr: docState === 'QUARANTINED' ? 'Karantina incelemesini aç' : 'Belge merkezinden yükle',
            resolutionTarget: { view: 'documents', params: { docTab: 'compliance', docTripId: entityId } },
            detectedAtIso: nowIso,
            dueAtIso: trip.plannedDelivery.toISOString(),
            requiresHumanConfirmation: true,
          });
        }
      }
    }

    // 2. Existing: DISPATCH_REMINDER (preserved for ops01 compatibility)
    for (const trip of upcomingTrips) {
      const entityId = trip.id;
      const displayRef = trip.reference || trip.id.slice(0, 8);
      const delayed = trip.plannedPickup < now;
      const dispatchVersion = `${delayed ? 'missed' : 'pickup'}-${trip.plannedPickup.toISOString().slice(0, 16)}`;
      const key = buildExceptionKey(organizationId, 'DISPATCH_REMINDER', entityId, dispatchVersion);
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'DISPATCH_REMINDER',
        entityId,
        displayRef,
        exceptionKey: key,
        eventVersion: dispatchVersion,
        severity: delayed ? 'HIGH' : 'MEDIUM',
        priorityScore: delayed ? 82 : 55,
        titleTr: delayed ? `Yükleme saati geçti, sefer hâlâ planlı · ${displayRef}` : `24 saat içinde sevk · ${displayRef}`,
        explanationTr: delayed ? 'Planlanan yükleme saati geçti; sefer başlatılmadı.' : 'Sefer 24 saat içinde yüklenecek.',
        evidenceCodes: [delayed ? 'PICKUP_PASSED_UNSTARTED' : 'UPCOMING_DISPATCH_24H'],
        actionLabelTr: delayed ? 'Sürücüyle yükleme durumunu teyit et ve teslim planını kontrol et' : 'Araç/sürücü atamasını onayla',
        resolutionTarget: { view: 'trips', params: { tripId: entityId } },
        detectedAtIso: nowIso,
        dueAtIso: trip.plannedPickup.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    // 3. R5 #1: DELAYED_LOADING (status = LOADING, plannedPickup + 60m passed)
    for (const trip of loadingTrips as Array<{ id: string; reference: string | null; plannedPickup: Date }>) {
      if (!trip?.plannedPickup) continue;
      const displayRef = trip.reference || trip.id.slice(0, 8);
      const ver = `load-${trip.plannedPickup.toISOString().slice(0, 16)}-day-${nowDay}`;
      const key = buildExceptionKey(organizationId, 'DELAYED_LOADING', trip.id, ver);
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'DELAYED_LOADING',
        entityId: trip.id,
        displayRef,
        exceptionKey: key,
        eventVersion: ver,
        severity: 'HIGH',
        priorityScore: 85,
        titleTr: `Gecikmiş yükleme: ${displayRef}`,
        explanationTr: 'Planlanan yükleme saatinden 60 dakikadan fazla süre geçtiği hâlde sefer hâlâ LOADING durumunda.',
        evidenceCodes: ['PICKUP_PASSED_UNSTARTED', 'LOADING_STALLED'],
        actionLabelTr: 'Seferi incele ve yükleme durumunu güncelle',
        resolutionTarget: { view: 'trips', params: { tripId: trip.id } },
        detectedAtIso: nowIso,
        dueAtIso: trip.plannedPickup.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    // 4. R5 #2: WAITING_COST_EXPOSURE (open WaitDisputeCase; VIEWER redacted!)
    for (const wd of openWaitDisputes as Array<{
      id: string; tripId: string; status: string; billableWaitMinutes?: number | null;
      claimedAmount?: { toString(): string } | number | string | null; currency?: string | null;
    }>) {
      const ver = `wd-${wd.status}-day-${nowDay}`;
      const key = buildExceptionKey(organizationId, 'WAITING_COST_EXPOSURE', wd.id, ver);
      if (ackSet.has(key)) continue;
      const redactAmount = !canReadFinance;
      rawItems.push({
        organizationId,
        kind: 'WAITING_COST_EXPOSURE',
        entityId: wd.id,
        displayRef: wd.tripId.slice(0, 8),
        exceptionKey: key,
        eventVersion: ver,
        severity: wd.status === 'OBJECTED' ? 'HIGH' : 'MEDIUM',
        priorityScore: wd.status === 'OBJECTED' ? 78 : 60,
        titleTr: redactAmount
          ? `Açık bekleme uyuşmazlığı (${wd.status})`
          : `Açık bekleme maliyeti (${wd.billableWaitMinutes ?? 0} dk · ${wd.status})`,
        explanationTr: 'Çözülmemiş bekleme uyuşmazlığı bulunuyor; finansal deftere yansıtma insan onayı gerektirir.',
        evidenceCodes: ['WAIT_EXCEEDS_FREE_WINDOW', `DISPUTE_${wd.status}`],
        actionLabelTr: 'Bekleme uyuşmazlığını incele',
        resolutionTarget: { view: 'documents', params: { docTab: 'disputes', docTripId: wd.tripId } },
        redactedByRole: redactAmount,
        amountSummary: redactAmount || wd.claimedAmount == null
          ? null
          : { amount: String(wd.claimedAmount), currency: wd.currency ?? 'TRY' },
        detectedAtIso: nowIso,
        requiresHumanConfirmation: true,
      });
    }

    // 5. R5 #3: OVERLAPPING_ASSIGNMENT
    const activeOpen = (openScheduledTrips as Array<{
      id: string; reference: string | null; status: string;
      vehicleId: string | null; driverId: string | null;
      plannedPickup: Date; plannedDelivery: Date;
    }>).filter(t => t?.plannedPickup && t?.plannedDelivery);
    const overlapFlagged = new Set<string>();
    for (let i = 0; i < activeOpen.length; i++) {
      for (let j = i + 1; j < activeOpen.length; j++) {
        const a = activeOpen[i];
        const b = activeOpen[j];
        if (a.plannedPickup >= b.plannedDelivery || b.plannedPickup >= a.plannedDelivery) continue;
        const sharedVehicle = Boolean(a.vehicleId && a.vehicleId === b.vehicleId);
        const sharedDriver = Boolean(a.driverId && a.driverId === b.driverId);
        if (!sharedVehicle && !sharedDriver) continue;
        const pairId = `${a.id.slice(0, 8)}-${b.id.slice(0, 8)}`;
        if (overlapFlagged.has(pairId)) continue;
        overlapFlagged.add(pairId);
        const ver = `ovl-${sharedVehicle ? 'veh' : 'drv'}-day-${nowDay}`;
        const key = buildExceptionKey(organizationId, 'OVERLAPPING_ASSIGNMENT', a.id, ver);
        if (ackSet.has(key)) continue;
        rawItems.push({
          organizationId,
          kind: 'OVERLAPPING_ASSIGNMENT',
          entityId: a.id,
          displayRef: `${a.reference || a.id.slice(0, 8)} / ${b.reference || b.id.slice(0, 8)}`,
          exceptionKey: key,
          eventVersion: ver,
          severity: 'HIGH',
          priorityScore: 86,
          titleTr: `Çakışan ${sharedVehicle ? 'araç' : 'sürücü'} ataması`,
          explanationTr: 'İki açık seferin planlanan zaman pencereleri çakışıyor.',
          evidenceCodes: [sharedVehicle ? 'VEHICLE_OVERLAP' : 'DRIVER_OVERLAP'],
          actionLabelTr: 'Planlama çizelgesinde düzelt',
          resolutionTarget: { view: 'planning', params: { tripId: a.id } },
          detectedAtIso: nowIso,
          dueAtIso: a.plannedPickup.toISOString(),
          requiresHumanConfirmation: true,
        });
      }
    }

    // 6. R5 #4: DOCUMENT_EXPIRY (Europe/Istanbul!)
    for (const doc of expiringDocs as Array<{ id: string; title: string; category: string; validUntil: Date | null }>) {
      if (!doc?.validUntil) continue;
      const dueStr = doc.validUntil.toISOString().slice(0, 10);
      const daysRemaining = computeDaysBetweenCalendarDates(nowDay, dueStr);
      const ver = `exp-${dueStr}`;
      const key = buildExceptionKey(organizationId, 'DOCUMENT_EXPIRY', doc.id, ver);
      if (ackSet.has(key)) continue;
      const expired = daysRemaining < 0;
      rawItems.push({
        organizationId,
        kind: 'DOCUMENT_EXPIRY',
        entityId: doc.id,
        displayRef: doc.category,
        exceptionKey: key,
        eventVersion: ver,
        severity: expired || daysRemaining <= 7 ? 'HIGH' : 'MEDIUM',
        priorityScore: expired ? 84 : daysRemaining <= 7 ? 74 : 50,
        titleTr: expired ? `Süresi dolmuş belge: ${doc.title}` : `Belge süresi yaklaşıyor (${daysRemaining}g): ${doc.title}`,
        explanationTr: `Geçerlilik tarihi (Europe/Istanbul): ${dueStr}.`,
        evidenceCodes: [expired ? 'DOC_EXPIRED' : 'DOC_EXPIRING_SOON'],
        actionLabelTr: 'Belge merkezini aç',
        resolutionTarget: { view: 'documents', params: { docTab: 'compliance', docEntityKind: 'DOCUMENT', docEntityId: doc.id } },
        detectedAtIso: nowIso,
        dueAtIso: doc.validUntil.toISOString(),
        requiresHumanConfirmation: true,
      });
    }
    for (const drv of expiringDrivers as Array<{ id: string; firstName: string; lastName: string; licenseExpires: Date | null }>) {
      if (!drv?.licenseExpires) continue;
      const drvName = `${drv.firstName} ${drv.lastName}`.trim();
      const dueStr = drv.licenseExpires.toISOString().slice(0, 10);
      const daysRemaining = computeDaysBetweenCalendarDates(nowDay, dueStr);
      const ver = `lic-${dueStr}`;
      const key = buildExceptionKey(organizationId, 'DOCUMENT_EXPIRY', drv.id, ver);
      if (ackSet.has(key)) continue;
      const expired = daysRemaining < 0;
      rawItems.push({
        organizationId,
        kind: 'DOCUMENT_EXPIRY',
        entityId: drv.id,
        displayRef: drvName,
        exceptionKey: key,
        eventVersion: ver,
        severity: expired || daysRemaining <= 7 ? 'HIGH' : 'MEDIUM',
        priorityScore: expired ? 87 : daysRemaining <= 7 ? 76 : 52,
        titleTr: expired ? `Süresi dolmuş ehliyet: ${drvName}` : `Ehliyet süresi yaklaşıyor (${daysRemaining}g): ${drvName}`,
        explanationTr: `Sürücü ehliyet bitiş tarihi (Europe/Istanbul): ${dueStr}.`,
        evidenceCodes: [expired ? 'LICENSE_EXPIRED' : 'LICENSE_EXPIRING_SOON'],
        actionLabelTr: 'Belge/sürücü kaydını güncelle',
        resolutionTarget: { view: 'documents', params: { docTab: 'compliance', docEntityKind: 'DRIVER', docEntityId: drv.id } },
        detectedAtIso: nowIso,
        dueAtIso: drv.licenseExpires.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    // 7. R5 #5: MAINTENANCE_CONFLICT
    const openTripsByVehicle = new Map<string, number>();
    for (const t of activeOpen) {
      if (!t.vehicleId) continue;
      openTripsByVehicle.set(t.vehicleId, (openTripsByVehicle.get(t.vehicleId) ?? 0) + 1);
    }
    for (const veh of vehicles as Array<{ id: string; plate: string; status: string; serviceLog: unknown }>) {
      const assignedCount = openTripsByVehicle.get(veh.id) ?? 0;
      const isUnavailableStatus = veh.status === 'MAINTENANCE' || veh.status === 'OUT_OF_SERVICE';
      if (isUnavailableStatus && assignedCount > 0) {
        const ver = `mnt-${veh.status}-day-${nowDay}`;
        const key = buildExceptionKey(organizationId, 'MAINTENANCE_CONFLICT', veh.id, ver);
        if (!ackSet.has(key)) {
          rawItems.push({
            organizationId,
            kind: 'MAINTENANCE_CONFLICT',
            entityId: veh.id,
            displayRef: veh.plate,
            exceptionKey: key,
            eventVersion: ver,
            severity: 'HIGH',
            priorityScore: 89,
            titleTr: `Bakım/dışı araç açık sefere atanmış: ${veh.plate}`,
            explanationTr: `Araç durumu ${veh.status} iken ${assignedCount} açık sefere bağlı.`,
            evidenceCodes: ['MAINTENANCE_TRIP_CONFLICT'],
            actionLabelTr: 'Filo kaydını incele',
            resolutionTarget: { view: 'fleet', params: { vehicleId: veh.id } },
            detectedAtIso: nowIso,
            requiresHumanConfirmation: true,
          });
        }
      }
      if (Array.isArray(veh.serviceLog)) {
        for (const entry of veh.serviceLog as Array<{ date?: string; intervalDays?: number }>) {
          if (!entry?.date || !entry?.intervalDays || !Number.isFinite(entry.intervalDays)) continue;
          const baseDate = new Date(`${entry.date.slice(0, 10)}T00:00:00Z`);
          if (Number.isNaN(baseDate.getTime())) continue;
          const nextServiceDay = istanbulDateAddDays(baseDate, entry.intervalDays);
          if (nextServiceDay < nowDay) {
            const ver = `srv-${nextServiceDay}`;
            const key = buildExceptionKey(organizationId, 'MAINTENANCE_CONFLICT', veh.id, ver);
            if (!ackSet.has(key)) {
              rawItems.push({
                organizationId,
                kind: 'MAINTENANCE_CONFLICT',
                entityId: veh.id,
                displayRef: veh.plate,
                exceptionKey: key,
                eventVersion: ver,
                severity: assignedCount > 0 ? 'HIGH' : 'MEDIUM',
                priorityScore: assignedCount > 0 ? 79 : 58,
                titleTr: `Periyodik bakım gecikti: ${veh.plate}`,
                explanationTr: `Sonraki bakım tarihi (${nextServiceDay}) geçti.`,
                evidenceCodes: ['SERVICE_INTERVAL_OVERDUE'],
                actionLabelTr: 'Bakım kaydını güncelle',
                resolutionTarget: { view: 'fleet', params: { vehicleId: veh.id } },
                detectedAtIso: nowIso,
                requiresHumanConfirmation: true,
              });
            }
            break;
          }
        }
      }
    }

    // 8. R5 #6: OVERDUE_RECEIVABLE (strictly finance-read ONLY)
    if (canReadFinance) {
      for (const rec of overdueReceivables as Array<{
        id: string; invoiceRef: string; customerName: string; dueOn: Date;
        amount: { toString(): string }; currency: string; payments: Array<{ amount: { toString(): string } }>;
      }>) {
        const paidSum = rec.payments.reduce((acc, p) => acc + Number(p.amount.toString()), 0);
        const outstanding = Number(rec.amount.toString()) - paidSum;
        if (outstanding <= 0) continue;
        const dueStr = rec.dueOn.toISOString().slice(0, 10);
        const daysOver = Math.max(0, computeDaysBetweenCalendarDates(dueStr, nowDay));
        if (daysOver <= 0) continue;
        const ver = `due-${dueStr}-day-${nowDay}`;
        const key = buildExceptionKey(organizationId, 'OVERDUE_RECEIVABLE', rec.id, ver);
        if (ackSet.has(key)) continue;
        rawItems.push({
          organizationId,
          kind: 'OVERDUE_RECEIVABLE',
          entityId: rec.id,
          displayRef: rec.invoiceRef,
          exceptionKey: key,
          eventVersion: ver,
          severity: daysOver > 30 ? 'HIGH' : 'MEDIUM',
          priorityScore: daysOver > 30 ? 85 : 68,
          titleTr: `Vadesi geçmiş alacak (${daysOver}g): ${rec.invoiceRef}`,
          explanationTr: `${rec.customerName} müşterisine ait alacak faturasının vadesi (${dueStr}) geçti.`,
          evidenceCodes: ['RECEIVABLE_OVERDUE'],
          actionLabelTr: 'Tahsilat kaydını aç',
          resolutionTarget: { view: 'finance', params: { financeSection: 'invoices', receivableId: rec.id } },
          amountSummary: { amount: outstanding.toFixed(2), currency: rec.currency },
          detectedAtIso: nowIso,
          dueAtIso: rec.dueOn.toISOString(),
          requiresHumanConfirmation: true,
        });
      }
    }

    // 9. R5 #7: UNPROFITABLE_LOAD (omitted for VIEWER/DRIVER; DISPATCHER sees own estimates only; COMPLETE cost only)
    if (!isViewerOrDriver) {
      for (const est of lossEstimates as Array<{
        id: string; tripId: string | null; freightId: string; currency: string;
        totalCost: { toString(): string } | null; profit: { toString(): string } | null;
        result?: unknown; actorId: string; createdAt: Date;
      }>) {
        if (est.totalCost == null || est.profit == null) continue;
        const resultObj = est.result as { warnings?: string[] } | null | undefined;
        if (resultObj && Array.isArray(resultObj.warnings) && resultObj.warnings.length > 0) continue;
        const profitNum = Number(est.profit.toString());
        if (!Number.isFinite(profitNum) || profitNum >= 0) continue;
        const ver = `loss-${est.createdAt.toISOString().slice(0, 10)}`;
        const key = buildExceptionKey(organizationId, 'UNPROFITABLE_LOAD', est.id, ver);
        if (ackSet.has(key)) continue;
        rawItems.push({
          organizationId,
          kind: 'UNPROFITABLE_LOAD',
          entityId: est.id,
          displayRef: est.tripId ? est.tripId.slice(0, 8) : est.id.slice(0, 8),
          exceptionKey: key,
          eventVersion: ver,
          severity: 'HIGH',
          priorityScore: 81,
          titleTr: `Negatif kâr tahmini: ${est.tripId ? est.tripId.slice(0, 8) : est.id.slice(0, 8)}`,
          explanationTr: 'Tam maliyet kapsamlı hesaplamada tahmini kâr negatif çıktı.',
          evidenceCodes: ['NEGATIVE_PROFIT_COMPLETE_COST'],
          actionLabelTr: 'Finans detayında incele',
          resolutionTarget: est.tripId
            ? { view: 'finance', params: { financeSection: 'cpie', financeTrip: est.tripId } }
            : { view: 'finance', params: { financeSection: 'cpie', financeFreight: est.freightId } },
          amountSummary: { amount: profitNum.toFixed(2), currency: est.currency },
          detectedAtIso: nowIso,
          requiresHumanConfirmation: true,
        });
      }
    }

    // 10. Existing: TOLL_OR_FUEL_DATA_GAP
    for (const snap of incompleteRoutes) {
      const entityId = snap.id;
      const gapVersion = `gap-${snap.routeStatus}-${snap.createdAt.toISOString().slice(0, 16)}`;
      const key = buildExceptionKey(organizationId, 'TOLL_OR_FUEL_DATA_GAP', entityId, gapVersion);
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'TOLL_OR_FUEL_DATA_GAP',
        entityId,
        displayRef: entityId.slice(0, 8),
        exceptionKey: key,
        eventVersion: gapVersion,
        severity: 'MEDIUM',
        priorityScore: 54,
        titleTr: `Eksik maliyet/rota kapsamı (${snap.routeStatus}): ${entityId.slice(0, 8)}`,
        explanationTr: 'Rota anlık görüntüsünde geçiş ücreti veya yakıt kapsamı eksik.',
        evidenceCodes: [`ROUTE_${snap.routeStatus}`],
        actionLabelTr: 'Rota/maliyet girdilerini tamamla',
        resolutionTarget: { view: 'routes', params: {} },
        detectedAtIso: snap.createdAt.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    // 11. R5 #8: STALE_ROUTE_ESTIMATE
    for (const snap of staleRouteSnapshots as Array<{ id: string; tripId: string | null; createdAt: Date; routeStatus: string }>) {
      if (!snap?.createdAt || snap.createdAt >= staleThreshold) continue;
      const ver = `stale-${snap.createdAt.toISOString().slice(0, 10)}-day-${nowDay}`;
      const key = buildExceptionKey(organizationId, 'STALE_ROUTE_ESTIMATE', snap.id, ver);
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'STALE_ROUTE_ESTIMATE',
        entityId: snap.id,
        displayRef: snap.tripId ? snap.tripId.slice(0, 8) : snap.id.slice(0, 8),
        exceptionKey: key,
        eventVersion: ver,
        severity: 'MEDIUM',
        priorityScore: 48,
        titleTr: `Bayat rota tahmini (>72 saat): ${snap.id.slice(0, 8)}`,
        explanationTr: 'Açık sefere bağlı rota/tarife anlık görüntüsü 72 saatten eski; yeniden hesaplama önerilir.',
        evidenceCodes: ['ROUTE_SNAPSHOT_TTL_EXCEEDED'],
        actionLabelTr: 'Rotayı yeniden hesapla',
        resolutionTarget: { view: 'routes', params: snap.tripId ? { tripId: snap.tripId } : {} },
        detectedAtIso: nowIso,
        requiresHumanConfirmation: true,
      });
    }

    return dedupeOperationalExceptions(organizationId, rawItems);
  }

  /**
   * Validates that `exceptionKey` corresponds to a real active exception for `organizationId`
   * and `access` scope before persisting the versioned acknowledgement.
   */
  async acknowledgeException(
    organizationId: string,
    userId: string,
    exceptionKey: string,
    now = new Date(),
    access?: ExceptionAccessContext,
  ) {
    const active = await this.listRealExceptions(organizationId, now, access);
    const matched = active.items.find(item => item.exceptionKey === exceptionKey);
    if (!matched) {
      throw new NotFoundException('EXCEPTION_EVENT_NOT_FOUND_OR_OUTDATED');
    }
    return this.db.opsExceptionAckRecord.upsert({
      where: { organizationId_exceptionKey: { organizationId, exceptionKey } },
      create: {
        organizationId,
        exceptionKey,
        entityId: matched.entityId,
        eventVersion: matched.eventVersion ?? null,
        acknowledgedByUserId: userId,
      },
      update: {
        entityId: matched.entityId,
        eventVersion: matched.eventVersion ?? null,
        acknowledgedByUserId: userId,
        acknowledgedAt: now,
      },
    });
  }

  async bulkAcknowledgeExceptions(
    organizationId: string,
    userId: string,
    input: BulkAcknowledgeExceptionsInput,
    access: ExceptionAccessContext,
    now = new Date(),
  ): Promise<BulkAcknowledgeExceptionsResponse> {
    const runTx = async (tx: Parameters<Parameters<Database['$transaction']>[0]>[0]) =>
      runWithBulkIdempotency<BulkAcknowledgeExceptionsResponse>(
        tx,
        {
          organizationId,
          scope: 'OPS_EXCEPTION_BULK_ACK',
          idempotencyKey: input.idempotencyKey,
          payload: { exceptionKeys: input.exceptionKeys, note: input.note ?? null },
          actorId: userId,
          conflictCode: 'EXCEPTION_ACK_KEY_CONFLICT',
        },
        async () => {
          const active = await this.listRealExceptions(organizationId, now, access);
          const byKey = new Map(active.items.map(i => [i.exceptionKey, i]));
          const existingAcks = await tx.opsExceptionAckRecord.findMany({
            where: { organizationId, exceptionKey: { in: input.exceptionKeys } },
            select: { exceptionKey: true },
          });
          const ackedSet = new Set(existingAcks.map(a => a.exceptionKey));
          const results: BulkAcknowledgeExceptionsResponse['results'] = [];
          let acknowledgedCount = 0;
          let skippedCount = 0;
          for (const key of input.exceptionKeys) {
            if (ackedSet.has(key)) {
              skippedCount += 1;
              results.push({ exceptionKey: key, status: 'ALREADY_ACKNOWLEDGED' });
              continue;
            }
            const matched = byKey.get(key);
            if (!matched) {
              skippedCount += 1;
              results.push({ exceptionKey: key, status: 'NOT_FOUND_OR_OUTDATED' });
              continue;
            }
            await tx.opsExceptionAckRecord.create({
              data: {
                organizationId,
                exceptionKey: key,
                entityId: matched.entityId,
                eventVersion: matched.eventVersion ?? null,
                acknowledgedByUserId: userId,
              },
            });
            acknowledgedCount += 1;
            results.push({ exceptionKey: key, status: 'ACKNOWLEDGED' });
          }
          return { acknowledgedCount, skippedCount, results };
        },
      );
    return this.db.$transaction(runTx);
  }

  summarizeExceptions(organizationId: string, items: readonly OperationalExceptionItem[]): OpsAutomationSummary {
    return dedupeOperationalExceptions(organizationId, items);
  }

  getAssistantStatus(): SupportAssistantStatus {
    const remoteCfg = readRemoteOllamaConfig();
    const localApprovedModel = (process.env.OLLAMA_APPROVED_MODEL ?? '').trim() || null;
    const remoteConfigured = Boolean(
      remoteCfg.enabled
      && remoteCfg.baseUrl
      && remoteCfg.authToken
      && remoteCfg.allowedHosts.length > 0
      && remoteCfg.approvedModel,
    );
    return supportAssistantStatusSchema.parse({
      remoteEnabled: remoteCfg.enabled,
      remoteConfigured,
      remoteSyntheticOnly: true,
      remoteAllowedModels: [...ALLOWED_REMOTE_OLLAMA_MODELS],
      remoteConfiguredModel: remoteCfg.approvedModel,
      localConfiguredModel: localApprovedModel,
      fallbackMode: 'RULE_BASED_LOCAL',
      productionGateOpen: false,
      syntheticDataOnly: true,
      autonomousActionsEnabled: false,
      maxConcurrency: remoteCfg.maxConcurrency,
      timeoutMs: remoteCfg.timeoutMs,
    });
  }

  async ask(query: SupportAssistantQuery, scope?: AssistantToolScope): Promise<SupportAssistantResponse> {
    const startedAt = Date.now();
    const parsed = supportAssistantQuerySchema.parse(query);
    const safety = checkInputSafety(parsed.question, parsed.history);
    if (safety.blocked) {
      return answerTurkishSupportQuery(parsed, 'Girdi güvenlik filtresi (prompt-injection/secret/cross-tenant) nedeniyle istek modele gönderilmedi; RULE_BASED_LOCAL güvenli yanıtı döndürüldü.', {
        fallbackReason: safety.flags[0] ?? 'INPUT_BLOCKED',
        guardrailFlags: safety.flags,
        latencyMs: Math.max(0, Date.now() - startedAt),
      });
    }

    const retrieved = retrieveGroundedChunks(safety.sanitizedQuestion, 4);
    const retrievedSources = toRetrievedSources(retrieved);
    let prioritySummary = '';
    const toolResult = await executeAuthorizedReadOnlyTools({
      question: safety.sanitizedQuestion,
      scope,
      db: this.db,
      listActiveExceptionCount: scope
        ? async orgId => {
            const ex = await this.listRealExceptions(orgId, new Date(), scope ? { role: scope.role, userId: scope.userId } : undefined);
            const first = ex.items[0];
            const urgent = ex.items.filter(i => i.severity === 'HIGH').length;
            prioritySummary = first
              ? `Gösterilen ${ex.totalActiveCount} kaydın ${urgent} tanesi yüksek öncelikli. ${first.titleTr.split(' · ')[0].split(':')[0]}. ${first.actionLabelTr}.`
              : 'Şu anda inceleme bekleyen operasyon kaydı görünmüyor.';
            return {
              total: ex.totalActiveCount,
              high: urgent,
            };
          }
        : undefined,
    });

    const allDocFacts = retrieved.length > 0
      ? retrieved.map(c => `[${c.sourcePath}] ${c.answerTr}`)
      : FREIGHTOS_DOCS_CORPUS.slice(0, 6).map(t => `[${t.sourcePath}] ${t.answerTr}`);

    if (parsed.preferredMode === 'RULE_BASED_LOCAL' && !isUnsupportedActionRequest(safety.sanitizedQuestion)
      && prioritySummary && toolResult.toolsUsed.includes('get_tenant_exception_summary')
      && /istisna|gecik|operasyon.*özet/i.test(safety.sanitizedQuestion.toLocaleLowerCase('tr-TR'))) {
      return supportAssistantResponseSchema.parse({
        answerTr: prioritySummary, matchedTopic: 'operations', inferenceMode: 'RULE_BASED_LOCAL',
        outcomeKind: 'RULE_BASED_DIRECT', modelNoteTr: 'Seçili şirketin güncel kayıtları öncelik sırasına göre incelendi.',
        requiresHumanConfirmation: true, autonomousActionExecuted: false, tenantScoped: true,
        citations: ['TOOL:get_tenant_exception_summary'], toolsUsed: toolResult.toolsUsed,
        deniedTools: toolResult.deniedTools, syntheticDataOnly: false, latencyMs: Date.now() - startedAt,
      });
    }
    if (parsed.preferredMode === 'RULE_BASED_LOCAL' || isUnsupportedActionRequest(safety.sanitizedQuestion)) {
      return answerTurkishSupportQuery(parsed, undefined, {
        toolsUsed: toolResult.toolsUsed,
        deniedTools: toolResult.deniedTools,
        fallbackReason: parsed.preferredMode === 'RULE_BASED_LOCAL' ? 'USER_SELECTED_RULE_BASED' : 'UNSUPPORTED_ACTION_REFUSED',
        latencyMs: Math.max(0, Date.now() - startedAt),
      });
    }

    const remoteCfg = readRemoteOllamaConfig();
    if (remoteCfg.enabled) {
      // AI-AUD-01: Strictly enforce synthetic-only remote experiments.
      // NEVER transmit real tenant data, aggregate counts, arbitrary customer questions, or conversation history to Colab.
      const fixture = resolveSyntheticRemoteFixture({
        fixtureId: parsed.syntheticFixtureId,
        question: safety.sanitizedQuestion,
      });
      if (!fixture) {
        return answerTurkishSupportQuery(
          parsed,
          'Uzak Colab deneysel modu yalnızca önceden onaylanmış izole sentetik test sorularını kabul eder; gerçek organizasyon verileri, sayaçlar, serbest kullanıcı soruları ve sohbet geçmişi Colab’a gönderilmez. Güvenli RULE_BASED_LOCAL yanıtı döndürüldü.',
          {
            fallbackReason: 'REMOTE_SYNTHETIC_ONLY_ARBITRARY_BLOCKED',
            guardrailFlags: ['SYNTHETIC_BOUNDARY_ENFORCED'],
            toolsUsed: toolResult.toolsUsed,
            deniedTools: toolResult.deniedTools,
            isFallback: true,
            latencyMs: Math.max(0, Date.now() - startedAt),
          },
        );
      }

      const remoteResult = await callRemoteOllamaGrounded({
        question: fixture.question,
        groundedFacts: fixture.groundedFacts,
        syntheticFixtureVerified: true,
        config: remoteCfg,
      });
      if (remoteResult.ok && remoteResult.answerTr && remoteResult.modelName) {
        return supportAssistantResponseSchema.parse({
          answerTr: remoteResult.answerTr,
          matchedTopic: fixture.topic,
          inferenceMode: 'OLLAMA_REMOTE',
          outcomeKind: 'REMOTE_MODEL_ANSWER',
          modelName: remoteResult.modelName,
          modelNoteTr: `Deneysel uzak Colab Ollama modeli (${remoteResult.modelName}) ile kimlik doğrulamalı HTTPS tünel üzerinden yalnızca izole sentetik test fikstürü (${fixture.id}) kullanılarak üretildi. Gerçek tenant verisi veya sohbet geçmişi gönderilmedi.`,
          requiresHumanConfirmation: true,
          autonomousActionExecuted: false,
          tenantScoped: true,
          citations: [...new Set(['OLLAMA_REMOTE_SYNTHETIC_FIXTURE', ...fixture.citations])],
          fallbackReason: null,
          guardrailFlags: remoteResult.guardrailFlags,
          toolsUsed: [],
          deniedTools: toolResult.deniedTools,
          retrievedSources,
          syntheticDataOnly: true,
          latencyMs: Math.max(0, Date.now() - startedAt),
        });
      }

      const fallbackNote = `Uzak Colab Ollama kullanılamadı veya çıktı reddedildi (${remoteResult.fallbackReason ?? 'UNKNOWN'}); güvenli RULE_BASED_LOCAL fallback devrede.`;
      return answerTurkishSupportQuery(parsed, fallbackNote, {
        fallbackReason: remoteResult.fallbackReason ?? 'REMOTE_FALLBACK',
        guardrailFlags: remoteResult.guardrailFlags,
        toolsUsed: toolResult.toolsUsed,
        deniedTools: toolResult.deniedTools,
        isFallback: true,
        latencyMs: Math.max(0, Date.now() - startedAt),
      });
    }

    const localRes = await callLocalOllamaGrounded({
      question: safety.sanitizedQuestion,
      groundedFacts: [...toolResult.factsForLocal, ...allDocFacts].slice(0, 8),
    });
    return supportAssistantResponseSchema.parse({
      ...localRes,
      toolsUsed: toolResult.toolsUsed,
      deniedTools: toolResult.deniedTools,
      retrievedSources: localRes.retrievedSources ?? retrievedSources,
      citations: [...new Set([...localRes.citations, ...toolResult.citations])],
      syntheticDataOnly: true,
      latencyMs: Math.max(0, Date.now() - startedAt),
    });
  }
}

@ApiTags('ops-assistant')
@Controller('ops-assistant')
class OpsAssistantController {
  constructor(
    private readonly service: OpsAssistantService,
    private readonly audit: AuditLogs,
  ) {}

  @Get('status')
  @OrganizationAccess('read')
  status() {
    return this.service.getAssistantStatus();
  }

  @Get('exceptions')
  @OrganizationAccess('read')
  exceptions(@Req() req: ApiRequest) {
    return this.service.listRealExceptions(req.scope!.organizationId, new Date(), {
      role: req.scope!.role,
      userId: req.scope!.userId,
    });
  }

  @Post('exceptions/bulk-acknowledge')
  @OrganizationAccess('write')
  async bulkAck(
    @Req() req: ApiRequest,
    @Body(new SchemaPipe(bulkAcknowledgeExceptionsInputSchema)) body: BulkAcknowledgeExceptionsInput,
  ) {
    const res = await this.service.bulkAcknowledgeExceptions(
      req.scope!.organizationId,
      req.scope!.userId,
      body,
      { role: req.scope!.role, userId: req.scope!.userId },
    );
    await this.audit.record(req, 'COMPLIANCE_ALERT_ACKNOWLEDGED', { resourceId: req.scope!.organizationId });
    return res;
  }

  @Post('exceptions/:key/acknowledge')
  @OrganizationAccess('write')
  async ack(@Req() req: ApiRequest, @Param('key') key: string) {
    const res = await this.service.acknowledgeException(
      req.scope!.organizationId,
      req.scope!.userId,
      key,
      new Date(),
      { role: req.scope!.role, userId: req.scope!.userId },
    );
    await this.audit.record(req, 'COMPLIANCE_ALERT_ACKNOWLEDGED', { resourceId: res.id });
    return res;
  }

  @Post('ask')
  @OrganizationAccess('read')
  ask(@Req() req: ApiRequest, @Body(new SchemaPipe(supportAssistantQuerySchema)) body: SupportAssistantQuery) {
    return this.service.ask(body, req.scope);
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, AuditLogsModule, OperationsStoreModule],
  controllers: [OpsAssistantController],
  providers: [OpsAssistantService],
  exports: [OpsAssistantService],
})
export class OpsAssistantModule {}

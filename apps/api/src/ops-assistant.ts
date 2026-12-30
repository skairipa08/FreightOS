import { providerJson } from '@freightos/routing';
import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  ALLOWED_REMOTE_OLLAMA_MODELS,
  supportAssistantQuerySchema,
  supportAssistantResponseSchema,
  supportAssistantStatusSchema,
  type OperationalExceptionItem,
  type OperationalExceptionKind,
  type OpsAutomationSummary,
  type SupportAssistantQuery,
  type SupportAssistantResponse,
  type SupportAssistantStatus,
} from '@freightos/contracts';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';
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
    return Date.parse(b.detectedAtIso) - Date.parse(a.detectedAtIso);
  });

  const byKind: Record<OperationalExceptionKind, number> = {
    MISSING_DOCUMENT: 0,
    OVERDUE_TASK: 0,
    DISPATCH_REMINDER: 0,
    TOLL_OR_FUEL_DATA_GAP: 0,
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
  return 'Hiçbir işlem otomatik olarak gerçekleştirilmedi. FreightOS destek asistanı yalnızca salt okunur bilgi sunar; tüm operasyonel ve finansal işlemler için açık insan onayı zorunludur.';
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
      'Sen FreightOS için yalnızca aşağıdaki doğrulanmış bilgilere dayanarak kısa ve doğru Türkçe yanıt veren yerel destek asistanısın.',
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

@Injectable()
export class OpsAssistantService {
  constructor(private readonly db: Database) {}

  async listRealExceptions(organizationId: string, now = new Date()): Promise<OpsAutomationSummary> {
    const nowIso = now.toISOString();
    const nowDay = nowIso.slice(0, 10);
    const tomorrow = new Date(now.getTime() + 24 * 3_600_000);

    const [overdueTrips, upcomingTrips, incompleteRoutes, docLinks, ackRows] = await Promise.all([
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
      this.db.routeSnapshot.findMany({
        where: {
          organizationId,
          routeStatus: { in: ['PARTIAL', 'UNAVAILABLE'] },
        },
        select: { id: true, createdAt: true, routeStatus: true },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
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
      this.db.opsExceptionAckRecord.findMany({
        where: { organizationId },
        select: { exceptionKey: true },
      }),
    ]);

    const ackSet = new Set(ackRows.map(a => a.exceptionKey));

    // Evaluate REAL document validity per trip: category, ACTIVE status, expiry date, and quarantine/malware scan status.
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
          titleTr: `Gecikmiş sefer teslimatı: ${displayRef}`,
          actionLabelTr: 'Seferi incele ve güncelle',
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
            titleTr: `Sefer belgesi (e-CMR/ePOD) ${reasonLabel}: ${displayRef}`,
            actionLabelTr: docState === 'QUARANTINED' ? 'Karantina incelemesini aç' : 'Belge merkezinden yükle',
            detectedAtIso: nowIso,
            dueAtIso: trip.plannedDelivery.toISOString(),
            requiresHumanConfirmation: true,
          });
        }
      }
    }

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
        titleTr: delayed ? `Yükleme saati geçti, sefer hâlâ planlı · ${displayRef}` : `24 saat içinde sevk · ${displayRef}`,
        actionLabelTr: delayed ? 'Sürücüyle yükleme durumunu teyit et ve teslim planını kontrol et' : 'Araç/sürücü atamasını onayla',
        detectedAtIso: nowIso,
        dueAtIso: trip.plannedPickup.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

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
        titleTr: `Eksik maliyet/rota kapsamı (${snap.routeStatus}): ${entityId.slice(0, 8)}`,
        actionLabelTr: 'Rota/maliyet girdilerini tamamla',
        detectedAtIso: snap.createdAt.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    return dedupeOperationalExceptions(organizationId, rawItems);
  }

  /**
   * Validates that `exceptionKey` corresponds to a real active exception for `organizationId`
   * before persisting the versioned acknowledgement.
   */
  async acknowledgeException(organizationId: string, userId: string, exceptionKey: string, now = new Date()) {
    const active = await this.listRealExceptions(organizationId, now);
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
            const ex = await this.listRealExceptions(orgId);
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
    return this.service.listRealExceptions(req.scope!.organizationId);
  }

  @Post('exceptions/:key/acknowledge')
  @OrganizationAccess('write')
  async ack(@Req() req: ApiRequest, @Param('key') key: string) {
    const res = await this.service.acknowledgeException(req.scope!.organizationId, req.scope!.userId, key);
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
  imports: [DatabaseModule, AuthorizationModule, AuditLogsModule],
  controllers: [OpsAssistantController],
  providers: [OpsAssistantService],
  exports: [OpsAssistantService],
})
export class OpsAssistantModule {}

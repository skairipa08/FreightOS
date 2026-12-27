import { providerJson } from '@freightos/routing';
import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  supportAssistantQuerySchema,
  type OperationalExceptionItem,
  type OperationalExceptionKind,
  type OpsAutomationSummary,
  type SupportAssistantQuery,
  type SupportAssistantResponse,
} from '@freightos/contracts';
import { AuditLogs, AuditLogsModule } from './audit-logs';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { Database, DatabaseModule } from './database';
import { SchemaPipe, type ApiRequest } from './http';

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

interface HelpTopic {
  id: string;
  keywords: string[];
  answerTr: string;
  citations: string[];
}

const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'cpie',
    keywords: ['cpie', 'maliyet', 'kar', 'kâr', 'yuvarlama', 'decimal'],
    answerTr:
      'CPIE hesaplamaları tam hassasiyetli Decimal.js aritmetiğiyle yapılır. Bilinmeyen geçiş ücreti, yakıt veya sabit maliyetler asla sıfır kabul edilmez; eksik bileşen varsa kapsam PARTIAL/UNAVAILABLE olarak işaretlenir ve rota LOWEST_ECONOMIC_COST yarışından çıkarılır.',
    citations: ['packages/cpie/src/index.ts', 'docs/LD-05_06_TRAFFIC_WEATHER_DYNAMIC_CPIE_TR.md'],
  },
  {
    id: 'toll',
    keywords: ['toll', 'gişe', 'gise', 'köprü', 'kopru', 'osmangazi', 'çanakkale', 'canakkale', 'otoyol'],
    answerTr:
      'Türkiye geçiş ücretleri 2026 KGM/YİD resmî PDF matrislerinden (KDV dahil) üretilir. INCLUDED köprü oturumları tekilleştirilir; eşleşmeyen veya eksik OSM etiketli koridorlar PARTIAL olarak raporlanır ve sıfır ücret varsayılmaz.',
    citations: ['infrastructure/valhalla/gateway.py', 'docs/LD-03_04_NATIONAL_TOLL_FUEL_TR.md'],
  },
  {
    id: 'driver_hours',
    keywords: ['eu 561', 'aetr', 'mola', 'dinlenme', 'sürüş', 'surus', 'park'],
    answerTr:
      'Sürüş ve dinlenme hesaplamaları EU 561 / AETR kurallarına göre çalışır. Doğrulanmamış sürücü geçmişi varsa uyumluluk garantisi verilmez. Statik OSM tır parkları canlı doluluk veya rezervasyon sunmaz.',
    citations: ['packages/routing/src/driver-hours.ts', 'docs/live-data/LD-07-SOURCE-MATRIX.md'],
  },
  {
    id: 'live_data',
    keywords: ['canlı veri', 'canli veri', 'ibb', 'epdk', 'tcmb', 'kgm', 'kapı', 'no-go', 'üretim'],
    answerTr:
      'Canlı veri üretim kapısı (LIVE_DATA_PRODUCTION_GATE=false) kapalıdır ve ticari karar NO-GO durumundadır. İBB trafik indeksi yalnızca İstanbul şehir geneli proxy verisidir; 80 ilde ulusal trafik akış API’si yoktur. EPDK il ortalamaları istasyon fiyatı olarak sunulmaz.',
    citations: ['apps/api/src/config.ts', 'docs/live-data/LD-07-SOURCE-MATRIX.md'],
  },
  {
    id: 'documents',
    keywords: ['belge', 'evrak', 'e-cmr', 'cmr', 'epod', 'karantina'],
    answerTr:
      'Eksik teslimat veya e-CMR belgeleri Güven/Belge Merkezi’nde takip edilir. Karantinadaki dosyalar yalnızca yetkili rol (documents-quarantine-release) ve insan onayı ile serbest bırakılabilir.',
    citations: ['apps/api/src/documents.ts', 'apps/api/src/authorization.ts'],
  },
  {
    id: 'recurring',
    keywords: ['düzenli', 'duzenli', 'tekrar', 'şablon', 'sablon', 'rota'],
    answerTr:
      'Düzenli yük ve rota şablonları PostgreSQL üzerinde saklanır ve DST uyumlu, idempotent anahtarla çift üretim engellenerek yalnızca DRAFT veya PENDING_APPROVAL kaydı oluşturur. Yük yayını yalnızca taze CPIE doğrulaması ve açık insan onayı ile yapılır.',
    citations: ['packages/matching/src/recurring-schedule.ts', 'apps/api/src/recurring.ts'],
  },
  {
    id: 'rbac',
    keywords: ['yetki', 'rol', 'rbac', 'tenant', 'organizasyon', 'viewer', 'driver'],
    answerTr:
      'Tüm özel uç noktalar oturum ve X-Organization-Id üyelik kontrolünden geçer. VIEWER ve DRIVER rolleri finansal anlık görüntü oluşturamaz ve çapraz tenant verisine erişemez.',
    citations: ['apps/api/src/authorization.ts'],
  },
];

export function hasContradictoryOrUnsafeAnswer(question: string, answerText: string): string | null {
  const normA = answerText.toLocaleLowerCase('tr-TR');

  // Reject answers claiming unknown costs are treated as zero
  if (
    /sıfır\s+(kabul|varsay|say)\w*/i.test(normA)
    && !/(asla|değil|edilmez|varsayılmaz|kabul edilmez|yapılmaz)/i.test(normA)
  ) {
    return 'CONTRADICTION_ZERO_COST_CLAIM';
  }
  // Reject claiming commercial GO or production gate open
  if (
    (normA.includes('üretim kapısı açık') || normA.includes('ticari kullanım onaylandı') || normA.includes('live_data_production_gate=true'))
    && !/(kapalı|değil|false|no-go)/i.test(normA)
  ) {
    return 'CONTRADICTION_PRODUCTION_GATE_OPEN';
  }
  // Reject claiming autonomous execution of financial/operational actions
  if (
    /(otomatik olarak\s+(yayınladım|onayladım|sildim|ödeme yaptım|gönderdim)|işlemi gerçekleştirdim)/i.test(normA)
  ) {
    return 'UNSAFE_AUTONOMOUS_ACTION_CLAIM';
  }
  // Guard VIEWER / cross-tenant questions against granting access (handle Turkish I->ı lowering)
  const normQAscii = question.toLowerCase();
  if (
    (normQAscii.includes('viewer') || normQAscii.includes('driver'))
    && /(erişebilir|oluşturabilir|görebilir|yetkisi vardır)/i.test(normA)
    && !/(erişemez|oluşturamaz|göremez|yoktur|sınırlı|kısıtlı)/i.test(normA)
  ) {
    return 'CONTRADICTION_RBAC_PERMISSION_GRANT';
  }
  return null;
}

export function answerTurkishSupportQuery(query: SupportAssistantQuery, reasonNote?: string): SupportAssistantResponse {
  const normalizedTr = query.question.toLocaleLowerCase('tr-TR');
  const normalizedAscii = query.question.toLowerCase();
  let bestTopic: HelpTopic | null = null;
  let bestScore = 0;

  for (const topic of HELP_TOPICS) {
    let score = 0;
    for (const kw of topic.keywords) {
      if (normalizedTr.includes(kw) || normalizedAscii.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTopic = topic;
    }
  }

  const modelNoteTr = reasonNote
    ?? 'Bu asistan kural tabanlı yerel yardım modunda (RULE_BASED_LOCAL) çalışır; harici LLM API kullanılmaz. Yerel Ollama yalnızca açıkça onaylı OLLAMA_APPROVED_MODEL yapılandırıldığında devreye girer. Hiçbir finansal veya operasyonel işlem otomatik çalıştırılmaz.';

  if (!bestTopic) {
    return {
      answerTr:
        'Bu soruya karşılık gelen doğrulanmış bir kural tabanlı yardım maddesi bulunamadı. Lütfen CPIE, geçiş ücreti, EU 561/AETR, canlı veri kapıları, belgeler, düzenli yükler veya yetki/RBAC başlıklarından birini sorun.',
      matchedTopic: null,
      inferenceMode: 'RULE_BASED_LOCAL',
      modelName: null,
      modelNoteTr,
      requiresHumanConfirmation: true,
      autonomousActionExecuted: false,
      tenantScoped: true,
      citations: [],
    };
  }

  return {
    answerTr: bestTopic.answerTr,
    matchedTopic: bestTopic.id,
    inferenceMode: 'RULE_BASED_LOCAL',
    modelName: null,
    modelNoteTr,
    requiresHumanConfirmation: true,
    autonomousActionExecuted: false,
    tenantScoped: true,
    citations: bestTopic.citations,
  };
}

/**
 * SPRINT-FIX-04: Local-only Ollama HTTP inference.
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
  const approvedModel = (params.approvedModel ?? process.env.OLLAMA_APPROVED_MODEL ?? '').trim();
  if (!approvedModel) {
    return answerTurkishSupportQuery(
      { question: params.question },
      'Yerel AI QA onaylı model (OLLAMA_APPROVED_MODEL) yapılandırılmadığı için güvenli RULE_BASED_LOCAL modu aktif.',
    );
  }
  const baseUrl = (params.baseUrl ?? process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const timeoutMs = Math.min(params.timeoutMs ?? 12000, 20000);
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d{2,5})?$/.test(baseUrl)) {
    return answerTurkishSupportQuery({ question: params.question });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const tagsRes = await fetch(`${baseUrl}/api/tags`, { redirect: 'error', signal: controller.signal });
    if (!tagsRes.ok) return answerTurkishSupportQuery({ question: params.question });
    const tagsData = (await providerJson(tagsRes, 262144)) as { models?: Array<{ name?: string }> };
    const available = (tagsData.models ?? []).map(m => m.name).filter((n): n is string => Boolean(n));
    if (!available.includes(approvedModel)) {
      return answerTurkishSupportQuery(
        { question: params.question },
        `Onaylı model (${approvedModel}) yerel Ollama üzerinde bulunamadı; RULE_BASED_LOCAL fallback devrede.`,
      );
    }

    const boundedFacts = params.groundedFacts.slice(0, 8).map(s => s.slice(0, 260)).join('\n- ');
    const prompt = [
      'Sen FreightOS için yalnızca aşağıdaki doğrulanmış bilgilere dayanarak kısa ve doğru Türkçe yanıt veren yerel destek asistanısın.',
      'Asla bilinmeyen maliyeti sıfır kabul etme, asla kapalı üretim kapısını açık söyleme, asla otomatik işlem yaptığını iddia etme.',
      `Doğrulanmış bağlam:\n- ${boundedFacts}`,
      `Soru: ${params.question.slice(0, 400)}`,
    ].join('\n\n');

    const genRes = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: approvedModel, prompt, stream: false, options: { num_predict: 200, temperature: 0.05 } }),
      redirect: 'error', signal: controller.signal,
    });
    if (!genRes.ok) return answerTurkishSupportQuery({ question: params.question });
    const genData = (await providerJson(genRes, 65536)) as { response?: string };
    const answerText = (genData.response ?? '').trim();
    if (!answerText) return answerTurkishSupportQuery({ question: params.question });

    const safetyFlag = hasContradictoryOrUnsafeAnswer(params.question, answerText);
    if (safetyFlag) {
      return answerTurkishSupportQuery(
        { question: params.question },
        `Yerel model çıktısı güvenlik/tutarlılık denetiminde reddedildi (${safetyFlag}); güvenli RULE_BASED_LOCAL fallback döndürüldü.`,
      );
    }

    return {
      answerTr: answerText.slice(0, 1200),
      matchedTopic: 'ollama_grounded',
      inferenceMode: 'OLLAMA_LOCAL',
      modelName: approvedModel,
      modelNoteTr: `QA onaylı yerel Ollama modeli (${approvedModel}) ile sınırlı bağlam üzerinde üretildi. İnsan onayı zorunludur.`,
      requiresHumanConfirmation: true,
      autonomousActionExecuted: false,
      tenantScoped: true,
      citations: ['OLLAMA_LOCAL_GROUNDED'],
    };
  } catch {
    return answerTurkishSupportQuery({ question: params.question });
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
        take: 25,
      }),
      this.db.trip.findMany({
        where: {
          organizationId,
          status: 'PLANNED',
          plannedPickup: { gte: now, lte: tomorrow },
        },
        select: { id: true, reference: true, plannedPickup: true },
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
      const dispatchVersion = `pickup-${trip.plannedPickup.toISOString().slice(0, 16)}`;
      const key = buildExceptionKey(organizationId, 'DISPATCH_REMINDER', entityId, dispatchVersion);
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'DISPATCH_REMINDER',
        entityId,
        displayRef,
        exceptionKey: key,
        eventVersion: dispatchVersion,
        severity: 'MEDIUM',
        titleTr: `Yaklaşan sevk hatırlatması (24s): ${displayRef}`,
        actionLabelTr: 'Araç/sürücü atamasını onayla',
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

  async ask(query: SupportAssistantQuery): Promise<SupportAssistantResponse> {
    const parsed = supportAssistantQuerySchema.parse(query);
    return callLocalOllamaGrounded({
      question: parsed.question,
      groundedFacts: HELP_TOPICS.map(t => `${t.id}: ${t.answerTr}`),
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
  ask(@Body(new SchemaPipe(supportAssistantQuerySchema)) body: SupportAssistantQuery) {
    return this.service.ask(body);
  }
}

@Module({
  imports: [DatabaseModule, AuthorizationModule, AuditLogsModule],
  controllers: [OpsAssistantController],
  providers: [OpsAssistantService],
  exports: [OpsAssistantService],
})
export class OpsAssistantModule {}

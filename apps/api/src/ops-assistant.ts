import { Body, Controller, Get, Injectable, Module, Param, Post, Req } from '@nestjs/common';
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
      'Düzenli yük şablonları PostgreSQL üzerinde saklanır ve DST uyumlu, idempotent anahtarla çift üretim engellenerek yalnızca DRAFT veya PENDING_APPROVAL kaydı oluşturur. Her oluşum için güncel CPIE hesabı yeniden çalıştırılır.',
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

export function answerTurkishSupportQuery(query: SupportAssistantQuery): SupportAssistantResponse {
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

  const modelNoteTr =
    'Bu asistan kural tabanlı yerel yardım modunda (RULE_BASED_LOCAL) çalışır; harici LLM API kullanılmaz ve yerel Ollama üzerinde indirilmiş uygun model bulunamadığı için fallback devrededir. Hiçbir finansal veya operasyonel işlem otomatik çalıştırılmaz.';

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
 * SA-05: Local-only Ollama HTTP inference with strict timeout, bounded grounded context,
 * tenant isolation, and honest fallback to RULE_BASED_LOCAL when no local model is installed.
 */
export async function callLocalOllamaGrounded(params: {
  question: string;
  groundedFacts: readonly string[];
  baseUrl?: string;
  timeoutMs?: number;
}): Promise<SupportAssistantResponse> {
  const baseUrl = (params.baseUrl ?? process.env.OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const timeoutMs = Math.min(params.timeoutMs ?? 8000, 15000);
  // Enforce strictly loopback-only local Ollama URL — never call cloud/paid LLM endpoints.
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d{2,5})?$/.test(baseUrl)) {
    return answerTurkishSupportQuery({ question: params.question });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const tagsRes = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    if (!tagsRes.ok) return answerTurkishSupportQuery({ question: params.question });
    const tagsData = (await tagsRes.json()) as { models?: Array<{ name?: string }> };
    const preferredModel = process.env.OLLAMA_MODEL?.trim();
    const available = (tagsData.models ?? []).map(m => m.name).filter((n): n is string => Boolean(n));
    const allowSmall = process.env.OLLAMA_ALLOW_SMALL_MODEL === 'true';
    const eligibleModels = allowSmall
      ? available
      : available.filter(n => !/(^|[:\-_])(0\.5b|1b|tiny)\b/i.test(n));
    const modelName = preferredModel && eligibleModels.includes(preferredModel) ? preferredModel : eligibleModels[0];
    if (!modelName) {
      return answerTurkishSupportQuery({ question: params.question });
    }

    const boundedFacts = params.groundedFacts.slice(0, 8).map(s => s.slice(0, 240)).join('\n- ');
    const prompt = [
      'Sen FreightOS için yalnızca verilen doğrulanmış bilgilere dayanarak Türkçe cevap veren yerel operasyon asistanısın.',
      'Bilinmeyen veriyi uydurma; hiçbir finansal veya operasyonel işlemi otomatik yapma.',
      `Doğrulanmış bağlam:\n- ${boundedFacts}`,
      `Soru: ${params.question.slice(0, 400)}`,
    ].join('\n\n');

    const genRes = await fetch(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model: modelName, prompt, stream: false, options: { num_predict: 220, temperature: 0.1 } }),
      signal: controller.signal,
    });
    if (!genRes.ok) return answerTurkishSupportQuery({ question: params.question });
    const genData = (await genRes.json()) as { response?: string };
    const answerText = (genData.response ?? '').trim();
    if (!answerText) return answerTurkishSupportQuery({ question: params.question });

    return {
      answerTr: answerText.slice(0, 1200),
      matchedTopic: 'ollama_grounded',
      inferenceMode: 'OLLAMA_LOCAL',
      modelName,
      modelNoteTr: `Yerel Ollama modeli (${modelName}) ile sınırlı bağlam üzerinde üretildi. İnsan onayı zorunludur.`,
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

@Injectable()
export class OpsAssistantService {
  constructor(private readonly db: Database) {}

  async listRealExceptions(organizationId: string, now = new Date()): Promise<OpsAutomationSummary> {
    const nowIso = now.toISOString();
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
        select: { entityId: true },
      }),
      this.db.opsExceptionAckRecord.findMany({
        where: { organizationId },
        select: { exceptionKey: true },
      }),
    ]);

    const ackSet = new Set(ackRows.map(a => a.exceptionKey));
    const tripsWithDocs = new Set(docLinks.map(l => l.entityId));
    const rawItems: OperationalExceptionItem[] = [];

    for (const trip of overdueTrips) {
      const entityId = trip.id;
      const key = `${organizationId}:OVERDUE_TASK:${entityId}:v1`;
      if (!ackSet.has(key) && !ackSet.has(`${organizationId}:OVERDUE_TASK:${trip.reference || trip.id}`)) {
        rawItems.push({
          organizationId,
          kind: 'OVERDUE_TASK',
          entityId: trip.reference || trip.id,
          severity: 'HIGH',
          titleTr: `Gecikmiş sefer teslimatı: ${trip.reference || trip.id}`,
          actionLabelTr: 'Seferi incele ve güncelle',
          detectedAtIso: nowIso,
          dueAtIso: trip.plannedDelivery.toISOString(),
          requiresHumanConfirmation: true,
        });
      }
      if (!tripsWithDocs.has(trip.id)) {
        const docKey = `${organizationId}:MISSING_DOCUMENT:${trip.id}:v1`;
        if (!ackSet.has(docKey)) {
          rawItems.push({
            organizationId,
            kind: 'MISSING_DOCUMENT',
            entityId: trip.reference || trip.id,
            severity: 'HIGH',
            titleTr: `Eksik sefer belgesi (e-CMR/ePOD): ${trip.reference || trip.id}`,
            actionLabelTr: 'Belge merkezinden yükle',
            detectedAtIso: nowIso,
            dueAtIso: trip.plannedDelivery.toISOString(),
            requiresHumanConfirmation: true,
          });
        }
      }
    }

    for (const trip of upcomingTrips) {
      const entityId = trip.id;
      const key = `${organizationId}:DISPATCH_REMINDER:${entityId}:v1`;
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'DISPATCH_REMINDER',
        entityId: trip.reference || trip.id,
        severity: 'MEDIUM',
        titleTr: `Yaklaşan sevk hatırlatması (24s): ${trip.reference || trip.id}`,
        actionLabelTr: 'Araç/sürücü atamasını onayla',
        detectedAtIso: nowIso,
        dueAtIso: trip.plannedPickup.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    for (const snap of incompleteRoutes) {
      const entityId = snap.id;
      const key = `${organizationId}:TOLL_OR_FUEL_DATA_GAP:${entityId}:v1`;
      if (ackSet.has(key)) continue;
      rawItems.push({
        organizationId,
        kind: 'TOLL_OR_FUEL_DATA_GAP',
        entityId,
        severity: 'MEDIUM',
        titleTr: `Eksik maliyet/rota kapsamı (${snap.routeStatus}): ${entityId.slice(0, 8)}`,
        actionLabelTr: 'Rota/maliyet girdilerini tamamla',
        detectedAtIso: snap.createdAt.toISOString(),
        requiresHumanConfirmation: true,
      });
    }

    return dedupeOperationalExceptions(organizationId, rawItems);
  }

  async acknowledgeException(organizationId: string, userId: string, exceptionKey: string) {
    return this.db.opsExceptionAckRecord.upsert({
      where: { organizationId_exceptionKey: { organizationId, exceptionKey } },
      create: { organizationId, exceptionKey, acknowledgedByUserId: userId },
      update: { acknowledgedByUserId: userId, acknowledgedAt: new Date() },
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

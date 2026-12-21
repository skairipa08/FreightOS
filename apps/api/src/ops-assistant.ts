import { Body, Controller, Get, Injectable, Module, Post, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  supportAssistantQuerySchema,
  type OperationalExceptionItem,
  type OperationalExceptionKind,
  type OpsAutomationSummary,
  type SupportAssistantQuery,
  type SupportAssistantResponse,
} from '@freightos/contracts';
import { AuthorizationModule, OrganizationAccess } from './authorization';
import { SchemaPipe, type ApiRequest } from './http';

const SEVERITY_RANK = { HIGH: 3, MEDIUM: 2, LOW: 1 } as const;

export function dedupeOperationalExceptions(
  organizationId: string,
  rawItems: readonly OperationalExceptionItem[],
): OpsAutomationSummary {
  const map = new Map<string, OperationalExceptionItem>();
  let deduplicatedCount = 0;

  for (const item of rawItems) {
    // Enforce strict tenant scoping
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
      'Düzenli yük şablonları gerçek yüklerden ayrı tutulur ve DST uyumlu, idempotent anahtarla çift üretim engellenerek yalnızca DRAFT veya PENDING_APPROVAL kaydı oluşturur. Her oluşum için güncel CPIE hesabı yeniden çalıştırılır.',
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
  const normalized = query.question.toLocaleLowerCase('tr-TR');
  let bestTopic: HelpTopic | null = null;
  let bestScore = 0;

  for (const topic of HELP_TOPICS) {
    let score = 0;
    for (const kw of topic.keywords) {
      if (normalized.includes(kw)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestTopic = topic;
    }
  }

  const modelNoteTr =
    'Bu asistan kural tabanlı yerel yardım modunda (RULE_BASED_LOCAL) çalışır; harici LLM API kullanılmaz ve yerel Ollama üzerinde indirilmiş model yoktur. Hiçbir finansal veya operasyonel işlem otomatik çalıştırılmaz.';

  if (!bestTopic) {
    return {
      answerTr:
        'Bu soruya karşılık gelen doğrulanmış bir kural tabanlı yardım maddesi bulunamadı. Lütfen CPIE, geçiş ücreti, EU 561/AETR, canlı veri kapıları, belgeler, düzenli yükler veya yetki/RBAC başlıklarından birini sorun.',
      matchedTopic: null,
      inferenceMode: 'RULE_BASED_LOCAL',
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
    modelNoteTr,
    requiresHumanConfirmation: true,
    autonomousActionExecuted: false,
    tenantScoped: true,
    citations: bestTopic.citations,
  };
}

@Injectable()
export class OpsAssistantService {
  summarizeExceptions(organizationId: string, items: readonly OperationalExceptionItem[]): OpsAutomationSummary {
    return dedupeOperationalExceptions(organizationId, items);
  }

  ask(query: SupportAssistantQuery): SupportAssistantResponse {
    const parsed = supportAssistantQuerySchema.parse(query);
    return answerTurkishSupportQuery(parsed);
  }
}

@ApiTags('ops-assistant')
@Controller('ops-assistant')
class OpsAssistantController {
  constructor(private readonly service: OpsAssistantService) {}

  @Get('exceptions')
  @OrganizationAccess('read')
  exceptions(@Req() req: ApiRequest) {
    return this.service.summarizeExceptions(req.scope!.organizationId, []);
  }

  @Post('ask')
  @OrganizationAccess('read')
  ask(@Body(new SchemaPipe(supportAssistantQuerySchema)) body: SupportAssistantQuery) {
    return this.service.ask(body);
  }
}

@Module({
  imports: [AuthorizationModule],
  controllers: [OpsAssistantController],
  providers: [OpsAssistantService],
  exports: [OpsAssistantService],
})
export class OpsAssistantModule {}

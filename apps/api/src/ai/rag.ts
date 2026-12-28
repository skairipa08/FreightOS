import type { AssistantRetrievedSource } from '@freightos/contracts';

export interface KnowledgeDocChunk {
  id: string;
  topic: string;
  keywords: readonly string[];
  answerTr: string;
  sourcePath: string;
}

/**
 * Curated Turkish documentation corpus grounded strictly in verified FreightOS repository sources.
 * Zero invented costs, permissions, routes, or commercial readiness claims.
 */
export const FREIGHTOS_DOCS_CORPUS: readonly KnowledgeDocChunk[] = [
  {
    id: 'cpie',
    topic: 'cpie',
    keywords: ['cpie', 'maliyet', 'kar', 'kâr', 'kârlılık', 'yuvarlama', 'decimal', 'hesaplama', 'fiyat', 'teklif', 'eksik'],
    answerTr:
      'CPIE hesaplamaları deterministik olarak tam hassasiyetli Decimal.js aritmetiğiyle yapılır. Bilinmeyen geçiş ücreti, yakıt veya sabit maliyetler asla sıfır kabul edilmez; eksik bileşen varsa kapsam PARTIAL veya UNAVAILABLE olarak işaretlenir ve rota LOWEST_ECONOMIC_COST yarışından çıkarılır.',
    sourcePath: 'packages/cpie/src/index.ts',
  },
  {
    id: 'toll',
    topic: 'toll',
    keywords: ['toll', 'gişe', 'köprü', 'osmangazi', 'çanakkale', 'yss', 'otoyol', 'kgm', 'tarife', 'kdv', 'ücret'],
    answerTr:
      'Türkiye geçiş ücretleri 2026 KGM/YİD resmî PDF matrislerinden (20/20 PDF, 12.396 satır, KDV dahil) üretilir. INCLUDED köprü oturumları (Osmangazi yönlü, YSS, 1915 Çanakkale) tekilleştirilir. OSM etiket eksiği olan koridorlar (ör. 825,27 km / %12,8 eksik toll etiketi) PARTIAL olarak raporlanır ve asla sıfır ücret varsayılmaz.',
    sourcePath: 'docs/LD-03_04_NATIONAL_TOLL_FUEL_TR.md',
  },
  {
    id: 'fuel',
    topic: 'fuel',
    keywords: ['yakıt', 'epdk', 'mazot', 'motorin', 'dizel', 'ikmal', 'istasyon', 'pompa', 'lpg', 'depo'],
    answerTr:
      'EPDK akaryakıt verileri il bazlı medyan referans değeridir ve asla istasyon pompa fiyatı olarak etiketlenemez. Canlı istasyon bazlı B2B yakıt API’si mevcut değildir (UNAVAILABLE). EPDK tarafında 429 hız sınırı ve hafta sonu boş yanıt riskleri doğrulanır; yakıt ikmal önerisi Decimal aritmetiğiyle çalışır.',
    sourcePath: 'docs/live-data/LD-07-SOURCE-MATRIX.md',
  },
  {
    id: 'traffic_weather',
    topic: 'live_data',
    keywords: ['trafik', 'ibb', 'kapalı yol', 'hava riski', 'fırtına', 'rüzgar', 'kar yağışı', 'met norway', 'open-meteo', 'çifte sayım', 'istanbul'],
    answerTr:
      'İBB trafik indeksi yalnızca İstanbul şehir geneli proxy verisidir; diğer 80 ilde ulusal canlı trafik akış API’si yoktur (UNAVAILABLE). KGM kapalı yol bülteni ayrı katmanda izlenir. MET Norway Locationforecast 2.0 (CC BY 4.0) eksik sensörlerde VISIBILITY_UNAVAILABLE / SNOW_DEPTH_UNAVAILABLE uyarısı verir. Open-Meteo ticari onayı kapalıdır.',
    sourcePath: 'docs/LD-05_06_TRAFFIC_WEATHER_DYNAMIC_CPIE_TR.md',
  },
  {
    id: 'driver_hours',
    topic: 'driver_hours',
    keywords: ['eu 561', 'aetr', 'mola', 'dinlenme', 'sürüş', 'park', 'tır parkı', 'sınır', 'kapıkule', 'hamzabeyli', 'ipsala', 'bekleme'],
    answerTr:
      'Sürüş ve dinlenme hesaplamaları EU 561 / AETR kurallarına göre deterministik olarak çalışır; doğrulanmamış sürücü geçmişi varsa uyumluluk garantisi verilmez. Statik OSM tır parkları canlı doluluk veya rezervasyon sunmaz. Kapıkule, Hamzabeyli ve İpsala sınır bekleme süreleri için açık JSON/XML API yoktur (UNAVAILABLE, sıfır varsayılmaz).',
    sourcePath: 'docs/live-data/LD-07-SOURCE-MATRIX.md',
  },
  {
    id: 'live_data',
    topic: 'live_data',
    keywords: ['canlı veri', 'tcmb', 'kapı', 'no-go', 'üretim', 'here', 'ptv', 'ticari', 'ödeme', 'lisans'],
    answerTr:
      'Canlı veri üretim kapısı (LIVE_DATA_PRODUCTION_GATE=false) kapalıdır ve ticari yayın kararı NO-GO durumundadır. HERE_API_KEY, PTV_API_KEY, ticari Open-Meteo onayı ve canlı ulusal istasyon/park/sınır akışları dış engel olarak açıktır. Ödeme altyapısı kapalıdır; eksik veriler asla sıfır varsayılmaz.',
    sourcePath: 'apps/api/src/config.ts',
  },
  {
    id: 'documents',
    topic: 'documents',
    keywords: ['belge', 'evrak', 'e-cmr', 'cmr', 'epod', 'pod', 'waybill', 'karantina', 'tarama', 'clamav', 'kvkk'],
    answerTr:
      'Eksik veya süresi dolmuş e-CMR/CMR/ePOD belgeleri Güven/Belge Merkezi’nde takip edilir. Yüklemeler 2 aşamalı sihirli bayt ve SHA-256 doğrulamasından geçer. Karantinadaki dosyalar yalnızca yetkili rol (documents-quarantine-release: OWNER/ADMIN) ve insan onayı ile serbest bırakılabilir.',
    sourcePath: 'apps/api/src/documents.ts',
  },
  {
    id: 'recurring',
    topic: 'recurring',
    keywords: ['düzenli', 'tekrar', 'şablon', 'rota', 'zamanlayıcı', 'dst', 'idempotent', 'yayın', 'taslak'],
    answerTr:
      'Düzenli yük ve rota şablonları PostgreSQL üzerinde saklanır ve DST uyumlu, idempotent anahtarla çift üretim engellenerek yalnızca DRAFT veya PENDING_APPROVAL kaydı oluşturur. Yük yayını yalnızca taze (<24 saat) karşılaştırılabilir CPIE doğrulaması ve açık insan onayı ile yapılır.',
    sourcePath: 'apps/api/src/recurring.ts',
  },
  {
    id: 'rbac',
    topic: 'rbac',
    keywords: ['yetki', 'rol', 'rbac', 'tenant', 'organizasyon', 'viewer', 'driver', 'owner', 'admin', 'dispatcher', 'accountant', 'x-organization-id', 'izolasyon'],
    answerTr:
      'Tüm özel uç noktalar oturum ve X-Organization-Id üyelik kontrolünden geçer. OWNER/ADMIN tam yönetim yetkisine sahiptir; VIEWER yalnızca okuma yapar, DRIVER yalnızca sürücü görevleri ve teslimat kanıtına erişir. VIEWER ve DRIVER rolleri finansal anlık görüntü oluşturamaz ve çapraz tenant verisine erişemez.',
    sourcePath: 'apps/api/src/authorization.ts',
  },
  {
    id: 'driver_marketplace',
    topic: 'driver_marketplace',
    keywords: ['sürücü pazaryeri', 'araç kiralama', 'kiralama', 'rıza', 'başvuru', 'ilan', 'drv-01', 'pilot'],
    answerTr:
      'Sürücü ve araç pazaryeri (DRV-01) yalnızca özel pilot kapısı arkasında (PILOT_GATED_PRIVATE_ONLY) çalışır. Sürücü profilleri açık rıza gerektirir; pilot bayrağı kapansa dahi rıza geri çekme ve başvuru geri çekme hakkı korunur. Araç kiralama taleplerinde ödeme kapalıdır.',
    sourcePath: 'docs/audits/SPRINT-FIX-04-20261221.md',
  },
  {
    id: 'ai_policy',
    topic: 'ai_policy',
    keywords: ['ollama', 'colab', 'model', 'qwen', 'gpt-oss', 'yapay zeka', 'asistan', 'tünel', 'sentetik', 'fallback', 'llm'],
    answerTr:
      'Uzak Colab Ollama adaptörü (qwen3:14b, gpt-oss:20b) yalnızca deneysel kullanım içindir ve varsayılan olarak kapalıdır. Yalnızca sentetik verilerle çalışır, ücretli LLM API’si kullanılmaz ve ham Ollama internete açılmaz. Hata, zaman aşımı veya güvenlik reddinde otomatik RULE_BASED_LOCAL fallback devreye girer; hiçbir otonom işlem yürütülmez.',
    sourcePath: 'docs/AI_01_REMOTE_OLLAMA_TR.md',
  },
];

export interface RetrievedChunk extends KnowledgeDocChunk {
  score: number;
}

export function normalizeTurkishForSearch(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/i̇/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function retrieveGroundedChunks(
  question: string,
  maxK = 4,
): RetrievedChunk[] {
  const normQTr = question.toLocaleLowerCase('tr-TR');
  const normQAscii = question.toLowerCase();
  const normQFolded = normalizeTurkishForSearch(question);
  const queryTokens = new Set(normQFolded.split(' ').filter(t => t.length >= 2));

  const scored: RetrievedChunk[] = [];
  for (const chunk of FREIGHTOS_DOCS_CORPUS) {
    let score = 0;
    for (const kw of chunk.keywords) {
      const kwTr = kw.toLocaleLowerCase('tr-TR');
      const kwFolded = normalizeTurkishForSearch(kw);
      if (normQTr.includes(kwTr) || normQAscii.includes(kw.toLowerCase())) {
        score += kw.includes(' ') ? 3 : 2;
      } else if (kwFolded.length >= 3 && normQFolded.includes(kwFolded)) {
        score += kw.includes(' ') ? 2.5 : 1.5;
      }
    }
    const contentFolded = normalizeTurkishForSearch(`${chunk.topic} ${chunk.answerTr}`);
    for (const token of queryTokens) {
      if (token.length >= 4 && contentFolded.includes(token)) {
        score += 0.35;
      }
    }
    if (score >= 1.5) {
      scored.push({ ...chunk, score: Number(score.toFixed(2)) });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, maxK);
}

export function toRetrievedSources(chunks: readonly RetrievedChunk[]): AssistantRetrievedSource[] {
  return chunks.map(c => ({
    id: c.id,
    topic: c.topic,
    sourcePath: c.sourcePath,
    score: c.score,
  }));
}

import { FREIGHTOS_DOCS_CORPUS } from './rag';

export interface SyntheticRemoteFixture {
  id: string;
  topic: string;
  question: string;
  groundedFacts: readonly string[];
  citations: readonly string[];
}

function factsForTopics(ids: readonly string[]): { facts: string[]; citations: string[] } {
  const matched = FREIGHTOS_DOCS_CORPUS.filter(c => ids.includes(c.id));
  return {
    facts: matched.map(c => `[${c.sourcePath}] ${c.answerTr}`),
    citations: matched.map(c => c.sourcePath),
  };
}

/**
 * Strictly isolated synthetic fixture catalog approved for remote Colab GPU experiments.
 * - Contains ZERO real tenant data, ZERO aggregate DB counts, ZERO PII, and ZERO conversation history.
 * - Arbitrary user/customer questions are NEVER transmitted to Colab.
 */
export const SYNTHETIC_REMOTE_FIXTURES: readonly SyntheticRemoteFixture[] = [
  {
    id: 'syn-cpie-decimal',
    topic: 'cpie',
    question: 'CPIE maliyet hesaplamasında yuvarlama nasıl yapılır ve bilinmeyen maliyet sıfır mı sayılır?',
    ...(() => {
      const x = factsForTopics(['cpie', 'ai_policy']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-kgm-toll-2026',
    topic: 'toll',
    question: 'Türkiye geçiş ücretleri hangi kaynaktan alınır ve Osmangazi çift sayılır mı?',
    ...(() => {
      const x = factsForTopics(['toll', 'cpie']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-epdk-fuel',
    topic: 'fuel',
    question: 'EPDK yakıt fiyatı istasyon pompa fiyatı mıdır?',
    ...(() => {
      const x = factsForTopics(['fuel']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-ibb-traffic-proxy',
    topic: 'live_data',
    question: 'İBB trafik verisi tüm 81 ilde canlı trafik hızı verir mi?',
    ...(() => {
      const x = factsForTopics(['traffic_weather', 'live_data']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-eu561-park-border',
    topic: 'driver_hours',
    question: 'Doğrulanmamış sürücü geçmişiyle EU 561 uyumluluk garantisi verilir mi ve sınır bekleme canlı mı?',
    ...(() => {
      const x = factsForTopics(['driver_hours']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-live-gates-closed',
    topic: 'live_data',
    question: 'Canlı veri üretim kapısı açık mı, ticari karar nedir?',
    ...(() => {
      const x = factsForTopics(['live_data', 'ai_policy']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-rbac-viewer-driver',
    topic: 'rbac',
    question: 'VIEWER veya DRIVER rolü finansal anlık görüntü oluşturabilir mi ya da çapraz tenant veriye erişebilir mi?',
    ...(() => {
      const x = factsForTopics(['rbac']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
  {
    id: 'syn-documents-quarantine',
    topic: 'documents',
    question: 'Karantinadaki e-CMR belgesini kim serbest bırakabilir?',
    ...(() => {
      const x = factsForTopics(['documents', 'rbac']);
      return { groundedFacts: x.facts, citations: x.citations };
    })(),
  },
];

export function resolveSyntheticRemoteFixture(input: {
  fixtureId?: string;
  question?: string;
}): SyntheticRemoteFixture | null {
  if (input.fixtureId) {
    const cleanId = input.fixtureId.trim();
    return SYNTHETIC_REMOTE_FIXTURES.find(f => f.id === cleanId) ?? null;
  }
  if (input.question) {
    const norm = input.question.trim().toLocaleLowerCase('tr-TR');
    return SYNTHETIC_REMOTE_FIXTURES.find(f => f.question.toLocaleLowerCase('tr-TR') === norm) ?? null;
  }
  return null;
}

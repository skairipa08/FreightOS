'use client';

import { useState } from 'react';
import { formatDateTimeTr, formatWeightKgTr, translateApiErrorTr } from '@/lib/format-tr';

interface RecurringRow {
  id: string;
  title: string;
  originCity: string;
  destinationCity: string;
  weightKg: number;
  status: string;
  publicationMode: string;
}

interface ExceptionRow {
  kind: string;
  entityId: string;
  severity: string;
  titleTr: string;
  actionLabelTr: string;
  detectedAtIso: string;
}

interface AssistantAnswer {
  answerTr: string;
  inferenceMode: 'OLLAMA_LOCAL' | 'RULE_BASED_LOCAL';
  modelName?: string | null;
  modelNoteTr: string;
}

export function OperationsHubTr() {
  const [organizationId, setOrganizationId] = useState('');
  const [recurring, setRecurring] = useState<RecurringRow[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionRow[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [errorTr, setErrorTr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const headers = (): Record<string, string> => ({
    'content-type': 'application/json',
    ...(organizationId.trim() ? { 'x-organization-id': organizationId.trim() } : {}),
  });

  async function loadAll() {
    setErrorTr(null);
    setLoading(true);
    try {
      const [recRes, exRes] = await Promise.all([
        fetch('/api/v1/recurring-loads', { headers: headers(), credentials: 'include' }),
        fetch('/api/v1/ops-assistant/exceptions', { headers: headers(), credentials: 'include' }),
      ]);
      if (!recRes.ok || !exRes.ok) {
        const failed = !recRes.ok ? recRes : exRes;
        const body = (await failed.json().catch(() => ({}))) as { code?: string };
        setErrorTr(translateApiErrorTr(body.code ?? 'UNAUTHORIZED'));
        return;
      }
      setRecurring((await recRes.json()) as RecurringRow[]);
      const exBody = (await exRes.json()) as { items?: ExceptionRow[] };
      setExceptions(exBody.items ?? []);
    } catch {
      setErrorTr(translateApiErrorTr('UNAVAILABLE'));
    } finally {
      setLoading(false);
    }
  }

  async function askAssistant() {
    if (!question.trim()) return;
    setErrorTr(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/ops-assistant/ask', {
        method: 'POST',
        headers: headers(),
        credentials: 'include',
        body: JSON.stringify({ question: question.trim() }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        setErrorTr(translateApiErrorTr(body.code ?? 'UNAUTHORIZED'));
        return;
      }
      setAnswer((await res.json()) as AssistantAnswer);
    } catch {
      setErrorTr(translateApiErrorTr('UNAVAILABLE'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Operasyon Merkezi (REC · DRV · OPS)</h1>
        <p className="text-sm opacity-80">
          Düzenli yük şablonları, pilot-kapalı sürücü/araç pazaryeri, gerçek DB tabanlı operasyon istisnaları ve yerel destek asistanı.
        </p>
      </header>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium" htmlFor="org-id">Organizasyon ID (X-Organization-Id)</label>
          <input
            id="org-id"
            className="rounded border px-3 py-1.5 text-sm bg-transparent flex-1 min-w-[220px]"
            placeholder="UUID girin"
            value={organizationId}
            onChange={e => setOrganizationId(e.target.value)}
          />
          <button
            type="button"
            className="rounded border px-4 py-1.5 text-sm font-medium"
            onClick={() => void loadAll()}
            disabled={loading}
          >
            {loading ? 'Yükleniyor…' : 'Verileri Yenile'}
          </button>
        </div>
        {errorTr && <p role="alert" className="text-sm text-red-600">{errorTr}</p>}
      </section>

      <section className="rounded-lg border p-4 space-y-2">
        <h2 className="text-lg font-semibold">Düzenli Yük ve Rota Şablonları (REC-01)</h2>
        {recurring.length === 0 ? (
          <p className="text-sm opacity-75">Henüz yüklenmiş düzenli şablon yok.</p>
        ) : (
          <ul className="divide-y text-sm">
            {recurring.map(r => (
              <li key={r.id} className="py-2 flex justify-between gap-4">
                <span><strong>{r.title}</strong> · {r.originCity} → {r.destinationCity} ({formatWeightKgTr(r.weightKg)})</span>
                <span className="opacity-80">{r.status} · {r.publicationMode}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border p-4 space-y-2">
        <h2 className="text-lg font-semibold">Operasyon İstisnaları (OPS-01)</h2>
        {exceptions.length === 0 ? (
          <p className="text-sm opacity-75">Aktif istisna bulunmuyor.</p>
        ) : (
          <ul className="divide-y text-sm">
            {exceptions.map(ex => (
              <li key={`${ex.kind}:${ex.entityId}`} className="py-2">
                <strong>[{ex.severity}]</strong> {ex.titleTr} · {formatDateTimeTr(ex.detectedAtIso)} — <em>{ex.actionLabelTr}</em>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-lg border p-4 space-y-3">
        <h2 className="text-lg font-semibold">Yerel Türkçe Destek Asistanı</h2>
        <div className="flex flex-wrap gap-2">
          <input
            className="rounded border px-3 py-1.5 text-sm bg-transparent flex-1 min-w-[220px]"
            placeholder="Örn: CPIE nasıl hesaplanır?"
            value={question}
            onChange={e => setQuestion(e.target.value)}
          />
          <button
            type="button"
            className="rounded border px-4 py-1.5 text-sm font-medium"
            onClick={() => void askAssistant()}
            disabled={loading}
          >
            Sor
          </button>
        </div>
        {answer && (
          <div className="rounded border p-3 text-sm space-y-1">
            <p className="font-medium">Mod: {answer.inferenceMode}{answer.modelName ? ` (${answer.modelName})` : ''}</p>
            <p>{answer.answerTr}</p>
            <p className="text-xs opacity-75">{answer.modelNoteTr}</p>
          </div>
        )}
      </section>

      <footer className="text-xs opacity-70">
        Canlı veri üretim kapısı: KAPALI (NO-GO) · Sürücü/araç pazaryeri: PILOT_GATED_PRIVATE_ONLY · Park/sınır verileri statik veya erişilemezse sıfır varsayılmaz.
      </footer>
    </main>
  );
}

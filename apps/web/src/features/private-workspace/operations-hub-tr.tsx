'use client';

import { useEffect, useState } from 'react';
import { formatDateTimeTr, formatWeightKgTr, translateApiErrorTr } from '@/lib/format-tr';

interface OrgOption {
  id: string;
  name: string;
  role: string;
}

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
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [recurring, setRecurring] = useState<RecurringRow[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionRow[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [errorTr, setErrorTr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Load authenticated user's organizations from existing session-backed API (no manual UUID typing).
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/v1/organizations?page=1&limit=20', { credentials: 'include' });
        if (!res.ok) return;
        const body = (await res.json()) as { items?: OrgOption[] };
        if (active && body.items && body.items.length > 0) {
          setOrgs(body.items);
          setOrganizationId(prev => prev || body.items![0]!.id);
        }
      } catch {
        // User remains unauthenticated until login
      }
    })();
    return () => { active = false; };
  }, []);

  // Clear cross-tenant state immediately whenever active organization changes.
  useEffect(() => {
    setRecurring([]);
    setExceptions([]);
    setAnswer(null);
    setErrorTr(null);
  }, [organizationId]);

  const headers = (): Record<string, string> => ({
    'content-type': 'application/json',
    ...(organizationId ? { 'x-organization-id': organizationId } : {}),
  });

  async function loadAll() {
    if (!organizationId) {
      setErrorTr('Önce oturum açın ve bir organizasyon seçin.');
      return;
    }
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

  async function acknowledgeException(ex: ExceptionRow) {
    if (!organizationId) return;
    const key = encodeURIComponent(`${organizationId}:${ex.kind}:${ex.entityId}`);
    const res = await fetch(`/api/v1/ops-assistant/exceptions/${key}/acknowledge`, {
      method: 'POST',
      headers: headers(),
      credentials: 'include',
    });
    if (res.ok) {
      setExceptions(prev => prev.filter(item => !(item.kind === ex.kind && item.entityId === ex.entityId)));
    } else {
      setErrorTr(translateApiErrorTr('FORBIDDEN'));
    }
  }

  async function askAssistant() {
    if (!question.trim() || !organizationId) return;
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
          Oturum tabanlı organizasyon bağlamı, düzenli yük/rota şablonları, operasyon istisnaları ve yerel destek asistanı.
        </p>
      </header>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium" htmlFor="org-select">Aktif Organizasyon</label>
          <select
            id="org-select"
            className="rounded border px-3 py-1.5 text-sm bg-transparent flex-1 min-w-[220px]"
            value={organizationId}
            onChange={e => setOrganizationId(e.target.value)}
            disabled={orgs.length === 0}
          >
            {orgs.length === 0 ? (
              <option value="">Oturum bekleniyor…</option>
            ) : (
              orgs.map(o => <option key={o.id} value={o.id}>{o.name} ({o.role})</option>)
            )}
          </select>
          <button
            type="button"
            className="rounded border px-4 py-1.5 text-sm font-medium"
            onClick={() => void loadAll()}
            disabled={loading || !organizationId}
          >
            {loading ? 'Yükleniyor…' : 'Verileri Yenile'}
          </button>
        </div>
        {errorTr && <p role="alert" className="text-sm text-red-600">{errorTr}</p>}
      </section>

      <section className="rounded-lg border p-4 space-y-2">
        <h2 className="text-lg font-semibold">Düzenli Yük ve Rota Şablonları (REC-01)</h2>
        {recurring.length === 0 ? (
          <p className="text-sm opacity-75">Kayıtlı düzenli şablon bulunmuyor veya yenileme bekleniyor.</p>
        ) : (
          <ul className="divide-y text-sm">
            {recurring.map(r => (
              <li key={r.id} className="py-2 flex flex-wrap justify-between gap-2">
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
              <li key={`${ex.kind}:${ex.entityId}`} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>[{ex.severity}]</strong> {ex.titleTr} · {formatDateTimeTr(ex.detectedAtIso)} — <em>{ex.actionLabelTr}</em>
                </span>
                <button
                  type="button"
                  className="rounded border px-3 py-1 text-xs"
                  onClick={() => void acknowledgeException(ex)}
                >
                  Onayla / Kapat
                </button>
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
            disabled={loading || !organizationId}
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

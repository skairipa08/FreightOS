'use client';

import { useEffect, useRef, useState } from 'react';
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

interface DriverProfileRow {
  id: string;
  displayAlias: string;
  regionCity: string;
  countryCode: string;
  licenseClasses: string[];
  redactedCrossTenant: boolean;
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
  const [driverProfiles, setDriverProfiles] = useState<DriverProfileRow[]>([]);
  const [exceptions, setExceptions] = useState<ExceptionRow[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [errorTr, setErrorTr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const activeAbortRef = useRef<AbortController | null>(null);
  const activeOrgRef = useRef('');

  useEffect(() => {
    const ctrl = new AbortController();
    void (async () => {
      try {
        const res = await fetch('/api/v1/organizations?page=1&limit=20', {
          credentials: 'include',
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const body = (await res.json()) as { items?: OrgOption[] };
        if (!ctrl.signal.aborted && body.items && body.items.length > 0) {
          setOrgs(body.items);
          setOrganizationId(prev => {
            const next = prev || body.items![0]!.id;
            activeOrgRef.current = next;
            return next;
          });
        }
      } catch {
        // Ignore abort / unauthenticated
      }
    })();
    return () => ctrl.abort();
  }, []);

  function handleOrganizationChange(nextOrgId: string) {
    // Cancel any in-flight request from the previous tenant to prevent stale cross-tenant UI updates.
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    activeOrgRef.current = nextOrgId;
    setOrganizationId(nextOrgId);
    setRecurring([]);
    setDriverProfiles([]);
    setExceptions([]);
    setAnswer(null);
    setErrorTr(null);
    setLoading(false);
  }

  const headers = (orgId: string): Record<string, string> => ({
    'content-type': 'application/json',
    'x-organization-id': orgId,
  });

  async function loadAll() {
    const targetOrg = organizationId;
    if (!targetOrg) {
      setErrorTr('Önce oturum açın ve bir organizasyon seçin.');
      return;
    }
    activeAbortRef.current?.abort();
    const ctrl = new AbortController();
    activeAbortRef.current = ctrl;
    setErrorTr(null);
    setLoading(true);
    try {
      const [recRes, exRes, drvRes] = await Promise.all([
        fetch('/api/v1/recurring-loads', { headers: headers(targetOrg), credentials: 'include', signal: ctrl.signal }),
        fetch('/api/v1/ops-assistant/exceptions', { headers: headers(targetOrg), credentials: 'include', signal: ctrl.signal }),
        fetch('/api/v1/driver-marketplace/profiles', { headers: headers(targetOrg), credentials: 'include', signal: ctrl.signal }),
      ]);
      if (ctrl.signal.aborted || activeOrgRef.current !== targetOrg) return;

      if (!recRes.ok || !exRes.ok) {
        const failed = !recRes.ok ? recRes : exRes;
        const body = (await failed.json().catch(() => ({}))) as { code?: string };
        setErrorTr(translateApiErrorTr(body.code ?? 'UNAUTHORIZED'));
        return;
      }
      setRecurring((await recRes.json()) as RecurringRow[]);
      const exBody = (await exRes.json()) as { items?: ExceptionRow[] };
      setExceptions(exBody.items ?? []);
      if (drvRes.ok) {
        setDriverProfiles((await drvRes.json()) as DriverProfileRow[]);
      } else {
        setDriverProfiles([]);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (activeOrgRef.current === targetOrg) setErrorTr(translateApiErrorTr('UNAVAILABLE'));
    } finally {
      if (activeOrgRef.current === targetOrg) setLoading(false);
    }
  }

  async function acknowledgeException(ex: ExceptionRow) {
    const targetOrg = organizationId;
    if (!targetOrg) return;
    const key = encodeURIComponent(`${targetOrg}:${ex.kind}:${ex.entityId}:v1`);
    const res = await fetch(`/api/v1/ops-assistant/exceptions/${key}/acknowledge`, {
      method: 'POST',
      headers: headers(targetOrg),
      credentials: 'include',
    });
    if (activeOrgRef.current !== targetOrg) return;
    if (res.ok) {
      setExceptions(prev => prev.filter(item => !(item.kind === ex.kind && item.entityId === ex.entityId)));
    } else {
      setErrorTr(translateApiErrorTr('FORBIDDEN'));
    }
  }

  async function askAssistant() {
    const targetOrg = organizationId;
    if (!question.trim() || !targetOrg) return;
    activeAbortRef.current?.abort();
    const ctrl = new AbortController();
    activeAbortRef.current = ctrl;
    setErrorTr(null);
    setLoading(true);
    try {
      const res = await fetch('/api/v1/ops-assistant/ask', {
        method: 'POST',
        headers: headers(targetOrg),
        credentials: 'include',
        body: JSON.stringify({ question: question.trim() }),
        signal: ctrl.signal,
      });
      if (ctrl.signal.aborted || activeOrgRef.current !== targetOrg) return;
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { code?: string };
        setErrorTr(translateApiErrorTr(body.code ?? 'UNAUTHORIZED'));
        return;
      }
      setAnswer((await res.json()) as AssistantAnswer);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (activeOrgRef.current === targetOrg) setErrorTr(translateApiErrorTr('UNAVAILABLE'));
    } finally {
      if (activeOrgRef.current === targetOrg) setLoading(false);
    }
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8 space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Operasyon Merkezi (REC · DRV · OPS)</h1>
        <p className="text-sm opacity-80">
          Oturum tabanlı organizasyon bağlamı, düzenli yük/rota şablonları, pilot-kapalı sürücü pazaryeri, operasyon istisnaları ve yerel destek asistanı.
        </p>
      </header>

      <section className="rounded-lg border p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium" htmlFor="org-select">Aktif Organizasyon</label>
          <select
            id="org-select"
            className="rounded border px-3 py-1.5 text-sm bg-transparent flex-1 min-w-[220px]"
            value={organizationId}
            onChange={e => handleOrganizationChange(e.target.value)}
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
        <h2 className="text-lg font-semibold">Sürücü ve Araç Pazaryeri (DRV-01 · Pilot Kapalı)</h2>
        {driverProfiles.length === 0 ? (
          <p className="text-sm opacity-75">Görünür profil yok (pilot uygunluğu veya doğrulanmış partner ilişkisi gerekebilir).</p>
        ) : (
          <ul className="divide-y text-sm">
            {driverProfiles.map(p => (
              <li key={p.id} className="py-2 flex flex-wrap justify-between gap-2">
                <span><strong>{p.displayAlias}</strong> · {p.regionCity}, {p.countryCode} ({p.licenseClasses.join(', ')})</span>
                <span className="opacity-80">{p.redactedCrossTenant ? 'Partner (Anonim)' : 'Şirket İçi'}</span>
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

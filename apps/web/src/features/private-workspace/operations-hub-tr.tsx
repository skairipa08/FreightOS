'use client';

import { useEffect, useRef, useState } from 'react';
import { fleetReportSchema, operationsOverviewSchema, coversDriverWindow, driverMarketplaceProfileInputSchema, licenseClassSchema, type DriverMarketplaceProfile } from '@freightos/contracts';
import { formatDateTimeTr, formatWeightKgTr, translateApiErrorTr } from '@/lib/format-tr';

interface OrgOption {
  id: string;
  name: string;
  role: string;
}

function FleetSummary({ org, active, select }: { org: OrgOption; active: boolean; select: () => void }) {
  const [summary, setSummary] = useState<ReturnType<typeof operationsOverviewSchema.parse>>();
  const [report, setReport] = useState<ReturnType<typeof fleetReportSchema.parse>>();
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function load() {
    pending.current?.abort();
    const ctrl = new AbortController();
    pending.current = ctrl;
    setSummary(undefined);
    setReport(undefined);
    setState('busy');
    async function read(path: string) {
      const result = await fetch('/api/v1/trips/' + path, {
        credentials: 'include', signal: ctrl.signal, cache: 'no-store', headers: { 'X-Organization-Id': org.id },
      });
      if (!result.ok) throw new Error('REPORT_UNAVAILABLE');
      return result.json() as Promise<unknown>;
    }
    try {
      const [snapshot, details] = await Promise.all([read('overview'), read('fleet-report')]);
      const fleet = fleetReportSchema.parse(details);
      if (fleet.organizationId !== org.id) throw new Error('REPORT_SCOPE');
      if (ctrl.signal.aborted) return;
      setSummary(operationsOverviewSchema.parse(snapshot));
      setReport(fleet);
      setState('idle');
    } catch {
      if (!ctrl.signal.aborted) setState('error');
    }
  }
  return <section className="space-y-2 rounded-lg border p-4">
    <h3>{org.name}</h3>
    <button type="button" disabled={state === 'busy'} onClick={() => void load()}>Filo raporunu getir</button>
    {!active && <button className="ml-3" type="button" onClick={select}>Bu organizasyonu yönet</button>}
    {state === 'error' && <p role="alert">Rapor alınamadı.</p>}
    {summary && report && <>
      <p>Araç {summary.totalVehicles} · Müsait {summary.availableVehicles} · Planlı sefer {summary.plannedTrips} · Devam eden {summary.runningTrips}</p>
      <details><summary>Son 28 gün · Sürücü performansı ve hat talebi</summary>
        <p>Tamamlanan iş sayısına göre ilk 100 sürücü kaydı</p>
        {report.drivers.map(d => <p key={d.driverId + d.driverName}>{d.driverName} · Zamanında teslim {d.onTime} / {d.completed}</p>)}
        {!report.drivers.length && <p>Tamamlanan sefer yok.</p>}
        <p>İlk 50 hat ve para birimi. En az dört onaylı rezervasyonda haftalık ortalama gösterilir. Müsait motorlu araç taşıma kapasitesi hattın en ağır yükünü karşılıyorsa ortalama fiyat önerilir. Ekipman uyumunu ayrıca kontrol edin.</p>
        {report.lanes.map(l => <p key={JSON.stringify(l)}>{l.originCity} ({l.originCountry}) → {l.destinationCity} ({l.destinationCountry}) · {l.bookings} iş · Gelecek hafta tahmini {l.nextWeek ?? '—'} · Öneri {l.suggestedRate ?? '—'} {l.currency}</p>)}
        {!report.lanes.length && <p>Onaylı rezervasyon yok.</p>}
      </details>
    </>}
  </section>;
}

function emptyTemplate() {
  return {
    templateKind: 'ROUTE' as 'LOAD' | 'ROUTE',
    title: '',
    originCity: '',
    originCountry: '',
    destinationCity: '',
    destinationCountry: '',
    cargoLabel: '',
    weightKg: '',
    pickupTimeHm: '08:00',
    timeZone: 'Europe/Istanbul',
    startDate: '',
    endDate: '',
    frequency: 'WEEKLY' as 'DAILY' | 'WEEKLY' | 'BIWEEKLY' | 'MONTHLY',
  };
}

interface RecurringRow {
  id: string;
  templateKind?: 'LOAD' | 'ROUTE';
  title: string;
  originCity: string;
  originCountry: string;
  destinationCity: string;
  destinationCountry: string;
  cargoLabel: string;
  weightKg: number;
  status: string;
  publicationMode: string;
  version?: number;
  routeCorridorCode?: string | null;
  schedulerLastWindowEnd?: string | null;
}

interface OccurrenceRow {
  id?: string;
  idempotencyKey: string;
  templateId: string;
  localDate: string;
  pickupAtUtcIso: string;
  dstAdjustment?: string;
  publicationState: string;
  cpieEvaluationStatus?: string;
  linkedFreightId?: string | null;
  explicitRateAmount?: string | null;
  explicitCurrency?: string | null;
}

const emptyDriverFilter = { city: '', license: '', years: '', by: '', through: '' };
const cityKey = (value: string) => value.trim().normalize('NFC').toLocaleLowerCase('tr').replaceAll('ı', 'i');
interface DriverProfileRow extends DriverMarketplaceProfile {
  redactedCrossTenant: boolean;
}

interface DriverJobRow {
  id: string;
  title: string;
  corridorLabel: string;
  requiredLicenses: string[];
  visibility: string;
  expiresAtDate: string;
  status: string;
  isOwnOrg: boolean;
}

interface DriverAppRow {
  id: string;
  jobPostingId: string;
  driverProfileId: string;
  status: string;
  isApplicant: boolean;
  isPoster: boolean;
}

interface RentalRow {
  shareCapacity?: boolean;
  partnerListing?: boolean;
  id: string;
  vehicleCategory: string;
  regionCity: string;
  countryCode: string;
  startDate: string;
  endDate: string;
  status: string;
}

interface ExceptionRow {
  kind: string;
  entityId: string;
  displayRef?: string;
  exceptionKey?: string;
  eventVersion?: string;
  severity: string;
  titleTr: string;
  actionLabelTr: string;
  detectedAtIso: string;
}

interface AssistantAnswer {
  answerTr: string;
  matchedTopic?: string | null;
  inferenceMode: 'OLLAMA_REMOTE' | 'OLLAMA_LOCAL' | 'RULE_BASED_LOCAL';
  outcomeKind?: 'REMOTE_MODEL_ANSWER' | 'LOCAL_MODEL_ANSWER' | 'SAFETY_REFUSAL' | 'UNSUPPORTED_ACTION_REFUSAL' | 'FALLBACK_RULE_BASED' | 'RULE_BASED_DIRECT';
  modelName?: string | null;
  modelNoteTr: string;
  citations?: string[];
  fallbackReason?: string | null;
  guardrailFlags?: string[];
  toolsUsed?: string[];
  deniedTools?: string[];
  syntheticDataOnly?: boolean;
  latencyMs?: number;
}

interface AssistantStatusInfo {
  remoteEnabled: boolean;
  remoteConfigured: boolean;
  remoteSyntheticOnly?: true;
  remoteAllowedModels: string[];
  remoteConfiguredModel: string | null;
  localConfiguredModel: string | null;
  fallbackMode: 'RULE_BASED_LOCAL';
  productionGateOpen: false;
  syntheticDataOnly: true;
  autonomousActionsEnabled: false;
  maxConcurrency: number;
  timeoutMs: number;
}

interface ChatMessageEntry {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  meta?: AssistantAnswer;
}

const ASSISTANT_QUICK_PROMPTS = [
  'CPIE maliyet hesaplamasında bilinmeyen ücret sıfır mı sayılır?',
  'Osmangazi geçiş ücreti çift sayılır mı?',
  'VIEWER rolü finansal anlık görüntü oluşturabilir mi?',
  'Canlı veri üretim kapısı açık mı?',
  'Bu düzenli yükü şimdi otomatik yayınla.',
] as const;

interface RefuelEvalResult {
  liveStationFeedAvailable: boolean;
  sourceMode?: string;
  baselineSource?: string;
  baselinePriceTryPerLitre?: string | null;
  storedDbRowsScanned?: number;
  stationCount?: number;
  referencePrices?: Array<{
    provincePlateCode: number | null;
    provinceName: string | null;
    priceTryPerLitre: string;
    effectiveDate: string;
    freshness: string;
    warning: string;
  }>;
  disclaimerTr: string;
  items: Array<{
    stationId: string;
    brand: string;
    priceTryPerLitre: string;
    status: string;
    netSavingsTry: string | null;
    reasons: string[];
  }>;
}

interface ParkingBorderResult {
  liveParkingFeedAvailable: boolean;
  liveBorderFeedAvailable: boolean;
  storedStaticParkingCount?: number;
  storedBorderObservationCount?: number;
  parking: {
    recommendedStops: Array<{ facilityId: string; name: string; availabilityStatus: string; detourKm: number | null }>;
    rejectedStops: Array<{ facilityId: string; name: string; reasons: string[] }>;
    warnings: string[];
  };
  border: {
    gateCode: string;
    effectiveWaitKind: string;
    additionalWaitMinutes: number | null;
    warnings: string[];
  };
}

export function OperationsHubTr() {
  const [orgs, setOrgs] = useState<OrgOption[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [activeTab, setActiveTab] = useState<'REC' | 'DRV' | 'FUEL' | 'OPS'>('REC');

  const [recurring, setRecurring] = useState<RecurringRow[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [occurrences, setOccurrences] = useState<OccurrenceRow[]>([]);
  const [approveRate, setApproveRate] = useState('');
  const [publishSnapshotId, setPublishSnapshotId] = useState('');
  const [tplForm, setTplForm] = useState(emptyTemplate);
  const [editingTpl, setEditingTpl] = useState<{ id: string; version: number; title: string } | null>(null);

  const [driverProfiles, setDriverProfiles] = useState<DriverProfileRow[]>([]);
  const [driverJobs, setDriverJobs] = useState<DriverJobRow[]>([]);
  const [driverApps, setDriverApps] = useState<DriverAppRow[]>([]);
  const [rentals, setRentals] = useState<RentalRow[]>([]);
  const [driverFilter, setDriverFilter] = useState(emptyDriverFilter);
  const filteredDrivers = driverProfiles.filter(profile =>
    (!driverFilter.license || profile.licenseClasses.some(code => code === driverFilter.license))
    && (!driverFilter.years || profile.yearsExperience >= Number(driverFilter.years))
    && coversDriverWindow(profile, driverFilter.by, driverFilter.through)
    && cityKey(profile.regionCity).includes(cityKey(driverFilter.city)));
  const [jobForm, setJobForm] = useState({ title: '', corridorLabel: '', expiresAtDate: '', license: '', visibility: 'TENANT_ONLY' });
  const [rentalForm, setRentalForm] = useState({ vehicleCategory: 'TRACTOR' as 'TRACTOR' | 'SEMI_TRAILER' | 'RIGID_TRUCK' | 'REEFER_TRAILER' | 'LIGHT_COMMERCIAL', regionCity: 'Istanbul', countryCode: 'TR', shareCapacity: false, startDate: '', endDate: '' });

  const [fuelProvinceInput, setFuelProvinceInput] = useState('34,41,16');
  const [borderGateCode, setBorderGateCode] = useState('KAPIKULE');
  const [fuelEval, setFuelEval] = useState<RefuelEvalResult | null>(null);
  const [parkingBorderEval, setParkingBorderEval] = useState<ParkingBorderResult | null>(null);

  const [exceptions, setExceptions] = useState<ExceptionRow[]>([]);
  const [exceptionState, setExceptionState] = useState<'pending' | 'ready' | 'error'>('pending');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<AssistantAnswer | null>(null);
  const [assistantStatus, setAssistantStatus] = useState<AssistantStatusInfo | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessageEntry[]>([]);
  const [preferredAiMode, setPreferredAiMode] = useState<'AUTO' | 'RULE_BASED_LOCAL'>('AUTO');

  const [noticeTr, setNoticeTr] = useState<string | null>(null);
  const [errorTr, setErrorTr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const activeAbortRef = useRef<AbortController | null>(null);
  const activeOrgRef = useRef('');
  const requestGenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const ctrl = new AbortController();
    void (async () => {
      try {
        const res = await fetch('/api/v1/organizations?page=1&limit=20', {
          credentials: 'include',
          signal: ctrl.signal,
        });
        if (!res.ok || ctrl.signal.aborted || !mountedRef.current) return;
        const body = (await res.json()) as { items?: OrgOption[] };
        if (!ctrl.signal.aborted && mountedRef.current && body.items && body.items.length > 0) {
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
    return () => {
      mountedRef.current = false;
      ctrl.abort();
      activeAbortRef.current?.abort();
    };
  }, []);

  function isCurrent(gen: number, targetOrg: string, signal?: AbortSignal): boolean {
    return mountedRef.current && requestGenRef.current === gen && activeOrgRef.current === targetOrg && !signal?.aborted;
  }

  useEffect(() => {
    if (activeTab !== 'OPS' || !organizationId || loading) return;
    const controller = new AbortController();
    const { signal } = controller;
    const gen = requestGenRef.current;
    let busy = false;
    async function refreshExceptions() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const response = await fetch('/api/v1/ops-assistant/exceptions', {
          credentials: 'include', headers: { 'X-Organization-Id': organizationId }, signal, cache: 'no-store',
        });
        if (!response.ok) throw new Error('EXCEPTIONS_UNAVAILABLE');
        const data = await response.json() as { organizationId: string; items: ExceptionRow[] };
        if (data.organizationId !== organizationId || !Array.isArray(data.items)) throw new Error('EXCEPTIONS_SCOPE');
        if (isCurrent(gen, organizationId, signal)) {
          setExceptions(data.items);
          setExceptionState('ready');
        }
      } catch {
        if (isCurrent(gen, organizationId, signal)) setExceptionState('error');
      } finally { busy = false; }
    }
    void refreshExceptions();
    const timer = setInterval(refreshExceptions, 60000);
    document.addEventListener('visibilitychange', refreshExceptions);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshExceptions);
    };
  }, [activeTab, organizationId, loading]);

  function handleOrganizationChange(nextOrgId: string) {
    requestGenRef.current += 1;
    activeAbortRef.current?.abort();
    activeAbortRef.current = null;
    activeOrgRef.current = nextOrgId;
    setOrganizationId(nextOrgId);
    setRecurring([]);
    setTplForm(emptyTemplate());
    setApproveRate('');
    setPublishSnapshotId('');
    setSelectedTemplateId('');
    setOccurrences([]);
    setEditingTpl(null);
    setDriverProfiles([]);
    setDriverFilter(emptyDriverFilter);
    setJobForm({ title: '', corridorLabel: '', expiresAtDate: '', license: '', visibility: 'TENANT_ONLY' });
    setDriverJobs([]);
    setDriverApps([]);
    setRentals([]);
    setRentalForm(previous => ({ ...previous, shareCapacity: false, regionCity: '', startDate: '', endDate: '' }));
    setFuelEval(null);
    setParkingBorderEval(null);
    setExceptions([]);
    setExceptionState('pending');
    setAnswer(null);
    setAssistantStatus(null);
    setChatMessages([]);
    setNoticeTr(null);
    setErrorTr(null);
    setLoading(false);
  }

  const headers = (orgId: string): Record<string, string> => ({
    'content-type': 'application/json',
    'x-organization-id': orgId,
  });

  async function apiJson<T>(
    path: string,
    targetOrg: string,
    gen: number,
    init?: RequestInit,
  ): Promise<{ ok: true; data: T } | { ok: false; aborted?: boolean; code: string }> {
    const res = await fetch(path, {
      ...init,
      headers: headers(targetOrg),
      credentials: 'include',
    });
    if (!isCurrent(gen, targetOrg, init?.signal ?? undefined)) return { ok: false, aborted: true, code: 'ABORTED' };
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { code?: string; message?: string };
      if (!isCurrent(gen, targetOrg, init?.signal ?? undefined)) return { ok: false, aborted: true, code: 'ABORTED' };
      return { ok: false, code: body.code ?? body.message ?? `HTTP_${res.status}` };
    }
    const data = (await res.json()) as T;
    if (!isCurrent(gen, targetOrg, init?.signal ?? undefined)) return { ok: false, aborted: true, code: 'ABORTED' };
    return { ok: true, data };
  }

  async function loadAll() {
    const targetOrg = organizationId;
    if (!targetOrg) {
      setErrorTr('Önce oturum açın ve bir organizasyon seçin.');
      return;
    }
    activeAbortRef.current?.abort();
    const ctrl = new AbortController();
    activeAbortRef.current = ctrl;
    const gen = ++requestGenRef.current;
    setErrorTr(null);
    setNoticeTr(null);
    setLoading(true);
    try {
      const [rec, ex, drv, jobs, apps, rent, aiStatus] = await Promise.all([
        apiJson<RecurringRow[]>('/api/v1/recurring-loads', targetOrg, gen, { signal: ctrl.signal }),
        apiJson<{ items?: ExceptionRow[] }>('/api/v1/ops-assistant/exceptions', targetOrg, gen, { signal: ctrl.signal }),
        apiJson<DriverProfileRow[]>('/api/v1/driver-marketplace/profiles', targetOrg, gen, { signal: ctrl.signal }),
        apiJson<DriverJobRow[]>('/api/v1/driver-marketplace/jobs', targetOrg, gen, { signal: ctrl.signal }),
        apiJson<DriverAppRow[]>('/api/v1/driver-marketplace/applications', targetOrg, gen, { signal: ctrl.signal }),
        apiJson<RentalRow[]>('/api/v1/driver-marketplace/rentals', targetOrg, gen, { signal: ctrl.signal }),
        apiJson<AssistantStatusInfo>('/api/v1/ops-assistant/status', targetOrg, gen, { signal: ctrl.signal }),
      ]);
      if (!isCurrent(gen, targetOrg, ctrl.signal)) return;
      if (!rec.ok && !rec.aborted) {
        setErrorTr(translateApiErrorTr(rec.code));
        return;
      }
      if (rec.ok) setRecurring(rec.data);
      if (ex.ok) setExceptions(ex.data.items ?? []);
      setExceptionState(ex.ok ? 'ready' : 'error');
      if (aiStatus.ok) setAssistantStatus(aiStatus.data);
      setDriverProfiles(drv.ok ? drv.data : []);
      setDriverJobs(jobs.ok ? jobs.data : []);
      setDriverApps(apps.ok ? apps.data : []);
      setRentals(rent.ok ? rent.data : []);
      setNoticeTr('Veriler güncel organizasyon bağlamıyla yenilendi.');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (isCurrent(gen, targetOrg)) setErrorTr(translateApiErrorTr('UNAVAILABLE'));
    } finally {
      if (isCurrent(gen, targetOrg)) setLoading(false);
    }
  }

  async function runAction(fn: (targetOrg: string, gen: number) => Promise<void>) {
    const targetOrg = organizationId;
    if (!targetOrg) return;
    const gen = ++requestGenRef.current;
    setErrorTr(null);
    setNoticeTr(null);
    setLoading(true);
    try {
      await fn(targetOrg, gen);
    } catch {
      if (isCurrent(gen, targetOrg)) setErrorTr(translateApiErrorTr('UNAVAILABLE'));
    } finally {
      if (isCurrent(gen, targetOrg)) setLoading(false);
    }
  }

  async function createTemplate() {
    await runAction(async (org, gen) => {
      const r = await apiJson<RecurringRow>('/api/v1/recurring-loads', org, gen, {
        method: 'POST',
        body: JSON.stringify({
          templateKind: tplForm.templateKind,
          title: tplForm.title.trim(),
          originCity: tplForm.originCity.trim(),
          originCountry: tplForm.originCountry.trim().toUpperCase(),
          destinationCity: tplForm.destinationCity.trim(),
          destinationCountry: tplForm.destinationCountry.trim().toUpperCase(),
          cargoLabel: tplForm.cargoLabel.trim(),
          weightKg: Number(tplForm.weightKg),
          publicationMode: 'DRAFT_ONLY',
          schedule: {
            frequency: tplForm.frequency,
            pickupTimeHm: tplForm.pickupTimeHm,
            timeZone: tplForm.timeZone,
            startDate: tplForm.startDate,
            endDate: tplForm.endDate || null,
            excludedDates: [],
          },
        }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setRecurring(prev => [r.data, ...prev]);
      setTplForm(p => ({ ...p, title: '' }));
      setNoticeTr('Düzenli şablon oluşturuldu.');
    });
  }

  async function saveTemplateEdit() {
    if (!editingTpl) return;
    await runAction(async (org, gen) => {
      const r = await apiJson<RecurringRow>(`/api/v1/recurring-loads/${editingTpl.id}`, org, gen, {
        method: 'PATCH',
        body: JSON.stringify({ version: editingTpl.version, title: editingTpl.title.trim() }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setRecurring(prev => prev.map(item => (item.id === r.data.id ? r.data : item)));
      setEditingTpl(null);
      setNoticeTr('Şablon güncellendi.');
    });
  }

  async function templateLifecycle(id: string, action: 'pause' | 'resume' | 'cancel') {
    await runAction(async (org, gen) => {
      const r = await apiJson<RecurringRow>(`/api/v1/recurring-loads/${id}/${action}`, org, gen, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setRecurring(prev => prev.map(item => (item.id === r.data.id ? r.data : item)));
      setNoticeTr(`Şablon durumu güncellendi: ${r.data.status}`);
    });
  }

  async function generateAndLoadOccurrences(id: string) {
    await runAction(async (org, gen) => {
      const start = new Date().toISOString().slice(0, 10);
      const end = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
      const genRes = await apiJson<{ createdCount: number }>(`/api/v1/recurring-loads/${id}/generate`, org, gen, {
        method: 'POST',
        body: JSON.stringify({ windowStartDate: start, windowEndDate: end }),
      });
      if (!genRes.ok) { if (!genRes.aborted) setErrorTr(translateApiErrorTr(genRes.code)); return; }
      const listRes = await apiJson<OccurrenceRow[]>(`/api/v1/recurring-loads/${id}/occurrences`, org, gen);
      if (!listRes.ok) { if (!listRes.aborted) setErrorTr(translateApiErrorTr(listRes.code)); return; }
      if (selectedTemplateId !== id) {
        setApproveRate('');
        setPublishSnapshotId('');
      }
      setSelectedTemplateId(id);
      setOccurrences(listRes.data);
      setNoticeTr(`${genRes.data.createdCount} oluşum üretildi (yalnızca taslak/onay bekleyen).`);
    });
  }

  async function approveOccurrenceDraft(occId: string) {
    await runAction(async (org, gen) => {
      const r = await apiJson<{ freightId: string; freightStatus: string }>(`/api/v1/recurring-loads/occurrences/${occId}/approve-freight`, org, gen, {
        method: 'POST',
        body: JSON.stringify({ rateAmount: approveRate.trim(), currency: 'TRY' }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setOccurrences(prev => prev.map(o => (o.id === occId ? { ...o, linkedFreightId: r.data.freightId, publicationState: 'APPROVED', explicitRateAmount: approveRate.trim() } : o)));
      setNoticeTr(`Taslak yük oluşturuldu (${r.data.freightStatus}). Yayın için taze CPIE snapshot gereklidir.`);
    });
  }

  async function publishOccurrence(occId: string) {
    await runAction(async (org, gen) => {
      const r = await apiJson<{ freightId: string; freightStatus: string }>(`/api/v1/recurring-loads/occurrences/${occId}/publish-freight`, org, gen, {
        method: 'POST',
        body: JSON.stringify({ cpieSnapshotId: publishSnapshotId.trim(), confirmExplicitPublication: true }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setOccurrences(prev => prev.map(o => (o.id === occId ? { ...o, publicationState: 'PUBLISHED', cpieEvaluationStatus: 'VALID' } : o)));
      setNoticeTr(`Yük açık onay ve taze CPIE ile yayınlandı (${r.data.freightStatus}).`);
    });
  }

  async function runScheduler() {
    await runAction(async (org, gen) => {
      const r = await apiJson<{ templatesProcessed: number; occurrencesGenerated: number }>('/api/v1/recurring-loads/scheduler/run', org, gen, {
        method: 'POST',
        body: JSON.stringify({ lookaheadDays: 14, maxCatchUpDays: 7 }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setNoticeTr(`Zamanlayıcı çalıştı: ${r.data.templatesProcessed} şablon, ${r.data.occurrencesGenerated} yeni oluşum.`);
    });
  }

  async function createDriverProfile(form: HTMLFormElement) {
    const values = new FormData(form);
    const input = driverMarketplaceProfileInputSchema.safeParse({
      displayAlias: values.get('alias'), regionCity: values.get('city'),
      countryCode: String(values.get('country')).toUpperCase(),
      licenseClasses: values.getAll('license'), availableFromDate: values.get('available'),
      availableUntilDate: values.get('until') || null,
      yearsExperience: values.get('years') ? Number(values.get('years')) : undefined,
      consentGranted: values.has('consent'), visibility: values.get('visibility'),
    });
    if (!input.success) {
      setErrorTr('Profil bilgilerini, en az bir ehliyet sınıfı seçildiğini ve rıza kaydını kontrol edin.');
      return;
    }
    await runAction(async (org, gen) => {
      const r = await apiJson<DriverProfileRow>('/api/v1/driver-marketplace/profiles', org, gen, {
        method: 'POST',
        body: JSON.stringify(input.data),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setDriverProfiles(prev => [{ ...r.data, redactedCrossTenant: false }, ...prev]);
      form.reset();
      setDriverFilter(emptyDriverFilter);
      setNoticeTr('Sürücü profili rıza kaydıyla oluşturuldu.');
    });
  }

  async function revokeDriverConsent(profileId: string) {
    await runAction(async (org, gen) => {
      const r = await apiJson<{ id: string }>(`/api/v1/driver-marketplace/profiles/${profileId}/revoke-consent`, org, gen, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setDriverProfiles(prev => prev.filter(p => p.id !== profileId));
      setNoticeTr('Rıza geri çekildi ve profil görünürlükten kaldırıldı.');
    });
  }

  async function createDriverJob() {
    await runAction(async (org, gen) => {
      const r = await apiJson<DriverJobRow>('/api/v1/driver-marketplace/jobs', org, gen, {
        method: 'POST',
        body: JSON.stringify({
          title: jobForm.title.trim(),
          corridorLabel: jobForm.corridorLabel.trim(),
          requiredLicenses: [jobForm.license],
          visibility: jobForm.visibility,
          expiresAtDate: jobForm.expiresAtDate,
        }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setDriverJobs(prev => [{ ...r.data, isOwnOrg: true }, ...prev]);
      setJobForm(p => ({ ...p, title: '' }));
      setNoticeTr('İş ilanı oluşturuldu.');
    });
  }

  async function closeJob(jobId: string) {
    await runAction(async (org, gen) => {
      const r = await apiJson<DriverJobRow>(`/api/v1/driver-marketplace/jobs/${jobId}/close`, org, gen, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setDriverJobs(prev => prev.filter(j => j.id !== jobId));
      setNoticeTr('İş ilanı kapatıldı.');
    });
  }

  async function applyToJob(jobPostingId: string, profileId: string) {
    const ownProfile = driverProfiles.find(p => p.id === profileId && !p.redactedCrossTenant);
    if (!ownProfile) {
      setErrorTr('Başvuru için önce şirket içi onaylı bir sürücü profili oluşturun.');
      return;
    }
    await runAction(async (org, gen) => {
      const r = await apiJson<DriverAppRow>('/api/v1/driver-marketplace/applications', org, gen, {
        method: 'POST',
        body: JSON.stringify({ jobPostingId, driverProfileId: ownProfile.id }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setDriverApps(prev => [{ ...r.data, isApplicant: true, isPoster: driverJobs.some(job => job.id === jobPostingId && job.isOwnOrg) }, ...prev]);
      setNoticeTr('Başvuru iletildi.');
    });
  }

  async function updateAppStatus(appId: string, status: string) {
    await runAction(async (org, gen) => {
      const r = await apiJson<DriverAppRow>(`/api/v1/driver-marketplace/applications/${appId}/status`, org, gen, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setDriverApps(prev => prev.map(a => (a.id === appId ? { ...a, status: r.data.status } : a)));
      setNoticeTr(`Başvuru durumu güncellendi: ${r.data.status}`);
    });
  }

  async function createRental() {
    await runAction(async (org, gen) => {
      const r = await apiJson<RentalRow>('/api/v1/driver-marketplace/rentals', org, gen, {
        method: 'POST',
        body: JSON.stringify(rentalForm),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setRentals(prev => [r.data, ...prev]);
      setRentalForm(previous => ({ ...previous, shareCapacity: false }));
      setNoticeTr(rentalForm.shareCapacity ? 'Kiralık kapasite doğrulanmış ortaklarla paylaşıldı.' : 'Araç kiralama talebi açıldı (ödeme kapalı).');
    });
  }

  async function updateRental(rentalId: string, status: 'REVIEWING' | 'CLOSED') {
    await runAction(async (org, gen) => {
      const r = await apiJson<RentalRow>(`/api/v1/driver-marketplace/rentals/${rentalId}/status`, org, gen, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setRentals(prev => prev.map(item => (item.id === rentalId ? r.data : item)));
      setNoticeTr(`Kiralama talebi durumu: ${r.data.status}`);
    });
  }

  async function evaluateFuelAndParking() {
    await runAction(async (org, gen) => {
      const plates = fuelProvinceInput
        .split(',')
        .map(s => Number(s.trim()))
        .filter(n => Number.isInteger(n) && n >= 1 && n <= 81);
      const [fRes, pRes] = await Promise.all([
        apiJson<RefuelEvalResult>('/api/v1/live-data/refuel-stops/evaluate', org, gen, {
          method: 'POST',
          body: JSON.stringify({
            fuelCategory: 'DIESEL',
            ...(plates.length > 0 ? { provincePlateCodes: plates } : {}),
            litresPer100Km: 32,
            tankCapacityLitres: 800,
            remainingFuelLitres: 300,
            driverCostPerHourTry: '250.00',
          }),
        }),
        apiJson<ParkingBorderResult>('/api/v1/live-data/parking-border/evaluate', org, gen, {
          method: 'POST',
          body: JSON.stringify({
            maxDetourKm: 15,
            hasVerifiedDriverHistory: false,
            ...(borderGateCode.trim() ? { gateCode: borderGateCode.trim().toUpperCase() } : {}),
            direction: 'BOTH',
            borderAlreadyIncludedInRoute: false,
          }),
        }),
      ]);
      if (fRes.ok) setFuelEval(fRes.data);
      if (pRes.ok) setParkingBorderEval(pRes.data);
      if (fRes.ok || pRes.ok) setNoticeTr('Yakıt, park ve sınır değerlendirmesi sunucu PostgreSQL kayıtları üzerinden çalıştırıldı.');
    });
  }

  async function acknowledgeException(ex: ExceptionRow) {
    if (!ex.exceptionKey) {
      setErrorTr('Sunucu onay anahtarı (exceptionKey) bulunamadı.');
      return;
    }
    await runAction(async (org, gen) => {
      const encoded = encodeURIComponent(ex.exceptionKey!);
      const r = await apiJson<{ id: string }>(`/api/v1/ops-assistant/exceptions/${encoded}/acknowledge`, org, gen, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      setExceptions(prev => prev.filter(item => item.exceptionKey !== ex.exceptionKey));
      setNoticeTr('İstisna sürümlü anahtarla onaylandı.');
    });
  }

  async function askAssistant(overrideQuestion?: string) {
    const cleanQ = (overrideQuestion ?? question).trim();
    if (cleanQ.length < 2) return;
    const recentHistory = chatMessages.slice(-6).map(m => ({
      role: m.role,
      content: m.content.slice(0, 600),
    }));
    await runAction(async (org, gen) => {
      const r = await apiJson<AssistantAnswer>('/api/v1/ops-assistant/ask', org, gen, {
        method: 'POST',
        body: JSON.stringify({
          question: cleanQ,
          ...(recentHistory.length > 0 ? { history: recentHistory } : {}),
          preferredMode: preferredAiMode,
        }),
      });
      if (!r.ok) { if (!r.aborted) setErrorTr(translateApiErrorTr(r.code)); return; }
      const stamp = `${Date.now()}-${chatMessages.length}`;
      setChatMessages(prev => [
        ...prev.slice(-10),
        { id: `u-${stamp}`, role: 'user', content: cleanQ },
        { id: `a-${stamp}`, role: 'assistant', content: r.data.answerTr, meta: r.data },
      ]);
      setAnswer(r.data);
      if (!overrideQuestion) setQuestion('');
    });
  }

  return (
    <main className="ops-hub mx-auto max-w-6xl px-4 py-8 space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold">Operasyon Merkezi (REC · DRV · Yakıt/Park/Sınır · OPS)</h1>
        <p className="text-sm opacity-80">
          Oturum tabanlı organizasyon bağlamı. Bilinmeyen veriler sıfır varsayılmaz; üretim kapısı kapalıdır (NO-GO).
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
            {orgs.length === 0 ? <option value="">Oturum bekleniyor…</option> : orgs.map(o => (
              <option key={o.id} value={o.id}>{o.name} ({o.role})</option>
            ))}
          </select>
          <button type="button" className="rounded border px-4 py-1.5 text-sm font-medium" onClick={() => void loadAll()} disabled={loading || !organizationId}>
            {loading ? 'Yükleniyor…' : 'Verileri Yenile'}
          </button>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Operasyon Modülleri">
          {([['REC', 'Düzenli Yük & Rota'], ['DRV', 'Sürücü & Araç Pazaryeri'], ['FUEL', 'Yakıt · Park · Sınır'], ['OPS', 'İstisna & Yerel Asistan']] as const).map(([key, label]) => (
            <button key={key} role="tab" aria-selected={activeTab === key} type="button" onClick={() => setActiveTab(key)}
              className={`rounded border px-3 py-1.5 text-xs font-medium ${activeTab === key ? 'bg-black/10 underline' : ''}`}>
              {label}
            </button>
          ))}
        </div>
        {errorTr && <p role="alert" className="text-sm text-red-600">{errorTr}</p>}
        {noticeTr && <p role="status" className="text-sm text-emerald-700">{noticeTr}</p>}
      </section>

      {activeTab === 'REC' && (
        <section className="rounded-lg border p-4 space-y-4">
          <div className="flex flex-wrap justify-between items-center gap-2">
            <h2 className="text-lg font-semibold">Düzenli Yük ve Rota Şablonları (REC-01)</h2>
            <button type="button" className="rounded border px-3 py-1 text-xs" onClick={() => void runScheduler()} disabled={loading || !organizationId}>
              Zamanlayıcıyı Çalıştır (14g)
            </button>
          </div>

          <form aria-label="Düzenli taşıma" className="grid gap-2 sm:grid-cols-4 text-sm [&>*]:min-w-0" onSubmit={event => { event.preventDefault(); void createTemplate(); }}>
            <select aria-label="Şablon türü" className="rounded border px-2 py-1 bg-transparent" value={tplForm.templateKind} onChange={e => setTplForm(p => ({ ...p, templateKind: e.target.value as 'LOAD' | 'ROUTE' }))}>
              <option value="ROUTE">Rota Şablonu</option>
              <option value="LOAD">Yük Şablonu</option>
            </select>
            <input className="rounded border px-2 py-1 bg-transparent" placeholder="Başlık" value={tplForm.title} onChange={e => setTplForm(p => ({ ...p, title: e.target.value }))} />
            <input className="rounded border px-2 py-1 bg-transparent" placeholder="Çıkış şehri" value={tplForm.originCity} onChange={e => setTplForm(p => ({ ...p, originCity: e.target.value }))} />
            <input className="rounded border px-2 py-1 bg-transparent" placeholder="Varış şehri" value={tplForm.destinationCity} onChange={e => setTplForm(p => ({ ...p, destinationCity: e.target.value }))} />
            <input className="rounded border px-2 py-1 bg-transparent" placeholder="Yük türü" value={tplForm.cargoLabel} onChange={e => setTplForm(p => ({ ...p, cargoLabel: e.target.value }))} />
            <input required className="rounded border px-2 py-1 bg-transparent" type="number" min="1" max="100000" placeholder="Ağırlık (kg)" value={tplForm.weightKg} onChange={e => setTplForm(p => ({ ...p, weightKg: e.target.value }))} />
            {(['originCountry', 'destinationCountry'] as const).map(key => (
              <input key={key} required className="rounded border px-2 py-1 bg-transparent" pattern="[A-Za-z]{2}" maxLength={2}
                placeholder={key === 'originCountry' ? 'Çıkış ülkesi (TR)' : 'Varış ülkesi (DE)'} value={tplForm[key]}
                onChange={e => setTplForm(p => ({ ...p, [key]: e.target.value.toUpperCase() }))} />
            ))}
            <select aria-label="Tekrar sıklığı" className="rounded border px-2 py-1 bg-transparent" value={tplForm.frequency} onChange={e => setTplForm(p => ({ ...p, frequency: e.target.value as typeof p.frequency }))}>
              <option value="DAILY">Her gün</option><option value="WEEKLY">Her hafta</option>
              <option value="BIWEEKLY">İki haftada bir</option><option value="MONTHLY">Her ay</option>
            </select>
            {(['startDate', 'endDate', 'pickupTimeHm', 'timeZone'] as const).map(key => (
              <label key={key} className="grid gap-1 text-xs">
                {{ startDate: 'İlk yükleme', endDate: 'Son tarih (isteğe bağlı)', pickupTimeHm: 'Yükleme saati', timeZone: 'Saat dilimi' }[key]}
                <input required={key !== 'endDate'} className="min-w-0 rounded border px-2 py-1 bg-transparent"
                  type={key === 'timeZone' ? 'text' : key === 'pickupTimeHm' ? 'time' : 'date'}
                  min={key === 'endDate' ? tplForm.startDate : undefined} value={tplForm[key]}
                  onChange={e => setTplForm(p => ({ ...p, [key]: e.target.value }))} />
              </label>
            ))}
            {tplForm.frequency === 'MONTHLY' && Number(tplForm.startDate.slice(-2)) > 28 && (
              <p role="status" className="text-xs sm:col-span-4">Seçtiğiniz günün bulunmadığı aylar atlanır. Her ay yükleme için 1–28 arasında bir gün seçin.</p>
            )}
            <button type="submit" className="rounded border px-3 py-1 font-medium" disabled={loading || !organizationId || ![tplForm.title, tplForm.originCity, tplForm.destinationCity, tplForm.cargoLabel].every(value => value.trim())}>
              Şablon Oluştur
            </button>
          </form>

          {editingTpl && (
            <div className="flex flex-wrap gap-2 rounded border p-2 text-sm">
              <input className="rounded border px-2 py-1 bg-transparent flex-1" value={editingTpl.title} onChange={e => setEditingTpl({ ...editingTpl, title: e.target.value })} />
              <button type="button" className="rounded border px-3 py-1 text-xs" onClick={() => void saveTemplateEdit()}>Kaydet</button>
              <button type="button" className="rounded border px-3 py-1 text-xs" onClick={() => setEditingTpl(null)}>Vazgeç</button>
            </div>
          )}

          {recurring.length === 0 ? (
            <p className="text-sm opacity-75">Kayıtlı düzenli şablon bulunmuyor.</p>
          ) : (
            <ul className="divide-y text-sm">
              {recurring.map(r => (
                <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong>[{r.templateKind ?? 'LOAD'}] {r.title}</strong> · {r.originCity} → {r.destinationCity} ({formatWeightKgTr(r.weightKg)}) · <em>{r.status}</em>
                  </span>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {r.status !== 'CANCELLED' && (
                      <>
                        <button type="button" className="rounded border px-2 py-1" onClick={() => setEditingTpl({ id: r.id, version: r.version ?? 1, title: r.title })}>Düzenle</button>
                        <button type="button" className="rounded border px-2 py-1" onClick={() => void generateAndLoadOccurrences(r.id)}>Üret</button>
                      </>
                    )}
                    {r.status === 'ACTIVE' && <button type="button" className="rounded border px-2 py-1" onClick={() => void templateLifecycle(r.id, 'pause')}>Duraklat</button>}
                    {r.status === 'PAUSED' && <button type="button" className="rounded border px-2 py-1" onClick={() => void templateLifecycle(r.id, 'resume')}>Sürdür</button>}
                    {r.status !== 'CANCELLED' && <button type="button" className="rounded border px-2 py-1 text-red-600" onClick={() => void templateLifecycle(r.id, 'cancel')}>İptal</button>}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {selectedTemplateId && (
            <div className="rounded border p-3 space-y-2 text-sm">
              <div className="flex flex-wrap gap-2 items-center">
                <strong>Oluşumlar:</strong>
                <input className="rounded border px-2 py-1 text-xs bg-transparent w-28" placeholder="Navlun TRY" value={approveRate} onChange={e => setApproveRate(e.target.value)} />
                <input className="rounded border px-2 py-1 text-xs bg-transparent flex-1 min-w-[200px]" placeholder="Yayın için CPIE Snapshot UUID" value={publishSnapshotId} onChange={e => setPublishSnapshotId(e.target.value)} />
              </div>
              {occurrences.map(o => (
                <div key={o.idempotencyKey} className="flex flex-wrap justify-between items-center gap-2 border-t pt-2 text-xs">
                  <span>{o.localDate} ({formatDateTimeTr(o.pickupAtUtcIso)}) · DST: {o.dstAdjustment ?? 'NONE'} · <strong>{o.publicationState}</strong></span>
                  <div className="flex gap-1.5">
                    {o.id && !o.linkedFreightId && (o.publicationState === 'DRAFT' || o.publicationState === 'PENDING_APPROVAL') && (
                      <button type="button" className="rounded border px-2 py-1" disabled={loading || !approveRate.trim()} onClick={() => void approveOccurrenceDraft(o.id!)}>Taslak Onayla</button>
                    )}
                    {o.id && o.publicationState === 'APPROVED' && (
                      <button type="button" className="rounded border px-2 py-1" disabled={!publishSnapshotId.trim()} onClick={() => void publishOccurrence(o.id!)}>CPIE ile Yayınla</button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'DRV' && (
        <section className="rounded-lg border p-4 space-y-4 text-sm">
          <h2 className="text-lg font-semibold">Sürücü ve Araç Pazaryeri (DRV-01 · PILOT_GATED_PRIVATE_ONLY)</h2>

          <form key={organizationId} aria-label="Sürücü profili" onSubmit={event => {
            event.preventDefault();
            void createDriverProfile(event.currentTarget);
          }}>
            <fieldset disabled={loading || !organizationId} className="grid min-w-0 gap-2 sm:grid-cols-3">
              <label>Sürücü takma adı<input className="block w-full rounded border px-2 py-1 bg-transparent" name="alias" required minLength={2} maxLength={60} /></label>
              <label>Şehir<input className="block w-full rounded border px-2 py-1 bg-transparent" name="city" required minLength={2} maxLength={80} /></label>
              <label>Ülke kodu<input className="block w-full rounded border px-2 py-1 bg-transparent" name="country" required pattern="[A-Za-z]{2}" maxLength={2} /></label>
              <label>Deneyim (yıl)<input className="block w-full rounded border px-2 py-1 bg-transparent" name="years" type="number" required min={0} max={50} /></label>
              <label>Müsaitlik başlangıcı<input className="block w-full rounded border px-2 py-1 bg-transparent" name="available" type="date" required /></label>
              <label>Müsaitlik bitişi (isteğe bağlı)<input className="block w-full rounded border px-2 py-1 bg-transparent" name="until" type="date" /></label>
              <label>Görünürlük<select className="block w-full rounded border px-2 py-1 bg-transparent" name="visibility">
                <option value="TENANT_ONLY">Yalnızca şirketim</option>
                <option value="VERIFIED_PARTNERS">Doğrulanmış iş ortakları</option>
              </select></label>
              <fieldset className="sm:col-span-3 flex flex-wrap gap-3">
                <legend>Ehliyet ve belgeler</legend>
                {licenseClassSchema.options.map(code => <label key={code}><input type="checkbox" name="license" value={code} /> {code}</label>)}
              </fieldset>
              <label className="sm:col-span-2 flex items-center gap-2"><input type="checkbox" name="consent" required /> Açık rıza onaylı</label>
              <button type="submit" className="rounded border px-3 py-1">Profil Ekle</button>
            </fieldset>
          </form>
          <fieldset className="grid min-w-0 gap-2 sm:grid-cols-4">
            <legend>Profil filtreleri</legend>
            <label>Şehir ara<input type="search" className="block w-full rounded border px-2 py-1 bg-transparent" value={driverFilter.city} onChange={e => setDriverFilter({ ...driverFilter, city: e.target.value })} /></label>
            <label>Ehliyet sınıfı<select className="block w-full rounded border px-2 py-1 bg-transparent" value={driverFilter.license} onChange={e => setDriverFilter({ ...driverFilter, license: e.target.value })}>
              <option value="">Tümü</option>{licenseClassSchema.options.map(code => <option key={code}>{code}</option>)}
            </select></label>
            <label>En az deneyim (yıl)<input className="block w-full rounded border px-2 py-1 bg-transparent" type="number" min={0} max={50} value={driverFilter.years} onChange={e => setDriverFilter({ ...driverFilter, years: e.target.value })} /></label>
            <label>En geç başlangıç<input className="block w-full rounded border px-2 py-1 bg-transparent" type="date" value={driverFilter.by} onChange={e => setDriverFilter({ ...driverFilter, by: e.target.value })} /></label>
            <label>Geçici işin son günü<input className="block w-full rounded border px-2 py-1 bg-transparent" type="date" min={driverFilter.by} value={driverFilter.through} onChange={e => setDriverFilter({ ...driverFilter, through: e.target.value })} /></label>
          </fieldset>
          <ul className="divide-y" aria-label="Sürücü profilleri">
            {filteredDrivers.map(p => (
              <li key={p.id} className="py-1.5 flex flex-wrap justify-between gap-2">
                <span className="break-words"><strong>{p.displayAlias}</strong> · {p.regionCity}, {p.countryCode} ({p.licenseClasses.join(', ')}) · {p.yearsExperience} yıl · {p.availableFromDate} – {p.availableUntilDate ?? 'Bitiş belirtilmedi'}</span>
                {!p.redactedCrossTenant ? (
                  <button type="button" className="rounded border px-2 py-0.5 text-xs text-red-600" onClick={() => void revokeDriverConsent(p.id)}>Rızayı Geri Çek</button>
                ) : <span className="text-xs opacity-70">Partner (Anonim)</span>}
              </li>
            ))}
          </ul>

          <div className="border-t pt-3 space-y-2">
            <h3 className="font-semibold">İş İlanları & Başvurular</h3>
            <div className="grid gap-2 sm:grid-cols-4">
              <input className="rounded border px-2 py-1 bg-transparent" placeholder="İlan başlığı" value={jobForm.title} onChange={e => setJobForm(p => ({ ...p, title: e.target.value }))} />
              <input className="rounded border px-2 py-1 bg-transparent" placeholder="Koridor (ör. TR-DE)" value={jobForm.corridorLabel} onChange={e => setJobForm(p => ({ ...p, corridorLabel: e.target.value }))} />
              <select aria-label="Gerekli ehliyet" className="rounded border px-2 py-1 bg-transparent" value={jobForm.license} onChange={e => setJobForm(p => ({ ...p, license: e.target.value }))}>
                <option value="">Gerekli ehliyet</option>
                {licenseClassSchema.options.map(code => <option key={code}>{code}</option>)}
              </select>
              <input aria-label="Son başvuru tarihi" className="rounded border px-2 py-1 bg-transparent" type="date" min={new Date().toISOString().slice(0, 10)} value={jobForm.expiresAtDate} onChange={e => setJobForm(p => ({ ...p, expiresAtDate: e.target.value }))} />
              <select aria-label="İlan görünürlüğü" className="rounded border px-2 py-1 bg-transparent" value={jobForm.visibility} onChange={e => setJobForm(p => ({ ...p, visibility: e.target.value }))}>
                <option value="TENANT_ONLY">Yalnızca şirketim</option>
                <option value="VERIFIED_PARTNERS">Doğrulanmış iş ortakları</option>
              </select>
              <button type="button" className="rounded border px-3 py-1" disabled={jobForm.title.trim().length < 3 || jobForm.corridorLabel.trim().length < 2 || !jobForm.license || !jobForm.expiresAtDate || loading} onClick={() => void createDriverJob()}>İlan Yayınla</button>
            </div>
            {driverJobs.map(j => (
              <div key={j.id} className="flex flex-wrap justify-between gap-2 text-xs border-b py-1">
                <span><strong>{j.title}</strong> · {j.corridorLabel} · {j.requiredLicenses.join(', ')} · Bitiş: {j.expiresAtDate}</span>
                <div className="flex flex-wrap gap-1.5">
                  <form className="flex flex-wrap gap-1.5" onSubmit={event => {
                    event.preventDefault();
                    void applyToJob(j.id, String(new FormData(event.currentTarget).get('profile')));
                  }}>
                    <select name="profile" aria-label={j.title + ' için sürücü'} required defaultValue="" className="rounded border bg-transparent px-2">
                      <option value="">Ehliyeti uygun sürücü seçin</option>
                      {driverProfiles.filter(profile => !profile.redactedCrossTenant &&
                        (j.isOwnOrg || profile.visibility === 'VERIFIED_PARTNERS') &&
                        j.requiredLicenses.every(code => profile.licenseClasses.some(item => item === code)))
                        .map(profile => <option key={profile.id} value={profile.id}>{profile.displayAlias} · {profile.availableFromDate}</option>)}
                    </select>
                    <button type="submit" disabled={loading} className="rounded border px-2 py-0.5">Başvur</button>
                  </form>
                  {j.isOwnOrg && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void closeJob(j.id)}>Kapat</button>}
                </div>
              </div>
            ))}
            {driverApps.map(a => (
              <div key={a.id} className="flex flex-wrap justify-between gap-2 text-xs py-1">
                <span>Başvuru #{a.id.slice(0, 6)} · Durum: <strong>{a.status}</strong></span>
                <div className="flex gap-1">
                  {a.isPoster && a.status === 'SUBMITTED' && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void updateAppStatus(a.id, 'SHORTLISTED')}>Kısa Liste</button>}
                  {a.isPoster && a.status === 'SHORTLISTED' && <button type="button" disabled={loading} className="rounded border px-2 py-0.5" onClick={() => void updateAppStatus(a.id, 'OFFERED')}>İş teklifi gönder</button>}
                  {a.isPoster && (a.status === 'SUBMITTED' || a.status === 'SHORTLISTED') && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void updateAppStatus(a.id, 'REJECTED')}>Reddet</button>}
                  {a.isApplicant && a.status !== 'WITHDRAWN' && a.status !== 'REJECTED' && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void updateAppStatus(a.id, 'WITHDRAWN')}>Geri Çek</button>}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t pt-3 space-y-2">
            <h3 className="font-semibold">Araç Kiralama Talepleri (Ödeme Kapalı)</h3>
            <div className="grid gap-2 sm:grid-cols-4">
              <select className="rounded border px-2 py-1 bg-transparent" value={rentalForm.vehicleCategory} onChange={e => setRentalForm(p => ({ ...p, vehicleCategory: e.target.value as typeof rentalForm.vehicleCategory }))}>
                <option value="TRACTOR">Çekici</option>
                <option value="SEMI_TRAILER">Yarı Römork</option>
                <option value="REEFER_TRAILER">Frigo Römork</option>
              </select>
              <input className="rounded border px-2 py-1 bg-transparent" value={rentalForm.regionCity} onChange={e => setRentalForm(p => ({ ...p, regionCity: e.target.value }))} />
              <input className="rounded border px-2 py-1 bg-transparent" aria-label="Kiralama başlangıcı" type="date" value={rentalForm.startDate} onChange={e => setRentalForm(p => ({ ...p, startDate: e.target.value }))} />
              <input className="rounded border px-2 py-1 bg-transparent" aria-label="Kiralama bitişi" type="date" min={rentalForm.startDate} value={rentalForm.endDate} onChange={e => setRentalForm(p => ({ ...p, endDate: e.target.value }))} />
              <label><input type="checkbox" checked={rentalForm.shareCapacity} onChange={e => setRentalForm(p => ({ ...p, shareCapacity: e.target.checked }))} /> Boş kapasiteyi doğrulanmış ortaklara kiralık olarak sun</label>
              <button type="button" className="rounded border px-3 py-1" onClick={() => void createRental()} disabled={loading || !rentalForm.startDate || rentalForm.endDate < rentalForm.startDate}>{rentalForm.shareCapacity ? 'İlanı paylaş' : 'Talep Aç'}</button>
            </div>
            {rentals.map(rt => (
              <div key={rt.id} className="flex flex-wrap justify-between gap-2 text-xs py-1 border-b">
                <span>{rt.shareCapacity && (rt.partnerListing ? 'Ortak ilanı · ' : 'Kiralık · ')}{rt.vehicleCategory} · {rt.regionCity} ({rt.startDate} → {rt.endDate}) · <strong>{rt.status}</strong></span>
                {!rt.partnerListing && <div className="flex gap-1">
                  {rt.status === 'INQUIRY_OPEN' && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void updateRental(rt.id, 'REVIEWING')}>İncelemeye Al</button>}
                  {rt.status !== 'CLOSED' && <button type="button" className="rounded border px-2 py-0.5" onClick={() => void updateRental(rt.id, 'CLOSED')}>Kapat</button>}
                </div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {activeTab === 'FUEL' && (
        <section className="rounded-lg border p-4 space-y-3 text-sm">
          <h2 className="text-lg font-semibold">Yakıt Önerisi · Tır Parkı · Sınır Bekleme (LD-07C/D)</h2>
          <div className="flex flex-wrap gap-2 items-center">
            <label htmlFor="fuel-plates">Koridor Plaka Kodları</label>
            <input id="fuel-plates" className="rounded border px-2 py-1 w-32 bg-transparent" value={fuelProvinceInput} onChange={e => setFuelProvinceInput(e.target.value)} />
            <label htmlFor="border-gate">Sınır Kapısı</label>
            <input id="border-gate" className="rounded border px-2 py-1 w-32 bg-transparent" value={borderGateCode} onChange={e => setBorderGateCode(e.target.value)} />
            <button type="button" className="rounded border px-3 py-1 font-medium" onClick={() => void evaluateFuelAndParking()} disabled={loading || !organizationId}>
              Sunucudan Değerlendir
            </button>
          </div>
          {fuelEval && (
            <div className="rounded border p-3 text-xs space-y-1">
              <p><strong>Canlı istasyon akışı:</strong> {fuelEval.liveStationFeedAvailable ? 'Açık' : 'UNAVAILABLE (Yok)'} · <strong>Kaynak Modu:</strong> {fuelEval.sourceMode ?? 'UNAVAILABLE'}</p>
              <p><strong>Sunucu DB satırı:</strong> {fuelEval.storedDbRowsScanned ?? 0} · <strong>İstasyon:</strong> {fuelEval.stationCount ?? 0} · <strong>Referans Medyan:</strong> {fuelEval.baselinePriceTryPerLitre ? `${fuelEval.baselinePriceTryPerLitre} TRY/L` : 'UNAVAILABLE'}</p>
              <p>{fuelEval.disclaimerTr}</p>
            </div>
          )}
          {parkingBorderEval && (
            <div className="rounded border p-3 text-xs space-y-1">
              <p><strong>Canlı park akışı:</strong> {parkingBorderEval.liveParkingFeedAvailable ? 'Açık' : 'UNAVAILABLE (Statik/Yok)'} · <strong>Canlı sınır bekleme:</strong> {parkingBorderEval.liveBorderFeedAvailable ? 'Açık' : 'UNAVAILABLE'}</p>
              <p><strong>Kayıtlı statik park:</strong> {parkingBorderEval.storedStaticParkingCount ?? 0} · <strong>Kayıtlı sınır gözlemi:</strong> {parkingBorderEval.storedBorderObservationCount ?? 0}</p>
              <p>Sınır bekleme durumu: <strong>{parkingBorderEval.border.effectiveWaitKind}</strong> (ek süre: {parkingBorderEval.border.additionalWaitMinutes ?? 'Bilinmiyor'})</p>
              <p>Uyarılar: {[...parkingBorderEval.parking.warnings, ...parkingBorderEval.border.warnings].join(', ') || 'Yok'}</p>
            </div>
          )}
        </section>
      )}

      {activeTab === 'OPS' && orgs.some(o => ['OWNER', 'ADMIN'].includes(o.role)) &&
        <details><summary>Şirket ve şube filoları · Ayrı organizasyonlar</summary>
          {orgs.filter(o => ['OWNER', 'ADMIN'].includes(o.role)).map(org =>
            <FleetSummary key={org.id} org={org} active={organizationId === org.id} select={() => handleOrganizationChange(org.id)} />)}
        </details>}
      {activeTab === 'OPS' && (
        <div className="space-y-4">
          <section className="rounded-lg border p-4 space-y-2">
            <h2 className="text-lg font-semibold">Operasyon İstisnaları (OPS-01)</h2>
            {exceptionState === 'ready' && <p className="text-sm" role="status">
              Gösterilen {exceptions.length} · Yüksek öncelik {exceptions.filter(ex => ex.severity === 'HIGH').length}
              {' · '}Sevk {exceptions.filter(ex => ex.kind === 'DISPATCH_REMINDER').length}
              {' · '}Geciken teslim {exceptions.filter(ex => ex.kind === 'OVERDUE_TASK').length}
              {' · '}Belge {exceptions.filter(ex => ex.kind === 'MISSING_DOCUMENT').length}
              {' · '}Rota ve maliyet {exceptions.filter(ex => ex.kind === 'TOLL_OR_FUEL_DATA_GAP').length}
            </p>}
            {exceptionState !== 'ready' ? <p role="status">{exceptionState === 'pending' ? 'Veriler bekleniyor…' : 'İstisnalar alınamadı.'}</p> : exceptions.length === 0 ? (
              <p className="text-sm opacity-75">Aktif istisna bulunmuyor.</p>
            ) : (
              <ul className="divide-y text-sm">
                {exceptions.map(ex => (
                  <li key={ex.exceptionKey ?? `${ex.kind}:${ex.entityId}`} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>[{ex.severity}]</strong> {ex.titleTr} · {formatDateTimeTr(ex.detectedAtIso)}
                      <small className="block">{ex.actionLabelTr}</small>
                    </span>
                    <button type="button" className="rounded border px-3 py-1 text-xs" onClick={() => void acknowledgeException(ex)}>
                      Onayla / Kapat
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="rounded-lg border p-4 space-y-3"
            style={{
              backgroundColor: 'var(--fos-bg-surface)',
              borderColor: 'var(--fos-border-default)',
              color: 'var(--fos-text-primary)',
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold">Türkçe Destek ve Operasyon Asistanı (AI-01)</h2>
                <p className="text-xs" style={{ color: 'var(--fos-text-muted)' }}>
                  Salt okunur RAG + yetkili araçlar. CPIE deterministiktir; uzak deneysel Ollama yalnızca sentetik verilerle çalışır ve hata durumunda otomatik RULE_BASED_LOCAL moduna düşer.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span
                  className="rounded border px-2 py-0.5 font-medium"
                  style={{
                    borderColor: assistantStatus?.remoteConfigured ? 'var(--fos-warning-border)' : 'var(--fos-border-default)',
                    backgroundColor: assistantStatus?.remoteConfigured ? 'var(--fos-warning-soft)' : 'var(--fos-bg-subtle)',
                    color: assistantStatus?.remoteConfigured ? 'var(--fos-warning)' : 'var(--fos-text-secondary)',
                  }}
                >
                  {assistantStatus?.remoteConfigured
                    ? `Uzak Colab Hazır (${assistantStatus.remoteConfiguredModel ?? 'onaylı model'})`
                    : 'Uzak Colab Kapalı (RULE_BASED_LOCAL)'}
                </span>
                <span
                  className="rounded border px-2 py-0.5"
                  style={{
                    borderColor: 'var(--fos-border-default)',
                    backgroundColor: 'var(--fos-bg-subtle)',
                    color: 'var(--fos-text-secondary)',
                  }}
                >
                  Üretim Kapısı: KAPALI
                </span>
                <span
                  className="rounded border px-2 py-0.5"
                  style={{
                    borderColor: 'var(--fos-border-default)',
                    backgroundColor: 'var(--fos-bg-subtle)',
                    color: 'var(--fos-text-secondary)',
                  }}
                >
                  Yalnız Sentetik Veri
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5" aria-label="Hızlı örnek sorular">
              {ASSISTANT_QUICK_PROMPTS.map(sample => (
                <button
                  key={sample}
                  type="button"
                  disabled={loading || !organizationId}
                  onClick={() => void askAssistant(sample)}
                  className="rounded border px-2.5 py-1 text-xs"
                  style={{
                    borderColor: 'var(--fos-border-default)',
                    backgroundColor: 'var(--fos-bg-subtle)',
                    color: 'var(--fos-text-secondary)',
                  }}
                >
                  {sample}
                </button>
              ))}
            </div>

            <div
              role="log"
              aria-live="polite"
              aria-label="Asistan konuşma geçmişi"
              className="rounded border p-3 space-y-2.5 max-h-96 overflow-y-auto"
              style={{
                borderColor: 'var(--fos-border-subtle)',
                backgroundColor: 'var(--fos-bg-canvas)',
              }}
            >
              {chatMessages.length === 0 && !answer ? (
                <p className="text-xs" style={{ color: 'var(--fos-text-muted)' }}>
                  Henüz mesaj yok. Yukarıdaki örnek sorulardan birini seçin veya CPIE, geçiş ücreti, EU 561, belgeler ya da RBAC hakkında soru sorun.
                </p>
              ) : (
                chatMessages.map(msg => (
                  <div
                    key={msg.id}
                    className="rounded border p-2.5 text-sm space-y-1.5"
                    style={
                      msg.role === 'user'
                        ? {
                            borderColor: 'var(--fos-accent-border)',
                            backgroundColor: 'var(--fos-accent-soft)',
                            color: 'var(--fos-text-primary)',
                          }
                        : {
                            borderColor: 'var(--fos-border-default)',
                            backgroundColor: 'var(--fos-bg-elevated)',
                            color: 'var(--fos-text-primary)',
                          }
                    }
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <strong>{msg.role === 'user' ? 'Siz' : 'FreightOS Asistanı'}</strong>
                      {msg.meta && (
                        <div className="flex flex-wrap gap-1.5">
                          <span
                            className="rounded border px-1.5 py-0.5 font-mono"
                            style={{
                              borderColor: msg.meta.inferenceMode === 'OLLAMA_REMOTE' ? 'var(--fos-warning-border)' : 'var(--fos-success-border)',
                              backgroundColor: msg.meta.inferenceMode === 'OLLAMA_REMOTE' ? 'var(--fos-warning-soft)' : 'var(--fos-success-soft)',
                              color: msg.meta.inferenceMode === 'OLLAMA_REMOTE' ? 'var(--fos-warning)' : 'var(--fos-success)',
                            }}
                          >
                            {msg.meta.inferenceMode}{msg.meta.modelName ? ` · ${msg.meta.modelName}` : ''}
                          </span>
                          {typeof msg.meta.latencyMs === 'number' && (
                            <span style={{ color: 'var(--fos-text-muted)' }}>{msg.meta.latencyMs} ms</span>
                          )}
                        </div>
                      )}
                    </div>
                    <p>{msg.content}</p>
                    {msg.meta && (
                      <div className="text-xs space-y-1 pt-1 border-t" style={{ borderColor: 'var(--fos-border-subtle)', color: 'var(--fos-text-muted)' }}>
                        <p>{msg.meta.modelNoteTr}</p>
                        {msg.meta.outcomeKind && (
                          <p>Sonuç türü: <code>{msg.meta.outcomeKind}</code></p>
                        )}
                        {msg.meta.fallbackReason && (
                          <p>Fallback / Durum: <code>{msg.meta.fallbackReason}</code></p>
                        )}
                        {msg.meta.deniedTools && msg.meta.deniedTools.length > 0 && (
                          <p style={{ color: 'var(--fos-warning)' }}>
                            Yetki nedeniyle engellenen araçlar: <code>{msg.meta.deniedTools.join(', ')}</code>
                          </p>
                        )}
                        {msg.meta.guardrailFlags && msg.meta.guardrailFlags.length > 0 && (
                          <p style={{ color: 'var(--fos-warning)' }}>
                            Güvenlik bayrakları: <code>{msg.meta.guardrailFlags.join(', ')}</code>
                          </p>
                        )}
                        {msg.meta.toolsUsed && msg.meta.toolsUsed.length > 0 && (
                          <p>Salt okunur araçlar: <code>{msg.meta.toolsUsed.join(', ')}</code></p>
                        )}
                        {msg.meta.citations && msg.meta.citations.length > 0 && (
                          <p>Kaynaklar: <code>{msg.meta.citations.join(', ')}</code></p>
                        )}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <form
              className="flex flex-wrap gap-2 items-center"
              onSubmit={e => {
                e.preventDefault();
                void askAssistant();
              }}
            >
              <label htmlFor="ops-assistant-mode" className="sr-only">Çıkarım modu</label>
              <select
                id="ops-assistant-mode"
                value={preferredAiMode}
                onChange={e => setPreferredAiMode(e.target.value as 'AUTO' | 'RULE_BASED_LOCAL')}
                className="rounded border px-2.5 py-1.5 text-xs"
                style={{
                  borderColor: 'var(--fos-border-control)',
                  backgroundColor: 'var(--fos-bg-subtle)',
                  color: 'var(--fos-text-primary)',
                }}
              >
                <option value="AUTO">Otomatik (Uzak/Yerel/Kural)</option>
                <option value="RULE_BASED_LOCAL">Yalnız Kural Tabanlı</option>
              </select>
              <label htmlFor="ops-assistant-input" className="sr-only">Asistan sorusu</label>
              <input
                id="ops-assistant-input"
                className="rounded border px-3 py-1.5 text-sm flex-1 min-w-[220px]"
                style={{
                  borderColor: 'var(--fos-border-control)',
                  backgroundColor: 'var(--fos-bg-canvas)',
                  color: 'var(--fos-text-primary)',
                }}
                placeholder="Örn: CPIE nasıl hesaplanır? veya VIEWER rolü ne görebilir?"
                value={question}
                onChange={e => setQuestion(e.target.value)}
                maxLength={500}
              />
              <button
                type="submit"
                className="rounded border px-4 py-1.5 text-sm font-medium"
                style={{
                  borderColor: 'var(--fos-accent-border)',
                  backgroundColor: 'var(--fos-accent-fill)',
                  color: 'var(--fos-accent-ink)',
                }}
                disabled={loading || !organizationId || question.trim().length < 2}
              >
                {loading ? 'Yanıtlanıyor…' : 'Sor'}
              </button>
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  className="rounded border px-3 py-1.5 text-xs"
                  style={{
                    borderColor: 'var(--fos-border-default)',
                    backgroundColor: 'transparent',
                    color: 'var(--fos-text-secondary)',
                  }}
                  onClick={() => {
                    setChatMessages([]);
                    setAnswer(null);
                  }}
                >
                  Temizle
                </button>
              )}
            </form>
          </section>
        </div>
      )}

      <footer className="text-xs opacity-70">
        Canlı veri üretim kapısı: KAPALI (NO-GO) · Sürücü/araç pazaryeri: PILOT_GATED_PRIVATE_ONLY · Ödeme kapalı · Bilinmeyen park/sınır/maliyet sıfır varsayılmaz.
      </footer>
    </main>
  );
}

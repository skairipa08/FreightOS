'use client';

import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { useAccountLocale } from '@/features/accounts/i18n';
import { PrivateShell, type WorkspaceView } from '../private-workspace/workspace-presentation';
import { WorkspaceRequestProvider } from '../private-workspace/workspace-request';
import { isMarketView, useMarketCopy, type MarketView } from '../private-workspace/marketplace-copy';
import { idSchema } from '@freightos/contracts';
import type { OperationContext } from '../private-workspace/operations-ui';
import type { QuotePrefill } from '../private-workspace/finance-calculator';
import { demoCompanies, demoId, type DemoRole } from './fixtures';
import { demoHref, demoSections, type DemoSection } from './routes';

const Overview = dynamic(() => import('../private-workspace/overview').then(module => module.OperationsOverview));
const Pilot = dynamic(() => import('../private-workspace/pilot-workspace').then(module => module.PilotWorkspace));
const Fleet = dynamic(() => import('../private-workspace/fleet').then(module => module.Fleet));
const Drivers = dynamic(() => import('../private-workspace/drivers').then(module => module.Drivers));
const Trips = dynamic(() => import('../private-workspace/trips').then(module => module.Trips));
const Planning = dynamic(() => import('../private-workspace/planning').then(module => module.Planning));
const Routing = dynamic(() => import('../private-workspace/routing-workspace').then(module => module.RoutingWorkspace));
const DocumentsHub = dynamic(() => import('../private-workspace/documents-workspace').then(module => module.DocumentsHub));
const Listings = dynamic(() => import('../private-workspace/listings').then(module => module.Listings));
const Finance = dynamic(() => import('../private-workspace/finance-workspace'));
const Marketplace = dynamic(() => import('../private-workspace/marketplace-workspace'));
const MarketplaceMetrics = dynamic(() => import('../private-workspace/marketplace-workspace').then(module => module.MarketplaceMetrics));
const CpieExamples = dynamic(() => import('./cpie-examples'));
type Store = ReturnType<typeof import('./store').openDemoStore>;
const expire = () => {};
let pendingDemoRoutePrefill: QuotePrefill | undefined;

export default function DemoWorkspace({ section }: { section: DemoSection }) {
  const { t } = useAccountLocale();
  const { tr } = useMarketCopy();
  const router = useRouter();
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  const [store, setStore] = useState<Store>();
  const [role, setRole] = useState<DemoRole>('carrier');
  const [revision, setRevision] = useState(0);
  const [storageError, setStorageError] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [resetStatus, setResetStatus] = useState(false);
  const [demoRoutePrefill, setDemoRoutePrefill] = useState<QuotePrefill | undefined>();
  useEffect(() => {
    let alive = true;
    void import('./store').then(({ openDemoStore }) => {
      if (!alive) return;
      const value = openDemoStore(() => setStorageError(true));
      const url = new URL(window.location.href);
      const experience = url.searchParams.get('experience');
      const restored = url.searchParams.get('demoReset') === '1';
      if (experience === 'carrier' || experience === 'shipper') {
        value.changeRole(experience);
        url.searchParams.delete('experience');
      }
      if (restored) {
        setResetStatus(true);
        url.searchParams.delete('demoReset');
      }
      if (experience || restored) window.history.replaceState(null, '', url.pathname + url.search);
      setRole(value.role);
      setStore(value);
    });
    return () => { alive = false; };
  }, []);
  const switchRole = (next: DemoRole) => {
    if (!store || next === role) return;
    client.clear();
    store.changeRole(next);
    setRole(next);
    if (section !== 'overview') router.replace(demoHref('overview'));
  };
  const marketViews: MarketView[] = [
    role === 'carrier' ? 'market' : 'marketListings', 'marketBids', 'marketJobs', 'marketMessages', 'marketNotices',
  ];
  const requested = demoSections[section];
  const canOpen = requested && (!isMarketView(requested) || marketViews.includes(requested)) &&
    (role === 'carrier' || !['pilot', 'fleet', 'drivers', 'trips', 'planning', 'routes', 'finance', 'cpie'].includes(requested));
  const view: WorkspaceView = canOpen ? requested : 'overview';
  const go = (target: WorkspaceView) => router.push(demoHref(target));
  const company = demoCompanies[role];
  // The local role reproduces approval controls. It is never sent to identity or authorization services.
  const organization = { id: company.id, name: company.name, role: 'OWNER' as const };
  const context = { organization, userId: demoId(10), expire, demo: true };
  const label = tr('Açık demo', 'Public demo', 'Öffentliche Demo');
  const resetLabel = tr('Demoyu sıfırla', 'Reset demo', 'Demo zurücksetzen');
  return <QueryClientProvider client={client}>
    <PrivateShell active={organization} markets={marketViews} view={view} changeView={go} demo={{
      label, ready: Boolean(store), href: demoHref, operations: role === 'carrier',
      description: tr('Kurgusal şirketler ve örnek maliyetler. Karşı taraf işlemleri simüle edilir. Değişiklikler bu tarayıcı oturumunda saklanır.',
        'Fictional companies and sample costs. Counterparty actions are simulated. Changes stay in this browser session.',
        'Fiktive Unternehmen und Beispielkosten. Aktionen der Gegenseite werden simuliert. Änderungen bleiben in dieser Browsersitzung.'),
      actions: <div className="private-actions">
        <label>{tr('Demo deneyimi', 'Demo experience', 'Demo-Ansicht')}
          <select value={role} disabled={!store} onChange={event => switchRole(event.target.value === 'shipper' ? 'shipper' : 'carrier')}>
            <option value="carrier">{tr('Taşıyıcı', 'Carrier', 'Frachtführer')}</option>
            <option value="shipper">{tr('Gönderici', 'Shipper', 'Verlader')}</option>
          </select>
        </label>
        <Button className="secondary" title={resetLabel} disabled={!store} onClick={() => { setResetStatus(false); setConfirm(true); }}>
          <RotateCcw size={16} aria-hidden="true" />{resetLabel}
        </Button>
      </div>,
    }}>
      {storageError && <p role="alert">{tr('Tarayıcı depolaması kullanılamıyor. Sayfa yenilendiğinde demo değişiklikleri kaybolabilir.',
        'Browser storage is unavailable. Demo changes may be lost on reload.',
        'Der Browserspeicher ist nicht verfügbar. Demo-Änderungen können beim Neuladen verloren gehen.')}</p>}
      {resetStatus && <p className="private-toast" role="status">{tr('Demo başlangıç verileri geri yüklendi.', 'Demo sample data restored.', 'Demo-Beispieldaten wiederhergestellt.')}</p>}
      {!store && <p role="status">{t.loading}</p>}
      {store && <WorkspaceRequestProvider value={store.request} key={role + '/' + revision}>
        {!requested ? <section className="private-panel">
          <h2>{tr('Yol haritasında', 'On the roadmap', 'In Planung')}</h2>
          <p>{tr('Bu bölüm için demo iş akışı henüz planlanıyor.', 'The demo workflow for this section is planned.', 'Der Demo-Ablauf für diesen Bereich ist geplant.')}</p>
        </section> : <>
          {view === 'overview' && <>
            {role === 'carrier' && <Overview context={context} openFreight={() => go('freight')} openPlanning={() => go('planning')} openFinance={() => go('finance')} openDocuments={() => go('documents')} openPilot={() => go('pilot')} openMarket={() => go('market')} />}
            <MarketplaceMetrics context={context} views={marketViews} open={go} />
          </>}
          {view === 'pilot' && <Pilot {...context} />}
          {view === 'freight' && <Listings {...context} />}
          {view === 'fleet' && <Fleet {...context} />}
          {view === 'drivers' && <Drivers {...context} />}
          {view === 'trips' && <DemoTrips {...context} />}
          {view === 'planning' && <Planning {...context} />}
          {view === 'routes' && <Routing {...context} onTransferToFinance={prefill => {
            pendingDemoRoutePrefill = prefill;
            setDemoRoutePrefill(prefill);
            try {
              sessionStorage.setItem('freightos-demo-route-prefill', JSON.stringify(prefill));
            } catch {}
            go('finance');
          }} />}
          {view === 'documents' && <DocumentsHub {...context} />}
          {view === 'finance' && <DemoFinanceBridge {...context} routePrefill={demoRoutePrefill} />}
          {view === 'cpie' && <CpieExamples />}
          {isMarketView(view) && <Marketplace key={view} view={view} context={context} canQuote={role === 'carrier'} planTrip={record => {
            router.push(demoHref('trips') + '?' + new URLSearchParams(record));
          }} />}
        </>}
      </WorkspaceRequestProvider>}
      <Dialog open={confirm} onOpenChange={setConfirm} title={resetLabel} className="private-workspace private-dialog confirm-dialog" closeLabel={t.close}>
        <section className="private-panel">
          <h2>{resetLabel}</h2>
          <p>{tr('Bu tarayıcı oturumundaki kurgusal kayıtlar başlangıç durumuna döner.',
            'Fictional records in this browser session return to their initial state.',
            'Die fiktiven Datensätze dieser Browsersitzung werden auf den Ausgangszustand zurückgesetzt.')}</p>
          <div className="private-actions">
            <Button className="secondary" onClick={() => setConfirm(false)}>{t.cancel}</Button>
            <Button className="button-danger" onClick={() => {
              if (!store) return;
              client.clear();
              store.reset();
              setRole(store.role);
              setRevision(value => value + 1);
              setConfirm(false);
              setResetStatus(true);
              router.replace(demoHref('overview') + '?demoReset=1');
            }}>{resetLabel}</Button>
          </div>
        </section>
      </Dialog>
    </PrivateShell>
  </QueryClientProvider>;
}

function readDemoRoutePrefill(): QuotePrefill | undefined {
  if (pendingDemoRoutePrefill) return pendingDemoRoutePrefill;
  if (typeof window === 'undefined') return undefined;
  try {
    const raw = sessionStorage.getItem('freightos-demo-route-prefill');
    return raw ? (JSON.parse(raw) as QuotePrefill) : undefined;
  } catch {
    return undefined;
  }
}

function DemoFinanceBridge(props: OperationContext & { routePrefill?: QuotePrefill }) {
  const [storedPrefill] = useState<QuotePrefill | undefined>(
    () => props.routePrefill ?? readDemoRoutePrefill(),
  );
  useEffect(() => {
    pendingDemoRoutePrefill = undefined;
    try {
      sessionStorage.removeItem('freightos-demo-route-prefill');
    } catch {}
  }, []);
  return <Finance key={storedPrefill?.routeLabel ?? 'finance'} {...props} initialInputs={storedPrefill} />;
}

function DemoTrips(context: OperationContext) {
  const router = useRouter();
  const params = useSearchParams();
  const freightId = idSchema.safeParse(params.get('freightId')).data;
  const pickupAt = params.get('pickupAt'), deliveryAt = params.get('deliveryAt'), title = params.get('title');
  const booking = freightId && pickupAt && deliveryAt && title && Number.isFinite(Date.parse(pickupAt)) &&
    Number.isFinite(Date.parse(deliveryAt)) ? { freightId, pickupAt, deliveryAt, title } : undefined;
  return <Trips {...context} booking={booking} clearBooking={() => router.replace(demoHref('trips'))} />;
}

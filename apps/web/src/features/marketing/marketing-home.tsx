'use client';

import Link from 'next/link';
import { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  Compass,
  FileCheck2,
  Layers,
  ShieldCheck,
  Truck,
  Wallet,
} from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { TransitionPanel } from '@/components/ui/transition-panel';
import { AccountLanguage, LanguageSelect, useAccountLocale } from '@/features/accounts/i18n';
import { CorridorNetwork } from './corridor-network';
import { homeCopy } from './home-copy';
import './industrial-home.css';

interface RoleView {
  id: string;
  label: string;
  title: string;
  summary: string;
  statusTag: string;
  href: string;
  cta: string;
  bullets: string[];
  metrics: Array<{ label: string; value: string; note: string }>;
}

const WORKFLOW_STEPS = [
  { step: '01', name: 'Yük & Pazaryeri', status: 'Demo / Pilot', desc: 'Kayıt, filtre, teklif ve karşı teklif akışı.' },
  { step: '02', name: 'Akıllı Eşleştirme', status: 'Mevcut', desc: 'Araç, dorse, zaman ve dönüş yükü uygunluğu.' },
  { step: '03', name: 'Gerçek Rota & Toll', status: 'Self-hosted OSM', desc: 'Valhalla 3.9.3 kamyon profili ve KGM gişe verisi.' },
  { step: '04', name: 'CPIE Maliyet Motoru', status: 'Mevcut', desc: 'Decimal hassasiyetli başabaş, marj ve eksik veri kilidi.' },
  { step: '05', name: 'Sefer & Mobil ePOD', status: 'Demo / Simülasyon', desc: 'Atama, sürücü durak akışı ve teslim kanıtı.' },
  { step: '06', name: 'Finans Zekâsı', status: 'Mevcut', desc: 'Fatura, tahsilat, kârlılık ve mutabakat defteri.' },
];

export function MarketingHome() {
  const { locale } = useAccountLocale('tr');
  const t = homeCopy[locale];
  const [roleIndex, setRoleIndex] = useState(0);

  const tr = (tur: string, eng: string, deu: string) =>
    locale === 'en' ? eng : locale === 'de' ? deu : tur;

  const roles: RoleView[] = [
    {
      id: 'fleet',
      label: tr('Filo Operatörü', 'Fleet Operator', 'Flottenbetreiber'),
      title: tr('Tüm araçları, sürücüleri ve marjları tek ekranda yönetin.', 'Manage vehicles, drivers and margins from one desk.', 'Fahrzeuge, Fahrer und Margen zentral steuern.'),
      summary: tr(
        'Çakışma denetimli atamalar, dönüş yükü kıyaslaması, gerçek karayolu mesafesi ve CPIE kârlılık kontrolüyle boş kilometreyi görünür kılın.',
        'Expose empty kilometers with conflict-checked assignments, return-load comparisons, real road geometry and CPIE margin verification.',
        'Leerfahrten durch konfliktfreie Disposition, Rückladungsvergleiche, echte Straßenrouten und CPIE-Prüfung sichtbar machen.',
      ),
      statusTag: tr('Mevcut · Web Demosu', 'Available · Web Demo', 'Verfügbar · Web-Demo'),
      href: '/app?role=carrier',
      cta: tr('Filo Demosunu Aç', 'Open Fleet Demo', 'Flotten-Demo öffnen'),
      bullets: [
        tr('Çoklu araç/dorse ve sürücü müsaitlik çizelgesi', 'Multi-vehicle, trailer and driver availability', 'Fahrzeug-, Auflieger- und Fahrerverfügbarkeit'),
        tr('Valhalla 3.9.3 kamyon rotası ve alternatif koridorlar', 'Valhalla 3.9.3 truck routing & alternates', 'Valhalla 3.9.3 Lkw-Routing & Alternativen'),
        tr('Bacak bazlı yakıt, gişe ve katkı analizi', 'Leg-level fuel, toll and margin analysis', 'Abschnittsweise Kraftstoff-, Maut- und Margenanalyse'),
      ],
      metrics: [
        { label: tr('Kapsam', 'Coverage', 'Abdeckung'), value: '81 İl', note: 'OSM PMTiles z0–z14' },
        { label: tr('Rota Motoru', 'Routing Engine', 'Routing-Engine'), value: 'Valhalla 3.9.3', note: 'ODbL · Self-hosted' },
        { label: tr('Boş Km Kuralı', 'Empty Km Rule', 'Leerkm-Regel'), value: 'Sıfır Tahmin', note: 'Haversine yasak' },
      ],
    },
    {
      id: 'solo',
      label: tr('Bireysel Taşıyıcı', 'Solo Carrier', 'Einzelunternehmer'),
      title: tr('Tek araçla net teklif verin, dönüş yükünü kârıyla ölçün.', 'Quote accurately with one truck and price every return load.', 'Mit einem Lkw präzise kalkulieren und Rückladungen bewerten.'),
      summary: tr(
        'Karmaşık ERP menüleri yerine yük bulma, başabaş navlun hesabı ve teslim belgesi arşivine hızlı erişim.',
        'Focused access to load discovery, break-even freight pricing and proof-of-delivery archiving without ERP bloat.',
        'Direkter Zugriff auf Frachtsuche, Break-even-Kalkulation und Dokumentenarchiv ohne unnötige Komplexität.',
      ),
      statusTag: tr('Mevcut · Demo', 'Available · Demo', 'Verfügbar · Demo'),
      href: '/app?role=solo',
      cta: tr('Bireysel Demoyu Aç', 'Open Solo Demo', 'Einzel-Demo öffnen'),
      bullets: [
        tr('Anlık başabaş navlun ve hedef marj kontrolü', 'Instant break-even rate & target margin', 'Sofortige Break-even-Rate und Zielmarge'),
        tr('Dönüş boş vs ek yük karşılaştırma ekranı', 'Empty return vs return-load comparison', 'Leerfahrt vs. Rückladung im Vergleich'),
        tr('Mobil uyumlu ePOD ve belge yükleme akışı', 'Mobile-friendly ePOD & document capture', 'Mobiles ePOD und Dokumenten-Upload'),
      ],
      metrics: [
        { label: tr('Plan', 'Tier', 'Tarif'), value: '499 TL/ay', note: '1 araç · KDV hariç' },
        { label: tr('Komisyon', 'Commission', 'Provision'), value: '%0', note: 'Zorunlu komisyon yok' },
        { label: tr('Sürücü Erişimi', 'Driver Access', 'Fahrerzugang'), value: 'Ücretsiz', note: 'Mevcut kapsam' },
      ],
    },
    {
      id: 'shipper',
      label: tr('Yük Gönderici', 'Shipper', 'Verlader'),
      title: tr('İlan yayımlayın, teklifleri karşılaştırın, teslimatı doğrulayın.', 'Publish loads, compare bids and verify delivery proof.', 'Frachten einstellen, Angebote vergleichen, Zustellung prüfen.'),
      summary: tr(
        'Taşıyıcının özel maliyetleri gizli kalırken, revizyon kontrollü teklif görüşmeleri ve tek ekranda belge/fatura takibi.',
        'Revision-controlled offer negotiations and unified document/invoice tracking while keeping carrier cost structures private.',
        'Revisionssichere Angebotsverhandlungen und einheitliche Dokumentenprüfung bei voller Vertraulichkeit der Carrier-Kosten.',
      ),
      statusTag: tr('Pilot / Demo', 'Pilot / Demo', 'Pilot / Demo'),
      href: '/app?role=shipper',
      cta: tr('Gönderici Demosunu Aç', 'Open Shipper Demo', 'Verlader-Demo öffnen'),
      bullets: [
        tr('Sürüm kontrollü teklif ve karşı teklif geçmişi', 'Versioned bid & counter-offer history', 'Versionierte Gebots- und Gegenangebotshistorie'),
        tr('ePOD fotoğraf, çekince ve hasar durumu kaydı', 'ePOD photo, reservation & damage tracking', 'ePOD-Fotos, Vorbehalte und Schadenstatus'),
        tr('Özel taşıyıcı kârlılığına kapalı RBAC izolasyonu', 'Strict RBAC isolating private carrier costs', 'Strenge RBAC-Isolation privater Carrier-Kosten'),
      ],
      metrics: [
        { label: tr('Ücretsiz Plan', 'Free Tier', 'Gratis-Tarif'), value: '5 İlan/ay', note: 'Kredi kartı gerekmez' },
        { label: tr('Takip', 'Tracking', 'Tracking'), value: 'Simülasyon', note: 'Canlı GPS kapalı' },
        { label: tr('İzolasyon', 'Isolation', 'Isolation'), value: 'Tenant RBAC', note: 'Sunucu doğrulamalı' },
      ],
    },
    {
      id: 'driver',
      label: tr('Sürücü', 'Driver', 'Fahrer'),
      title: tr('Duraklar, yol talimatı ve mobil teslim kanıtı cebinizde.', 'Stops, route context and mobile proof of delivery in one view.', 'Stopps, Routenkontext und mobiles ePOD in einer Ansicht.'),
      summary: tr(
        'Yalnızca atanmış seferleri gören sade mobil portal; dokunma dostu durum güncelleme, fotoğraf ve imza kaydı.',
        'Minimal mobile portal scoped strictly to assigned trips with touch-friendly status updates, photo and signature capture.',
        'Schlankes mobiles Portal nur für zugewiesene Touren mit Statusupdates, Foto und Unterschrift.',
      ),
      statusTag: tr('Mevcut · Mobil Web', 'Available · Mobile Web', 'Verfügbar · Mobile Web'),
      href: '/app?role=driver',
      cta: tr('Sürücü Portalını İncele', 'Preview Driver Portal', 'Fahrerportal ansehen'),
      bullets: [
        tr('390px mobil uyumlu sade durak kartları', '390px mobile-optimized stop cards', 'Für 390px mobil optimierte Stopp-Karten'),
        tr('Kısmi, hasarlı veya reddedilen teslimat kaydı', 'Partial, damaged or refused delivery logging', 'Teil-, Schadens- oder Annahmeverweigerung'),
        tr('Çalışma alanı finans verilerinden tam yalıtım', 'Fully isolated from workspace financials', 'Vollständig von Finanzdaten isoliert'),
      ],
      metrics: [
        { label: tr('Erişim', 'Access', 'Zugang'), value: 'Ücretsiz', note: 'Kısıtlı token/rol' },
        { label: tr('Kanıt', 'Proof', 'Nachweis'), value: 'ePOD + SHA-256', note: 'Yerel doğrulamalı' },
        { label: tr('Dil', 'Languages', 'Sprachen'), value: 'TR / EN / DE', note: 'Tam yerelleştirme' },
      ],
    },
  ];

  return (
    <div className="fi-page" lang={locale}>
      <AccountLanguage fallback="tr" />
      <a className="fi-skip" href="#main">{t.skip}</a>

      <SiteHeader
        copy={t}
        locale={locale}
        language={
          <div className="fi-lang-wrap">
            <LanguageSelect fallback="tr" />
          </div>
        }
      />

      <main id="main">
        {/* HERO: Industrial Intelligence — Headline + Working Real-Map Product Preview above the fold */}
        <section className="fi-hero">
          <div className="fi-hero-bg" aria-hidden="true">
            <img
              src="/visuals/logistics-docks-1024.webp"
              srcSet="/visuals/logistics-docks-640.webp 640w, /visuals/logistics-docks-1024.webp 1024w, /visuals/logistics-docks-1536.webp 1536w"
              sizes="100vw"
              width={1536}
              height={1024}
              fetchPriority="high"
              alt=""
            />
          </div>
          <div className="fi-hero-inner">
            <div className="fi-hero-copy">
              <div className="fi-eyebrow">
                <span className="fi-dot" aria-hidden="true" />
                {tr('Avrupa & Türkiye Karayolu Lojistik Platformu · Web Önizleme', 'European & Türkiye Road Freight Platform · Web Preview', 'Europäische & türkische Straßengüterplattform · Web-Vorschau')}
              </div>
              <h1>
                {locale === 'tr' ? (
                  <>Her kilometreyi yönetin.<br />Her seferin kârını bilin.</>
                ) : locale === 'de' ? (
                  <>Jeden Kilometer steuern.<br />Jede Marge kennen.</>
                ) : (
                  <>Run every kilometer.<br />Know every trip’s margin.</>
                )}
              </h1>
              <p className="fi-hero-lead">
                {tr(
                  'Gerçek OpenStreetMap vektör haritaları, Valhalla 3.9.3 kamyon rotalama ve CPIE maliyet motoru tek endüstriyel çalışma alanında. Kuş uçuşu tahmin yok, sahte harita yok.',
                  'Real OpenStreetMap vector maps, Valhalla 3.9.3 truck routing and the CPIE cost engine in one industrial workspace. No crow-flies estimates, no fake maps.',
                  'Echte OpenStreetMap-Vektorkarten, Valhalla 3.9.3 Lkw-Routing und CPIE-Kostenmotor in einem industriellen Arbeitsbereich.',
                )}
              </p>
              <div className="fi-hero-ctas">
                <Link className="fi-btn-accent fi-btn-lg" href="/app">
                  {tr('Etkileşimli Demoyu Başlat', 'Launch Interactive Demo', 'Interaktive Demo starten')}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
                <Link className="fi-btn-outline fi-btn-lg" href="/map-demo">
                  <Compass size={16} aria-hidden="true" />
                  {tr('81 İl Gerçek Haritayı Aç', 'Open 81-Province Real Map', '81-Provinzen-Karte öffnen')}
                </Link>
              </div>
              <div className="fi-hero-meta fi-mono">
                <span><CheckCircle2 size={13} aria-hidden="true" /> {tr('ODbL Vektör Altlık Aktif', 'ODbL Vector Basemap Active', 'ODbL-Vektorkarte aktiv')}</span>
                <span><ShieldCheck size={13} aria-hidden="true" /> {tr('Üretim Kapısı: NO-GO (Demo/Pilot)', 'Production Gate: NO-GO (Demo/Pilot)', 'Produktionsgate: NO-GO')}</span>
              </div>
            </div>

            <div className="fi-hero-preview">
              <div className="fi-preview-shell">
                <div className="fi-preview-bar">
                  <span className="fi-preview-title">
                    <Layers size={13} aria-hidden="true" />
                    FreightOS · {tr('Canlı Vektör Harita & Rota Önizlemesi', 'Real Vector Map & Route Preview', 'Vektorkarte & Routenvorschau')}
                  </span>
                  <span className="fi-badge-sim">{tr('Self-Hosted · Demo', 'Self-Hosted · Demo', 'Self-Hosted · Demo')}</span>
                </div>
                <CorridorNetwork copy={t} height={320} compact />
              </div>
            </div>
          </div>
        </section>

        {/* FULL 81-PROVINCE REAL MAP SHOWCASE */}
        <section className="fi-section fi-section--surface" id="network">
          <div className="fi-container">
            <div className="fi-section-head">
              <div>
                <span className="fi-kicker">{tr('GERÇEK COĞRAFYA STANDARDI', 'REAL GEOGRAPHY STANDARD', 'ECHTE GEOGRAFIE')}</span>
                <h2>{tr('81 il, ilçeler ve sokak düzeyi OSM detayı.', 'All 81 provinces, districts and street-level OSM.', 'Alle 81 Provinzen, Bezirke und OSM-Straßendetails.')}</h2>
              </div>
              <p>
                {tr(
                  'Şematik SVG veya boş arka planlı haritalar kalıcı olarak kaldırıldı. Aşağıdaki koridorları seçerek gerçek OpenStreetMap altlığı ve Valhalla 3.9.3 yol ağı üzerinde kamyon rotalarını inceleyin.',
                  'Schematic SVG and blank-background maps have been permanently removed. Select any corridor below to inspect real OpenStreetMap tiles and Valhalla 3.9.3 road geometry.',
                  'Schematische SVG- und leere Karten wurden dauerhaft entfernt. Wählen Sie einen Korridor für echte OSM-Kacheln und Valhalla-Routen.',
                )}
              </p>
            </div>
            <CorridorNetwork copy={t} height={460} />
          </div>
        </section>

        {/* ROLE SELECTOR (21st.dev TransitionPanel integration) */}
        <section className="fi-section" id="roles">
          <div className="fi-container">
            <div className="fi-section-head">
              <div>
                <span className="fi-kicker">{tr('ROL BAZLI ÇALIŞMA ALANLARI', 'ROLE-BASED WORKSPACES', 'ROLLENBASIERTE WORKSPACES')}</span>
                <h2>{tr('Her operasyon masası için odaklı görünüm.', 'Focused workspace for every logistics role.', 'Fokussierte Ansicht für jede Logistikrolle.')}</h2>
              </div>
              <p>
                {tr(
                  'Aynı taşıma kaydını taşıyıcı, bireysel şoför ve gönderici perspektifinden güvenli oturum izolasyonuyla deneyimleyin.',
                  'Experience the same freight lifecycle from carrier, solo operator, shipper and driver perspectives with safe session isolation.',
                  'Erleben Sie denselben Transportauftrag aus Sicht von Carrier, Einzelunternehmer, Verlader und Fahrer.',
                )}
              </p>
            </div>

            <div className="fi-role-tabs" role="tablist" aria-label={tr('Rol seçimi', 'Role selector', 'Rollenauswahl')}>
              {roles.map((role, idx) => (
                <button
                  key={role.id}
                  type="button"
                  role="tab"
                  aria-selected={roleIndex === idx}
                  className={roleIndex === idx ? 'fi-role-tab is-active' : 'fi-role-tab'}
                  onClick={() => setRoleIndex(idx)}
                >
                  {role.label}
                </button>
              ))}
            </div>

            <div className="fi-role-panel-shell">
              <TransitionPanel activeIndex={roleIndex}>
                {roles.map((role) => (
                  <div key={role.id} className="fi-role-grid" role="tabpanel">
                    <div className="fi-role-copy">
                      <span className="fi-badge-muted">{role.statusTag}</span>
                      <h3>{role.title}</h3>
                      <p>{role.summary}</p>
                      <ul className="fi-check-list">
                        {role.bullets.map((b) => (
                          <li key={b}>
                            <CheckCircle2 size={15} aria-hidden="true" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                      <Link className="fi-btn-accent" href={role.href}>
                        {role.cta}
                        <ArrowRight size={15} aria-hidden="true" />
                      </Link>
                    </div>
                    <div className="fi-role-metrics">
                      {role.metrics.map((m) => (
                        <div key={m.label} className="fi-metric-row">
                          <span>{m.label}</span>
                          <strong className="fi-mono">{m.value}</strong>
                          <small>{m.note}</small>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </TransitionPanel>
            </div>
          </div>
        </section>

        {/* CONNECTED OPERATIONAL WORKFLOW */}
        <section className="fi-section fi-section--surface">
          <div className="fi-container">
            <div className="fi-section-head">
              <div>
                <span className="fi-kicker">{tr('BAĞLI OPERASYON AKIŞI', 'CONNECTED WORKFLOW', 'VERNETZTER ABLAUF')}</span>
                <h2>{tr('Yükten mutabakata kesintisiz karar zinciri.', 'Continuous decision chain from load to ledger.', 'Durchgehende Entscheidungskette von Fracht bis Buchhaltung.')}</h2>
              </div>
              <p>
                {tr(
                  'Her adım mevcut, simüle edilmiş, sınırlı veya planlı statüsüyle şeffaf olarak etiketlenir.',
                  'Every step is transparently tagged as available, simulated, limited or planned.',
                  'Jeder Schritt ist transparent als verfügbar, simuliert, begrenzt oder geplant gekennzeichnet.',
                )}
              </p>
            </div>

            <div className="fi-workflow-grid">
              {WORKFLOW_STEPS.map((item) => (
                <article key={item.step} className="fi-workflow-card">
                  <div className="fi-workflow-top">
                    <span className="fi-mono fi-step-num">{item.step}</span>
                    <span className="fi-badge-muted">{item.status}</span>
                  </div>
                  <h3>{item.name}</h3>
                  <p>{item.desc}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* FINANCE INTELLIGENCE + REAL INDUSTRIAL MEDIA */}
        <section className="fi-section">
          <div className="fi-container fi-split">
            <div className="fi-split-copy">
              <span className="fi-kicker">{tr('CPIE & FİNANS ZEKÂSI', 'CPIE & FINANCE INTELLIGENCE', 'CPIE & FINANZZENTRUM')}</span>
              <h2>{tr('Eksik maliyeti asla sıfır saymayan hesaplama.', 'Accounting that never turns missing costs into zero.', 'Kalkulation, die fehlende Kosten niemals auf null setzt.')}</h2>
              <p>
                {tr(
                  'FreightOS, her seferin sabit ve değişken giderlerini Decimal hassasiyetiyle izler. Eksik gişe, yakıt veya sürücü maliyeti olduğunda sonuç kasten “UNAVAILABLE” veya “EXPLICITLY INCOMPLETE” olarak işaretlenir.',
                  'FreightOS tracks fixed and variable trip costs with Decimal precision. Missing toll, fuel or driver inputs are never silently replaced with zero.',
                  'FreightOS berechnet fixe und variable Fahrtkosten mit Dezimalpräzision. Fehlende Maut- oder Kraftstoffdaten werden niemals auf null gesetzt.',
                )}
              </p>
              <div className="fi-capability-strip">
                <div>
                  <Wallet size={16} aria-hidden="true" />
                  <strong>{tr('Düzeltme Faturası & Defter', 'Credit Notes & Ledger', 'Gutschriften & Buchhaltung')}</strong>
                  <small>{tr('Mevcut · Özel Alan', 'Available · Private', 'Verfügbar · Privat')}</small>
                </div>
                <div>
                  <FileCheck2 size={16} aria-hidden="true" />
                  <strong>{tr('e-CMR / ePOD Arşivi', 'e-CMR / ePOD Archive', 'e-CMR / ePOD-Archiv')}</strong>
                  <small>{tr('Yerel · Üretim TSP bekliyor', 'Local · TSP pending', 'Lokal · TSP offen')}</small>
                </div>
                <div>
                  <Truck size={16} aria-hidden="true" />
                  <strong>{tr('Canlı GPS / Trafik', 'Live GPS / Traffic', 'Live-GPS / Verkehr')}</strong>
                  <small>{tr('Planlı · Sağlayıcı bekliyor', 'Planned · Provider pending', 'Geplant · Anbieter offen')}</small>
                </div>
              </div>
              <div className="fi-hero-ctas" style={{ marginTop: 24 }}>
                <Link className="fi-btn-outline" href="/platform#finance">
                  {tr('Finans Merkezini İncele', 'Explore Finance Center', 'Finanzzentrum ansehen')}
                  <ArrowUpRight size={15} />
                </Link>
              </div>
            </div>
            <div className="fi-media-stack">
              <figure className="fi-photo-card">
                <img
                  src="/visuals/logistics-warehouse-1024.webp"
                  width={1024}
                  height={683}
                  loading="lazy"
                  alt={tr('Yüksek raflı modern lojistik deposu', 'Modern high-bay logistics warehouse', 'Modernes Hochregallager')}
                />
                <figcaption>
                  {tr('Temsili endüstriyel stok görseli (Unsplash License) · Gerçek FreightOS müşterisi değildir.', 'Illustrative stock photo (Unsplash License) · Does not depict FreightOS customers.', 'Symbolfoto (Unsplash License)')}
                </figcaption>
              </figure>
              <figure className="fi-photo-card fi-photo-card--wide">
                <img
                  src="/visuals/fleet-yard-1024.webp"
                  width={1024}
                  height={683}
                  loading="lazy"
                  alt={tr('Kuşbakışı lojistik dorse park alanı', 'Aerial logistics trailer yard', 'Luftaufnahme Lkw-Parkplatz')}
                />
              </figure>
            </div>
          </div>
        </section>

        {/* FINAL CTA */}
        <section className="fi-section fi-cta-band">
          <div className="fi-container fi-cta-inner">
            <div>
              <h2>{tr('Çalışma alanınızı dakikalar içinde deneyin.', 'Explore the workspace in minutes.', 'Arbeitsbereich in Minuten testen.')}</h2>
              <p>
                {tr(
                  'Demo oturumu tarayıcınızda izole çalışır; gerçek ödeme, rezervasyon veya dış mesaj gönderilmez.',
                  'Demo sessions run isolated in your browser with no real payments, bookings or external messages.',
                  'Demos laufen isoliert im Browser ohne echte Zahlungen oder Buchungen.',
                )}
              </p>
            </div>
            <div className="fi-hero-ctas">
              <Link className="fi-btn-accent fi-btn-lg" href="/app">
                {tr('Demoyu Başlat', 'Start Demo', 'Demo starten')} <ArrowUpRight size={16} />
              </Link>
              <Link className="fi-btn-outline fi-btn-lg" href="/register">
                {tr('Hesap Oluştur', 'Create Account', 'Konto erstellen')}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="fi-footer">
        <div className="fi-container fi-footer-inner">
          <div>
            <Link className="fi-brand" href="/">
              <span className="fi-brand-mark" aria-hidden="true">F<span>O</span></span>
              <span className="fi-brand-name">FREIGHTOS</span>
            </Link>
            <p className="fi-footer-note">{t.siteNote}</p>
            <p className="fi-footer-attr">© OpenMapTiles © OpenStreetMap contributors · ODbL-1.0 · Valhalla (MIT)</p>
          </div>
          <nav className="fi-footer-nav" aria-label={t.footerNav}>
            <Link href="/platform">{t.platform}</Link>
            <Link href="/solutions">{t.solutions}</Link>
            <Link href="/marketplace">{t.marketplace}</Link>
            <Link href="/map-demo">{tr('Gerçek Harita Demosu', 'Real Map Demo', 'Echte Kartendemo')}</Link>
            <Link href="/pricing">{t.pricing}</Link>
            <Link href="/about">{t.about}</Link>
            <Link href="/contact">{t.contact}</Link>
            <Link href="/trust">{tr('Güven Merkezi', 'Trust Center', 'Vertrauenszentrum')}</Link>
            <Link href="/legal">{tr('Yasal Belgeler', 'Legal', 'Rechtliches')}</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}

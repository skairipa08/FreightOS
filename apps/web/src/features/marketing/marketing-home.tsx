'use client';

import Link from 'next/link';
import { BRAND_CONFIG } from '@freightos/contracts';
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

export function MarketingHome() {
  const { locale } = useAccountLocale('tr');
  const t = homeCopy[locale];
  const [roleIndex, setRoleIndex] = useState(0);

  const tr = (tur: string, eng: string, deu: string) =>
    locale === 'en' ? eng : locale === 'de' ? deu : tur;

  const workflowSteps = [
    {
      step: '01',
      name: tr('Yük ve Pazaryeri', 'Load & Marketplace', 'Fracht & Marktplatz'),
      status: tr('Demo / Pilot', 'Demo / Pilot', 'Demo / Pilot'),
      desc: tr('Kayıt, filtre, teklif ve karşı teklif akışı.', 'Listing, filtering, bidding and counter-offer flow.', 'Erfassung, Filter, Gebote und Gegenangebote.'),
    },
    {
      step: '02',
      name: tr('Akıllı Eşleştirme', 'Smart Matching', 'Intelligentes Matching'),
      status: tr('Mevcut', 'Available', 'Verfügbar'),
      desc: tr('Araç, dorse, zaman ve dönüş yükü uygunluğu.', 'Vehicle, trailer, schedule and return-load fit.', 'Fahrzeug-, Auflieger-, Zeit- und Rückladungsprüfung.'),
    },
    {
      step: '03',
      name: tr('Gerçek Rota ve Gişe', 'Real Routing & Tolls', 'Echtes Routing & Maut'),
      status: tr('Demo / Yerel Veri', 'Demo / Local Data', 'Demo / Lokaldaten'),
      desc: tr('Araç profiline göre karayolu rotası ve geçiş ücreti.', 'Vehicle-aware road geometry and toll estimation.', 'Fahrzeugspezifische Straßenroute und Mautdaten.'),
    },
    {
      step: '04',
      name: tr('Maliyet ve Kârlılık Analizi', 'Cost & Margin Analysis', 'Kosten- & Margenanalyse'),
      status: tr('Mevcut', 'Available', 'Verfügbar'),
      desc: tr('Yüksek hassasiyetli başabaş, marj ve eksik veri uyarısı.', 'High-precision break-even, margin and gap alerts.', 'Präziser Break-even, Marge und Hinweis bei Datenlücken.'),
    },
    {
      step: '05',
      name: tr('Sefer ve Mobil Teslim', 'Trips & Mobile ePOD', 'Touren & Mobiles ePOD'),
      status: tr('Simülasyon', 'Simulated', 'Simulation'),
      desc: tr('Atama, sürücü durak akışı ve teslim kanıtı.', 'Assignment, driver stop flow and delivery proof.', 'Zuweisung, Fahrerstopps und Zustellnachweis.'),
    },
    {
      step: '06',
      name: tr('Finans Zekâsı', 'Finance Intelligence', 'Finanzzentrum'),
      status: tr('Mevcut', 'Available', 'Verfügbar'),
      desc: tr('Fatura, tahsilat, kârlılık ve mutabakat defteri.', 'Invoices, collections, profitability and ledger.', 'Rechnungen, Zahlungen, Rentabilität und Buchung.'),
    },
  ];

  const roles: RoleView[] = [
    {
      id: 'fleet',
      label: tr('Filo Operatörü', 'Fleet Operator', 'Flottenbetreiber'),
      title: tr('Tüm araçları, sürücüleri ve marjları tek ekranda yönetin.', 'Manage vehicles, drivers and margins from one desk.', 'Fahrzeuge, Fahrer und Margen zentral steuern.'),
      summary: tr(
        'Çakışma denetimli atamalar, dönüş yükü kıyaslaması, gerçek karayolu mesafesi ve maliyet kontrolüyle boş kilometreyi görünür kılın.',
        'Expose empty kilometers with conflict-checked assignments, return-load comparisons, real road geometry and margin verification.',
        'Leerfahrten durch konfliktfreie Disposition, Rückladungsvergleiche, echte Straßenrouten und Margenprüfung sichtbar machen.',
      ),
      statusTag: tr('Mevcut · Web Demosu', 'Available · Web Demo', 'Verfügbar · Web-Demo'),
      href: '/app?role=carrier',
      cta: tr('Filo Demosunu Aç', 'Open Fleet Demo', 'Flotten-Demo öffnen'),
      bullets: [
        tr('Çoklu araç, dorse ve sürücü müsaitlik çizelgesi', 'Multi-vehicle, trailer and driver availability', 'Fahrzeug-, Auflieger- und Fahrerverfügbarkeit'),
        tr('Kamyon profiline göre rota ve alternatif güzergâhlar', 'Truck-profile routes and alternate corridors', 'Lkw-spezifische Routen und Alternativkorridore'),
        tr('Bacak bazlı yakıt, gişe ve katkı analizi', 'Leg-level fuel, toll and margin analysis', 'Abschnittsweise Kraftstoff-, Maut- und Margenanalyse'),
      ],
      metrics: [
        { label: tr('Harita Kapsamı', 'Map Coverage', 'Kartenabdeckung'), value: tr('81 İl', '81 Provinces', '81 Provinzen'), note: tr('Sokak düzeyi harita', 'Street-level tiles', 'Straßengenaue Karte') },
        { label: tr('Rota Altyapısı', 'Routing Engine', 'Routing-Engine'), value: tr('Gerçek Yol', 'Road Network', 'Straßennetz'), note: tr('Açık kaynak · Yerel', 'Open data · Self-hosted', 'Open Data · Lokal') },
        { label: tr('Mesafe Kuralı', 'Distance Policy', 'Distanzregel'), value: tr('Sıfır Tahmin', 'No Estimates', 'Keine Schätzung'), note: tr('Düz çizgi kullanılmaz', 'No straight-line paths', 'Keine Luftlinie') },
      ],
    },
    {
      id: 'solo',
      label: tr('Bireysel Taşıyıcı', 'Solo Carrier', 'Einzelunternehmer'),
      title: tr('Tek araçla net teklif verin, dönüş yükünü kârıyla ölçün.', 'Quote accurately with one truck and price every return load.', 'Mit einem Lkw präzise kalkulieren und Rückladungen bewerten.'),
      summary: tr(
        'Karmaşık menüler yerine yük bulma, başabaş navlun hesabı ve teslim belgesi arşivine hızlı erişim.',
        'Focused access to load discovery, break-even freight pricing and proof-of-delivery archiving without ERP bloat.',
        'Direkter Zugriff auf Frachtsuche, Break-even-Kalkulation und Dokumentenarchiv ohne unnötige Komplexität.',
      ),
      statusTag: tr('Mevcut · Demo', 'Available · Demo', 'Verfügbar · Demo'),
      href: '/app?role=solo',
      cta: tr('Bireysel Demoyu Aç', 'Open Solo Demo', 'Einzel-Demo öffnen'),
      bullets: [
        tr('Anlık başabaş navlun ve hedef marj kontrolü', 'Instant break-even rate & target margin', 'Sofortige Break-even-Rate und Zielmarge'),
        tr('Dönüş boş vs ek yük karşılaştırma ekranı', 'Empty return vs return-load comparison', 'Leerfahrt vs. Rückladung im Vergleich'),
        tr('Mobil uyumlu teslim kanıtı ve belge yükleme', 'Mobile-friendly delivery proof & uploads', 'Mobiles ePOD und Dokumenten-Upload'),
      ],
      metrics: [
        { label: tr('Plan', 'Tier', 'Tarif'), value: tr('499 TL/ay', 'TRY 499/mo', '499 TL/Mon.'), note: tr('1 araç · KDV hariç', '1 vehicle · excl. VAT', '1 Fahrzeug · zzgl. MwSt.') },
        { label: tr('Komisyon', 'Commission', 'Provision'), value: '%0', note: tr('Zorunlu komisyon yok', 'No mandatory fee', 'Keine Pflichtprovision') },
        { label: tr('Sürücü Erişimi', 'Driver Access', 'Fahrerzugang'), value: tr('Ücretsiz', 'Free', 'Kostenlos'), note: tr('Mevcut kapsam', 'Included', 'Inklusive') },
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
        tr('Fotoğraf, çekince ve hasar durumu kaydı', 'Photo, reservation & damage tracking', 'Foto-, Vorbehalts- und Schadenstatus'),
        tr('Şirketler arası veri gizliliği ve rol yetkileri', 'Tenant privacy and role-based permissions', 'Mandantenschutz und Rollenrechte'),
      ],
      metrics: [
        { label: tr('Başlangıç Planı', 'Free Tier', 'Gratis-Tarif'), value: tr('5 İlan/ay', '5 Loads/mo', '5 Frachten/Mon.'), note: tr('Kredi kartı gerekmez', 'No card required', 'Keine Karte nötig') },
        { label: tr('Takip Modu', 'Tracking Mode', 'Tracking-Modus'), value: tr('Simülasyon', 'Simulated', 'Simulation'), note: tr('Canlı GPS kapalı', 'Live GPS disabled', 'Live-GPS deaktiviert') },
        { label: tr('İzolasyon', 'Isolation', 'Isolation'), value: tr('Tam Ayrım', 'Strict Isolation', 'Strikte Trennung'), note: tr('Sunucu doğrulamalı', 'Server-enforced', 'Serverseitig geprüft') },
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
        tr('Küçük ekran uyumlu sade durak kartları', 'Compact mobile-optimized stop cards', 'Mobil optimierte Stopp-Karten'),
        tr('Kısmi, hasarlı veya reddedilen teslimat kaydı', 'Partial, damaged or refused delivery logging', 'Teil-, Schadens- oder Annahmeverweigerung'),
        tr('Şirket finans kayıtlarından tam yalıtım', 'Fully isolated from company financials', 'Vollständig von Finanzdaten isoliert'),
      ],
      metrics: [
        { label: tr('Erişim', 'Access', 'Zugang'), value: tr('Ücretsiz', 'Free', 'Kostenlos'), note: tr('Sınırlı görev yetkisi', 'Scoped trip access', 'Eingeschränkter Zugang') },
        { label: tr('Teslim Kanıtı', 'Delivery Proof', 'Zustellnachweis'), value: tr('Dijital ePOD', 'Digital ePOD', 'Digitales ePOD'), note: tr('Fotoğraf ve imza', 'Photo & signature', 'Foto & Unterschrift') },
        { label: tr('Dil Desteği', 'Languages', 'Sprachen'), value: 'TR / EN / DE', note: tr('Tam yerelleştirme', 'Full localization', 'Voll lokalisiert') },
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
              src="/visuals/highway-aerial-poster.webp"
              width={1280}
              height={720}
              fetchPriority="high"
              alt=""
            />
            <video
              className="fi-hero-video"
              autoPlay
              muted
              loop
              playsInline
              preload="metadata"
              poster="/visuals/highway-aerial-poster.webp"
              disablePictureInPicture
              tabIndex={-1}
            >
              <source src="/visuals/highway-aerial.webm" type="video/webm" />
              <source src="/visuals/highway-aerial.mp4" type="video/mp4" />
            </video>
          </div>
          <div className="fi-hero-inner">
            <div className="fi-hero-copy">
              <div className="fi-eyebrow">
                <span className="fi-dot" aria-hidden="true" />
                {tr('Avrupa ve Türkiye Karayolu Lojistik Platformu · Web Önizleme', 'European & Türkiye Road Freight Platform · Web Preview', 'Europäische & türkische Straßengüterplattform · Web-Vorschau')}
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
                  'Gerçek OpenStreetMap vektör haritaları, kamyon profiline uygun karayolu rotalama ve sefer bazlı maliyet analizi tek çalışma alanında. Düz çizgi tahmin yok, sahte harita yok.',
                  'Real OpenStreetMap vector maps, truck-aware road routing and trip-level cost analysis in one workspace. No straight-line estimates, no fake maps.',
                  'Echte OpenStreetMap-Vektorkarten, Lkw-taugliches Straßenrouting und fahrtbezogene Kostenanalyse in einem Arbeitsbereich.',
                )}
              </p>
              <div className="fi-hero-ctas">
                <Link className="fi-btn-accent fi-btn-lg" href="/app">
                  {t.demo}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </Link>
                <Link className="fi-btn-outline fi-btn-lg" href="/map-demo">
                  <Compass size={16} aria-hidden="true" />
                  {tr('81 İl Gerçek Haritayı Aç', 'Open 81-Province Real Map', '81-Provinzen-Karte öffnen')}
                </Link>
                <Link className="fi-btn-ghost fi-btn-lg" href="/login">
                  {t.login}
                </Link>
              </div>
              <div className="fi-hero-meta fi-mono">
                <span><CheckCircle2 size={13} aria-hidden="true" /> {tr('Gerçek OSM vektör altlık', 'Real OSM vector basemap', 'Echte OSM-Vektorkarte')}</span>
                <span><ShieldCheck size={13} aria-hidden="true" /> {tr('Demo / Pilot önizleme', 'Demo / Pilot preview', 'Demo- / Pilotvorschau')}</span>
              </div>
            </div>

            <div className="fi-hero-preview">
              <div className="fi-preview-shell" style={{ minHeight: 580, contain: 'layout' }}>
                <div className="fi-preview-bar">
                  <span className="fi-preview-title">
                    <Layers size={13} aria-hidden="true" />
                    ZARVEKT · {tr('Gerçek Vektör Harita ve Rota Önizlemesi', 'Real Vector Map & Route Preview', 'Vektorkarte & Routenvorschau')}
                  </span>
                  <span className="fi-badge-sim">{tr('Demo', 'Demo', 'Demo')}</span>
                </div>
                <CorridorNetwork copy={t} locale={locale} height={320} compact />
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
                <h2>{tr('81 il, ilçeler ve sokak düzeyi harita detayı.', 'All 81 provinces, districts and street-level detail.', 'Alle 81 Provinzen, Bezirke und Straßendetails.')}</h2>
              </div>
              <p>
                {tr(
                  'Şematik çizimler ve boş arka planlı haritalar kaldırıldı. Aşağıdaki koridorları seçerek gerçek OpenStreetMap altlığı ve karayolu ağı üzerinde kamyon rotalarını inceleyin.',
                  'Schematic drawings and blank-background maps have been removed. Select any corridor below to inspect real OpenStreetMap tiles and road-network truck routes.',
                  'Schematische Zeichnungen und leere Karten wurden entfernt. Wählen Sie einen Korridor für echte OSM-Kacheln und Straßenrouten.',
                )}
              </p>
            </div>
            <CorridorNetwork copy={t} locale={locale} height={460} />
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
                  'Aynı taşıma kaydını taşıyıcı, bireysel sürücü ve gönderici perspektifinden güvenli oturum izolasyonuyla deneyimleyin.',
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
        <section className="fi-section fi-section--surface" id="product">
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
              {workflowSteps.map((item) => (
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
              <span className="fi-kicker">{tr('MALİYET VE FİNANS ZEKÂSI', 'COST & FINANCE INTELLIGENCE', 'KOSTEN- & FINANZZENTRUM')}</span>
              <h2>{tr('Eksik maliyeti asla sıfır saymayan hesaplama.', 'Accounting that never turns missing costs into zero.', 'Kalkulation, die fehlende Kosten niemals auf null setzt.')}</h2>
              <p>
                {tr(
                  'ZARVEKT, her seferin sabit ve değişken giderlerini kuruş hassasiyetiyle izler. Eksik gişe, yakıt veya sürücü maliyeti olduğunda sonuç sessizce sıfırlanmak yerine açıkça eksik olarak işaretlenir.',
                  'ZARVEKT tracks fixed and variable trip costs with currency precision. Missing toll, fuel or driver inputs are flagged explicitly instead of silently defaulting to zero.',
                  'ZARVEKT erfasst fixe und variable Fahrtkosten währungsgenau. Fehlende Maut- oder Kraftstoffdaten werden explizit markiert statt auf null gesetzt.',
                )}
              </p>
              <div className="fi-capability-strip">
                <div>
                  <Wallet size={16} aria-hidden="true" />
                  <strong>{tr('Düzeltme Faturası ve Defter', 'Credit Notes & Ledger', 'Gutschriften & Buchhaltung')}</strong>
                  <small>{tr('Mevcut · Özel Alan', 'Available · Private', 'Verfügbar · Privat')}</small>
                </div>
                <div>
                  <FileCheck2 size={16} aria-hidden="true" />
                  <strong>{tr('Dijital CMR ve ePOD', 'Digital CMR & ePOD', 'Digitaler CMR & ePOD')}</strong>
                  <small>{tr('Demo / Yerel Arşiv', 'Demo / Local Archive', 'Demo / Lokales Archiv')}</small>
                </div>
                <div>
                  <Truck size={16} aria-hidden="true" />
                  <strong>{tr('Canlı GPS ve Trafik', 'Live GPS & Traffic', 'Live-GPS & Verkehr')}</strong>
                  <small>{tr('Planlanıyor', 'Planned', 'Geplant')}</small>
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
                  {tr('Temsili endüstriyel stok görseli (Unsplash License) · Gerçek ZARVEKT müşterisi değildir.', 'Illustrative stock photo (Unsplash License) · Does not depict ZARVEKT customers.', 'Symbolfoto (Unsplash License) · Kein ZARVEKT-Kunde.')}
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
              <span className="fi-brand-mark" aria-hidden="true">{BRAND_CONFIG.monogram}<span>{BRAND_CONFIG.monogramAccent}</span></span>
              <span className="fi-brand-name">{BRAND_CONFIG.wordmark}</span>
            </Link>
            <p className="fi-footer-note">{t.siteNote}</p>
            <p className="fi-footer-attr">© OpenMapTiles © OpenStreetMap contributors · ODbL-1.0 · {tr('Video', 'Video', 'Video')}: InOldNews / Katherine KY Cheng (CC BY 2.0)</p>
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

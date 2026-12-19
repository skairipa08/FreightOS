'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, ArrowUpRight, Route, Truck, Wallet } from 'lucide-react';
import { SiteHeader } from '@/components/site-header';
import { AccountLanguage, LanguageSelect, useAccountLocale } from '@/features/accounts/i18n';
import { homeCopy } from './home-copy';
import marketplacePreview from '../../../public/previews/marketplace.png';

type PageKind = 'platform' | 'solutions' | 'marketplace' | 'fleet' | 'routes' | 'finance';
interface LocalizedPageContent {
  title: string;
  intro: string;
  status: string;
  kind?: PageKind;
}

const contentByLocale: Record<'tr' | 'en', Record<string, LocalizedPageContent>> = {
  tr: {
    platform: {
      title: 'A ile B arasındaki iş için tek operasyon resmi.',
      intro: 'Yük ilanlarını, durum bilgisini, filo bağlamını ve maliyetleri birbirine bağlayan ürün yönü. Web demosu bugün yerel pazaryeri, eşleştirme, rota ve CPIE akışlarını sunar.',
      status: 'Web demosu kullanılabilir; canlı ticari sağlayıcı entegrasyonları planlanıyor.',
      kind: 'platform',
    },
    solutions: {
      title: 'Operasyon masasındaki kararlar etrafında tasarlandı.',
      intro: 'Farklı lojistik ekipleri aynı taşıma hareketinin ortak görüntüsüne ihtiyaç duyar. FreightOS bu akışı odaklı bir tarayıcı demosu ve özel çalışma alanıyla sunar.',
      status: 'Rol bazlı özel iş akışları geliştirilmektedir.',
      kind: 'solutions',
    },
    marketplace: {
      title: 'Yükü bulun. Bağlamı koruyun.',
      intro: 'Örnek yük ilanlarını tarayıcı tabanlı çalışma alanında arayın, filtreleyin, karşılaştırın ve güncelleyin. Demo veriler yalnızca bu tarayıcıda tutulur.',
      status: 'Çalışan yerel demo; canlı borsa veya gerçek rezervasyon servisi değildir.',
      kind: 'marketplace',
    },
    'fleet-management': {
      title: 'Filo aynı resmin içinde yer alır.',
      intro: 'Araç müsaitliği ve teknik uygunluk, yük kararlarını doğrudan besler. Demo alanı hazır filo profilleri ve araç/dorse/sürücü akışlarını içerir.',
      status: 'Demo filo akışları aktif; canlı telematik entegrasyonları planlanıyor.',
      kind: 'fleet',
    },
    'route-intelligence': {
      title: 'Rota bir çizgiden fazlasıdır.',
      intro: 'Mesafe, araç kısıtları, boş kilometre ve geçiş maliyetleri planlama kararının parçasıdır. Şematik koridor çizimleri navigasyon olarak kullanılmamalıdır.',
      status: 'Kamyon uyumlu rota motoru test düzeneğinde hazır; canlı ticari sağlayıcı anahtarları bekleniyor.',
      kind: 'routes',
    },
    'financial-intelligence': {
      title: 'Bir taşımanın gerçek maliyetini bilin.',
      intro: 'Navlun tutarını yakıt, geçiş ücreti, sürücü ve sabit giderlerle ilişkilendirin. FreightOS, decimal hassasiyetli CPIE motoruyla eksik maliyetleri gizlemeden raporlar.',
      status: 'CPIE hesaplama motoru demoda çalışıyor; canlı yakıt/otoyol veri beslemeleri planlanıyor.',
      kind: 'finance',
    },
    'live-tracking': {
      title: 'İlerleme güvenilir bir kaynak gerektirir.',
      intro: 'Sevkiyat ve araç görünürlüğü ürün yönünün temel parçasıdır. Açık demo canlı GPS konum akışına bağlı değildir.',
      status: 'Canlı GPS entegrasyonu planlanıyor.',
    },
    about: {
      title: 'Avrupa ve Türkiye karayolu taşımacılığı için inşa ediliyor.',
      intro: 'FreightOS, erken aşama bir karayolu taşımacılığı web ürününün geçici adıdır. Kapsamı araştırma, pilot ve doğrulama çalışmalarıyla şekillenmektedir.',
      status: 'Şirket bilgileri ve resmî marka kimliği henüz yayımlanmamıştır.',
    },
    contact: {
      title: 'Bir görüşmeyle başlayın.',
      intro: 'Ekip erken erişim ve pilot süreçlerini tanımlamaya devam ediyor. Bu tanıtım sayfası doğrudan iletişim verisi toplamaz.',
      status: 'İletişim formu henüz bağlı değildir.',
    },
  },
  en: {
    platform: {
      title: 'One operating picture for the work between A and B.',
      intro: 'A product direction for connecting freight listings, status, fleet context and costs. The web demo covers marketplace, matching, routing and CPIE workflows.',
      status: 'Web demo available; live commercial provider integrations planned.',
      kind: 'platform',
    },
    solutions: {
      title: 'Built around decisions on the dispatch desk.',
      intro: 'Different freight teams need a shared view of the same movement. FreightOS brings that workflow into a focused browser demo and private workspace.',
      status: 'Role-specific workflows are evolving.',
      kind: 'solutions',
    },
    marketplace: {
      title: 'Find the load. Keep the context.',
      intro: 'Search, filter and update sample freight listings in a browser-based workspace. Demo data remains in this browser.',
      status: 'Working local demo; no live exchange or booking.',
      kind: 'marketplace',
    },
    'fleet-management': {
      title: 'The fleet belongs in the same picture.',
      intro: 'Vehicle availability and suitability inform load decisions. The demo workspace includes ready fleet profiles and vehicle/driver flows.',
      status: 'Demo fleet workflows available; live telematics integrations planned.',
      kind: 'fleet',
    },
    'route-intelligence': {
      title: 'A route is more than a line.',
      intro: 'Distance, restrictions, empty kilometres and cost belong in a planning decision. Schematic corridor graphics must never be used as navigation.',
      status: 'Truck-compliant routing engine is fixture-tested; commercial provider keys pending.',
      kind: 'routes',
    },
    'financial-intelligence': {
      title: 'Know what a move might cost.',
      intro: 'Connect freight rates to fuel, tolls, driver and fixed costs. FreightOS uses the decimal CPIE engine without fabricating missing costs.',
      status: 'CPIE engine works in demo; live fuel and toll feeds planned.',
      kind: 'finance',
    },
    'live-tracking': {
      title: 'Progress needs a dependable source.',
      intro: 'Shipment and vehicle visibility is part of the product direction. No live position data is connected in the open demo.',
      status: 'GPS and live tracking are planned.',
    },
    about: {
      title: 'Built for the movement of Europe.',
      intro: 'FreightOS is a provisional name for an early road freight web product. Its scope is being refined through research and pilot work.',
      status: 'Company details and formal branding are not yet published.',
    },
    contact: {
      title: 'Start with a conversation.',
      intro: 'The team is still defining the early access and pilot process. The current site does not collect contact details.',
      status: 'Contact capture is not connected yet.',
    },
  },
};

export const INTERIOR_SLUGS = Object.keys(contentByLocale.tr);

export function InteriorPage({ slug }: { slug: string }) {
  const { locale } = useAccountLocale('tr');
  const lang: 'tr' | 'en' = locale === 'en' ? 'en' : 'tr';
  const isTr = lang === 'tr';
  const headerCopy = homeCopy[locale];
  const page = contentByLocale[lang][slug] ?? contentByLocale.tr[slug];
  if (!page) return null;

  return (
    <div className="s2-site s2-interior" lang={lang}>
      <AccountLanguage fallback="tr" />
      <a className="s2-skip" href="#main">{isTr ? 'İçeriğe geç' : 'Skip to content'}</a>
      <SiteHeader
        copy={headerCopy}
        language={<div className="cinema-language"><LanguageSelect fallback="tr" /></div>}
      />
      <main id="main">
        <section className="s2-interior-hero">
          <Link className="s2-back" href="/">
            <ArrowLeft size={16} /> {isTr ? 'Ana sayfaya dön' : 'Back to home'}
          </Link>
          <div className="s2-interior-intro">
            <h1>{page.title}</h1>
            <p>{page.intro}</p>
            <Link className="s2-primary-link" href={slug === 'marketplace' ? '/app/marketplace' : '/app/overview'}>
              {slug === 'marketplace'
                ? (isTr ? 'Örnek ilanları aç' : 'Open sample listings')
                : (isTr ? 'Web demosunu keşfet' : 'Explore the web demo')}{' '}
              <ArrowUpRight size={18} />
            </Link>
          </div>
          <aside className="s2-interior-status">
            <span>{isTr ? 'Ürün durumu' : 'Product status'}</span>
            <p>{page.status}</p>
          </aside>
        </section>

        {page.kind === 'platform' && (
          <section className="s2-interior-body s2-platform-page">
            <h2>{isTr ? 'Ortak görünüm net bir kayıtla başlar.' : 'A shared view begins with a clear record.'}</h2>
            <div>
              <p><strong>{isTr ? '01 / İlan.' : '01 / The listing.'}</strong> {isTr ? 'Çıkış, varış, yük ve navlunla örnek bir kayıt oluşturun.' : 'Create a sample load with origin, destination, cargo and rate.'}</p>
              <p><strong>{isTr ? '02 / Durum.' : '02 / The status.'}</strong> {isTr ? 'Sevkiyat ilerledikçe kaydı güncelleyin.' : 'Update it as the shipment progresses.'}</p>
              <p><strong>{isTr ? '03 / Sonraki katman.' : '03 / The next layer.'}</strong> {isTr ? 'Araç, rota, takip ve finans gerçek servis sözleşmeleri ve doğrulanmış veri gerektirir.' : 'Vehicle, routing, tracking and finance require real service contracts and verified data.'}</p>
            </div>
          </section>
        )}

        {page.kind === 'solutions' && (
          <section className="s2-interior-body s2-solutions-page">
            <h2>{isTr ? 'Tek hareket. Birçok karar.' : 'One movement. Several decisions.'}</h2>
            <div>
              <article><Truck /><h3>{isTr ? 'Taşıyıcı operasyonları' : 'Carrier operations'}</h3><p>{isTr ? 'Örnek yükleri ve yerel durum akışını inceleyin.' : 'Review sample loads and local dispatch status flows.'}</p></article>
              <article><Route /><h3>{isTr ? 'Sevkiyat planlama' : 'Dispatch planning'}</h3><p>{isTr ? 'Rota, kapasite ve zamanlamayı tek akışta birleştirin.' : 'Bring route, capacity and timing into one planning workflow.'}</p></article>
              <article><Wallet /><h3>{isTr ? 'Finansal bağlam' : 'Financial context'}</h3><p>{isTr ? 'Navlun tutarlarını doğrulanmış maliyetlerle karşılaştırın.' : 'Connect rates to verified operating costs.'}</p></article>
            </div>
          </section>
        )}

        {page.kind === 'marketplace' && (
          <section className="s2-interior-body s2-market-page">
            <div>
              <h2>{isTr ? 'Gerçek demo ekranını inceleyin.' : 'See the actual demo screen.'}</h2>
              <p>{isTr ? 'Tarayıcıda arama, sıralama, filtreleme, ilan ekleme ve düzenleme yapın.' : 'Search, sort, filter, add and edit listings in your browser.'}</p>
            </div>
            <Image
              src={marketplacePreview}
              loading="eager"
              alt={isTr ? 'FreightOS yerel demo pazaryeri arayüzü' : 'FreightOS local demo marketplace interface'}
              width={1440}
              height={900}
              sizes="(max-width: 760px) 90vw, 55vw"
            />
          </section>
        )}

        {page.kind === 'fleet' && (
          <section className="s2-interior-body s2-planned-page">
            <Truck size={38} />
            <h2>{isTr ? 'Araç verisi bir dekor değil, temel bağımlılıktır.' : 'Vehicle data is a dependency, not a decoration.'}</h2>
            <p>{isTr ? 'Güvenilir eşleştirme için sahiplik, müsaitlik ve ekipman gereksinimleri doğrulanmalıdır.' : 'Ownership, availability and equipment requirements must be verified before matching can be trusted.'}</p>
          </section>
        )}

        {page.kind === 'routes' && (
          <section className="s2-interior-body s2-planned-page">
            <Route size={38} />
            <h2>{isTr ? 'Rota kararları doğrulanmış kısıtlar gerektirir.' : 'Route decisions require verified constraints.'}</h2>
            <p>{isTr ? 'Kamyon ölçüleri, yasaklar, geçiş ücretleri ve güncel yol verisi farklı kaynaklara dayanır. Şematik çizimler navigasyon için kullanılmamalıdır.' : 'Truck dimensions, restrictions, tolls and road data rely on distinct sources. Schematic graphics must never be used for navigation.'}</p>
          </section>
        )}

        {page.kind === 'finance' && (
          <section className="s2-interior-body s2-finance-page">
            <div>
              <h2>{isTr ? 'Navlun tutarını kârlılıktan ayırın.' : 'Separate rate from margin.'}</h2>
              <p>{isTr ? 'Yakıt, geçiş ücreti, sürücü ve diğer gider kalemleri eksik olduğunda FreightOS uydurma toplam üretmez.' : 'When fuel, tolls, labour or other costs are missing, FreightOS never fabricates a complete profit total.'}</p>
            </div>
            <div className="s2-finance-formula">
              <span>{isTr ? 'NAVLUN TUTARI' : 'LISTED RATE'}</span>
              <strong>{isTr ? '− DOĞRULANMIŞ GİDERLER' : '− VERIFIED COSTS'}</strong>
              <em>{isTr ? '= BİLİNÇLİ KARAR' : '= INFORMED DECISION'}</em>
              <small>{isTr ? 'Gösterim kavramı, canlı piyasa teklifi değildir.' : 'Product concept, not a live market quote.'}</small>
            </div>
          </section>
        )}

        {!page.kind && (
          <section className="s2-interior-body s2-planned-page">
            <h2>{isTr ? 'Güncel durum' : 'Current state'}</h2>
            <p>{page.status}</p>
            <Link href="/app/overview">{isTr ? 'Açık demoya dön' : 'Return to the open demo'} <ArrowUpRight size={16} /></Link>
          </section>
        )}
      </main>
      <footer className="s2-footer">
        <div>
          <Link className="s2-brand" href="/">FREIGHTOS</Link>
          <small>{isTr ? 'Geçici kod adı · Web ürün önizlemesi' : 'Provisional codename · Web product preview'}</small>
        </div>
        <nav aria-label={isTr ? 'Alt bilgi gezinme' : 'Footer navigation'}>
          <Link href="/platform">{isTr ? 'Platform' : 'Platform'}</Link>
          <Link href="/solutions">{isTr ? 'Çözümler' : 'Solutions'}</Link>
          <Link href="/marketplace">{isTr ? 'Pazaryeri' : 'Marketplace'}</Link>
          <Link href="/about">{isTr ? 'Hakkında' : 'About'}</Link>
          <Link href="/contact">{isTr ? 'İletişim bilgisi' : 'Contact information'}</Link>
        </nav>
        <p>{isTr ? 'Canlı navlun, ödeme veya takip içermez. © 2026 FreightOS projesi.' : 'No live freight, payments or tracking. © 2026 FreightOS project.'}</p>
      </footer>
    </div>
  );
}

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { InteriorPage } from '@/features/marketing/interior-page';
import { canonicalFor } from '@/lib/seo';
import '../sprint-02.css';
import './interior.css';

const INTERIOR_SLUGS = [
  'platform',
  'solutions',
  'marketplace',
  'fleet-management',
  'route-intelligence',
  'financial-intelligence',
  'live-tracking',
  'about',
  'contact',
] as const;

const SLUG_META: Record<(typeof INTERIOR_SLUGS)[number], { title: string; description: string }> = {
  platform: { title: 'Platform', description: 'ZARVEKT Türkiye karayolu taşımacılığı platformu genel görünümü.' },
  solutions: { title: 'Çözümler', description: 'Taşıyıcı, sevkiyat ve finans ekipleri için operasyon akışları.' },
  marketplace: { title: 'Yük Pazaryeri', description: 'ZARVEKT demo pazaryeri ve teklif akışları.' },
  'fleet-management': { title: 'Filo Yönetimi', description: 'Araç, dorse ve sürücü uygunluğu planlaması.' },
  'route-intelligence': { title: 'Rota Zekâsı', description: 'Kamyon kısıtları ve gerçek karayolu mesafesiyle planlama.' },
  'financial-intelligence': { title: 'Finans Zekâsı', description: 'Eksik maliyeti sıfır saymayan CPIE maliyet ve kârlılık analizi.' },
  'live-tracking': { title: 'Canlı Takip', description: 'Sevkiyat ve araç görünürlüğü ürün yönü (planlanıyor).' },
  about: { title: 'Hakkında', description: 'ZARVEKT erken aşama Türkiye karayolu taşımacılığı web ürünü.' },
  contact: { title: 'İletişim', description: 'ZARVEKT erken erişim ve kapalı demo iletişim bilgileri.' },
};

export function generateStaticParams() {
  return INTERIOR_SLUGS.map(slug => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  if (!(INTERIOR_SLUGS as readonly string[]).includes(slug)) return {};
  const info = SLUG_META[slug as (typeof INTERIOR_SLUGS)[number]];
  return {
    title: info.title,
    description: info.description,
    alternates: { canonical: canonicalFor(`/${slug}`) },
  };
}

export default async function Content({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!(INTERIOR_SLUGS as readonly string[]).includes(slug)) notFound();
  return <InteriorPage slug={slug} />;
}

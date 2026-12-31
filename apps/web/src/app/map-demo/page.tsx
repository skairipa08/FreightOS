import type { Metadata } from 'next';
import { DuzceSakaryaDemo } from '@/components/map/DuzceSakaryaDemo';
import { canonicalFor } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'Türkiye 81 İl Gerçek 3D Harita ve Kamyon Simülasyonu',
  description: 'Self-hosted OpenStreetMap PMTiles vektör haritası ve Valhalla 3.9.3 kamyon rotasıyla 81 il ve ilçelerde etkileşimli 2D/3D harita ve simüle edilmiş araç oynatımı.',
  alternates: { canonical: canonicalFor('/map-demo') },
};

export default function MapDemoPage() {
  return <DuzceSakaryaDemo />;
}

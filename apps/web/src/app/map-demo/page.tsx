import { DuzceSakaryaDemo } from '@/components/map/DuzceSakaryaDemo';

export const metadata = {
  title: 'Türkiye 81 İl Gerçek 3D Harita ve Kamyon Simülasyonu · FreightOS',
  description: 'Self-hosted OpenStreetMap PMTiles vektör haritası ve Valhalla 3.9.3 kamyon rotasıyla 81 il ve ilçelerde etkileşimli 2D/3D harita ve simüle edilmiş araç oynatımı.',
};

export default function MapDemoPage() {
  return <DuzceSakaryaDemo />;
}

import { DuzceSakaryaDemo } from '@/components/map/DuzceSakaryaDemo';

export const metadata = {
  title: 'Düzce – Sakarya 3D Harita ve Kamyon Simülasyonu · FreightOS',
  description: 'Self-hosted OpenStreetMap PMTiles vektör haritası ve Valhalla 3.9.3 kamyon rotasıyla etkileşimli 2D/3D harita ve simüle edilmiş araç oynatımı.',
};

export default function MapDemoPage() {
  return <DuzceSakaryaDemo />;
}

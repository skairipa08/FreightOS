'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { ExternalLink, MapPin } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SourceTag } from '@/components/ui/feedback';
import { DUZCE_SAKARYA_PRESETS } from './map-config';

const DynamicFreightOSMap = dynamic(
  () => import('./FreightOSMap').then(m => m.FreightOSMap),
  {
    ssr: false,
    loading: () => (
      <div
        style={{
          height: 260,
          borderRadius: 6,
          background: 'rgba(15, 23, 27, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
          opacity: 0.75,
        }}
      >
        Vektör harita yükleniyor…
      </div>
    ),
  },
);

export function CorridorPreviewCard({
  title,
  description,
  locale = 'tr',
  height = 280,
}: {
  title: string;
  description: string;
  locale?: 'tr' | 'en' | 'de';
  height?: number;
}) {
  return (
    <section className="private-panel" aria-label={title}>
      <div className="private-section-head">
        <div className="private-actions">
          <MapPin size={16} aria-hidden="true" />
          <h2>{title}</h2>
          <SourceTag kind="fixture">
            {locale === 'en' ? 'Demo corridor' : locale === 'de' ? 'Demo-Korridor' : 'Demo koridor'}
          </SourceTag>
        </div>
        <Link href="/map-demo" style={{ textDecoration: 'none' }}>
          <Button type="button" className="secondary">
            <ExternalLink size={14} aria-hidden="true" />
            {locale === 'en'
              ? 'Open 3D Truck Demo'
              : locale === 'de'
                ? '3D-Lkw-Demo öffnen'
                : '3D Kamyon Demosunu Aç'}
          </Button>
        </Link>
      </div>
      <p className="finance-meta" style={{ margin: '0 0 10px' }}>{description}</p>
      <DynamicFreightOSMap
        compact
        height={height}
        initialMode="3d"
        initialTheme="dark"
        initialPreset={DUZCE_SAKARYA_PRESETS.corridor}
        waypoints={[
          { id: 'duzce', label: 'Düzce', coord: [31.159536, 40.839153], kind: 'origin' },
          { id: 'sakarya', label: 'Sakarya', coord: [30.403858, 40.772629], kind: 'destination' },
        ]}
        statusBadge={{
          tone: 'warning',
          text: locale === 'en'
            ? 'OSM Vector Basemap · No live GPS telemetry'
            : locale === 'de'
              ? 'OSM-Vektorkarte · Kein Live-GPS'
              : 'OSM Vektör Harita · Canlı GPS bağlı değildir',
        }}
        locale={locale}
        testId="corridor-preview-map"
      />
    </section>
  );
}

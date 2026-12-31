import { ImageResponse } from 'next/og';
import { BRAND_CONFIG } from '@freightos/contracts';

export const runtime = 'nodejs';
export const alt = `${BRAND_CONFIG.name} — ${BRAND_CONFIG.taglineTr}`;
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          backgroundColor: '#0c1013',
          color: '#f4f8f7',
          padding: '72px 84px',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          borderBottom: '8px solid #32d6a0',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '12px',
              backgroundColor: '#141b1f',
              border: '1px solid #263238',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '30px',
              fontWeight: 700,
              color: '#f4f8f7',
            }}
          >
            {BRAND_CONFIG.monogram}
            <span style={{ color: '#32d6a0' }}>{BRAND_CONFIG.monogramAccent}</span>
          </div>
          <span style={{ fontSize: '30px', fontWeight: 700, letterSpacing: '0.14em' }}>
            {BRAND_CONFIG.wordmark}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '940px' }}>
          <div style={{ fontSize: '60px', fontWeight: 700, lineHeight: 1.08, letterSpacing: '-0.02em' }}>
            Türkiye karayolu taşımacılığı operasyon ve rota zekâsı.
          </div>
          <div style={{ fontSize: '26px', color: '#9eb0b8', lineHeight: 1.4 }}>
            Filo, sefer, eşleştirme ve CPIE maliyet analizi · Erken erişim önizlemesi
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#7f939c', fontSize: '20px' }}>
          <span>zarvekt.com</span>
          <span>{BRAND_CONFIG.taglineTr}</span>
        </div>
      </div>
    ),
    { ...size },
  );
}

'use client';
import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

function RedirectInner() {
  const router = useRouter();
  const params = useSearchParams();
  useEffect(() => {
    const next = new URLSearchParams(params.toString());
    next.set('section', 'analytics');
    router.replace(`/admin?${next.toString()}`);
  }, [router, params]);

  return (
    <main style={{ minHeight: '60vh', display: 'grid', placeContent: 'center', fontFamily: 'monospace', color: '#93a8b4' }}>
      Birleşik FreightOS Admin Konsoluna yönlendiriliyor…
    </main>
  );
}

/** Legacy deep-link redirect: preserves query params and routes into unified /admin console. */
export default function FounderAnalyticsRedirectPage() {
  return (
    <Suspense fallback={null}>
      <RedirectInner />
    </Suspense>
  );
}

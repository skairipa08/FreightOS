import type { MetadataRoute } from 'next';
import { canonicalFor, isNoIndex } from '@/lib/seo';

const PUBLIC_ROUTES: ReadonlyArray<{ path: string; changeFrequency: 'weekly' | 'monthly'; priority: number }> = [
  { path: '/', changeFrequency: 'weekly', priority: 1.0 },
  { path: '/platform', changeFrequency: 'monthly', priority: 0.9 },
  { path: '/solutions', changeFrequency: 'monthly', priority: 0.85 },
  { path: '/marketplace', changeFrequency: 'monthly', priority: 0.85 },
  { path: '/fleet-management', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/route-intelligence', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/financial-intelligence', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/live-tracking', changeFrequency: 'monthly', priority: 0.7 },
  { path: '/map-demo', changeFrequency: 'monthly', priority: 0.75 },
  { path: '/pricing', changeFrequency: 'monthly', priority: 0.8 },
  { path: '/about', changeFrequency: 'monthly', priority: 0.6 },
  { path: '/contact', changeFrequency: 'monthly', priority: 0.6 },
];

export default function sitemap(): MetadataRoute.Sitemap {
  if (isNoIndex()) {
    return [];
  }

  const lastModified = new Date('2026-12-31T00:00:00.000Z');
  return PUBLIC_ROUTES.map(({ path, changeFrequency, priority }) => ({
    url: canonicalFor(path),
    lastModified,
    changeFrequency,
    priority,
  }));
}

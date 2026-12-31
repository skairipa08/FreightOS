import type { MetadataRoute } from 'next';
import { isNoIndex, resolveSiteUrl } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  if (isNoIndex()) {
    return {
      rules: [{ userAgent: '*', disallow: '/' }],
    };
  }

  const siteUrl = resolveSiteUrl().origin;
  return {
    rules: [
      {
        userAgent: '*',
        allow: [
          '/',
          '/platform',
          '/solutions',
          '/marketplace',
          '/fleet-management',
          '/route-intelligence',
          '/financial-intelligence',
          '/live-tracking',
          '/map-demo',
          '/pricing',
          '/about',
          '/contact',
        ],
        disallow: [
          '/api/',
          '/admin',
          '/admin/',
          '/private-workspace',
          '/private-workspace/',
          '/app',
          '/app/',
          '/driver/',
          '/track',
          '/track/',
          '/login',
          '/register',
          '/forgot-password',
          '/reset-password',
          '/verify-email',
          '/accept-invitation',
          '/onboarding',
          '/pilot-baslangic',
          '/legal',
          '/legal/',
          '/trust',
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}

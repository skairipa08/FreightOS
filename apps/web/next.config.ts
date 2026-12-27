import type { NextConfig } from 'next';

const apiOrigin = new URL(process.env.FREIGHTOS_API_URL ?? 'http://127.0.0.1:3001');
if (!['http:', 'https:'].includes(apiOrigin.protocol) || apiOrigin.origin !== apiOrigin.href.slice(0, -1)) {
  throw new Error('FREIGHTOS_API_URL geçerli bir HTTP veya HTTPS origin olmalıdır.');
}

const config: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ['@freightos/contracts', '@freightos/cpie', '@freightos/documents', '@freightos/routing'],
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: apiOrigin.origin + '/api/v1/:path*' }];
  },
};

export default config;

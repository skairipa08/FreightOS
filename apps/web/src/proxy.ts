import { NextResponse, type NextRequest } from 'next/server';
import { randomBytes } from 'node:crypto';

const PRIVATE_PATH_PREFIXES = [
  '/admin',
  '/private-workspace',
  '/app',
  '/driver',
  '/track',
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/accept-invitation',
  '/onboarding',
  '/pilot-baslangic',
  '/legal',
  '/trust',
];

const GEOLOCATION_PATH_PREFIXES = ['/private-workspace', '/driver', '/app'];

function isPrivatePath(pathname: string): boolean {
  return PRIVATE_PATH_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function allowsGeolocation(pathname: string): boolean {
  return GEOLOCATION_PATH_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function proxy(request: NextRequest) {
  const nonce = randomBytes(18).toString('base64');
  const dev = process.env.NODE_ENV === 'development';
  const policy = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "worker-src 'self' blob:",
    dev ? "connect-src 'self' ws: wss:" : "connect-src 'self'",
  ].join('; ');
  // Next reads the nonce from the request CSP when rendering framework scripts.
  const headers = new Headers(request.headers);
  headers.set('Content-Security-Policy', policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set('Content-Security-Policy', policy);
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set(
    'Permissions-Policy',
    allowsGeolocation(request.nextUrl.pathname)
      ? 'camera=(), microphone=(), geolocation=(self), payment=()'
      : 'camera=(), microphone=(), geolocation=(), payment=()',
  );
  if (process.env.NEXT_PUBLIC_NOINDEX === 'true' || isPrivatePath(request.nextUrl.pathname)) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export const config = { matcher: ['/((?!api/|_next/|favicon\\.ico|robots\\.txt|sitemap\\.xml|opengraph-image|icon\\.svg).*)'] };

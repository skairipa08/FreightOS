export function resolveSiteUrl(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://zarvekt.com';
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? new URL(parsed.origin)
      : new URL('https://zarvekt.com');
  } catch {
    return new URL('https://zarvekt.com');
  }
}

export function isNoIndex(): boolean {
  return process.env.NEXT_PUBLIC_NOINDEX === 'true';
}

export function canonicalFor(path: string): string {
  const origin = resolveSiteUrl().origin;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (normalized === '/') return `${origin}/`;
  return `${origin}${normalized.replace(/\/+$/, '')}`;
}

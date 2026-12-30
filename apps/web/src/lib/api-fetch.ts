export function apiLanguage() {
  const lang = document.documentElement.lang;
  return lang === 'en' || lang === 'de' ? lang : 'tr';
}

// Browser API traffic stays on the local Next rewrite, including token downloads.
export async function apiFetch(path: string, options: RequestInit = {}) {
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/v1/')
    || url.username || url.password || url.hash) {
    throw new TypeError('Invalid API destination');
  }
  const headers = new Headers(options.headers);
  if (!headers.has('Accept-Language')) headers.set('Accept-Language', apiLanguage());
  return fetch(url, { ...options, headers, mode: 'same-origin', redirect: 'error' });
}

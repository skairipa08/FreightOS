// Browser API traffic stays on the local Next rewrite, including token downloads.
export async function apiFetch(path: string, options: RequestInit = {}) {
  const url = new URL(path, window.location.origin);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/v1/')
    || url.username || url.password || url.hash) {
    throw new TypeError('Invalid API destination');
  }
  return fetch(url, { ...options, mode: 'same-origin', redirect: 'error' });
}

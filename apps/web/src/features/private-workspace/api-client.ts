import {
  errorSchema, freightPageSchema, freightSchema, identitySchema, organizationsPageSchema,
  type FreightInput, type FreightPatch, type Login, type Status,
} from '@freightos/contracts';
import type { z } from 'zod';
import { DEFAULT_LOCALE, LOCALE_STORAGE_KEY, getMessages, normalizeLocale, type Locale } from '@/lib/i18n';

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly fields?: string[]) {
    super(message);
  }
}

function activeLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    return normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY));
  } catch {
    return DEFAULT_LOCALE;
  }
}

async function request<T>(path: string, responseSchema: z.ZodType<T> | null, options: {
  method?: 'POST' | 'PATCH'; body?: unknown; organizationId?: string; signal?: AbortSignal; locale?: Locale;
} = {}): Promise<T> {
  const { method, body, organizationId, signal } = options;
  const locale = options.locale ?? activeLocale();
  const messages = getMessages(locale);
  const headers = new Headers({
    Accept: 'application/json',
    'Accept-Language': locale === 'en' ? 'en-GB,en;q=0.9' : 'tr-TR,tr;q=0.9',
  });
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (organizationId) headers.set('X-Organization-Id', organizationId);

  let response: Response;
  try {
    response = await fetch('/api/v1' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store', signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, messages.private.apiNetworkError);
  }

  if (response.status === 204 && responseSchema === null) return undefined as T;
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = errorSchema.safeParse(data);
    throw new ApiError(
      response.status,
      error.success ? error.data.message : messages.private.apiInvalidResponse,
      error.success ? error.data.fields : undefined,
    );
  }
  const result = responseSchema?.safeParse(data);
  if (result?.success) return result.data;
  throw new ApiError(response.status, messages.private.apiUnexpectedSchema);
}

export const privateApi = {
  me: (signal?: AbortSignal) => request('/auth/me', identitySchema, { signal }),
  login: (body: Login) => request('/auth/login', identitySchema, { method: 'POST', body }),
  logout: () => request<void>('/auth/logout', null, { method: 'POST' }),
  organizations: (page: number, signal?: AbortSignal) =>
    request('/organizations?limit=50&page=' + page, organizationsPageSchema, { signal }),
  freight: (organizationId: string, page: number, search: string, status: Status, signal?: AbortSignal) => {
    const query = new URLSearchParams({ page: String(page), status });
    if (search) query.set('search', search);
    return request('/freight-listings?' + query, freightPageSchema, { organizationId, signal });
  },
  create: (organizationId: string, body: FreightInput) =>
    request('/freight-listings', freightSchema, { method: 'POST', organizationId, body }),
  update: (organizationId: string, id: string, body: FreightPatch) =>
    request('/freight-listings/' + id, freightSchema, { method: 'PATCH', organizationId, body }),
};

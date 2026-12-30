import { apiFetch, apiLanguage } from '@/lib/api-fetch';
import {
  errorSchema, freightPageSchema, freightSchema, identitySchema, organizationsPageSchema,
  type FreightInput, type FreightPatch, type FreightQuery, type Login,
} from '@freightos/contracts';
import type { z } from 'zod';

const clientErrors = {
  tr: {
    network: 'API bağlantısı kurulamadı. Bağlantıyı kontrol edip tekrar deneyin.',
    invalid: 'API geçerli bir yanıt vermedi.',
    schema: 'API yanıtı beklenen biçime uymuyor.',
  },
  en: {
    network: 'Could not reach the API. Check your connection and try again.',
    invalid: 'The API returned an invalid response.',
    schema: 'The API response did not match the expected format.',
  },
  de: {
    network: 'Die API ist nicht erreichbar. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.',
    invalid: 'Die API hat eine ungültige Antwort gesendet.',
    schema: 'Die API-Antwort entspricht nicht dem erwarteten Format.',
  },
} as const;

export class ApiError extends Error {
  constructor(readonly status: number, message: string, readonly fields?: string[], readonly code?: string) {
    super(message);
  }
}

export async function request<T>(path: string, responseSchema: z.ZodType<T> | null, options: {
  method?: 'POST' | 'PATCH'; body?: unknown; organizationId?: string; signal?: AbortSignal; locale?: keyof typeof clientErrors;
} = {}): Promise<T> {
  const { method, body, organizationId, signal } = options;
  const messages = clientErrors[options.locale ?? apiLanguage()];
  const headers = new Headers({ Accept: 'application/json' });
  if (options.locale) headers.set('Accept-Language', options.locale);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (organizationId) headers.set('X-Organization-Id', organizationId);

  let response: Response;
  try {
    response = await apiFetch('/api/v1' + path, {
      method, headers, credentials: 'same-origin', cache: 'no-store', signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(0, messages.network);
  }

  if (response.status === 204 && responseSchema === null) return undefined as T;
  const data: unknown = await response.json().catch(() => undefined);
  if (!response.ok) {
    const error = errorSchema.safeParse(data);
    throw new ApiError(response.status, error.success ? error.data.message : messages.invalid,
      error.success ? error.data.fields : undefined, error.success ? error.data.code : undefined);
  }
  const result = responseSchema?.safeParse(data);
  if (result?.success) return result.data;
  throw new ApiError(response.status, messages.schema);
}

export const privateApi = {
  me: (signal?: AbortSignal, locale?: keyof typeof clientErrors) => request('/auth/me', identitySchema, { signal, locale }),
  login: (body: Login) => request('/auth/login', identitySchema, { method: 'POST', body }),
  logout: () => request<void>('/auth/logout', null, { method: 'POST' }),
  organizations: (page: number, signal?: AbortSignal) => request('/organizations?limit=50&page=' + page, organizationsPageSchema, { signal }),
};

export const freightApi = (request: RequestTransport) => ({
  freight: (organizationId: string, filters: Pick<FreightQuery, 'page' | 'status' | 'sort' | 'search' | 'originCountry' | 'destinationCountry'>, signal?: AbortSignal) => {
    const query = new URLSearchParams({ page: String(filters.page), sort: filters.sort });
    for (const field of ['search', 'status', 'originCountry', 'destinationCountry'] as const) {
      const value = filters[field];
      if (value) query.set(field, value);
    }
    return request('/freight-listings?' + query, freightPageSchema, { organizationId, signal });
  },
  create: (organizationId: string, body: FreightInput) =>
    request('/freight-listings', freightSchema, { method: 'POST', organizationId, body }),
  update: (organizationId: string, id: string, body: FreightPatch) =>
    request('/freight-listings/' + id, freightSchema, { method: 'PATCH', organizationId, body }),
});

export type RequestTransport = typeof request;

import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, HttpException, PipeTransform } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Role } from '@freightos/contracts';
import type { z } from 'zod';
import pino from 'pino';

export interface ApiRequest extends Request {
  requestId: string;
  session?: { id: string; userId: string; email: string; expiresAt: Date };
  readonly scope?: Readonly<{ userId: string; organizationId: string; role: Role }>;
}

const reservedKeys = new Set(['__proto__', 'prototype', 'constructor']);

// Body parsers enforce byte limits first. Limit structure before nested
// validation and before any request data can be merged into domain objects.
export function validInputShape(value: unknown, maxNodes = 50000): boolean {
  let remaining = maxNodes;
  function visit(node: unknown, depth: number): boolean {
    if (--remaining < 0 || depth > 32) return false;
    if (typeof node === 'number') return Number.isFinite(node);
    if (node === null || typeof node !== 'object') return true;
    if (Array.isArray(node)) return node.length <= remaining && node.every(item => visit(item, depth + 1));
    for (const key of Object.keys(node)) {
      if (reservedKeys.has(key) || !visit((node as Record<string, unknown>)[key], depth + 1)) return false;
    }
    return true;
  }
  return visit(value, 0);
}

export function validQuery(url: string): boolean {
  if (Buffer.byteLength(url) > 8192) return false;
  const start = url.indexOf('?');
  if (start < 0) return true;
  const query = new URLSearchParams(url.slice(start + 1));
  if (query.size > 100) return false;
  for (const name of query.keys()) {
    if (reservedKeys.has(name)) return false;
  }
  return true;
}

export class SchemaPipe<T> implements PipeTransform {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        fields: result.error.issues.slice(0, 20).map(issue => issue.path.join('.') || 'input'),
      });
    }
    return result.data;
  }
}

export const logger = pino({ base: undefined });
const errors: Record<number, [code: string, tr: string, en: string, de: string]> = {
  400: ['INVALID_REQUEST', 'İstek geçersiz.', 'The request is invalid.', 'Die Anfrage ist ungültig.'],
  401: ['UNAUTHENTICATED', 'Oturum veya giriş bilgileri geçersiz.', 'Session or credentials are invalid.', 'Die Sitzung oder die Anmeldedaten sind ungültig.'],
  403: ['FORBIDDEN', 'Bu işleme izin verilmiyor.', 'This action is not permitted.', 'Diese Aktion ist nicht erlaubt.'],
  404: ['NOT_FOUND', 'Kayıt bulunamadı.', 'Record not found.', 'Datensatz nicht gefunden.'],
  409: ['CONFLICT', 'Kayıt değişti veya bu durum geçişine izin verilmiyor.', 'The record has changed or this status transition is not allowed.', 'Der Datensatz wurde geändert oder der Statuswechsel ist nicht erlaubt.'],
  413: ['BODY_TOO_LARGE', 'İstek gövdesi çok büyük.', 'Request payload is too large.', 'Die Anfrage ist zu groß.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'JSON içerik türü gerekli.', 'JSON content type is required.', 'Der Inhaltstyp muss JSON sein.'],
  429: ['RATE_LIMITED', 'Çok fazla istek gönderildi. Daha sonra tekrar deneyin.', 'Too many requests. Please try again later.', 'Zu viele Anfragen. Bitte versuchen Sie es später erneut.'],
  503: ['UNAVAILABLE', 'Hizmet geçici olarak kullanılamıyor.', 'The service is temporarily unavailable.', 'Der Dienst ist vorübergehend nicht verfügbar.'],
};

const detailMessages: Record<string, { en: string; de: string }> = {
  MFA_REQUIRED: { en: 'Two-factor authentication is required.', de: 'Eine Zwei-Faktor-Authentifizierung ist erforderlich.' },
  PILOT_INVITATION_REQUIRED: { en: 'A pilot invitation is required to create a company.', de: 'Eine Piloteinladung ist erforderlich.' },
  PILOT_COMPANY_EXISTS: { en: 'This pilot account already has a company.', de: 'Dieses Pilotkonto hat bereits eine Firma.' },
  DOCUMENT_VERSION_CONFLICT: { en: 'The document has changed. Reload it and try again.', de: 'Das Dokument wurde geändert. Bitte laden Sie es erneut.' },
};

export function sendError(response: Response, requestId: string, statusCode: number, fields?: string[], detail?: { code: string; message: string }) {
  const language = response.req?.acceptsLanguages('tr', 'en', 'de');
  const [code, tr, en, de] = errors[statusCode] ?? [
    'INTERNAL_ERROR', 'Beklenmeyen bir hata oluştu.', 'An unexpected error occurred.', 'Ein unerwarteter Fehler ist aufgetreten.',
  ];
  const message = language === 'en' ? en : language === 'de' ? de : tr;
  const safeFields = fields?.filter(key => typeof key === 'string' && /^[A-Za-z0-9_.-]{1,96}$/.test(key)).slice(0, 20);
  const publicDetail = (statusCode === 403 || statusCode === 409) && detail
    && /^[A-Z][A-Z0-9_]{1,79}$/.test(detail.code) && detail.message.length <= 512
    && !/[\r\n]/.test(detail.message) ? detail : undefined;
  const localized = publicDetail && (language === 'en' || language === 'de')
    ? detailMessages[publicDetail.code]?.[language] ?? message
    : publicDetail?.message ?? message;
  response.status(statusCode).json({ statusCode, code: publicDetail?.code ?? code,
    message: localized, requestId, ...(safeFields?.length ? { fields: safeFields } : {}) });
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const request = host.switchToHttp().getRequest<ApiRequest>();
    const response = host.switchToHttp().getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const body = error instanceof BadRequestException ? error.getResponse() : undefined;
    const fields = body && typeof body === 'object' && 'fields' in body && Array.isArray(body.fields) ? body.fields : undefined;
    if (status >= 500) logger.error({ requestId: request.requestId, status }, 'İstek işlenemedi');
    const structured = (status === 403 || status === 409) && error instanceof HttpException ? error.getResponse() : undefined;
    const detail = structured && typeof structured === 'object' && 'code' in structured && 'message' in structured
      && typeof structured.code === 'string' && typeof structured.message === 'string'
      ? { code: structured.code, message: structured.message } : undefined;
    sendError(response, request.requestId, status, fields, detail);
  }
}

import { ArgumentsHost, BadRequestException, Catch, ExceptionFilter, HttpException, PipeTransform } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { Role } from '@freightos/contracts';
import type { z } from 'zod';
import pino from 'pino';

export interface ApiRequest extends Request {
  requestId: string;
  session?: { id: string; userId: string; email: string; expiresAt: Date };
  scope?: { userId: string; organizationId: string; role: Role };
}

export class SchemaPipe<T> implements PipeTransform {
  constructor(private readonly schema: z.ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new BadRequestException({
        fields: result.error.issues.map(issue => issue.path.join('.') || 'input'),
      });
    }
    return result.data;
  }
}

export const logger = pino({ base: undefined });

type ApiLocale = 'tr' | 'en';

const errorsTr: Record<number, [string, string]> = {
  400: ['INVALID_REQUEST', 'İstek geçersiz.'],
  401: ['UNAUTHENTICATED', 'Oturum veya giriş bilgileri geçersiz.'],
  403: ['FORBIDDEN', 'Bu işleme izin verilmiyor.'],
  404: ['NOT_FOUND', 'Kayıt bulunamadı.'],
  409: ['CONFLICT', 'Kayıt değişti veya bu durum geçişine izin verilmiyor.'],
  413: ['BODY_TOO_LARGE', 'İstek gövdesi çok büyük.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'JSON içerik türü gerekli.'],
  429: ['RATE_LIMITED', 'Çok fazla istek gönderildi. Daha sonra tekrar deneyin.'],
  503: ['UNAVAILABLE', 'Hizmet geçici olarak kullanılamıyor.'],
};

const errorsEn: Record<number, [string, string]> = {
  400: ['INVALID_REQUEST', 'The request is invalid.'],
  401: ['UNAUTHENTICATED', 'Session or credentials are invalid.'],
  403: ['FORBIDDEN', 'This action is not permitted.'],
  404: ['NOT_FOUND', 'Record not found.'],
  409: ['CONFLICT', 'The record has changed or this status transition is not allowed.'],
  413: ['BODY_TOO_LARGE', 'Request payload is too large.'],
  415: ['UNSUPPORTED_MEDIA_TYPE', 'JSON content type is required.'],
  429: ['RATE_LIMITED', 'Too many requests. Please try again later.'],
  503: ['UNAVAILABLE', 'The service is temporarily unavailable.'],
};

const fallbackError: Record<ApiLocale, [string, string]> = {
  tr: ['INTERNAL_ERROR', 'Beklenmeyen bir hata oluştu.'],
  en: ['INTERNAL_ERROR', 'An unexpected error occurred.'],
};

export function resolveApiLocale(acceptLanguage?: string | string[]): ApiLocale {
  const raw = Array.isArray(acceptLanguage) ? acceptLanguage[0] : acceptLanguage;
  if (typeof raw === 'string' && raw.trim().toLowerCase().startsWith('en')) {
    return 'en';
  }
  return 'tr';
}

export function sendError(
  response: Response,
  requestId: string,
  statusCode: number,
  fields?: string[],
  locale: ApiLocale = 'tr',
) {
  const dictionary = locale === 'en' ? errorsEn : errorsTr;
  const [code, message] = dictionary[statusCode] ?? fallbackError[locale];
  response.status(statusCode).json({ statusCode, code, message, requestId, ...(fields ? { fields } : {}) });
}

@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const request = host.switchToHttp().getRequest<ApiRequest>();
    const response = host.switchToHttp().getResponse<Response>();
    const status = error instanceof HttpException ? error.getStatus() : 500;
    const body = error instanceof BadRequestException ? error.getResponse() : undefined;
    const fields = body && typeof body === 'object' && 'fields' in body && Array.isArray(body.fields) ? body.fields : undefined;
    const locale = resolveApiLocale(request.headers?.['accept-language']);
    if (status >= 500) logger.error({ requestId: request.requestId, status }, 'İstek işlenemedi');
    sendError(response, request.requestId, status, fields, locale);
  }
}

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
const errors: Record<number, [string, string]> = {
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

export function sendError(response: Response, requestId: string, statusCode: number, fields?: string[], detail?: { code: string; message: string }) {
  const [code, message] = errors[statusCode] ?? ['INTERNAL_ERROR', 'Beklenmeyen bir hata oluştu.'];
  const safeFields = fields?.filter(key => typeof key === 'string' && /^[A-Za-z0-9_.-]{1,96}$/.test(key)).slice(0, 20);
  const publicDetail = (statusCode === 403 || statusCode === 409) && detail
    && /^[A-Z][A-Z0-9_]{1,79}$/.test(detail.code) && detail.message.length <= 512
    && !/[\r\n]/.test(detail.message) ? detail : undefined;
  response.status(statusCode).json({ statusCode, code: publicDetail?.code ?? code,
    message: publicDetail?.message ?? message, requestId, ...(safeFields?.length ? { fields: safeFields } : {}) });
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

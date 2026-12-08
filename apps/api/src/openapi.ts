import { applyDecorators } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiHeader, ApiQuery, ApiResponse, type SchemaObject } from '@nestjs/swagger';
import { errorSchema } from '@freightos/contracts';
import { z } from 'zod';

function schema(model: z.ZodType, io: 'input' | 'output'): SchemaObject {
  return z.toJSONSchema(model, { target: 'openapi-3.0', io, unrepresentable: 'any' }) as SchemaObject;
}

export function Contract(options: {
  result?: z.ZodType;
  body?: z.ZodType;
  query?: z.ZodObject;
  status?: number;
  auth?: boolean;
  scoped?: boolean;
  errors?: number[];
}) {
  const { result, body, query, status = 200, auth, scoped, errors = [] } = options;
  const queryProperties = query ? schema(query, 'input').properties ?? {} : {};
  return applyDecorators(
    ApiResponse({ status, description: status === 204 ? 'Oturum kapatıldı' : 'Başarılı', ...(result ? { schema: schema(result, 'output') } : {}) }),
    ...[...new Set([400, 429, 500, ...(auth ? [401] : []), ...(scoped ? [403, 404] : []), ...errors])]
      .map(status => ApiResponse({ status, description: 'Standart hata', schema: schema(errorSchema, 'output') })),
    ...(auth ? [ApiCookieAuth('session')] : []),
    ...(scoped ? [ApiHeader({ name: 'X-Organization-Id', required: true, description: 'Üyesi olduğunuz organizasyonun UUID değeri' })] : []),
    ...(body ? [ApiBody({ schema: schema(body, 'input') })] : []),
    ...Object.entries(queryProperties).map(([name, property]) => ApiQuery({ name, required: false, schema: property })),
  );
}

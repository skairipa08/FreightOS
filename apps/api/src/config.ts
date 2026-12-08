import { Module } from '@nestjs/common';
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.url().refine(value => ['postgres:', 'postgresql:'].includes(new URL(value).protocol)),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.string().regex(/^\d{1,5}$/).transform(Number).pipe(z.number().int().min(1).max(65535)).default(3001),
  WEB_ORIGINS: z.string().default('http://localhost:3000').transform(value => value.split(',').map(part => part.trim()))
    .pipe(z.array(z.url().refine(value => {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
    })).nonempty()),
  SWAGGER_ENABLED: z.enum(['true', 'false']).default('false'),
  LOCAL_MAILBOX: z.string().trim().min(1).optional(),
});

export function readConfig(env: NodeJS.ProcessEnv) {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error('Geçersiz ortam değişkenleri: ' + parsed.error.issues.map(issue => issue.path.join('.')).join(', '));
  }
  const config = parsed.data;
  if (config.NODE_ENV === 'production' && config.WEB_ORIGINS.some(origin => !origin.startsWith('https://'))) {
    throw new Error('Üretimde WEB_ORIGINS HTTPS kullanmalıdır');
  }
  if (config.NODE_ENV === 'production' && config.LOCAL_MAILBOX) {
    throw new Error('Üretimde LOCAL_MAILBOX kullanılamaz');
  }
  return {
    databaseUrl: config.DATABASE_URL,
    host: config.API_HOST,
    port: config.API_PORT,
    origins: config.WEB_ORIGINS,
    secureCookies: config.NODE_ENV === 'production',
    localMailbox: config.LOCAL_MAILBOX,
    swagger: config.NODE_ENV !== 'production' && config.SWAGGER_ENABLED === 'true'
      && ['127.0.0.1', 'localhost', '::1'].includes(config.API_HOST),
  };
}

export type Config = ReturnType<typeof readConfig>;
export const CONFIG = Symbol('CONFIG');
@Module({ providers: [{ provide: CONFIG, useFactory: () => readConfig(process.env) }], exports: [CONFIG] })
export class ConfigModule {}

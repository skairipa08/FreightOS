import { createApp } from './app';
import { CONFIG, type Config } from './config';
import { logger } from './http';

async function main() {
  const app = await createApp();
  const config = app.get<Config>(CONFIG);
  app.enableShutdownHooks();
  const server: unknown = await app.listen(config.port, config.host);
  if (server && typeof server === 'object') {
    const httpServer = server as { keepAliveTimeout?: number; headersTimeout?: number; requestTimeout?: number };
    httpServer.keepAliveTimeout = 65_000;
    httpServer.headersTimeout = 66_000;
    httpServer.requestTimeout = 120_000;
  }
  logger.info({ port: config.port }, 'FreightOS API dinliyor');
}

void main().catch(error => {
  const details = error instanceof Error && /^(Geçersiz ortam değişkenleri|Üretimde WEB_ORIGINS|Üretimde LOCAL_MAILBOX)/.test(error.message)
    ? error.message : 'API başlatılamadı';
  logger.fatal(details);
  process.exitCode = 1;
});

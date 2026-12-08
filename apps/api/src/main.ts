import { createApp } from './app';
import { CONFIG, type Config } from './config';
import { logger } from './http';

async function main() {
  const app = await createApp();
  const config = app.get<Config>(CONFIG);
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  logger.info({ port: config.port }, 'FreightOS API dinliyor');
}

void main().catch(error => {
  const details = error instanceof Error && /^(Geçersiz ortam değişkenleri|Üretimde WEB_ORIGINS|Üretimde LOCAL_MAILBOX)/.test(error.message)
    ? error.message : 'API başlatılamadı';
  logger.fatal(details);
  process.exitCode = 1;
});

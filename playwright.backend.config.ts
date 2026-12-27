import { defineConfig, devices } from '@playwright/test';

const origin = 'http://127.0.0.1:3102';
const apiPort = process.env.FREIGHTOS_E2E_API_PORT ?? '3001';
export default defineConfig({
  testDir: './tests/backend',
  workers: 1,
  use: { ...devices['Desktop Chrome'], baseURL: origin },
  webServer: [
    {
      command: 'pnpm --filter api start',
      url: 'http://127.0.0.1:' + apiPort + '/api/v1/ready',
      env: { MALWARE_SCANNER_MODE: 'CLAMAV_DAEMON', CLAMD_HOST: '127.0.0.1', CLAMD_PORT: '43316',
        API_HOST: '127.0.0.1', API_PORT: apiPort, SWAGGER_ENABLED: 'true', WEB_ORIGINS: origin, FREIGHTOS_E2E_SHARED_ORIGIN: 'true' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'pnpm --filter web start --hostname 127.0.0.1 --port 3102',
      url: origin,
      env: { NODE_ENV: 'production' },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  reporter: 'list',
});

import {defineConfig,devices} from '@playwright/test';
export default defineConfig({testDir:'./tests/e2e',outputDir:'./.artifacts/test-results',fullyParallel:false,workers:1,retries:0,use:{baseURL:'http://127.0.0.1:3101',...devices['Desktop Chrome']},webServer:{command:'pnpm --filter web start --port 3101',url:'http://127.0.0.1:3101',reuseExistingServer:false,timeout:120_000},reporter:'list'});

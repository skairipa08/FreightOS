import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { chromium, expect, test, type Page } from '@playwright/test';

const evidence = 'docs/screenshots/sprint-04.5';
const screenshots = process.env.SPRINT045_SCREENSHOTS === 'true';

async function capture(page: Page, name: string, fullPage = false) {
  if (!screenshots) return;
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage });
}

test('industrial homepage, corridor selector, role tabs and keyboard workflow', async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'en'));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Run every kilometer/i })).toBeVisible();
    await expect(page.getByTestId('marketing-hero-map')).toBeVisible();
    await expect(page.getByTestId('marketing-real-map')).toBeVisible();
    await capture(page, 'home-hero');

    // Interactive corridor switching on real vector map showcase
    const dzcTab = page.locator('#network').getByRole('tab', { name: 'Düzce → Sakarya' });
    await dzcTab.click();
    await expect(dzcTab).toHaveAttribute('aria-selected', 'true');

    // Role selector TransitionPanel (keyboard accessible)
    const shipperTab = page.locator('#roles').getByRole('tab', { name: 'Shipper' });
    await shipperTab.focus();
    await page.keyboard.press('Enter');
    await expect(shipperTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('link', { name: 'Open Shipper Demo' })).toHaveAttribute('href', '/app?role=shipper');

    // Workflow section present & visible
    const product = page.locator('#product');
    await product.scrollIntoViewIfNeeded();
    await expect(product.getByText('Continuous decision chain')).toBeVisible();
    await capture(page, 'home-full', true);
    await context.close();
  } finally {
    await browser.close();
  }
});

test('safe WebGL failure fallback renders explicit alert without blank route canvas', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('freightos-account-language', 'en');
    const original = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value(this: HTMLCanvasElement, type: string, ...args: unknown[]) {
        return type.startsWith('webgl') ? null : Reflect.apply(original, this, [type, ...args]);
      },
    });
  });
  await page.route('**/api/map-tiles/health', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        status: 'ok',
        pmtilesReady: true,
        tilesUrl: '/api/map-tiles/active.pmtiles',
        datasetId: 'mock-webgl-test',
        schema: 'openmaptiles',
        coverageBbox: [25.5, 35.8, 44.9, 42.2],
        minzoom: 0,
        maxzoom: 14,
      }),
    }),
  );
  await page.goto('/');
  await expect(page.getByTestId('marketing-hero-map-error')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('marketing-hero-map-error')).toContainText(/WebGL disabled/i);
  await expect(page.getByTestId('marketing-hero-map-error')).toContainText(/No route lines are rendered/i);
});

test('reduced motion, keyboard access and German/Turkish layout', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#product').scrollIntoViewIfNeeded();
  await expect(page.locator('#product')).toBeVisible();
  for (const width of [360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const language of ['de', 'tr']) {
      await page.locator('.fi-lang-wrap select').selectOption(language);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${language} at ${width}px`).toBeLessThanOrEqual(1);
      expect(await page.locator('.fi-header').evaluate(element => element.scrollWidth - element.clientWidth), `header at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.fi-lang-wrap select').selectOption('en');
  await page.evaluate(() => scrollTo(0, 0));
  await capture(page, 'home-mobile', true);
});

test('access forms pass axe and the password toggle works by keyboard', async ({ page }) => {
  for (const [route, name] of [['/login', 'login'], ['/register', 'register'], ['/verify-email', 'verify-email'],
    ['/forgot-password', 'forgot-password'], ['/reset-password', 'reset-password'], ['/accept-invitation', 'accept-invitation']] as const) {
    await page.goto(route);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (name === 'login') {
      await page.getByRole('button', { name: 'Parolayı göster' }).focus();
      await page.keyboard.press('Enter');
      await expect(page.getByLabel('Parola', { exact: true })).toHaveAttribute('type', 'text');
      await page.keyboard.press('Space');
      await expect(page.getByLabel('Parola', { exact: true })).toHaveAttribute('type', 'password');
    }
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(result.violations, route).toEqual([]);
    await capture(page, name);
  }
});

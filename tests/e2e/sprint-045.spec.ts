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

test('guided product story, city selection and 3D WebGL rendering', async ({ baseURL }) => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const context = await browser.newContext({
      baseURL,
      viewport: { width: 1440, height: 900 },
      recordVideo: screenshots ? { dir: evidence, size: { width: 1152, height: 720 } } : undefined,
    });
    const page = await context.newPage();
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'tr');
    await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'en'));
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Road freight, in focus.' })).toBeVisible();
    await capture(page, 'home-hero');
    await page.getByRole('combobox', { name: 'Explore a city' }).selectOption({ label: 'Wien' });
    await expect(page.locator('.corridor-links')).toContainText('48.21° N / 16.37° E');

    const enable = page.getByRole('button', { name: 'Enable 3D animation' });
    await enable.click();
    const canvas = page.locator('.corridor-webgl canvas');
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    expect(await canvas.evaluate(element => Boolean((element as HTMLCanvasElement).getContext('webgl2')))).toBe(true);
    await expect(page.locator('.corridor-lines .is-current').first()).toHaveAttribute('style', /stroke-dasharray/);
    if (screenshots) await page.locator('.corridor-network').screenshot({ path: evidence + '/network.png' });
    await page.getByRole('button', { name: 'Pause 3D animation' }).click();
    await expect(canvas).toHaveCount(0);

    const product = page.locator('#product');
    await product.scrollIntoViewIfNeeded();
    await expect(product).toHaveAttribute('data-scroll-story', 'active');
    const progress = product.locator('.story-progress');
    await expect.poll(() => progress.evaluate(element => new DOMMatrix(getComputedStyle(element).transform).a)).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Freight listings', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('link', { name: 'Open this demo screen' })).toHaveAttribute('href', '/app/marketplace');
    await capture(page, 'home-full', true);
    const video = page.video();
    await context.close();
    if (video) {
      await video.saveAs(evidence + '/home-story.webm');
      await video.delete();
    }
  } finally {
    await browser.close();
  }
});

test('geographic fallback works when WebGL cannot initialize', async ({ page }) => {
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
  await page.goto('/');
  await page.getByRole('button', { name: 'Enable 3D animation' }).click();
  await expect(page.getByRole('status')).toContainText('3D is unavailable');
  await page.getByRole('combobox', { name: 'Explore a city' }).selectOption({ label: 'İstanbul' });
  await expect(page.locator('.corridor-links')).toContainText('Ankara');
  await expect(page.locator('.corridor-webgl canvas')).toHaveCount(0);
});

test('reduced motion, keyboard access and German/Turkish layout', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.locator('#product').scrollIntoViewIfNeeded();
  await expect(page.locator('#product')).not.toHaveAttribute('data-scroll-story', 'active');
  await expect(page.getByRole('button', { name: 'Enable 3D animation' })).toHaveCount(0);
  for (const width of [360, 390, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const language of ['de', 'tr']) {
      await page.locator('.cinema-language select').selectOption(language);
      await expect(page.locator('html')).toHaveAttribute('lang', language);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${language} at ${width}px`).toBeLessThanOrEqual(1);
      expect(await page.locator('.s2-site-header').evaluate(element => element.scrollWidth - element.clientWidth), `header at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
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

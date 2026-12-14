import { demoSections } from '../../apps/web/src/features/demo-workspace/routes';
import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const reference = 'docs/screenshots/sprint-11.1-integration';
test.use({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });

// Read-only even with --update-snapshots. The originals are evidence from ff6a696.
for (const section of ['overview', 'marketplace', 'cpie', 'documents', 'pilot', 'routes']) {
  test('Approved dispatch workspace / ' + section, async ({ page }, info) => {
    const theme = section === 'marketplace' ? 'light' : 'dark';
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.addInitScript(value => localStorage.setItem('freightos-theme', value), theme);
    await page.goto('/app/' + section);
    const shell = page.locator('.private-app[data-ready=true]');
    await expect(shell).toHaveAttribute('data-theme', theme);
    await expect(shell).toHaveCSS('background-color', theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(16, 20, 27)');
    await expect(shell.locator('.sidebar')).toHaveCSS('width', '206px');
    await expect(shell.locator('.app-header')).toHaveCSS('height', '64px');
    await page.evaluate(() => document.fonts.ready);
    const expected = await readFile(reference + '/' + section + '-' + theme + '.png');
    const actual = await page.screenshot({ animations: 'disabled' });
    const delta = await page.evaluate(async images => {
      const [a, b] = await Promise.all(images.map(async src => {
        const image = new Image();
        image.src = 'data:image/png;base64,' + src;
        await image.decode();
        if (image.width !== innerWidth || image.height !== innerHeight) throw Error('Reference viewport changed');
        const canvas = document.createElement('canvas');
        canvas.width = innerWidth;
        canvas.height = innerHeight;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        return ctx.getImageData(0, 0, innerWidth, innerHeight).data;
      }));
      let changed = 0;
      for (let i = 0; i < a.length; i += 4) {
        if (Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]), Math.abs(a[i+2]-b[i+2])) > 32) changed++;
      }
      return changed / (a.length / 4);
    }, [expected, actual].map(buffer => buffer.toString('base64')));
    await info.attach('current', { body: actual, contentType: 'image/png' });
    console.log(section, delta);
    expect(errors).toEqual([]);
    expect(delta).toBeLessThan(0.02);
  });
}

for (const [width, height] of [[1366, 768], [1920, 1080], [390, 844]]) {
  for (const theme of ['light', 'dark']) {
    test('Workspace layout ' + width + ' / ' + theme, async ({ page }) => {
      test.setTimeout(120_000);
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.setViewportSize({ width, height });
      await page.addInitScript(value => localStorage.setItem('freightos-theme', value), theme);
      for (const section of Object.keys(demoSections)) {
        await page.goto('/app/' + section);
        const shell = page.locator('.private-app[data-ready=true]');
        await expect(shell).toHaveAttribute('data-theme', theme);
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => document.documentElement.scrollWidth), section).toBeLessThanOrEqual(width + 1);
        expect(errors, section).toEqual([]);
      }
    });
  }
}

test('Public product previews use the approved demo captures', async () => {
  for (const [asset, original] of [['dashboard', 'overview-dark'], ['marketplace', 'marketplace-light']]) {
    const preview = await readFile('apps/web/public/previews/' + asset + '.png');
    const approved = await readFile(reference + '/' + original + '.png');
    expect(preview.equals(approved), asset).toBe(true);
  }
});

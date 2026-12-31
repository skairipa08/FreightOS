const { chromium } = require('@playwright/test');
const assert = require('node:assert/strict');
const path = require('node:path');
const files = {
  '/': 'public/index.html',
  '/site.css': 'public/site.css',
  '/icon.svg': '../../apps/web/src/app/icon.svg',
  '/tokens.css': '../../packages/design-tokens/tokens.css',
  '/docks.webp': '../../apps/web/public/visuals/logistics-docks-1536.webp',
};

async function layout() {
  const browser = await chromium.launch();
  try {
    for (const width of [360, 1440]) {
      const page = await browser.newPage({viewport: {width, height: 900}});
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        const file = files[url.pathname];
        return file && url.hostname === 'corporate.invalid'
          ? route.fulfill({path: path.resolve(__dirname, file)})
          : route.abort();
      });
      await page.goto('https://corporate.invalid/');
      assert.equal(await page.locator('h1').count(), 1);
      assert.equal(await page.evaluate(() => document.styleSheets.length), 2);
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(11, 16, 21)');
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      await page.getByRole('link', {name: /Kapalı demo/}).click();
      assert.ok(await page.locator('footer').evaluate(el => el.getBoundingClientRect().top < innerHeight));
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.screenshot({path: '.artifacts/corporate-' + width + '.png', fullPage: true});
      console.log('PASS layout', width);
    }
  } finally {
    await browser.close();
  }
}
layout().catch(error => { console.error(error); process.exitCode = 1; });

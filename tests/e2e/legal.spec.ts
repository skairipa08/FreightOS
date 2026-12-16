import { expect, test } from '@playwright/test';

test('legal library, Turkish search, category and linked draft', async ({page}) => {
  await page.goto('/');
  await page.locator('footer a[href="/legal"]').click();
  await expect(page.locator('main li')).toHaveCount(8);
  await page.getByRole('button',{name:'Gizlilik'}).click();
  await expect(page.locator('main li')).toHaveCount(3);
  const search = page.getByRole('searchbox');
  await search.fill('cerez');
  await expect(page.locator('main li')).toHaveCount(1);
  await search.fill('ücret');
  await page.getByRole('button',{name:'Filtreleri temizle'}).click();
  await page.locator('main a[href="/legal/terms"]').click();
  await expect(page.locator('main')).toContainText('Yürürlükte olmayan taslak');
  await page.locator('article a[href="/legal/subscription"]').click();
  await expect(page.locator('article table')).toHaveCount(2);
  await expect(page.locator('article')).toContainText('4.790,40');
  await page.locator('aside a').last().click();
  await expect(page).toHaveURL(/#bolum-5$/);
  await page.emulateMedia({media:'print'});
  await expect(page.locator('aside')).toBeHidden();
  await expect(page.locator('article')).toBeVisible();
});

test('mobile includes only customer drafts, with working links',async ({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto('/legal');
  const links = await page.locator('main li a').evaluateAll(items => items.map(a => a.getAttribute('href')!));
  expect(new Set(links).size).toBe(8);
  for(const link of links){
    expect((await page.goto(link))?.status()).toBe(200);
    await expect(page.locator('article h2').first()).toBeVisible();
    await expect(page.locator('article')).not.toContainText('README.md');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  }
  expect((await page.goto('/legal/internal'))?.status()).toBe(404);
});

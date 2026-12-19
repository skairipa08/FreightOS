import {test,expect} from '@playwright/test';

test('trust index links to scoped account actions and reports unavailable health honestly',async({page})=>{
  await page.route('**/api/v1/ready',route=>route.fulfill({status:503}));
  await page.goto('/trust');
  await expect(page.getByRole('heading',{name:'Güven Merkezi'})).toBeVisible();
  await expect(page.getByText(/API durumu doğrulanamadı/)).toBeVisible();
  await expect(page.getByRole('link',{name:/Güvenlik açığı bildirimi/})).toHaveAttribute('href',/kind=VULNERABILITY/);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:850});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

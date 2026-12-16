import {test,expect} from '@playwright/test';
import {fixtureAccount} from './fixture-account';

test('capacity, annual pricing, enterprise request and subscription history',async({page,baseURL})=>{
 await fixtureAccount(page,baseURL!,'billing');
 const name='Test Logistics';
 const org=await page.request.post('/api/v1/organization-management',{headers:{Origin:baseURL!},
 data:{name,legalName:name,country:'TR',city:'Bursa',timeZone:'Europe/Istanbul',locale:'tr',currency:'TRY',activities:['CARRIER','SHIPPER']}});
 expect(org.status()).toBe(201);
 await page.goto('/pricing');
 await page.getByRole('button',{name:'English'}).click();
 await page.getByRole('button',{name:'Switch theme'}).click();
 await page.getByRole('button',{name:'Shipper',exact:true}).click();
 await page.getByRole('button',{name:/Yearly/}).click();
 await page.getByRole('spinbutton').fill('51');
 await expect(page.locator('.price-meter strong')).toContainText('38,400');
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
 await page.getByRole('spinbutton').fill('751');
 await page.getByRole('link',{name:'Request quote'}).click();
 await page.locator('.bill textarea').fill('Test quote');
 await page.getByRole('button',{name:'Request enterprise quote'}).click();
 await expect(page.locator('.bill summary').filter({hasText:'request'})).toBeVisible();
 await page.getByRole('button',{name:/Start trial/}).click();
 await expect(page.locator('.bill').getByText(/days left/).first()).toBeVisible();
 await page.reload();
 await expect(page.locator('.bill').getByText(/days left/).first()).toBeVisible();
 await expect(page.locator('.bill a[download]')).toBeVisible();
});

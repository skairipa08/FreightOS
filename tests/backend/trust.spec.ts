import {test,expect} from '@playwright/test';
import {fixtureAccount} from './fixture-account';

test('signed-in member tracks a request and starts with no invented policy history',async({page,baseURL})=>{
  await fixtureAccount(page,baseURL!,'trust');
  const name='Synthetic Logistics';
  const org=await page.request.post('/api/v1/organization-management',{headers:{Origin:baseURL!},
    data:{name,legalName:name,country:'TR',city:'Bursa',timeZone:'Europe/Istanbul',locale:'tr',currency:'TRY',activities:['CARRIER']}});
  expect(org.status()).toBe(201);
  await page.setViewportSize({width:390,height:844});
  await page.goto('/trust');
  await page.getByRole('link',{name:/Veri talepleri/}).click();
  await expect(page.getByLabel('Talep türü')).toHaveValue('EXPORT');
  await page.getByLabel('Açıklama',{exact:true}).fill('Sentetik test talebi');
  await page.getByRole('button',{name:'Talebi gönder'}).click();
  await expect(page.getByText('Talebiniz alındı.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Sentetik test talebi')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('link',{name:'Belgeler ve izinler'}).click();
  await expect(page.getByText('Bu şirket için yürürlükte belge yok.')).toBeVisible();
});

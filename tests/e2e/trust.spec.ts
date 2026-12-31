import {test,expect} from '@playwright/test';

test('trust index links to scoped account actions and reports unavailable health honestly',async({page})=>{
  await page.route('**/api/public-status',route=>route.fulfill({status:503}));
  await page.goto('/trust');
  await expect(page.getByRole('heading',{name:'Güven Merkezi'})).toBeVisible();
  await expect(page.getByText(/Hizmet durumu doğrulanamadı/)).toBeVisible();
  await expect(page.getByRole('link',{name:/Güvenlik açığı bildirimi/})).toHaveAttribute('href',/kind=VULNERABILITY/);
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:850});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('trust index displays sanitized public status without leaking internals',async({page,request})=>{
  const res=await request.get('/api/public-status');
  expect(res.status()).toBe(200);
  expect(res.headers()['cache-control']).toContain('no-store');
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(res.headers()['x-robots-tag']).toContain('noindex');
  const body=await res.json() as Record<string,unknown>;
  expect(body.service).toBe('zarvekt-web');
  expect(body.productionStatus).toBe('NO-GO');
  expect(body.liveDataGate).toBe(false);
  expect('database' in body).toBe(false);
  expect('version' in body).toBe(false);
  await page.goto('/trust');
  await expect(page.getByText(/Önizleme modu · Üretim: NO-GO/)).toBeVisible();
});

test('SEO canonical URLs, private noindex headers, and scoped geolocation policy hold',async({request})=>{
  const home=await request.get('/');
  expect(home.headers()['permissions-policy']).toContain('geolocation=()');
  expect(await home.text()).toMatch(/rel="canonical" href="https:\/\/zarvekt\.com\/?"/);

  const pricing=await request.get('/pricing');
  expect(await pricing.text()).toMatch(/rel="canonical" href="https:\/\/zarvekt\.com\/pricing"/);

  const platform=await request.get('/platform');
  expect(await platform.text()).toMatch(/rel="canonical" href="https:\/\/zarvekt\.com\/platform"/);

  const admin=await request.get('/admin');
  expect(admin.headers()['x-robots-tag']).toContain('noindex');
  expect(admin.headers()['permissions-policy']).toContain('geolocation=()');

  const driver=await request.get('/driver/fixture-token');
  expect(driver.headers()['x-robots-tag']).toContain('noindex');
  expect(driver.headers()['permissions-policy']).toContain('geolocation=(self)');

  const privateWs=await request.get('/private-workspace');
  expect(privateWs.headers()['x-robots-tag']).toContain('noindex');
  expect(privateWs.headers()['permissions-policy']).toContain('geolocation=(self)');
});

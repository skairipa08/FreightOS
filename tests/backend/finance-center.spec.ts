import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';
import { withCleanScan } from './clean-scanner';

test.use({ actionTimeout: 12_000, locale: 'tr-TR', reducedMotion: 'reduce' });

async function shot(page: Page, name: string) {
  if (process.env.FIC_SCREENSHOTS !== 'true') return;
  const dir = 'docs/screenshots/finance-center';
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), fullPage: true, animations: 'disabled' });
}

async function readMailLink(to: string, kind: 'verify' | 'invite') {
  const mailbox = process.env.LOCAL_MAILBOX!;
  for (let attempt = 0; attempt < 15; attempt++) {
    for (const file of await readdir(mailbox)) {
      const msg = JSON.parse(await readFile(join(mailbox, file), 'utf8'));
      if (msg.to === to && msg.kind === kind) {
        return String(msg.text).trim().split('\n').at(-1)!;
      }
    }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error(`Mail link not found for ${to} (${kind})`);
}

test('invoice aging and 30-day liquidity keep overdue invoices separate from projected cash', async ({ page, baseURL }) => {
  const origin = baseURL!;
  await fixtureAccount(page, origin, 'fic-cash');
  const org = await page.request.post('/api/v1/organization-management', {
    headers: { Origin: origin }, data: { name: 'Pilot Cash', legalName: 'Pilot Cash', country: 'DE',
      city: 'Munich', currency: 'EUR', locale: 'tr', timeZone: 'Europe/Berlin', activities: ['CARRIER'] },
  });
  expect(org.status()).toBe(201);
  const id = (await org.json()).id;
  const headers = { Origin: origin, 'X-Organization-Id': id };
  const today = Date.now();
  const day = (days: number) => new Date(today + days * 86400000).toISOString().slice(0, 10);
  for (const [direction, reference, amount, due] of [
    ['RECEIVABLE', 'LATE-7', '125.00', -7],
    ['RECEIVABLE', 'IN-12', '800.00', 12],
    ['PAYABLE', 'OUT-20', '350.00', 20],
    ['PAYABLE', 'OUT-45', '500.00', 45],
  ] as const) {
    const created = await page.request.post('/api/v1/documents', { headers, data: {
      category: 'INVOICE', title: 'Pilot ' + reference, originalFileName: reference + '.pdf',
      mimeType: 'application/pdf', containsPersonalData: false, links: [],
    } });
    expect(created.status()).toBe(201);
    const doc = await created.json();
    const pdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n% ' + reference + '\ntrailer<<>>\n%%EOF\n');
    const upload = await page.request.post(doc.uploadPath, { headers: { ...headers, 'Content-Type': 'application/pdf' }, data: pdf });
    expect(upload.status()).toBe(200);
    await withCleanScan(pdf, async () => {
      const scan = await page.request.post('/api/v1/documents/' + doc.document.id + '/versions/' + doc.version.id + '/quarantine-release', {
        headers, data: { acknowledgeUnscannedRisk: true, reason: 'Synthetic cash flow document' },
      });
      expect(await scan.json()).toMatchObject({ scanStatus: 'CLEAN', quarantined: false });
    });
    const invoice = await page.request.post('/api/v1/finance/invoices/reconcile', { headers, data: {
      requestKey: randomUUID(), documentId: doc.document.id, direction, issuerName: 'Pilot ' + reference,
      invoiceNumber: reference, invoiceDate: day(-10), dueDate: day(due), currency: 'EUR', taxBasis: 'NET',
      netAmount: amount, taxAmount: '0.00', grossAmount: amount, allocations: [],
    } });
    expect(invoice.status()).toBe(201);
  }
  await page.goto('/private-workspace?organization=' + id + '&view=finance');
  const risk = page.locator('.fc-insight-card').filter({ hasText: 'Vadesi geçmiş müşteri alacakları' });
  await expect(risk).toContainText('125,00');
  await expect(risk).toContainText('Tahsilat takibi');
  const cash = page.waitForResponse(res => res.url().includes('/finance/fleet/cash-flow?'));
  await page.getByRole('button', { name: 'Nakit Akışı', exact: true }).click();
  expect(await (await cash).json()).toMatchObject({
    expectedInflowNext30Days: '800.00', scheduledOutflowNext30Days: '350.00', projected30DayNet: '450.00',
    totalCollected: '0.00', totalPaid: '0.00',
    overdueItems: [{ reference: 'LATE-7', direction: 'RECEIVABLE', daysOverdue: 7, outstanding: '125.00' }],
  });
  const overdue = page.getByRole('row').filter({ hasText: 'LATE-7' });
  await expect(overdue).toContainText('7 gün');
  await expect(overdue).toContainText('125,00');
  const projection = page.getByRole('article').filter({ hasText: '30 Gün Projeksiyon' });
  for (const amount of ['450,00', '800,00', '350,00']) await expect(projection).toContainText(amount);
});

test('authenticated FinanceWorkspace: live APIs, org currency, payment ledger reversal UI, shipper mode, invited ACCOUNTANT read-only & a11y', async ({ page, browser, baseURL }) => {
  test.setTimeout(120_000);
  const origin = baseURL!;
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixtureAccount(page, origin, 'fic-auth');

  async function createOrg(name: string, currency: 'EUR' | 'TRY', activities: ('CARRIER' | 'SHIPPER')[]) {
    const res = await page.request.post('/api/v1/organization-management', {
      headers: { Origin: origin },
      data: {
        name,
        legalName: name,
        country: currency === 'EUR' ? 'DE' : 'TR',
        city: currency === 'EUR' ? 'Munich' : 'Istanbul',
        currency,
        locale: 'tr',
        timeZone: currency === 'EUR' ? 'Europe/Berlin' : 'Europe/Istanbul',
        activities,
      },
    });
    expect(res.status()).toBe(201);
    return String((await res.json()).id);
  }

  const carrierOrgId = await createOrg('FIC Carrier EUR GmbH', 'EUR', ['CARRIER']);
  const shipperOrgId = await createOrg('FIC Shipper TRY A.Ş.', 'TRY', ['SHIPPER']);

  // Seed one freight listing on the shipper org
  const freightRes = await page.request.post('/api/v1/freight-listings', {
    headers: { Origin: origin, 'X-Organization-Id': shipperOrgId },
    data: {
      originCity: 'Bursa',
      originCountry: 'TR',
      destinationCity: 'Berlin',
      destinationCountry: 'DE',
      cargo: 'E2E Test Palet',
      pickupDate: new Date().toISOString().slice(0, 10),
      weightKg: 9000,
      distanceKm: 2000,
      rateAmount: '45000',
      currency: 'TRY',
    },
  });
  expect(freightRes.status()).toBe(201);

  // Seed a real invoice document & active invoice on the carrier org for Payment Ledger UI testing
  const docCreate = await page.request.post('/api/v1/documents', {
    headers: { Origin: origin, 'X-Organization-Id': carrierOrgId },
    data: {
      category: 'INVOICE',
      title: 'E2E Fatura Belgesi',
      originalFileName: 'e2e-invoice.pdf',
      mimeType: 'application/pdf',
      containsPersonalData: false,
      links: [],
    },
  });
  expect(docCreate.status()).toBe(201);
  const docJson = await docCreate.json();
  const invoicePdf = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');
  const uploadRes = await page.request.post(docJson.uploadPath, {
    headers: { Origin: origin, 'X-Organization-Id': carrierOrgId, 'Content-Type': 'application/pdf' },
    data: invoicePdf,
  });
  expect(uploadRes.status()).toBe(200);
  const uploaded = await uploadRes.json();
  expect(uploaded.version).toMatchObject({ id: docJson.version.id, quarantined: true });
  await withCleanScan(invoicePdf, async () => {
    const releaseRes = await page.request.post(
      `/api/v1/documents/${docJson.document.id}/versions/${docJson.version.id}/quarantine-release`,
      {
        headers: { Origin: origin, 'X-Organization-Id': carrierOrgId },
        data: { acknowledgeUnscannedRisk: true, reason: 'Clean E2E PDF verified' },
      },
    );
    expect(releaseRes.status()).toBe(200);
    expect(await releaseRes.json()).toMatchObject({ id: docJson.version.id, scanStatus: 'CLEAN', quarantined: false });
  });
  const invRes = await page.request.post('/api/v1/finance/invoices/reconcile', {
    headers: { Origin: origin, 'X-Organization-Id': carrierOrgId },
    data: {
      requestKey: randomUUID(),
      documentId: docJson.document.id,
      direction: 'PAYABLE',
      issuerName: 'E2E Tedarikçi GmbH',
      invoiceNumber: 'E2E-PAY-001',
      invoiceDate: '2026-12-01',
      dueDate: '2026-12-30',
      currency: 'EUR',
      taxBasis: 'NET',
      netAmount: '1000.00',
      taxAmount: '200.00',
      grossAmount: '1200.00',
      allocations: [],
    },
  });
  expect(invRes.status()).toBe(201);
  const invoice = await invRes.json();

  // Also upload a credit-note PDF document before visiting Finance so React Query lists it cleanly
  const cnDocCreate = await page.request.post('/api/v1/documents', {
    headers: { Origin: origin, 'X-Organization-Id': carrierOrgId },
    data: {
      category: 'INVOICE',
      title: 'E2E Alacak Dekontu 200',
      originalFileName: 'e2e-cn.pdf',
      mimeType: 'application/pdf',
      containsPersonalData: false,
      links: [],
    },
  });
  expect(cnDocCreate.status()).toBe(201);
  const cnDocJson = await cnDocCreate.json();
  const cnUpRes = await page.request.post(cnDocJson.uploadPath, {
    headers: { Origin: origin, 'X-Organization-Id': carrierOrgId, 'Content-Type': 'application/pdf' },
    data: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n% CN-200\ntrailer<<>>\n%%EOF\n'),
  });
  expect(cnUpRes.status()).toBe(200);

  const seenRequests: string[] = [];
  page.on('response', res => {
    if (res.url().includes('/api/v1/finance/')) {
      seenRequests.push(`${res.status()} ${new URL(res.url()).pathname}${new URL(res.url()).search}`);
    }
  });

  // 1) Carrier org (EUR) — default currency initializes from org context (never hardcoded TRY!)
  const fleetOverviewPromise = page.waitForResponse(
    r => r.url().includes('/api/v1/finance/fleet/overview') && r.request().method() === 'GET',
  );
  await page.goto(`/private-workspace?organization=${carrierOrgId}&view=finance`);
  const fleetOverviewRes = await fleetOverviewPromise;
  expect(fleetOverviewRes.status()).toBe(200);
  expect(fleetOverviewRes.url()).toContain('currency=EUR');

  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Finans', exact: true })).toBeVisible();
  await expect(main.getByRole('combobox', { name: 'Para Birimi', exact: true })).toHaveValue('EUR');
  await expect(main.getByText('Nakit akışı yalnızca gerçekleşen tahsilat ve ödemeleri gösterir', { exact: false })).toBeVisible();
  await shot(page, 'fleet-finance-dark-1440x900');

  // Cash flow tab screenshot
  await main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'Nakit Akışı', exact: true }).click();
  await expect(main.getByText('Net Nakit Akışı', { exact: false })).toBeVisible();
  await shot(page, 'cash-flow-dark-1440x900');

  // 2) Payment Ledger UI — record partial payment, inspect history, reverse with mandatory reason!
  await main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'Faturalar & Mutabakat', exact: true }).click();
  await expect(main.getByText('E2E Tedarikçi GmbH · #E2E-PAY-001')).toBeVisible();
  await main.getByRole('button', { name: 'Ödeme Kaydet', exact: true }).click();
  const payDialog = page.getByRole('dialog');
  await payDialog.locator('input[name="paymentAmount"]').fill('450.00');
  await payDialog.locator('input[name="paidOn"]').fill('2026-12-12');
  await payDialog.locator('input[name="note"]').fill('Kısmi havale');
  const payPost = page.waitForResponse(r => r.url().endsWith(`/finance/invoices/${invoice.id}/payments`) && r.request().method() === 'POST');
  await payDialog.getByRole('button', { name: 'Ödeme Kaydet', exact: true }).click();
  expect((await payPost).status()).toBe(200);

  const ledger = main.getByTestId(`invoice-payments-ledger-${invoice.id}`);
  await expect(ledger).toBeVisible();
  await expect(ledger).toContainText('2026-12-12');
  await expect(ledger).toContainText('450.00 EUR');
  await expect(ledger).toContainText('Kısmi havale');
  await expect(ledger).toContainText('AKTİF');

  // Reverse payment via confirmation dialog
  await ledger.getByRole('button', { name: 'Ters Kayıt', exact: true }).click();
  const revDialog = page.getByRole('dialog');
  await revDialog.locator('textarea[name="reason"]').fill('Mükerrer banka girişi');
  const revPatch = page.waitForResponse(r => r.url().includes(`/finance/invoices/${invoice.id}/payments/`) && r.request().method() === 'PATCH');
  await revDialog.getByRole('button', { name: 'Ters kaydı onayla', exact: true }).click();
  expect((await revPatch).status()).toBe(200);
  await expect(ledger).toContainText('TERSLENDİ');
  await expect(ledger).toContainText('Mükerrer banka girişi');

  // Create a real 200.00 EUR Credit Note via UI on the 1,200.00 invoice -> 1,000.00 outstanding, then pay 450.00 -> 550.00!
  const cnForm = main.locator('form').filter({ hasText: 'Alacak Dekontu (Credit Note)' }).first();
  await cnForm.locator('select[name="documentId"]').selectOption(cnDocJson.document.id);
  await cnForm.locator('select[name="invoiceMode"]').selectOption('CREDIT_NOTE');
  await cnForm.locator('select[name="originalInvoiceId"]').selectOption(invoice.id);
  await cnForm.locator('input[name="issuerName"]').fill('E2E Tedarikçi GmbH');
  await cnForm.locator('input[name="invoiceNumber"]').fill('E2E-CN-001');
  await cnForm.locator('input[name="invoiceDate"]').fill('2026-12-10');
  await cnForm.locator('select[name="currency"]').selectOption('EUR');
  await cnForm.locator('input[name="netAmount"]').fill('200.00');
  await cnForm.locator('input[name="taxAmount"]').fill('0.00');
  await cnForm.locator('input[name="grossAmount"]').fill('200.00');
  const cnPost = page.waitForResponse(r => r.url().endsWith('/finance/invoices/reconcile') && r.request().method() === 'POST');
  await cnForm.locator('button[type="submit"]').click();
  expect((await cnPost).status()).toBe(201);
  await expect(main.getByText('ALACAK DEKONTU', { exact: true })).toBeVisible();
  await expect(main.getByText('Kalan: 1000.00 EUR', { exact: false })).toBeVisible();

  // Pay 450.00 EUR on corrected 1,000.00 EUR invoice -> 550.00 EUR outstanding!
  await main.getByRole('button', { name: 'Ödeme Kaydet', exact: true }).first().click();
  const payDialog2 = page.getByRole('dialog');
  await payDialog2.locator('input[name="paymentAmount"]').fill('450.00');
  await payDialog2.locator('input[name="paidOn"]').fill('2026-12-14');
  const payPost2 = page.waitForResponse(r => r.url().endsWith(`/finance/invoices/${invoice.id}/payments`) && r.request().method() === 'POST');
  await payDialog2.getByRole('button', { name: 'Ödeme Kaydet', exact: true }).click();
  expect((await payPost2).status()).toBe(200);
  await expect(main.getByText('Kalan: 550.00 EUR', { exact: false })).toBeVisible();
  await shot(page, 'payment-ledger-dark-1440x900');

  // Verify Documents Workspace exposes real financial verification metadata inputs!
  await page.goto(`/private-workspace?organization=${carrierOrgId}&view=documents`);
  const docRow = main.getByRole('row').filter({ hasText: 'E2E Fatura Belgesi' }).first();
  await expect(docRow).toBeVisible();
  await docRow.getByRole('button', { name: 'Detaylar', exact: true }).click();
  await expect(page.getByTestId('doc-financial-verify-fields')).toBeVisible();
  await shot(page, 'document-financial-verify-1440x900');
  await page.goto(`/private-workspace?organization=${carrierOrgId}&view=finance`);

  // 3) Value Ledger tab — verify live monthly-roi call
  const roiPromise = page.waitForResponse(
    r => r.url().includes('/api/v1/finance/value-ledger/monthly-roi') && r.request().method() === 'GET',
  );
  await main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'FreightOS Tasarruf / ROI', exact: true }).click();
  expect((await roiPromise).status()).toBe(200);
  await expect(main.getByText('Tahmini etkiler doğrulanmış tasarruf ve faaliyet kârına ASLA dahil edilmez', { exact: false })).toBeVisible();
  await shot(page, 'value-ledger-dark-1440x900');

  // Preserve user-selected currency override
  await main.getByRole('combobox', { name: 'Para Birimi', exact: true }).selectOption('USD');
  await expect(main.getByRole('combobox', { name: 'Para Birimi', exact: true })).toHaveValue('USD');

  // Accessibility check on private authenticated FinanceWorkspace
  const axe = await new AxeBuilder({ page }).include('.finance-workspace').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);

  // 4) Shipper org (TRY) — verify shipper-specific rendering & privacy banner
  const shipperOverviewPromise = page.waitForResponse(
    r => r.url().includes('/api/v1/finance/shipper/overview') && r.request().method() === 'GET',
  );
  await page.goto(`/private-workspace?organization=${shipperOrgId}&view=finance`);
  const shipperOverviewRes = await shipperOverviewPromise;
  expect(shipperOverviewRes.status()).toBe(200);
  expect(shipperOverviewRes.url()).toContain('currency=TRY');
  const shipperJson = await shipperOverviewRes.json();
  expect(shipperJson.actualSpending).toBe('0.00');
  expect(shipperJson.committedSpending).toBe('0.00');
  expect(shipperJson.totalExposure).toBe('0.00');
  expect(shipperJson.plannedOpportunityTotal).toBe('45000.00');
  await expect(main.getByText('Başka bir taşıyıcının özel CPIE verileri', { exact: false })).toBeVisible();
  await expect(main.getByText('Planlanan İlan (Rezervasyonsuz)', { exact: true }).first()).toBeVisible();
  await expect(main.getByRole('combobox', { name: 'Para Birimi', exact: true })).toHaveValue('TRY');
  await expect(main.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'Araçlar / Sürücüler', exact: true })).toHaveCount(0);
  await shot(page, 'shipper-finance-dark-1440x900');

  // Multi-viewport layout checks (768px tablet, 1920x1080 wide, light theme)
  await page.setViewportSize({ width: 768, height: 1024 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(4);
  await page.setViewportSize({ width: 1920, height: 1080 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(4);
  const lightBtn = page.getByRole('button', { name: 'Açık tema', exact: true });
  if (await lightBtn.count()) {
    await lightBtn.click();
    await shot(page, 'shipper-finance-light-1920x1080');
  }

  // Mobile 390x844 overflow check
  await page.setViewportSize({ width: 390, height: 844 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(4);

  // 5) Truly invited ACCOUNTANT browser test — verify read-only UI & 403 API enforcement
  const accEmail = `acc-${randomUUID().slice(0, 8)}@fic.example.test`;
  const accPass = randomBytes(20).toString('base64url');
  const inviteRes = await page.request.post('/api/v1/organization-management/invitations', {
    headers: { Origin: origin, 'X-Organization-Id': carrierOrgId },
    data: { email: accEmail, role: 'ACCOUNTANT', locale: 'tr' },
  });
  expect(inviteRes.status()).toBe(202);
  const inviteLink = await readMailLink(accEmail, 'invite');
  const inviteToken = new URLSearchParams(new URL(inviteLink).hash.slice(1)).get('token');
  expect(inviteToken).toBeTruthy();

  const accCtx = await browser.newContext({ baseURL });
  try {
    const accPage = await accCtx.newPage();
    await accPage.setViewportSize({ width: 1440, height: 900 });
    const reg = await accPage.request.post('/api/v1/account/register', {
      headers: { Origin: origin },
      data: { email: accEmail, password: accPass, passwordConfirmation: accPass, firstName: 'Mali', lastName: 'Müşavir', locale: 'tr' },
    });
    expect(reg.status()).toBe(202);
    const verifyLink = await readMailLink(accEmail, 'verify');
    const verifyToken = new URLSearchParams(new URL(verifyLink).hash.slice(1)).get('token');
    expect((await accPage.request.post('/api/v1/account/verify', { headers: { Origin: origin }, data: { token: verifyToken } })).status()).toBe(200);

    await accPage.goto('/private-workspace');
    await accPage.getByLabel('E-posta', { exact: true }).fill(accEmail);
    await accPage.getByLabel('Parola', { exact: true }).fill(accPass);
    await accPage.getByRole('button', { name: 'Giriş yap', exact: true }).click();
    await expect(accPage.getByRole('heading', { name: 'Genel bakış', exact: true })).toBeVisible();

    const acceptRes = await accPage.request.post('/api/v1/organization-management/invitations/accept', {
      headers: { Origin: origin },
      data: { token: inviteToken },
    });
    expect(acceptRes.status()).toBe(200);

    await accPage.goto(`/private-workspace?organization=${carrierOrgId}&view=finance`);
    const accMain = accPage.getByRole('main');
    await expect(accMain.getByText('Muhasebeci salt okuma', { exact: false })).toBeVisible();

    // Open invoices tab -> history IS readable, mutating controls MUST be hidden!
    await accMain.getByRole('navigation', { name: 'Finans' }).getByRole('button', { name: 'Faturalar & Mutabakat', exact: true }).click();
    await expect(accMain.getByText('E2E Tedarikçi GmbH · #E2E-PAY-001')).toBeVisible();
    await accMain.getByRole('listitem').filter({ hasText: '#E2E-PAY-001' }).getByRole('button', { name: 'Ödeme geçmişi', exact: true }).click();
    await expect(accMain.getByTestId(`invoice-payments-ledger-${invoice.id}`)).toContainText('TERSLENDİ');
    await expect(accMain.getByRole('button', { name: 'Ödeme Kaydet', exact: true })).toHaveCount(0);
    await expect(accMain.getByRole('button', { name: 'Faturayı İptal Et (VOID)', exact: true })).toHaveCount(0);
    await expect(accMain.getByRole('button', { name: 'Ters Kayıt', exact: true })).toHaveCount(0);

    // Direct API mutation attempt MUST return 403
    const deniedWrite = await accPage.request.post('/api/v1/finance/fleet/fixed-costs', {
      headers: { Origin: origin, 'X-Organization-Id': carrierOrgId },
      data: { category: 'OFFICE', period: '2026-12', currency: 'EUR', taxBasis: 'NET', amount: '500.00', allocationBasis: 'FLEET_KM', sourceLabel: 'Yetkisiz' },
    });
    expect(deniedWrite.status()).toBe(403);
    const allowedRead = await accPage.request.get(`/api/v1/finance/invoices/${invoice.id}/payments`, {
      headers: { 'X-Organization-Id': carrierOrgId },
    });
    expect(allowedRead.status()).toBe(200);
  } finally {
    await accCtx.close();
  }

  // Verify live API endpoints returned 200 (never demo stubs)
  expect(seenRequests.some(s => s.startsWith('200 /api/v1/finance/context'))).toBe(true);
  expect(seenRequests.some(s => s.startsWith('200 /api/v1/finance/fleet/overview'))).toBe(true);
  expect(seenRequests.some(s => s.startsWith('200 /api/v1/finance/shipper/overview'))).toBe(true);
  expect(seenRequests.some(s => s.startsWith('200 /api/v1/finance/value-ledger/monthly-roi'))).toBe(true);
});

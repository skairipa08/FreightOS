import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fixtureAccount } from './fixture-account';
import { withCleanScan } from './clean-scanner';

const screenshots = process.env.SPRINT10_SCREENSHOTS === 'true';
test.use({ actionTimeout: 12_000, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', reducedMotion: 'reduce' });

const PNG_1X1 = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

function buildTextPdf(lines: string[]): Buffer {
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const textOps = [
    'BT',
    '/F1 11 Tf',
    '72 720 Td',
    ...lines.map((line, i) => `${i === 0 ? '' : '0 -16 Td '}(${esc(line)}) Tj`),
    'ET',
  ].join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents 4 0 R >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(textOps, 'latin1')} >>\nstream\n${textOps}\nendstream\nendobj\n`,
  ];
  return Buffer.from(`%PDF-1.4\n${objects.join('')}\n%%EOF\n`, 'latin1');
}

async function capture(page: Page, name: string) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-10';
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: join(folder, `${name}.png`), animations: 'disabled', fullPage: true });
}

async function drawOnCanvas(page: Page, canvas: Locator) {
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const x = box!.x + 24;
  const y = box!.y + 30;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y + 25, { steps: 6 });
  await page.mouse.move(x + 150, y + 10, { steps: 6 });
  await page.mouse.up();
}

async function readMailLink(email: string, kind: string): Promise<string> {
  const mailbox = process.env.LOCAL_MAILBOX!;
  for (const file of await readdir(mailbox)) {
    const message = JSON.parse(await readFile(join(mailbox, file), 'utf8')) as {
      to: string;
      kind: string;
      text: string;
    };
    if (message.to === email && message.kind === kind) {
      return message.text.trim().split('\n').at(-1)!;
    }
  }
  throw new Error(`Mailbox message (${kind}) not found for ${email}`);
}

test('Sprint 10 · Real API + PostgreSQL + Private Workspace Documents, CMR/e-CMR, 390px ePOD, PDF Extraction, Reconciliation, Wait Disputes & /track/[token]', async ({
  page,
  baseURL,
  browser,
}) => {
  test.setTimeout(120_000);
  const origin = baseURL!;
  const pageErrors: string[] = [];
  page.on('pageerror', err => pageErrors.push(`pageerror: ${err.message}`));
  await page.setViewportSize({ width: 1440, height: 900 });
  await fixtureAccount(page, origin, 'sprint10');

  // Create primary Carrier org
  const orgRes = await page.request.post('/api/v1/organization-management', {
    headers: { Origin: origin },
    data: {
      name: 'Marmara Doc Test',
      legalName: 'Marmara Doc Test A.Ş.',
      country: 'TR',
      city: 'İstanbul',
      timeZone: 'Europe/Istanbul',
      locale: 'tr',
      currency: 'EUR',
      activities: ['CARRIER'],
    },
  });
  expect(orgRes.status()).toBe(201);
  const orgId = String((await orgRes.json()).id);
  const headers = { Origin: origin, 'X-Organization-Id': orgId };

  // Create Fleet Vehicle, Driver, 2 Freights, and 2 Trips
  const vehRes = await page.request.post('/api/v1/vehicles', {
    headers,
    data: {
      plate: '34 DOC 100',
      plateCountry: 'TR',
      type: 'RIGID',
      make: 'Ford',
      model: 'F-MAX Rigid',
      modelYear: 2024,
      equipment: 'Curtainsider',
      payloadKg: 24000,
      volumeM3: 90,
      pallets: 33,
      status: 'AVAILABLE',
      odometerKm: 110000,
    },
  });
  expect(vehRes.status()).toBe(201);
  const vehicleId = String((await vehRes.json()).id);

  const drvRes = await page.request.post('/api/v1/drivers', {
    headers,
    data: {
      firstName: 'Şükrü',
      lastName: 'Çağlar',
      workEmail: null,
      workPhone: null,
      licenseClass: 'CE',
      licenseExpires: '2030-06-30',
      status: 'AVAILABLE',
    },
  });
  expect(drvRes.status()).toBe(201);
  const driverId = String((await drvRes.json()).id);

  const f1Res = await page.request.post('/api/v1/freight-listings', {
    headers,
    data: {
      cargo: 'Endüstriyel Otomotiv Parçaları',
      originCity: 'İstanbul',
      originCountry: 'TR',
      destinationCity: 'München',
      destinationCountry: 'DE',
      pickupDate: '2027-06-10',
      weightKg: 18000,
      rateAmount: '3200.00',
      currency: 'EUR',
    },
  });
  expect(f1Res.status()).toBe(201);
  const freight1Id = String((await f1Res.json()).id);

  const f2Res = await page.request.post('/api/v1/freight-listings', {
    headers,
    data: {
      cargo: 'Tekstil Paletleri',
      originCity: 'Bursa',
      originCountry: 'TR',
      destinationCity: 'Lyon',
      destinationCountry: 'FR',
      pickupDate: '2027-06-15',
      weightKg: 14500,
      rateAmount: '2800.00',
      currency: 'EUR',
    },
  });
  expect(f2Res.status()).toBe(201);
  const freight2Id = String((await f2Res.json()).id);

  const t1Res = await page.request.post('/api/v1/trips', {
    headers,
    data: {
      freightId: freight1Id,
      vehicleId,
      trailerId: null,
      driverId,
      plannedPickup: '2027-06-10T07:00:00.000Z',
      plannedDelivery: '2027-06-13T17:00:00.000Z',
      requiredEquipment: null,
      note: 'Sprint 10 completed trip fixture',
      status: 'PLANNED',
    },
  });
  expect(t1Res.status()).toBe(201);
  let trip1 = (await t1Res.json()) as { id: string; reference: string; version: number; status: string };

  const t2Res = await page.request.post('/api/v1/trips', {
    headers,
    data: {
      freightId: freight2Id,
      vehicleId,
      trailerId: null,
      driverId,
      plannedPickup: '2027-06-15T07:00:00.000Z',
      plannedDelivery: '2027-06-18T17:00:00.000Z',
      requiredEquipment: null,
      note: 'Sprint 10 planned trip for mobile ePOD & tracking',
      status: 'PLANNED',
    },
  });
  expect(t2Res.status()).toBe(201);
  const trip2 = (await t2Res.json()) as { id: string; reference: string; version: number; status: string };

  // Create a VIEWER user in the same org to verify strict RBAC financial restrictions
  const viewerEmail = `viewer-${randomUUID().slice(0, 8)}@sprint10.test`;
  const viewerPass = randomBytes(24).toString('base64url');
  const viewerContext = await browser.newContext({ baseURL: origin });
  try {
    expect(
      (
        await viewerContext.request.post('/api/v1/account/register', {
          headers: { Origin: origin },
          data: {
            email: viewerEmail,
            password: viewerPass,
            passwordConfirmation: viewerPass,
            firstName: 'Viewer',
            lastName: 'User',
            locale: 'en',
          },
        })
      ).status(),
    ).toBe(202);
    const vLink = await readMailLink(viewerEmail, 'verify');
    const vToken = new URLSearchParams(new URL(vLink).hash.slice(1)).get('token');
    expect(
      (
        await viewerContext.request.post('/api/v1/account/verify', {
          headers: { Origin: origin },
          data: { token: vToken },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await viewerContext.request.post('/api/v1/auth/login', {
          headers: { Origin: origin },
          data: { email: viewerEmail, password: viewerPass },
        })
      ).status(),
    ).toBe(200);
    expect(
      (
        await page.request.post('/api/v1/organization-management/invitations', {
          headers,
          data: { email: viewerEmail, role: 'VIEWER', locale: 'en' },
        })
      ).status(),
    ).toBe(202);
    const invLink = await readMailLink(viewerEmail, 'invite');
    const invToken = new URLSearchParams(new URL(invLink).hash.slice(1)).get('token');
    expect(
      (
        await viewerContext.request.post('/api/v1/organization-management/invitations/accept', {
          headers: { Origin: origin },
          data: { token: invToken },
        })
      ).status(),
    ).toBe(200);

    // Invalid file magic-byte mismatch blocked with 400
    const badMetaRes = await page.request.post('/api/v1/documents', {
      headers,
      data: {
        category: 'OTHER',
        title: 'Bad Magic Test',
        containsPersonalData: false,
        originalFileName: 'bad.pdf',
        mimeType: 'application/pdf',
        links: [],
      },
    });
    expect(badMetaRes.status()).toBe(201);
    const badMeta = (await badMetaRes.json()) as { uploadPath: string };
    const badUpload = await page.request.post(badMeta.uploadPath, {
      headers: { ...headers, 'Content-Type': 'application/pdf' },
      data: Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
    });
    expect(badUpload.status()).toBe(400);

    // -------------------------------------------------------------------------
    // 1. Private Workspace Documents Hub: Upload Valid PDF -> Quarantine -> Release -> Verify
    // -------------------------------------------------------------------------
    await page.goto(`/private-workspace?organization=${orgId}&view=documents`);
    await expect(page.getByTestId('documents-hub')).toBeVisible();
    await page.getByRole('combobox', { name: 'Dil', exact: true }).selectOption('en');
    await expect(page.getByRole('heading', { name: 'Documents & CMR' })).toBeVisible();

    const hubAxe = await new AxeBuilder({ page })
      .include('[data-testid="documents-hub"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
      .analyze();
    expect(hubAxe.violations).toEqual([]);

    const invoicePdfBuffer = buildTextPdf([
      'Issuer: Autobahn Fuel GmbH',
      'Invoice No: FUEL-2026-771',
      'Invoice Date: 2026-12-10',
      'Currency: EUR',
      'Net Amount: 300.00',
      'Tax Amount: 57.00',
      'Gross Amount: 357.00',
      'Fuel Litres: 210.00',
    ]);

    const uploadDialog = page.getByRole('dialog', { name: 'Upload New Document' });
    const archive = page.getByTestId('documents-archive-panel');
    for (const category of ['INVOICE', 'WAYBILL']) {
      const title = category + ' pilot ' + trip1.reference;
      await page.getByTestId('open-upload-btn').click();
      await uploadDialog.locator('select[name=category]').selectOption(category);
      await uploadDialog.locator('input[name=title]').fill(title);
      await uploadDialog.locator('select[name=entityKind]').selectOption('TRIP');
      await uploadDialog.locator('input[type=file]').setInputFiles({
        name: category + '.pdf', mimeType: 'application/pdf', buffer: buildTextPdf([title]),
      });
      const submit = uploadDialog.getByRole('button', { name: 'Upload New Document', exact: true });
      await submit.click();
      await expect(uploadDialog.getByRole('alert')).toContainText('valid record ID');
      await uploadDialog.locator('input[name=entityId]').fill(trip1.id);
      await submit.click();
      await expect(page.getByRole('dialog', { name: title })).toContainText('Quarantined');
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    const find = archive.locator('input[name=search]');
    for (const category of ['INVOICE', 'WAYBILL']) {
      const search = category.toLowerCase() + ' pilot';
      await find.fill(search);
      const result = page.waitForResponse(res => new URL(res.url()).searchParams.get('search') === search);
      await find.press('Enter');
      const response = await result;
      expect(response.status()).toBe(200);
      expect((await response.json()).items).toMatchObject([{ category, links: [{ entityKind: 'TRIP', entityId: trip1.id }] }]);
      await expect(archive.getByText(category + ' pilot ' + trip1.reference, { exact: true }).filter({ visible: true })).toBeVisible();
    }
    await find.fill('');
    await find.press('Enter');
    const compliance = page.getByTestId('compliance-rules-panel');
    const vehicleChoice = compliance.getByRole('combobox', { name: 'Vehicle', exact: true });
    const evaluate = compliance.getByRole('button', { name: 'Evaluate Compliance' });
    const pilotRules = compliance.locator('li').filter({ hasText: 'Synthetic fleet policy' });
    const certificates = [
      ['VEHICLE_REGISTRATION', 'Vehicle Registration'],
      ['INSURANCE_CERTIFICATE', 'Insurance Certificate'],
      ['INSPECTION_CERTIFICATE', 'Inspection Certificate'],
    ] as const;
    await page.getByTestId('docs-tab-compliance').click();
    for (const [category] of certificates) {
      const rule = compliance.locator('form');
      await rule.locator('input[name=ruleKey]').fill(category + '-' + vehicleId);
      await rule.locator('select[name=requiredCategory]').selectOption(category);
      await rule.locator('input[name=legalSource]').fill('Synthetic fleet policy');
      const created = page.waitForResponse(res => res.url().endsWith('/document-requirements/rules') && res.request().method() === 'POST');
      await rule.locator('button[type=submit]').click();
      expect((await created).ok()).toBe(true);
    }
    // Keep certificates valid through both booked trips. Check renewal during the following week.
    const planned = Math.max(Date.now(), Date.parse('2027-06-18T17:00:00.000Z'));
    const expiry = new Date(planned + 7 * 86400000).toISOString().slice(0, 10);
    for (const [category, label] of certificates) {
      await vehicleChoice.selectOption(vehicleId);
      await evaluate.click();
      const item = pilotRules.filter({ hasText: label });
      await expect(item).toContainText('Missing');
      await item.getByRole('button').click();
      await expect(uploadDialog.locator('select[name=category]')).toHaveValue(category);
      await expect(uploadDialog.locator('input[name=entityId]')).toHaveValue(vehicleId);
      const title = label + ' pilot';
      const buffer = buildTextPdf([category, vehicleId]);
      await uploadDialog.locator('input[name=title]').fill(title);
      await uploadDialog.locator('input[name=validUntil]').fill(expiry);
      await uploadDialog.locator('input[type=file]').setInputFiles({ name: category + '.pdf', mimeType: 'application/pdf', buffer });
      await uploadDialog.getByRole('button', { name: 'Upload New Document', exact: true }).click();
      const certificate = page.getByRole('dialog', { name: title });
      await expect(certificate).toContainText('Quarantined');
      const release = certificate.locator('form').filter({ hasText: 'Release Quarantine' });
      await release.getByRole('checkbox').check();
      await release.getByLabel('Reason', { exact: true }).fill('Synthetic certificate scan');
      await withCleanScan(buffer, async () => {
        await release.getByRole('button', { name: 'Release Quarantine (OWNER/ADMIN)' }).click();
        await expect(certificate).toContainText('Clean');
      });
      await page.keyboard.press('Escape');
      await page.getByTestId('docs-tab-compliance').click();
    }
    await vehicleChoice.selectOption(vehicleId);
    await compliance.getByLabel('Planned Transport Date').fill(new Date(planned).toISOString().slice(0, 10));
    await evaluate.click();
    for (const [, label] of certificates) {
      const renewal = pilotRules.filter({ hasText: label });
      await expect(renewal).toContainText('Expiring Soon');
      await expect(renewal).toContainText('Days at transport date: 7');
      await expect(renewal.getByRole('button', { name: 'Upload New Document' })).toBeEnabled();
    }
    await vehicleChoice.selectOption('');
    await expect(compliance.getByRole('heading', { name: 'Compliance Evaluation' })).toHaveCount(0);
    await page.getByTestId('docs-tab-archive').click();
    await page.getByTestId('open-upload-btn').click();
    await expect(uploadDialog).toBeVisible();
    await uploadDialog.getByRole('combobox', { name: 'Category', exact: true }).selectOption('FUEL_RECEIPT');
    await uploadDialog.getByLabel('Document Title', { exact: true }).fill('Autobahn Diesel Invoice 771');
    await uploadDialog.getByLabel('Document Number', { exact: true }).fill('FUEL-2026-771');
    await uploadDialog.getByLabel('Issuing Authority', { exact: true }).fill('Autobahn Fuel GmbH');
    await uploadDialog.locator('input[type="file"]').setInputFiles({
      name: 'fuel-771.pdf',
      mimeType: 'application/pdf',
      buffer: invoicePdfBuffer,
    });
    await uploadDialog.getByRole('button', { name: 'Upload New Document', exact: true }).click();
    await expect(uploadDialog).toHaveCount(0);

    const detailDialog = page.getByRole('dialog', { name: 'Autobahn Diesel Invoice 771' });
    await expect(detailDialog).toBeVisible();
    await expect(detailDialog).toContainText('Quarantined');
    await expect(detailDialog).toContainText('Scanner Unavailable');

    // Download must be blocked while quarantined
    await detailDialog.getByRole('button', { name: 'Generate Secure Token & Download', exact: true }).click();
    await expect(detailDialog.getByRole('alert')).toContainText(/quarantined/i);

    // Fetch uploaded doc ID via API & verify VIEWER is blocked 403 from financial document & invoices
    const docsList = (await (await page.request.get('/api/v1/documents?category=FUEL_RECEIPT', { headers })).json()) as {
      items: Array<{ id: string; title: string }>;
    };
    const fuelDocId = docsList.items.find(d => d.title === 'Autobahn Diesel Invoice 771')!.id;
    const viewerHeaders = { Origin: origin, 'X-Organization-Id': orgId };
    for (const [query, expected] of [['invoice', 0], ['waybill', 1]] as const) {
      const visible = await viewerContext.request.get('/api/v1/documents', {
        headers: viewerHeaders, params: { search: query + ' pilot' },
      });
      expect(visible.status()).toBe(200);
      const result = await visible.json();
      expect(result.total).toBe(expected);
      expect(result.items).toHaveLength(expected);
      if (expected) expect(result.items[0].category).toBe('WAYBILL');
    }
    expect((await viewerContext.request.get(`/api/v1/documents/${fuelDocId}`, { headers: viewerHeaders })).status()).toBe(403);
    expect((await viewerContext.request.get('/api/v1/finance/invoices', { headers: viewerHeaders })).status()).toBe(403);

    // Release quarantine as OWNER
    const releaseForm = detailDialog.locator('form').filter({ hasText: 'Release Quarantine' });
    await releaseForm.getByRole('checkbox', { name: /I acknowledge this file has not passed automated malware scanning/i }).check();
    await releaseForm.getByLabel('Reason', { exact: true }).fill('Reviewed valid diesel PDF invoice');
    // Only the exact synthetic invoice may receive a clean response after the initial outage.
    await withCleanScan(invoicePdfBuffer, async () => {
      await releaseForm.getByRole('button', { name: 'Release Quarantine (OWNER/ADMIN)', exact: true }).click();
      await expect(detailDialog).toContainText('Clean');
      await expect(releaseForm).toHaveCount(0);
    });
    await expect(detailDialog).not.toContainText('Scanner Unavailable');
    await expect(detailDialog).not.toContainText('Quarantine Released (Unscanned)');
    await expect(detailDialog.getByText('Clean', { exact: true })).toHaveCount(2);

    // Download now succeeds
    const downloadPromise = page.waitForEvent('download');
    await detailDialog.getByRole('button', { name: 'Generate Secure Token & Download', exact: true }).click();
    const dl = await downloadPromise;
    expect(dl.suggestedFilename()).toContain('fuel-771.pdf');

    // Manual verification (MANUAL_INTERNAL_REVIEW)
    await detailDialog.getByRole('combobox', { name: 'Verification Status', exact: true }).selectOption('VERIFIED');
    await detailDialog.getByRole('combobox', { name: 'Source Level', exact: true }).selectOption('MANUAL_INTERNAL_REVIEW');
    await detailDialog.getByLabel('Verification Note', { exact: true }).fill('Manually matched to fuel card statement');
    await detailDialog.getByRole('button', { name: 'Update Verification Status', exact: true }).click();
    await expect(detailDialog).toContainText('Verified');
    await expect(detailDialog).toContainText('Manual Internal Review');

    // -------------------------------------------------------------------------
    // 2. Real PDF Text Extraction (PdfTextExtractionAdapter) + Human Gate + Reconciliation
    // -------------------------------------------------------------------------
    const ocrPanel = detailDialog.getByTestId('ocr-extraction-panel');
    await ocrPanel.getByRole('button', { name: 'Run Text / OCR Extraction', exact: true }).click();
    await expect(ocrPanel).toContainText('PDF_TEXT_EXTRACTOR');
    await expect(ocrPanel).toContainText('Needs Review');
    await expect(ocrPanel).toContainText('FUEL-2026-771');
    await expect(ocrPanel).toContainText('No engine confidence (never fabricated)');

    // VIEWER blocked from extraction job; NO DocumentInvoice auto-created prior to approval
    expect((await viewerContext.request.get(`/api/v1/documents/${fuelDocId}/extractions`, { headers: viewerHeaders })).status()).toBe(403);
    expect(await (await page.request.get('/api/v1/finance/invoices', { headers })).json()).toEqual([]);

    // Complete trip1 so we can post allocation to FinanceEntry while keeping trip2 as PLANNED draft allocation
    for (const st of ['LOADING', 'IN_TRANSIT', 'DELIVERED', 'COMPLETED'] as const) {
      const trRes = await page.request.patch(`/api/v1/trips/${trip1.id}/status`, {
        headers,
        data: { status: st, version: trip1.version },
      });
      expect(trRes.status()).toBe(200);
      trip1 = (await trRes.json()) as typeof trip1;
    }

    // Approve extraction & jump to Invoice Reconciliation
    await ocrPanel.getByRole('button', { name: 'Approve / Correct Fields', exact: true }).click();
    await expect(ocrPanel).toContainText('Approved');
    await ocrPanel.getByRole('button', { name: 'Create Invoice from Approved Extraction', exact: true }).click();

    const reconSection = page.getByTestId('invoice-reconciliation-section');
    await expect(reconSection).toBeVisible();

    // Multi-trip allocation: Trip 1 (COMPLETED, posted to ledger) + Trip 2 (PLANNED, draft allocation)
    const allocRow0 = reconSection.locator('.docs-alloc-row').nth(0);
    await allocRow0.getByRole('combobox', { name: 'Trip', exact: true }).selectOption(trip1.id);
    await allocRow0.getByRole('combobox', { name: 'Category', exact: true }).selectOption('FUEL');
    await allocRow0.getByLabel('Net Amount', { exact: true }).fill('200.00');
    await allocRow0.getByLabel('Tax Amount', { exact: true }).fill('38.00');
    await allocRow0.getByLabel('Gross Total', { exact: true }).fill('238.00');
    await allocRow0.getByRole('checkbox', { name: /Post to Ledger/i }).check();

    await reconSection.getByRole('button', { name: 'Add Allocation Row', exact: true }).click();
    const allocRow1 = reconSection.locator('.docs-alloc-row').nth(1);
    await allocRow1.getByRole('combobox', { name: 'Trip', exact: true }).selectOption(trip2.id);
    await allocRow1.getByRole('combobox', { name: 'Category', exact: true }).selectOption('FUEL');
    await allocRow1.getByLabel('Net Amount', { exact: true }).fill('100.00');
    await allocRow1.getByLabel('Tax Amount', { exact: true }).fill('19.00');
    await allocRow1.getByLabel('Gross Total', { exact: true }).fill('119.00');

    await reconSection.getByRole('button', { name: 'Create & Reconcile Invoice', exact: true }).click();
    await expect(reconSection).toContainText('Autobahn Fuel GmbH · #FUEL-2026-771');
    await expect(reconSection).toContainText('(LEDGER)');
    await expect(reconSection).toContainText('(Draft)');

    // Record partial payment (150.00 of 357.00)
    await reconSection.getByRole('button', { name: 'Record Payment', exact: true }).click();
    const payDialog = page.getByRole('dialog', { name: 'Record Payment' });
    await payDialog.getByLabel('Payment Amount', { exact: true }).fill('150.00');
    await payDialog.getByRole('button', { name: 'Record Payment', exact: true }).click();
    await expect(payDialog).toHaveCount(0);
    await expect(reconSection).toContainText('Partially Paid');
    await expect(reconSection).toContainText('Paid: 150.00 EUR');

    // Verify Estimated vs Actual CPIE Comparison for trip1
    const comparisonPanel = reconSection.locator('.private-panel').filter({ hasText: 'Estimated CPIE vs Actual Invoiced' });
    await comparisonPanel.getByRole('combobox', { name: 'Trip', exact: true }).selectOption(trip1.id);
    await expect(comparisonPanel).toContainText('Actual Posted Cost');
    await expect(comparisonPanel).toContainText('200.00 EUR');
    await expect(comparisonPanel).toContainText('Double-Count Guard Passed');

    // -------------------------------------------------------------------------
    // 3. CMR from-trip, Issue, Sign, Unicode PDF Download & Amend Signature Isolation
    // -------------------------------------------------------------------------
    await page.getByTestId('docs-tab-cmr').click();
    const cmrWorkspace = page.getByTestId('cmr-workspace');
    await expect(cmrWorkspace).toBeVisible();

    await cmrWorkspace.getByRole('button', { name: 'Auto-Create CMR from Trip', exact: true }).click();
    const fromTripForm = cmrWorkspace.locator('form').filter({ hasText: 'Art. 5 Electronic Procedure Agreed' });
    await fromTripForm.getByRole('combobox', { name: 'Trip', exact: true }).selectOption(trip1.id);
    await fromTripForm.getByRole('checkbox', { name: /Art. 5 Electronic Procedure Agreed/i }).check();
    await fromTripForm.getByRole('button', { name: 'Auto-Create CMR from Trip', exact: true }).click();

    const cmrCard = cmrWorkspace.getByTestId('cmr-detail-card');
    await expect(cmrCard).toContainText('CMR Lifecycle: Draft');
    await expect(cmrCard).toContainText('Draft — Not Valid');

    await cmrCard.getByRole('button', { name: 'Issue CMR', exact: true }).click();
    await expect(cmrCard).toContainText('CMR Lifecycle: Issued');

    await cmrCard.getByRole('button', { name: 'Sign / Approve CMR', exact: true }).click();
    const signDialog = page.getByRole('dialog', { name: 'Sign / Approve CMR' });
    await signDialog.getByRole('combobox', { name: 'Signer Party Role', exact: true }).selectOption('CARRIER');
    await signDialog.getByLabel('Signer Name', { exact: true }).fill('Şükrü Çağlar');
    await drawOnCanvas(page, signDialog.locator('canvas'));
    await signDialog.getByRole('button', { name: 'Sign / Approve CMR', exact: true }).click();
    await expect(signDialog).toHaveCount(0);

    await expect(cmrCard).toContainText('CMR Lifecycle: Partially Signed');
    await expect(cmrCard).toContainText(/Operational Digital CMR \(No Qualified TSP\)/i);
    await expect(cmrCard).toContainText('Şükrü Çağlar');

    // Verify Unicode PDF export via GET /api/v1/cmr/:id/pdf returns %PDF-
    const cmrs = (await (await page.request.get(`/api/v1/cmr?tripId=${trip1.id}`, { headers })).json()) as Array<{ id: string }>;
    const cmrId = cmrs[0].id;
    const pdfRes = await page.request.get(`/api/v1/cmr/${cmrId}/pdf`, { headers });
    expect(pdfRes.status()).toBe(200);
    expect(pdfRes.headers()['content-type']).toContain('application/pdf');
    const pdfBody = await pdfRes.body();
    expect(pdfBody.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    // Amend CMR -> Rev 2 has NO prior signatures carried forward
    await cmrCard.getByRole('button', { name: 'Amend (New Revision)', exact: true }).click();
    const amendDialog = page.getByRole('dialog', { name: 'Amend (New Revision)' });
    await amendDialog.getByLabel('Reason', { exact: true }).fill('Weighbridge scale correction');
    await amendDialog.locator('input[name="grossWeightKg"]').fill('18250');
    await amendDialog.getByRole('button', { name: 'Amend (New Revision)', exact: true }).click();
    await expect(amendDialog).toHaveCount(0);

    await expect(cmrCard).toContainText('Rev 2');
    await expect(cmrCard).toContainText('CMR Lifecycle: Amended');
    await expect(cmrCard).toContainText('No signatures on this revision yet.');

    // -------------------------------------------------------------------------
    // 4. 390x844 Mobile ePOD: Photo Upload, Partial Delivery, No GPS Fabrication, No Trip Auto-Complete
    // -------------------------------------------------------------------------
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('docs-tab-epod').click();
    const epodPanel = page.getByTestId('epod-panel');
    await expect(epodPanel).toBeVisible();
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(mobileOverflow).toBeLessThanOrEqual(1);

    await epodPanel.getByRole('combobox', { name: 'Select Trip', exact: true }).selectOption(trip2.id);
    await epodPanel.locator('input[type="file"][accept*="image/png"]').setInputFiles({
      name: 'unloading-proof.png',
      mimeType: 'image/png',
      buffer: PNG_1X1,
    });
    await expect(epodPanel).toContainText('#1 · unloading-proof.png');

    await epodPanel.getByText('Notes and location', { exact: true }).click();
    await expect(epodPanel.getByRole('button', { name: 'Capture Location', exact: true })).toBeDisabled();
    await epodPanel.getByRole('button', { name: 'Partial Delivery', exact: true }).click();
    await epodPanel.getByLabel('Recipient Name', { exact: true }).fill('M. Weber');
    await epodPanel.getByLabel('Expected Qty', { exact: true }).fill('20');
    await epodPanel.getByLabel('Delivered Qty', { exact: true }).fill('18');
    await epodPanel.getByLabel('Damaged Qty', { exact: true }).fill('1');
    await epodPanel.getByLabel('Missing Qty', { exact: true }).fill('2');
    await epodPanel.getByLabel('Reservations / Damage Notes', { exact: true }).fill('2 pallets missing, 1 damaged');
    await drawOnCanvas(page, epodPanel.locator('canvas'));
    await epodPanel.getByRole('button', { name: 'Record ePOD', exact: true }).click();

    await expect(epodPanel).toContainText('Delivery Status: Partial Delivery');
    await expect(epodPanel).toContainText('POD Verification Status: Unverified');
    await expect(epodPanel).toContainText('Photos: 1');

    // Trip2 MUST NOT auto-complete after ePOD
    const trip2After = (await (await page.request.get(`/api/v1/trips/${trip2.id}`, { headers })).json()) as { status: string };
    expect(trip2After.status).toBe('PLANNED');
    await page.setViewportSize({ width: 1440, height: 900 });

    // -------------------------------------------------------------------------
    // 5. Wait-Time Dispute Case, Timeline & Disclaimer
    // -------------------------------------------------------------------------
    await page.getByTestId('docs-tab-disputes').click();
    const disputeSection = page.getByTestId('wait-disputes-section');
    await expect(disputeSection).toBeVisible();
    await expect(page.getByTestId('wait-dispute-disclaimer')).toContainText('NOT a binding legal decision, escrow, or automated settlement');

    await disputeSection.getByRole('combobox', { name: 'Trip', exact: true }).selectOption(trip1.id);
    await disputeSection.getByLabel('Contract Free Wait (min)', { exact: true }).fill('60');
    await disputeSection.getByLabel('Rate Amount', { exact: true }).fill('50.00');
    await disputeSection.getByRole('button', { name: 'Open Wait-Time Dispute Case', exact: true }).click();

    const disputeDetail = page.getByTestId('wait-dispute-detail');
    await expect(disputeDetail).toBeVisible();
    await disputeDetail.getByRole('combobox', { name: 'Wait Reason', exact: true }).selectOption('BORDER_CROSSING');
    await disputeDetail.getByLabel('Note', { exact: true }).fill('Kapıkule export queue delay');
    await disputeDetail.getByRole('button', { name: 'Add Timeline Event', exact: true }).click();

    await expect(disputeDetail).toContainText('Kapıkule export queue delay');
    await expect(disputeDetail).toContainText('180 min');
    await expect(disputeDetail).toContainText('120 min');
    await expect(disputeDetail).toContainText('100.00 EUR');

    // -------------------------------------------------------------------------
    // 6. Customer Tracking Link (/track/[token]): Redaction, Axe, Screenshot & Immediate Revocation
    // -------------------------------------------------------------------------
    const trackCreateRes = await page.request.post('/api/v1/tracking', {
      headers,
      data: {
        tripId: trip2.id,
        allowEpodSummary: true,
        allowCmrStatus: true,
        redactFinancials: true,
        redactDriverIdentity: true,
        expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      },
    });
    expect(trackCreateRes.status()).toBe(201);
    const trackCreated = (await trackCreateRes.json()) as { token: string; link: { id: string } };

    const trackContext = await browser.newContext({ baseURL: origin });
    try {
      const trackPage = await trackContext.newPage();
      await trackPage.addInitScript(() => {
        localStorage.setItem('freightos-account-language', 'en');
      });
      await trackPage.setViewportSize({ width: 1280, height: 900 });
      const lookup = trackPage.waitForRequest(req => req.url().endsWith('/api/v1/tracking/view'));
      await trackPage.goto(`/track#token=${trackCreated.token}`);
      expect((await lookup).method()).toBe('POST');
      const pubView = trackPage.getByTestId('tracking-public-view');
      await expect(pubView).toBeVisible();
      await expect(pubView).toContainText(trip2.reference);
      await expect(pubView).toContainText('Partial Delivery');
      await expect(pubView).toContainText('Driver Identity');
      await expect(pubView).toContainText('Freight Price');

      const pubText = await trackPage.locator('main').innerText();
      expect(pubText).not.toContain('Şükrü');
      expect(pubText).not.toContain('Çağlar');
      expect(pubText).not.toContain('2800');
      expect(pubText).not.toContain('357.00');

      const trackAxe = await new AxeBuilder({ page: trackPage })
        .include('main')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
        .analyze();
      expect(trackAxe.violations).toEqual([]);

      await capture(trackPage, '07-customer-tracking-redacted');

      // Revoke tracking link and verify immediate unavailability
      expect(
        (await page.request.post(`/api/v1/tracking/${trackCreated.link.id}/revoke`, { headers, data: {} })).status(),
      ).toBe(200);
      await trackPage.reload();
      await expect(trackPage.getByTestId('tracking-error')).toBeVisible();
      await expect(trackPage.getByTestId('tracking-error')).toContainText(/invalid, expired, or has been revoked/i);
    } finally {
      await trackContext.close();
    }
  } finally {
    await viewerContext.close();
  }
});

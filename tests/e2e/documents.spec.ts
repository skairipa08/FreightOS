import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Locator, type Page } from '@playwright/test';

const screenshots = process.env.SPRINT10_SCREENSHOTS === 'true';
test.use({ actionTimeout: 12_000, reducedMotion: 'reduce' });

async function capture(page: Page, name: string) {
  if (!screenshots) return;
  const folder = 'docs/screenshots/sprint-10';
  await mkdir(folder, { recursive: true });
  await page.screenshot({ path: `${folder}/${name}.png`, animations: 'disabled', fullPage: true });
}

async function drawOnCanvas(page: Page, canvas: Locator) {
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  expect(box).toBeTruthy();
  const startX = box!.x + 24;
  const startY = box!.y + 30;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 80, startY + 25, { steps: 6 });
  await page.mouse.move(startX + 150, startY + 10, { steps: 6 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem('freightos-account-language')) {
      localStorage.setItem('freightos-account-language', 'en');
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
});

test('Sprint 10 · Demo Workspace Documents Hub: Archive, Quarantine, OCR Review, CMR/e-CMR, 390px ePOD, Compliance, Reconciliation, Disputes, Retention, TR/EN/DE & Axe', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const apiRequests: string[] = [];
  const pageErrors: string[] = [];
  page.on('request', req => {
    if (req.url().includes('/api/v1')) {
      apiRequests.push(`${req.method()} ${req.url()}`);
    }
  });
  page.on('pageerror', err => {
    pageErrors.push(`pageerror: ${err.message}`);
  });
  page.on('console', msg => {
    if (msg.type() === 'error') {
      pageErrors.push(`console.error: ${msg.text()}`);
    }
  });

  await page.goto('/app/documents');
  await expect(page.locator('.workspace'), `Page errors: ${pageErrors.join(' | ')}`).toHaveAttribute('data-ready', 'true', { timeout: 15_000 });
  await expect(page.getByTestId('documents-hub')).toBeVisible();

  // Verify Demo/Fixture mode notice is explicitly shown
  const demoBanner = page.locator('aside.workspace-demo-banner');
  await expect(demoBanner).toBeVisible();
  await expect(demoBanner).toContainText(/Public demo/i);
  await expect(demoBanner).toContainText(/Fictional companies and sample costs/i);

  // ---------------------------------------------------------------------------
  // 1. Archive & Quarantine + Verification Source Labels
  // ---------------------------------------------------------------------------
  const archivePanel = page.getByTestId('documents-archive-panel');
  await expect(archivePanel).toBeVisible();
  await expect(archivePanel).toContainText('Demo Tractor Registration · DEMO 110');
  await expect(archivePanel).toContainText('Manual Internal Review');
  await expect(archivePanel).toContainText('Demo Driver Licence (Expiring Soon)');
  await expect(archivePanel).toContainText('Quarantined');
  await expect(archivePanel).toContainText('No Verification Source');
  await capture(page, '01-documents-archive');

  // Inspect quarantined driver licence -> download must be blocked while quarantined
  const licenceRow = archivePanel.getByRole('row').filter({ hasText: 'Demo Driver Licence (Expiring Soon)' });
  await licenceRow.getByRole('button', { name: 'Details', exact: true }).click();
  const detailDialog = page.getByRole('dialog', { name: 'Demo Driver Licence (Expiring Soon)' });
  await expect(detailDialog).toBeVisible();
  await expect(detailDialog).toContainText(/This version is quarantined/i);
  await detailDialog.getByRole('button', { name: 'Generate Secure Token & Download', exact: true }).click();
  await expect(detailDialog.getByRole('alert')).toContainText(/File cannot be downloaded or shared while quarantined/i);
  await page.keyboard.press('Escape');
  await expect(detailDialog).toHaveCount(0);

  // ---------------------------------------------------------------------------
  // 2. OCR / Extraction Review (Honest Blocked Engine + Demo Fixture + Human Gate)
  // ---------------------------------------------------------------------------
  const fuelRow = archivePanel.getByRole('row').filter({ hasText: 'Demo Fuel Invoice · Kapıkule Station' });
  await fuelRow.getByRole('button', { name: 'Details', exact: true }).click();
  const fuelDialog = page.getByRole('dialog', { name: 'Demo Fuel Invoice · Kapıkule Station' });
  await expect(fuelDialog).toBeVisible();
  const ocrPanel = fuelDialog.getByTestId('ocr-extraction-panel');
  await expect(ocrPanel).toContainText(/never create invoices or finance entries without explicit human approval/i);

  // Non-fixture OCR fails honestly when local Tesseract is unavailable
  await ocrPanel.getByRole('button', { name: 'Run Text / OCR Extraction', exact: true }).click();
  await expect(ocrPanel).toContainText('Engine Unavailable');
  await expect(ocrPanel).toContainText(/Local OCR engine .* is unavailable on this host/);

  // Explicit demo fixture extraction shows raw text, method, and NEVER fabricates confidence %
  await ocrPanel.getByRole('button', { name: 'Run Sample Invoice Extraction (Demo)', exact: true }).click();
  await expect(ocrPanel).toContainText('FUEL-2026-0099');
  await expect(ocrPanel).toContainText('(FIXTURE)');
  await expect(ocrPanel).toContainText('No engine confidence (never fabricated)');
  await capture(page, '04-ocr-review');

  // Explicit human approval gate
  await ocrPanel.getByRole('button', { name: 'Approve / Correct Fields', exact: true }).click();
  await expect(ocrPanel).toContainText('Approved');
  await expect(ocrPanel.getByRole('button', { name: 'Create Invoice from Approved Extraction', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(fuelDialog).toHaveCount(0);

  // ---------------------------------------------------------------------------
  // 3. Digital CMR / e-CMR (UNECE Art. 6, TSP Blocked, Sign & Amend Signature Isolation)
  // ---------------------------------------------------------------------------
  await page.getByTestId('docs-tab-cmr').click();
  const cmrWorkspace = page.getByTestId('cmr-workspace');
  await expect(cmrWorkspace).toBeVisible();
  await expect(cmrWorkspace).toContainText(/No qualified e-signature provider is connected/i);

  const cmrCard = cmrWorkspace.getByTestId('cmr-detail-card');
  await expect(cmrCard).toContainText('DEMO-CMR-2026-0001');
  await expect(cmrCard).toContainText('UNTC_XI_B_11_b');
  await expect(cmrCard).toContainText(/Operational Digital CMR \(No Qualified TSP\)/i);
  await expect(cmrCard).not.toContainText('Legally Valid UNECE e-CMR');
  await expect(cmrCard).toContainText('Bosphorus Assembly');
  await expect(cmrCard).toContainText('Milano Industrial Hub');

  // Sign as CONSIGNOR via SIMPLE_DRAWN (with existing CARRIER sig -> SIGNED); verify QUALIFIED_ESIGNATURE option is disabled
  await cmrCard.getByRole('button', { name: 'Sign / Approve CMR', exact: true }).click();
  const signDialog = page.getByRole('dialog', { name: 'Sign / Approve CMR' });
  await expect(signDialog).toBeVisible();
  const qualifiedOption = signDialog.locator('option[value="QUALIFIED_ESIGNATURE"]');
  await expect(qualifiedOption).toBeDisabled();
  await signDialog.getByRole('combobox', { name: 'Signer Party Role', exact: true }).selectOption('CONSIGNOR');
  await signDialog.getByLabel('Signer Name', { exact: true }).fill('M. Kaya');
  await drawOnCanvas(page, signDialog.locator('canvas'));
  await signDialog.getByRole('button', { name: 'Sign / Approve CMR', exact: true }).click();
  await expect(signDialog).toHaveCount(0);

  await expect(cmrCard).toContainText('CMR Lifecycle: Signed');
  await expect(cmrCard).toContainText(/Operational Digital CMR \(No Qualified TSP\)/i);
  await capture(page, '02-cmr-workspace');

  // Amend CMR -> creates Revision 2, and prior signatures are NOT carried forward
  await cmrCard.getByRole('button', { name: 'Amend (New Revision)', exact: true }).click();
  const amendDialog = page.getByRole('dialog', { name: 'Amend (New Revision)' });
  await expect(amendDialog).toContainText(/signatures from earlier revisions are NEVER carried forward/i);
  await amendDialog.getByLabel('Reason', { exact: true }).fill('Updated gross weight after weighbridge check');
  await amendDialog.locator('input[name="grossWeightKg"]').fill('18950');
  await amendDialog.getByRole('button', { name: 'Amend (New Revision)', exact: true }).click();
  await expect(amendDialog).toHaveCount(0);

  await expect(cmrCard).toContainText('DEMO-CMR-2026-0001 · Rev 2');
  await expect(cmrCard).toContainText('CMR Lifecycle: Amended');
  await expect(cmrCard).toContainText('No signatures on this revision yet.');

  // Auto-create a fresh CMR from trip -> verify Draft is never legally valid e-CMR
  await cmrWorkspace.getByRole('button', { name: 'Auto-Create CMR from Trip', exact: true }).click();
  const fromTripForm = cmrWorkspace.locator('form').filter({ hasText: 'Art. 5 Electronic Procedure Agreed' });
  await fromTripForm.getByRole('button', { name: 'Auto-Create CMR from Trip', exact: true }).click();
  await expect(cmrCard).toContainText('CMR Lifecycle: Draft');
  await expect(cmrCard).toContainText('Draft — Not Valid');

  // ---------------------------------------------------------------------------
  // 4. Mobile ePOD on 390x844 Viewport (Overflow, GPS Consent Guard, Separation)
  // ---------------------------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId('docs-tab-epod').click();
  const epodPanel = page.getByTestId('epod-panel');
  await expect(epodPanel).toBeVisible();
  await expect(epodPanel).toContainText(/NEVER automatically bypasses or completes the Trip status state machine/i);

  const mobileOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(mobileOverflow).toBeLessThanOrEqual(1);

  // GPS consent guard: button disabled without consent, never fabricates GPS when consented in headless browser
  await epodPanel.getByText('Notes and location', { exact: true }).click();
  const captureLocBtn = epodPanel.getByRole('button', { name: 'Capture Location', exact: true });
  await expect(captureLocBtn).toBeDisabled();
  const geoCheckbox = epodPanel.getByRole('checkbox', { name: /I consent to sharing browser geolocation/i });
  await geoCheckbox.check();
  await expect(captureLocBtn).toBeEnabled();
  await captureLocBtn.click();
  await expect(epodPanel).toContainText(/not fabricated|unavailable/i);
  await geoCheckbox.uncheck();

  // Record partial delivery with reservations & drawn signature (unified single status button group)
  await epodPanel.getByRole('button', { name: 'Partial Delivery', exact: true }).click();
  await epodPanel.getByLabel('Recipient Name', { exact: true }).fill('K. Schmidt');
  await epodPanel.getByLabel('Delivered Qty', { exact: true }).fill('20');
  await epodPanel.getByLabel('Damaged Qty', { exact: true }).fill('1');
  await epodPanel.getByLabel('Missing Qty', { exact: true }).fill('3');
  await epodPanel.getByLabel('Reservations / Damage Notes', { exact: true }).fill('3 pallets short, 1 carton crushed');
  await drawOnCanvas(page, epodPanel.locator('canvas'));
  await epodPanel.getByRole('button', { name: 'Record ePOD', exact: true }).click();

  await expect(epodPanel).toContainText('Delivery Status: Partial Delivery');
  await expect(epodPanel).toContainText('POD Verification Status: Unverified');
  await capture(page, '03-epod-mobile-390');

  const mobileOverflowAfter = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(mobileOverflowAfter).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });

  // ---------------------------------------------------------------------------
  // 5. Compliance Rules (Missing & Expiring Evaluated Against Planned Transport Date)
  // ---------------------------------------------------------------------------
  await page.getByTestId('docs-tab-compliance').click();
  const compliancePanel = page.getByTestId('compliance-rules-panel');
  await expect(compliancePanel).toBeVisible();

  const futureDate = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  await compliancePanel.getByLabel('Planned Transport Date', { exact: true }).fill(futureDate);
  await compliancePanel.getByRole('combobox', { name: 'Vehicle', exact: true }).selectOption({ label: 'DEMO 110 (TRACTOR)' });
  await compliancePanel.getByRole('combobox', { name: 'Driver', exact: true }).selectOption({ label: 'Deniz Kaya' });
  await compliancePanel.getByRole('button', { name: 'Evaluate Compliance', exact: true }).click();

  // Seeded Demo Driver Licence expires in +12 days -> valid today, EXPIRED at +20 days transport date!
  await expect(compliancePanel).toContainText('Blocked (Expired / Rejected)');
  await expect(compliancePanel).toContainText('Manual Internal Review');
  await expect(compliancePanel).toContainText('No Verification Source');
  await expect(compliancePanel).toContainText('Days from today:');
  await expect(compliancePanel).toContainText('Days at transport date:');
  await capture(page, '06-compliance-alerts');

  // ---------------------------------------------------------------------------
  // 6. Invoice Reconciliation & Wait-Time Dispute Timeline
  // ---------------------------------------------------------------------------
  await page.getByTestId('docs-tab-reconciliation').click();
  const reconSection = page.getByTestId('invoice-reconciliation-section');
  await expect(reconSection).toBeVisible();
  await expect(reconSection).toContainText('Estimated CPIE vs Actual Invoiced');
  await expect(reconSection).toContainText('Double-Count Guard Passed');
  await expect(reconSection).toContainText('Demo Energy Co. · #FUEL-2026-0091');
  await expect(reconSection).toContainText('Net Amount: 783.33');
  await expect(reconSection).toContainText('Gross Total: 940.00 EUR');

  await page.getByTestId('docs-tab-disputes').click();
  const disputeSection = page.getByTestId('wait-disputes-section');
  await expect(disputeSection).toBeVisible();
  await expect(page.getByTestId('wait-dispute-disclaimer')).toContainText('NOT a binding legal decision, escrow, or automated settlement');
  const disputeDetail = page.getByTestId('wait-dispute-detail');
  await expect(disputeDetail).toContainText('Border Crossing');
  await expect(disputeDetail).toContainText('90.00 EUR');

  // Add a non-overlapping wait event via UI and verify billable wait & claimed amount update
  await disputeDetail.getByRole('combobox', { name: 'Wait Reason', exact: true }).selectOption('UNLOADING');
  await disputeDetail.getByLabel('Note', { exact: true }).fill('München ramp unloading queue');
  await disputeDetail.getByRole('button', { name: 'Add Timeline Event', exact: true }).click();
  await expect(disputeDetail).toContainText('München ramp unloading queue');
  await expect(disputeDetail).toContainText('420 min');
  await capture(page, '05-reconciliation-disputes');

  // ---------------------------------------------------------------------------
  // 7. Retention Tab & TR / EN / DE Localization
  // ---------------------------------------------------------------------------
  await page.getByTestId('docs-tab-retention').click();
  const retentionPanel = page.getByTestId('retention-policies-panel');
  await expect(retentionPanel).toBeVisible();
  await expect(retentionPanel).toContainText('1825 days · Anonymize: 365 days');

  // Switch TR / DE / EN
  await page.getByRole('combobox', { name: 'Language' }).selectOption('tr');
  await expect(page.getByRole('heading', { name: 'Belgeler & CMR' })).toBeVisible();
  await expect(page.getByTestId('docs-tab-retention')).toContainText('KVKK Saklama & Anonimleştirme');

  await page.getByRole('combobox', { name: 'Dil' }).selectOption('de');
  await expect(page.getByRole('heading', { name: 'Dokumente & CMR' })).toBeVisible();
  await expect(page.getByTestId('docs-tab-retention')).toContainText('DSGVO-Aufbewahrung & Anonymisierung');

  await page.getByRole('combobox', { name: 'Sprache' }).selectOption('en');
  await expect(page.getByRole('heading', { name: 'Documents & CMR' })).toBeVisible();

  // Axe WCAG 2.1 AA + best-practice accessibility audit
  const axe = await new AxeBuilder({ page })
    .include('[data-testid="documents-hub"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'best-practice'])
    .analyze();
  expect(axe.violations).toEqual([]);

  // Demo mode MUST NOT issue any /api/v1 requests
  expect(apiRequests).toEqual([]);
});

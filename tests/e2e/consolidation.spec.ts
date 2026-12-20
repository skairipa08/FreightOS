import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('shared van plan, capacity conflict and two separate proofs', async ({ page }) => {
  test.setTimeout(50000);
  page.setDefaultTimeout(5500);
  await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'en'));
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto('/app/jobs');
  const panel = page.getByTestId('manifest');
  const capture = async (name: string) => {
    if (process.env.CAPTURE_115 === '1')
      await page.screenshot({ path: 'docs/screenshots/sprint-11.5/' + name + '.png', animations: 'disabled' });
  };
  const button = (name: string) => panel.getByRole('button', { name, exact: true });
  await panel.getByLabel('Motor vehicle').selectOption('75000000-0000-4000-8000-000000000114');
  for (const city of ['Bursa', 'Gemlik', 'Nilüfer'])
    await panel.getByRole('checkbox', { name: new RegExp(city) }).check();
  await button('Calculate plan').click();
  await expect(panel.getByRole('alert')).toContainText('Payload exceeded');
  await capture('01-capacity');
  await panel.getByRole('checkbox', { name: /Nilüfer/ }).uncheck();
  await button('Calculate plan').click();
  await expect(panel.locator('li')).toHaveCount(4);
  await capture('02-legs');
  const result = await new AxeBuilder({ page })
    .include('[data-testid="manifest"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect.soft(result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
  await button('Reserve capacity').click();
  await panel.getByLabel('Route, duty and loading review').fill('Synthetic dispatch check');
  await button('Confirm plan').click();
  await button('Dispatch').click();
  await button('Record pickup').click();
  await expect(panel.locator('.ml-event')).toContainText('600 kg');
  await button('Record pickup').click();
  await expect(button('Record delivery')).toBeDisabled();
  await capture('03-dispatch');
  for (const width of [1280, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect
      .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
      .toBeLessThanOrEqual(1);
  }
  for (let i = 0; i < 2; i++) {
    await panel.locator('.ml-event summary').first().click();
    const pod = panel.getByTestId('epod-panel');
    await pod.locator('[name=recipientName]').fill('Demo ' + (i + 1));
    if (i === 0) {
      await pod.locator('h3').first().scrollIntoViewIfNeeded();
      await capture('04-mobile-proof');
      expect
        .soft(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth))
        .toBeLessThanOrEqual(1);
    }
    await pod.locator('.epod-submit-bar button').click();
    await expect(button('Record delivery')).toBeEnabled();
    await button('Record delivery').click();
    if (i === 0) await expect(panel.locator('.ml-event')).toContainText('400 kg');
  }
  await button('Close trip').click();
  await expect(panel.locator('.ml-route header')).toContainText('Complete');
  await page.setViewportSize({ width: 1280, height: 940 });
  await page.getByRole('button', { name: 'Light theme', exact: true }).click();
  await panel.scrollIntoViewIfNeeded();
  await capture('05-light');
});

test('shipper publishes two package units, carrier filters and checks van fit', async ({ page }) => {
  page.setDefaultTimeout(6500);
  await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'en'));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/app/overview');
  const capture = async (name: string) => {
    if (process.env.CAPTURE_115 === '1')
      await page.screenshot({ path: 'docs/screenshots/sprint-11.5/' + name + '.png', animations: 'disabled' });
  };
  const role = page.getByRole('combobox', { name: 'Demo experience' });
  await role.selectOption('shipper');
  await page.getByRole('navigation').getByRole('link', { name: 'My listings' }).click();
  await page.getByRole('button', { name: 'New listing' }).click();
  const dialog = page.getByRole('dialog');
  const title = 'Bursa · 2 cartons';
  const date = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10) + 'T10:00';
  await dialog.getByLabel('Listing title').fill(title);
  await dialog.getByLabel('Origin country').fill('Türkiye');
  await dialog.getByLabel('Origin city').fill('Bursa');
  await dialog.getByLabel('Destination country').fill('Germany');
  await dialog.getByLabel('Destination city').fill('Dortmund');
  for (const [field, days] of [
    ['Pickup from', 4],
    ['Pickup until', 5],
    ['Delivery from', 7],
    ['Delivery until', 8],
    ['Bid deadline', 3],
  ] as const) {
    await dialog.getByLabel(field, { exact: true }).fill(date(days));
  }

  const next = dialog.getByRole('button', { name: 'Next', exact: true });
  await next.click();
  await dialog.getByLabel('Cargo category').fill('Cartons');
  await dialog.getByLabel('Description').fill('Synthetic load');
  await dialog.getByLabel('Weight (kg)').fill('200');
  await dialog.locator('[name=volumeM3]').fill('1');
  await dialog.locator('[name=mode]').selectOption('LTL');
  await dialog.locator('[name=vehicleType]').selectOption('VAN');
  await dialog.locator('[name=adr]').selectOption('no');
  await dialog.getByRole('button', { name: /Package line/ }).click();
  for (const [k, v] of Object.entries({
    q0: '2',
    kg0: '100',
    x0: '600',
    y0: '500',
    z0: '800',
    loadTime: '15',
    dropTime: '15',
  }))
    await dialog.locator('[name=' + k + ']').fill(v);
  await dialog.locator('[name=body]').selectOption('PANEL');
  await dialog.getByLabel('Allow shared capacity').check();
  await capture('06-packages');
  await next.click();
  await dialog.getByLabel('Published price').fill('105');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await dialog.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Pause', exact: true })).toBeEnabled();
  await page.keyboard.press('Escape');
  await role.selectOption('carrier');
  await page.goto('/app/marketplace');
  await page.locator('.market-filters summary').click();
  await page.locator('.market-filters [name=body]').selectOption('PANEL');
  await page.locator('.market-filters [name=mode]').selectOption('LTL');
  await page.locator('.market-filters button[type=submit]').first().click();
  await expect(page.getByRole('button', { name: title }).first()).toBeVisible();
  await capture('07-marketplace');
  await page.getByRole('button', { name: 'Smart matching', exact: true }).click();
  await page.getByLabel('Vehicle', { exact: true }).selectOption('75000000-0000-4000-8000-000000000114');
  await expect(page.locator('.matching-workspace')).toContainText(title);
  await capture('08-matching');
});

test('German small-screen comparison preserves the two-job draft', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('freightos-account-language', 'de'));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/app/jobs');
  const panel = page.getByTestId('manifest');
  await panel.getByLabel('Motorfahrzeug').selectOption('75000000-0000-4000-8000-000000000114');
  for (const city of ['Bursa', 'Gemlik']) await panel.getByRole('checkbox', { name: new RegExp(city) }).check();
  await panel.getByRole('button', { name: 'Plan berechnen' }).click();
  await panel.getByText('Mit erstem Auftrag vergleichen').click();
  await expect(panel.locator('details').first()).toContainText('Δ');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await panel.locator('details button').first().click();
  await expect(panel.locator('li')).toHaveCount(2);
  await expect(panel.locator('header select option')).toHaveCount(2);
});

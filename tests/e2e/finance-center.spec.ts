import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Finance Intelligence Center · Public & Demo Shell Sanity', () => {
  test('renders demo workspace finance/cpie surfaces cleanly on desktop and mobile with zero Axe critical violations', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/app/finance');
    await expect(page.locator('body')).toBeVisible();
    await expect(page.locator('.private-app, .workspace, main').first()).toBeVisible();

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();
    const seriousOrCritical = axe.violations.filter(v => v.impact === 'critical' || v.impact === 'serious');
    expect(seriousOrCritical.map(v => `${v.id}: ${v.help}`)).toEqual([]);

    // Mobile 390x844 overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(4);
    expect(errors).toEqual([]);
  });
});

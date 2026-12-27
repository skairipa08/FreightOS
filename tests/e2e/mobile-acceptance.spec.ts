import { expect, test } from '@playwright/test';

test.describe('Mobile & Tablet Acceptance Regressions', () => {
  test('320px compact TR/EN/DE language badge preserves full accessible options and switches locale', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });

    await page.goto('/login');
    const shortBadge = page.locator('.access-header .language-select-short');
    await expect(shortBadge).toBeVisible();
    await expect(shortBadge).toHaveText('TR');

    const select = page.locator('.access-header select');
    await expect(select.locator('option')).toHaveCount(3);
    await expect(select.locator('option').nth(0)).toHaveText('Türkçe');
    await select.selectOption('de');
    await expect(shortBadge).toHaveText('DE');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);

    await page.goto('/app/overview');
    await expect(page.locator('.private-app[data-ready=true]')).toBeVisible();
    await expect(page.locator('.app-tools .language-select-short')).toHaveText('DE');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  });

  test('sidebar footer does not obscure navigation links at 1024x768, 1280x800 and 844x390 landscape', async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    for (const vp of [
      { width: 1024, height: 768 },
      { width: 1280, height: 800 },
      { width: 844, height: 390 },
    ]) {
      await page.setViewportSize(vp);
      await page.goto('/app/overview');
      await expect(page.locator('.private-app[data-ready=true]')).toBeVisible();
      const layout = await page.evaluate(() => {
        const nav = document.querySelector('.side-nav');
        const footer = document.querySelector('.side-bottom');
        const switcher = document.querySelector('.sidebar .workspace-switch');
        const navRect = nav?.getBoundingClientRect();
        const swRect = switcher?.getBoundingClientRect();
        const ftRect = footer?.getBoundingClientRect();
        return {
          navOverflowY: nav ? getComputedStyle(nav).overflowY : '',
          navBottom: navRect?.bottom ?? 0,
          swTop: swRect?.height ? swRect.top : null,
          ftTop: ftRect?.top ?? 0,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(layout.overflowX, `${vp.width}x${vp.height} overflowX`).toBeLessThanOrEqual(1);
      expect(['auto', 'scroll'], `${vp.width}x${vp.height} nav overflowY`).toContain(layout.navOverflowY);
      if (layout.swTop !== null) {
        expect(layout.navBottom, `${vp.width}x${vp.height} nav must not overlap workspace switcher`).toBeLessThanOrEqual(layout.swTop + 1);
      }
      expect(layout.navBottom, `${vp.width}x${vp.height} nav must not overlap footer`).toBeLessThanOrEqual(layout.ftTop + 1);

      // Verify scrolling reaches the last navigation item without obstruction.
      await page.evaluate(() => {
        const nav = document.querySelector('.side-nav');
        if (nav) nav.scrollTop = nav.scrollHeight;
      });
      const lastItemVisible = await page.evaluate(() => {
        const nav = document.querySelector('.side-nav');
        const items = nav?.querySelectorAll('a, button');
        const last = items?.[items.length - 1];
        if (!nav || !last) return false;
        const nr = nav.getBoundingClientRect();
        const lr = last.getBoundingClientRect();
        return lr.bottom <= nr.bottom + 2 && lr.top >= nr.top - 2;
      });
      expect(lastItemVisible, `${vp.width}x${vp.height} last sidebar item must be reachable by scrolling`).toBe(true);
    }
  });

  test('iPad portrait, landscape and split-view widths render without horizontal overflow', async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    for (const vp of [
      { width: 768, height: 1024 },
      { width: 507, height: 1024 },
      { width: 320, height: 1024 },
      { width: 1024, height: 768 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ['/app/overview', '/app/marketplace', '/app/documents']) {
        await page.goto(route);
        await expect(page.locator('.private-app[data-ready=true]')).toBeVisible();
        const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(ov, `${vp.width}x${vp.height} ${route}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('documents CMR and Disputes tabs stay overflow-free at 320px and 390px', async ({ page }) => {
    await page.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    for (const vp of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(vp);
      await page.goto('/app/documents');
      await expect(page.locator('.private-app[data-ready=true]')).toBeVisible();
      for (const tab of ['archive', 'cmr', 'epod', 'compliance', 'reconciliation', 'disputes', 'retention']) {
        await page.getByTestId(`docs-tab-${tab}`).click();
        await expect(page.getByTestId(`docs-tab-${tab}`)).toHaveAttribute('aria-selected', 'true');
        await expect(page.getByRole('tabpanel')).toHaveAttribute('id', `docs-panel-${tab}`);
        const ov = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(ov, `${vp.width} ${tab}`).toBeLessThanOrEqual(1);
      }
    }
  });

  test('documents hub implements accessible WAI-ARIA tablist keyboard navigation', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    await page.goto('/app/documents');
    await expect(page.locator('.private-app[data-ready=true]')).toBeVisible();
    const tablist = page.getByRole('tablist');
    await expect(tablist).toBeVisible();
    const archiveTab = page.getByTestId('docs-tab-archive');
    await expect(archiveTab).toHaveAttribute('role', 'tab');
    await expect(archiveTab).toHaveAttribute('aria-selected', 'true');
    await archiveTab.focus();
    await page.keyboard.press('ArrowRight');
    const cmrTab = page.getByTestId('docs-tab-cmr');
    await expect(cmrTab).toBeFocused();
    await expect(cmrTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'docs-tab-cmr');
    await page.keyboard.press('End');
    const retentionTab = page.getByTestId('docs-tab-retention');
    await expect(retentionTab).toBeFocused();
    await expect(retentionTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Home');
    await expect(archiveTab).toBeFocused();
    await expect(archiveTab).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('ArrowLeft');
    await expect(retentionTab).toBeFocused();
    await expect(retentionTab).toHaveAttribute('aria-selected', 'true');
  });

  test('command palette localizes empty state and respects Turkish case folding', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    await page.goto('/app/overview');
    await expect(page.locator('.private-app[data-ready=true]')).toBeVisible();

    await page.locator('.workspace-search').click();
    const input = page.locator('.workspace-palette input');
    await input.fill('İŞLERİ');
    await expect(page.locator('.workspace-palette > button:not(.close)').first()).toBeVisible();

    await input.fill('zzzzzznonexistent');
    await expect(page.locator('.palette-empty')).toHaveText('Eşleşen sayfa bulunamadı.');
    await page.locator('.workspace-palette .close').click();
  });

  test('pricing page handles unavailable API cleanly without staying stuck loading', async ({ page }) => {
    await page.route('**/api/v1/billing/pricing', route => route.abort('failed'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/pricing');
    await expect(page.getByRole('button', { name: /Yeniden dene|Retry/i })).toBeVisible({ timeout: 10_000 });
  });
});

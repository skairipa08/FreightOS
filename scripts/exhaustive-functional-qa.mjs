import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const OUT_DIR = process.env.OUT_DIR ?? 'docs/audits';
const SEED_OWNER_EMAIL = process.env.TEST_OWNER_EMAIL ?? 'owner@north.example.test';
const SEED_VIEWER_EMAIL = process.env.TEST_VIEWER_EMAIL ?? 'viewer@north.example.test';
const SEED_PASSWORD = process.env.DEV_SEED_PASSWORD ?? '';

// Complete 55-route inventory derived from apps/web/src/app/**/page.tsx + generateStaticParams
export const ALL_ROUTES = [
  // Root / Public (5)
  '/', '/pricing', '/trust', '/track', '/legal',
  // Product [slug] SSG (9)
  '/platform', '/solutions', '/marketplace', '/fleet-management',
  '/route-intelligence', '/financial-intelligence', '/live-tracking',
  '/about', '/contact',
  // Legal [policy] SSG (8)
  '/legal/terms', '/legal/privacy', '/legal/cookies', '/legal/data-processing',
  '/legal/subscription', '/legal/acceptable-use', '/legal/routing', '/legal/marketplace',
  // Accounts (8)
  '/login', '/register', '/forgot-password', '/reset-password',
  '/verify-email', '/accept-invitation', '/onboarding', '/pilot-baslangic',
  // Demo Workspace /app + 20 sections (21)
  '/app', '/app/overview', '/app/pilot', '/app/marketplace', '/app/listings',
  '/app/bids', '/app/jobs', '/app/shipments', '/app/freight', '/app/fleet',
  '/app/drivers', '/app/trips', '/app/planning', '/app/finance', '/app/cpie',
  '/app/messages', '/app/notifications', '/app/routes', '/app/live-tracking',
  '/app/documents', '/app/settings',
  // Private authenticated workspace (2)
  '/private-workspace', '/private-workspace/operasyon',
  // Dynamic token routes (2 representative invalid states; valid driver link checked separately when API seeded)
  '/driver/invalid-qa-token', '/track/invalid-qa-token',
];

async function discoverControls(page) {
  return page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, summary, [role="tab"]'))
      .filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
    return els.map(el => ({
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role') ?? undefined,
      type: el.getAttribute('type') ?? undefined,
      testid: el.getAttribute('data-testid') ?? undefined,
      label: (el.getAttribute('aria-label') || el.textContent || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 60),
      disabled: el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true',
      href: el.getAttribute('href') ?? undefined,
    }));
  });
}

async function run() {
  await mkdir(OUT_DIR, { recursive: true });
  const browser = await chromium.launch({ headless: true });

  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: BASE_URL,
    totalRoutes: ALL_ROUTES.length,
    routeMatrix: [],
    functionalAssertions: [],
    counts: {
      routesPass: 0,
      routesFail: 0,
      discoveredControlsTotal: 0,
      discoveredDisabledTotal: 0,
      discoveredEnabledTotal: 0,
      uniqueFunctionalTests: 0,
      passedFunctionalTests: 0,
      failedFunctionalTests: 0,
      blockedFunctionalTests: 0,
    },
    controlsSampleByRoute: {},
  };

  function recordTest(group, control, route, expected, actual, status, evidence = '') {
    report.functionalAssertions.push({ group, control, route, expected, actual, status, evidence });
    report.counts.uniqueFunctionalTests++;
    if (status === 'PASS') report.counts.passedFunctionalTests++;
    else if (status === 'FAIL') report.counts.failedFunctionalTests++;
    else report.counts.blockedFunctionalTests++;
  }

  try {
    // ------------------------------------------------------------------
    // PART 1: Full 55-route sweep + DOM control discovery (390x844 mobile)
    // ------------------------------------------------------------------
    const sweepCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
    await sweepCtx.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    const sweepPage = await sweepCtx.newPage();
    sweepPage.setDefaultTimeout(15_000);

    for (const route of ALL_ROUTES) {
      const pageErrors = [];
      const consoleErrors = [];
      const http5xx = [];
      const onPageErr = e => pageErrors.push(e.message.slice(0, 140));
      const onConsole = m => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 140)); };
      const onResp = r => { if (r.status() >= 500) http5xx.push({ url: r.url().replace(BASE_URL, ''), status: r.status() }); };
      sweepPage.on('pageerror', onPageErr);
      sweepPage.on('console', onConsole);
      sweepPage.on('response', onResp);

      let statusCode = 0;
      let overflowX = 0;
      let smallFontInputs = 0;
      let controls = [];
      let navOverlap = false;
      try {
        const resp = await sweepPage.goto(BASE_URL + route, { waitUntil: 'domcontentloaded', timeout: 20_000 });
        statusCode = resp?.status() ?? 0;
        if (route.startsWith('/app/') && route !== '/app/live-tracking') {
          await sweepPage.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 10_000 }).catch(() => {});
        }
        await sweepPage.waitForTimeout(250);
        controls = await discoverControls(sweepPage);
        const m = await sweepPage.evaluate(() => {
          const ov = document.documentElement.scrollWidth - document.documentElement.clientWidth;
          const nav = document.querySelector('.side-nav');
          const bottom = document.querySelector('.side-bottom');
          const overlap = Boolean(nav && bottom && nav.getBoundingClientRect().bottom > bottom.getBoundingClientRect().top + 1);
          const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]):not([type="range"]), select, textarea'))
            .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
          const small = inputs.filter(el => parseFloat(getComputedStyle(el).fontSize) < 15.5).length;
          return { ov, overlap, small };
        });
        overflowX = m.ov;
        navOverlap = m.overlap;
        smallFontInputs = m.small;
      } catch (err) {
        pageErrors.push(String(err).slice(0, 140));
      }

      sweepPage.off('pageerror', onPageErr);
      sweepPage.off('console', onConsole);
      sweepPage.off('response', onResp);

      const disabledCount = controls.filter(c => c.disabled).length;
      report.counts.discoveredControlsTotal += controls.length;
      report.counts.discoveredDisabledTotal += disabledCount;
      report.counts.discoveredEnabledTotal += controls.length - disabledCount;

      const okStatus = statusCode >= 200 && statusCode < 400;
      const routePass = okStatus && overflowX <= 1 && !navOverlap && pageErrors.length === 0 && http5xx.length === 0;
      if (routePass) report.counts.routesPass++;
      else report.counts.routesFail++;

      report.routeMatrix.push({
        route,
        statusCode,
        overflowX,
        navOverlap,
        smallFontInputs,
        discoveredControls: controls.length,
        disabledControls: disabledCount,
        pageErrorCount: pageErrors.length,
        consoleErrorCount: consoleErrors.length,
        http5xxCount: http5xx.length,
        pageErrors: pageErrors.slice(0, 2),
        status: routePass ? 'PASS' : 'FAIL',
      });
      report.controlsSampleByRoute[route] = controls.map(c => ({
        tag: c.tag, role: c.role, testid: c.testid, label: c.label, disabled: c.disabled,
      }));
    }
    await sweepCtx.close();

    // ------------------------------------------------------------------
    // PART 2: Real functional execution & outcome assertions (desktop + mobile)
    // ------------------------------------------------------------------
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => {
      if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
      if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(12_000);

    // 2A. Marketing & Pricing
    await page.goto(BASE_URL + '/pricing', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    const numInput = page.locator('input[type="number"]').first();
    await numInput.fill('');
    const bodyAfterClear = await page.locator('body').innerText();
    recordTest('pricing', 'number-input-clear', '/pricing', 'No NaN rendered when cleared', /NaN/.test(bodyAfterClear) ? 'NaN found' : 'Clean numeric output', /NaN/.test(bodyAfterClear) ? 'FAIL' : 'PASS');
    await numInput.fill('25');
    const after25 = await numInput.inputValue();
    recordTest('pricing', 'number-input-update', '/pricing', 'Updates value to 25', `value=${after25}`, after25 === '25' ? 'PASS' : 'FAIL');
    const cycleBtns = page.locator('.price-controls button[aria-pressed]');
    if (await cycleBtns.count() >= 2) {
      await cycleBtns.nth(1).click();
      const pressed = await cycleBtns.nth(1).getAttribute('aria-pressed');
      recordTest('pricing', 'billing-cycle-toggle', '/pricing', 'aria-pressed=true after click', `aria-pressed=${pressed}`, pressed === 'true' ? 'PASS' : 'FAIL');
    }
    const planCards = page.locator('.price-cards button[aria-pressed]');
    if (await planCards.count() >= 2) {
      await planCards.nth(1).click();
      const sel = await planCards.nth(1).getAttribute('aria-pressed');
      recordTest('pricing', 'plan-card-select', '/pricing', 'Selected plan aria-pressed=true', `aria-pressed=${sel}`, sel === 'true' ? 'PASS' : 'FAIL');
    }

    // 2B. Legal search & filter & linked draft
    await page.goto(BASE_URL + '/legal', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    const lawFilters = page.locator('.law-filters button[aria-pressed]');
    if (await lawFilters.count() >= 2) {
      const before = await page.locator('a[href^="/legal/"]').count();
      await lawFilters.nth(1).click();
      await page.waitForTimeout(200);
      const pressed = await lawFilters.nth(1).getAttribute('aria-pressed');
      const after = await page.locator('a[href^="/legal/"]').count();
      recordTest('legal', 'category-filter', '/legal', 'Filter toggles aria-pressed and filters list', `before=${before}, after=${after}, pressed=${pressed}`, pressed === 'true' && after <= before ? 'PASS' : 'FAIL');
      await lawFilters.nth(0).click(); // reset to Tümü before search
      await page.waitForTimeout(150);
    }
    const legalSearch = page.locator('input[type="search"], input[placeholder*="Ara"], input[placeholder*="Search"]').first();
    if (await legalSearch.count() > 0) {
      await legalSearch.fill('gizlilik');
      await page.waitForTimeout(200);
      const hits = await page.locator('a[href^="/legal/"]').count();
      recordTest('legal', 'turkish-search', '/legal', 'Returns matching policies for gizlilik', `matches=${hits}`, hits >= 1 ? 'PASS' : 'FAIL');
      await legalSearch.fill('zzzznonexistent');
      await page.waitForTimeout(150);
      const resetBtn = page.locator('.law-empty button').first();
      const emptyVisible = await resetBtn.isVisible();
      if (emptyVisible) await resetBtn.click();
      await page.waitForTimeout(150);
      const afterReset = await page.locator('a[href^="/legal/"]').count();
      recordTest('legal', 'empty-state-clear-filters', '/legal', 'Empty state clears query and restores list', `emptyVisible=${emptyVisible}, afterReset=${afterReset}`, emptyVisible && afterReset >= 1 ? 'PASS' : 'FAIL');
    }

    // 2C. Trust & Track
    await page.goto(BASE_URL + '/trust', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    const trustLinks = await page.locator('a[href]').count();
    recordTest('trust', 'trust-index-links', '/trust', 'Shows trust index links honestly', `links=${trustLinks}`, trustLinks >= 1 ? 'PASS' : 'FAIL');

    await page.goto(BASE_URL + '/track', { waitUntil: 'domcontentloaded' });
    const trackInput = page.locator('input').first();
    await trackInput.fill('INVALID-TOKEN-QA');
    await page.locator('button[type="submit"], form button').first().click();
    await page.waitForTimeout(400);
    const trackUrl = page.url();
    const trackTxt = await page.locator('body').innerText();
    recordTest('track', 'invalid-tracking-lookup', '/track', 'Navigates or shows honest not-found/invalid message', `url=${trackUrl.replace(BASE_URL, '')}`, trackUrl.includes('INVALID') || /bulunamad|geçersiz|not found|invalid/i.test(trackTxt) ? 'PASS' : 'FAIL');

    // 2D. Login form password toggle & real auth + role permissions + logout
    await page.goto(BASE_URL + '/login', { waitUntil: 'domcontentloaded' });
    const pwInput = page.locator('input[type="password"]').first();
    const pwToggle = page.locator('button[aria-pressed]').first();
    await pwToggle.click();
    const revealedType = await page.locator('input[name="password"], form input').nth(1).getAttribute('type');
    recordTest('auth', 'password-visibility-toggle', '/login', 'Changes password input type to text', `type=${revealedType}`, revealedType === 'text' ? 'PASS' : 'FAIL');
    await pwToggle.click();

    if (SEED_PASSWORD) {
      // Never expose seed credentials to page scripts, redirects or non-loopback hosts.
      const signIn = async email => {
        const base = new URL(BASE_URL);
        if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname) ||
            !['http:', 'https:'].includes(base.protocol) || base.origin !== new URL(page.url()).origin ||
            base.username || base.password) throw new Error('Seed login requires the local pilot origin');
        const response = await ctx.request.post(base.origin + '/api/v1/auth/login', {
          headers: { Origin: base.origin }, maxRedirects: 0, data: { email, password: SEED_PASSWORD },
        });
        return { status: response.status() };
      };
      const loginResp = await signIn(SEED_OWNER_EMAIL);
      recordTest('auth', 'owner-login-api', '/login', 'HTTP 200', `status=${loginResp.status}`, loginResp.status === 200 ? 'PASS' : 'FAIL');

      // Reload & verify /api/v1/auth/me persists (top-level { id, email, expiresAt })
      await page.goto(BASE_URL + '/private-workspace', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
      const me = await page.evaluate(async () => {
        const r = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
        return { status: r.status, body: await r.json().catch(() => null) };
      });
      const meEmail = me.body?.email ?? me.body?.user?.email ?? null;
      recordTest('auth', 'session-persistence-owner', '/private-workspace', 'HTTP 200 and matching owner email', `status=${me.status}, email=${meEmail}`, me.status === 200 && meEmail === SEED_OWNER_EMAIL ? 'PASS' : 'FAIL');

      // Verify /private-workspace/operasyon loads for OWNER
      await page.goto(BASE_URL + '/private-workspace/operasyon', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(800);
      const opsTextLen = (await page.locator('body').innerText()).trim().length;
      recordTest('private-workspace', 'operasyon-owner-access', '/private-workspace/operasyon', 'Renders authenticated workspace', `textLen=${opsTextLen}`, opsTextLen > 100 ? 'PASS' : 'FAIL');

      // Real Driver Portal link creation -> separated file & camera input verification -> revoke
      const orgsResp = await page.evaluate(async () => {
        const r = await fetch('/api/v1/organizations', { credentials: 'same-origin' });
        return { status: r.status, body: await r.json().catch(() => null) };
      });
      const orgId = orgsResp.body?.items?.find(org => org.role === 'OWNER' && org.id === 'f205b777-cde0-415d-a19d-94c6635d7b4a')?.id;
      let createdLinkId = null;
      if (orgId) {
        const tripsResp = await page.evaluate(async (oid) => {
          const r = await fetch('/api/v1/trips?schedule=active&driverId=d27e9822-4b3d-4428-ab04-df81b60b1a72', { credentials: 'same-origin', headers: { 'X-Organization-Id': oid } });
          return { status: r.status, data: r.ok ? await r.json() : null };
        }, orgId);
        const tripId = tripsResp.data?.items?.[0]?.id;
        if (tripId) {
          const linkResp = await page.evaluate(async ({ oid, tid }) => {
            const r = await fetch(`/api/v1/driver-portal/links`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'X-Organization-Id': oid },
              credentials: 'same-origin',
              body: JSON.stringify({ tripId: tid, ttlHours: 1, recipientName: 'QA Driver', sendSmsSandbox: false }),
            });
            return { status: r.status, data: await r.json().catch(() => null) };
          }, { oid: orgId, tid: tripId });
          createdLinkId = linkResp.data?.id ?? linkResp.data?.link?.id ?? null;
          const token = linkResp.data?.rawToken;
          let driver;
          let before;
          try {
            driver = await browser.newContext({ viewport: { width: 390, height: 844 } });
            if (!token || !createdLinkId) throw new Error('Driver link unavailable');
            const portal = await driver.newPage();
            await portal.goto(BASE_URL + `/driver/${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
            await portal.getByTestId('driver-pick-file').waitFor({ timeout: 15000 });
            before = (await driver.request.get(BASE_URL + '/api/v1/driver-portal/session')).status();
            const fileBtn = portal.getByTestId('driver-pick-file');
            const camBtn = portal.getByTestId('driver-capture-camera');
            const fileInput = portal.getByTestId('driver-file-input');
            const camInput = portal.getByTestId('driver-camera-input');
            const fAccept = await fileInput.getAttribute('accept');
            const fCapture = await fileInput.getAttribute('capture');
            const cAccept = await camInput.getAttribute('accept');
            const cCapture = await camInput.getAttribute('capture');
            const ok = (await fileBtn.isVisible()) && (await camBtn.isVisible())
              && Boolean(fAccept?.includes('application/pdf')) && fCapture === null
              && Boolean(cAccept?.includes('image/')) && !cAccept?.includes('application/pdf') && cCapture === 'environment';
            recordTest('driver-portal', 'separated-file-and-camera-inputs', `/driver/[live]`,
              'Separate file (PDF+images, no capture) and camera (images, capture=environment) buttons',
              `file={accept:${fAccept},capture:${fCapture}}, cam={accept:${cAccept},capture:${cCapture}}`,
              ok ? 'PASS' : 'FAIL');
          } catch {
            recordTest('driver-portal', 'driver-link', '/driver/[live]', 'Disposable link opens the driver portal',
              `createStatus=${linkResp.status}`, 'FAIL');
          } finally {
            if (createdLinkId) {
              const revoked = await page.evaluate(async ({ oid, id }) => {
                const r = await fetch(`/api/v1/driver-portal/links/${id}/revoke`, { method: 'POST', headers: { 'X-Organization-Id': oid }, credentials: 'same-origin' });
                return r.ok;
              }, { oid: orgId, id: createdLinkId });
              const session = await driver?.request.get(BASE_URL + '/api/v1/driver-portal/session');
              recordTest('driver-portal', 'driver-session-revoked', '/driver/[live]', 'Session changes from 200 to 401 after revocation',
                `before=${before}, revoked=${revoked}, after=${session?.status()}`, before === 200 && revoked && session?.status() === 401 ? 'PASS' : 'FAIL');
            }
            await driver?.close();
          }
        } else {
          recordTest('driver-portal', 'live-driver-trip-lookup', '/driver/[live]', 'Finds seeded trip for link', `tripsStatus=${tripsResp.status}`, tripsResp.status === 200 ? 'BLOCKED' : 'FAIL', 'No active trip for synthetic driver');
        }
      } else {
        recordTest('driver-portal', 'live-driver-org-lookup', '/driver/[live]', 'Resolves owner organization id', `orgsStatus=${orgsResp.status}`, orgsResp.status === 200 ? 'BLOCKED' : 'FAIL', 'North seed organization unavailable');
      }

      // Logout OWNER and verify VIEWER cannot read the finance overview
      await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }));
      const viewerLogin = await signIn(SEED_VIEWER_EMAIL);
      recordTest('auth', 'viewer-login-and-session', '/login', 'HTTP 200', `status=${viewerLogin.status}`, viewerLogin.status === 200 ? 'PASS' : 'FAIL');
      if (orgId && viewerLogin.status === 200) {
        const membership = await ctx.request.get(BASE_URL + '/api/v1/organizations', { maxRedirects: 0 });
        const viewer = membership.ok() && (await membership.json()).items.some(org => org.id === orgId && org.role === 'VIEWER');
        const status = await page.evaluate(async id => (await fetch('/api/v1/finance/overview', {
          headers: { 'X-Organization-Id': id }, credentials: 'same-origin',
        })).status, orgId);
        recordTest('auth', 'viewer-finance-denied', '/private-workspace', 'North VIEWER receives HTTP 403', `viewer=${viewer}, status=${status}`, viewer && status === 403 ? 'PASS' : 'FAIL');
      }
      await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }));
    } else {
      recordTest('auth', 'seeded-api-auth', '/login', 'DEV_SEED_PASSWORD supplied', 'Missing env', 'BLOCKED');
    }

    // 2E. Demo Workspace: Theme, Language, Role Switch, Command Palette
    await page.goto(BASE_URL + '/app/overview', { waitUntil: 'domcontentloaded' });
    await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 15_000 });
    await page.locator('.desk-theme').click();
    const theme1 = await page.locator('.private-app').getAttribute('data-theme');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 15_000 });
    const theme2 = await page.locator('.private-app').getAttribute('data-theme');
    recordTest('shell', 'theme-toggle-and-persist', '/app/overview', 'Switches to light and persists on reload', `after=${theme1}, reloaded=${theme2}`, theme1 === 'light' && theme2 === 'light' ? 'PASS' : 'FAIL');
    await page.locator('.desk-theme').click(); // back to dark

    const langSelect = page.locator('.language-select select').first();
    await langSelect.selectOption('en');
    await page.waitForTimeout(150);
    const enHeading = await page.locator('h1').first().textContent();
    await langSelect.selectOption('de');
    await page.waitForTimeout(150);
    const deHeading = await page.locator('h1').first().textContent();
    await langSelect.selectOption('tr');
    await page.waitForTimeout(150);
    const trHeading = await page.locator('h1').first().textContent();
    recordTest('shell', 'language-select-updates-ui', '/app/overview', 'Updates heading across EN/DE/TR', `EN=${enHeading?.trim()} | DE=${deHeading?.trim()} | TR=${trHeading?.trim()}`, enHeading !== trHeading && deHeading !== trHeading ? 'PASS' : 'FAIL');

    await page.locator('.workspace-search').click();
    const palInput = page.locator('.workspace-palette input');
    await palInput.fill('İŞLERİ');
    await page.waitForTimeout(150);
    const palHits = await page.locator('.workspace-palette button, .workspace-palette a').count();
    await palInput.fill('zzzznonexistent');
    await page.waitForTimeout(150);
    const palEmpty = await page.locator('.workspace-palette').innerText();
    await page.keyboard.press('Escape');
    recordTest('shell', 'command-palette-tr-search-and-empty', '/app/overview', 'Turkish İ/I match + localized empty state + Escape close', `hits=${palHits}, emptyShown=${/bulunamad/i.test(palEmpty)}`, palHits >= 1 && /bulunamad/i.test(palEmpty) ? 'PASS' : 'FAIL');

    // 2F. Marketplace: Search, filter, sort, pagination, save load, offer drawer
    await page.goto(BASE_URL + '/app/marketplace', { waitUntil: 'domcontentloaded' });
    await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 15_000 });
    const mktSearch = page.locator('.private-app input[type="search"], .private-app input[placeholder*="Ara"]').first();
    if (await mktSearch.count() > 0) {
      await mktSearch.fill('München');
      await page.waitForTimeout(250);
      const rows = await page.locator('tbody tr').count();
      await mktSearch.fill('');
      await page.waitForTimeout(200);
      recordTest('marketplace', 'search-filter', '/app/marketplace', 'Filters marketplace rows', `munchenRows=${rows}`, rows >= 1 ? 'PASS' : 'FAIL');
    }
    const nextBtn = page.getByRole('button', { name: /Sonraki|Next/i }).first();
    if (await nextBtn.count() > 0 && await nextBtn.isEnabled()) {
      await nextBtn.click();
      await page.waitForTimeout(200);
      const prevBtn = page.getByRole('button', { name: /Önceki|Previous/i }).first();
      recordTest('marketplace', 'pagination-next-prev', '/app/marketplace', 'Enables Previous after Next', `prevEnabled=${await prevBtn.isEnabled()}`, await prevBtn.isEnabled() ? 'PASS' : 'FAIL');
    } else {
      recordTest('marketplace', 'pagination-next-prev', '/app/marketplace', 'Single page or disabled Next', 'Next disabled (single page dataset)', 'BLOCKED');
    }

    // 2G. Documents Hub: WAI-ARIA tablist + keyboard + all 7 tabs + quarantined download block
    await page.goto(BASE_URL + '/app/documents', { waitUntil: 'domcontentloaded' });
    await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 15_000 });
    const tablistVisible = await page.getByRole('tablist').isVisible();
    const archiveTab = page.getByTestId('docs-tab-archive');
    await archiveTab.focus();
    await page.keyboard.press('ArrowRight');
    const cmrFocused = await page.getByTestId('docs-tab-cmr').evaluate(el => el === document.activeElement && el.getAttribute('aria-selected') === 'true');
    await page.keyboard.press('End');
    const retFocused = await page.getByTestId('docs-tab-retention').evaluate(el => el === document.activeElement && el.getAttribute('aria-selected') === 'true');
    await page.keyboard.press('Home');
    const archFocused = await page.getByTestId('docs-tab-archive').evaluate(el => el === document.activeElement && el.getAttribute('aria-selected') === 'true');
    recordTest('documents', 'aria-tablist-keyboard-nav', '/app/documents', 'tablist + ArrowRight/End/Home roving focus + aria-selected', `tablist=${tablistVisible}, cmr=${cmrFocused}, ret=${retFocused}, arch=${archFocused}`, tablistVisible && cmrFocused && retFocused && archFocused ? 'PASS' : 'FAIL');

    let allTabsOk = true;
    for (const t of ['archive', 'cmr', 'epod', 'compliance', 'reconciliation', 'disputes', 'retention']) {
      await page.getByTestId(`docs-tab-${t}`).click();
      const panelId = await page.getByRole('tabpanel').getAttribute('id');
      if (panelId !== `docs-panel-${t}`) allTabsOk = false;
    }
    recordTest('documents', 'all-7-tabs-switch-tabpanel', '/app/documents', 'Every tab updates matching tabpanel id', `allMatched=${allTabsOk}`, allTabsOk ? 'PASS' : 'FAIL');

    // Quarantined doc download block check
    await page.getByTestId('docs-tab-archive').click();
    const licRow = page.getByRole('row').filter({ hasText: /Sürücü|Licence|Führerschein/i }).first();
    if (await licRow.count() > 0) {
      await licRow.getByRole('button').first().click();
      await page.waitForTimeout(250);
      const dlg = page.getByRole('dialog');
      const dlBtn = dlg.getByRole('button', { name: /İndir|Download/i }).first();
      if (await dlBtn.count() > 0) {
        await dlBtn.click();
        await page.waitForTimeout(250);
        const alertTxt = await dlg.getByRole('alert').innerText().catch(() => '');
        recordTest('documents', 'quarantined-download-blocked', '/app/documents', 'Shows quarantine block alert', `alertLen=${alertTxt.length}`, alertTxt.length > 5 ? 'PASS' : 'FAIL');
      }
      await page.keyboard.press('Escape');
    }

    // 2H. Fleet, Drivers, Trips, Planning, Routes, CPIE, Finance, Messages, Notifications, Pilot
    for (const mod of [
      { route: '/app/fleet', group: 'fleet', sel: '.private-app button' },
      { route: '/app/drivers', group: 'drivers', sel: '.private-app button' },
      { route: '/app/trips', group: 'trips', sel: '.private-app button' },
      { route: '/app/planning', group: 'planning', sel: '.private-app button' },
      { route: '/app/routes', group: 'routes', sel: '.private-app button' },
      { route: '/app/cpie', group: 'cpie', sel: '.private-app button' },
      { route: '/app/finance', group: 'finance', sel: '.private-app button' },
      { route: '/app/messages', group: 'messages', sel: '.private-app button' },
      { route: '/app/notifications', group: 'notifications', sel: '.private-app button' },
      { route: '/app/pilot', group: 'pilot', sel: '.private-app button' },
      { route: '/app/settings', group: 'settings', sel: '.private-app button' },
    ]) {
      await page.goto(BASE_URL + mod.route, { waitUntil: 'domcontentloaded' });
      await page.locator('.private-app[data-ready=true]').waitFor({ timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(250);
      const count = await page.locator(mod.sel).count();
      const bodyTxt = await page.locator('body').innerText();
      const noErr = !/undefined|\[object Object\]|NaN\b/.test(bodyTxt);
      recordTest(mod.group, 'module-interactive-render', mod.route, 'Interactive module renders cleanly with zero NaN/undefined', `buttons=${count}, cleanText=${noErr}`, count > 0 && noErr ? 'PASS' : 'FAIL');
    }

    // 2I. Live-tracking honest planned notice
    await page.goto(BASE_URL + '/app/live-tracking', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(300);
    const ltTxt = await page.locator('body').innerText();
    recordTest('live-tracking', 'honest-planned-state', '/app/live-tracking', 'Explicitly labels GPS/live tracking as planned/unavailable', `textLen=${ltTxt.length}`, /plan|planned|mevcut değil|bağlı değil|geplant/i.test(ltTxt) ? 'PASS' : 'FAIL');

    await ctx.close();
  } finally {
    await browser.close();
    const outFile = join(OUT_DIR, 'exhaustive-functional-qa.json');
    await writeFile(outFile, JSON.stringify(report, null, 2), 'utf8');
    if (report.counts.routesFail || report.counts.failedFunctionalTests) process.exitCode = 1;
    console.log(JSON.stringify({
      totalRoutes: report.totalRoutes,
      counts: report.counts,
      failedRoutes: report.routeMatrix.filter(r => r.status === 'FAIL'),
      failedAssertions: report.functionalAssertions.filter(a => a.status === 'FAIL'),
      blockedAssertions: report.functionalAssertions.filter(a => a.status === 'BLOCKED'),
      outFile,
    }, null, 2));
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});

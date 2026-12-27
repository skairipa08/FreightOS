import { spawn, spawnSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('@playwright/test');

const AVD_NAME = process.env.AVD_NAME ?? process.argv.slice(2).find(a => !a.startsWith('-')) ?? 'small_phone';
const SDK_ROOT = process.env.ANDROID_SDK_ROOT ?? process.env.ANDROID_HOME ?? '';
if (!SDK_ROOT) {
  throw new Error('ANDROID_SDK_ROOT or ANDROID_HOME must be set.');
}
const ADB = join(SDK_ROOT, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const EMULATOR = join(SDK_ROOT, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator');
if (!existsSync(ADB) || !existsSync(EMULATOR)) {
  throw new Error(`Missing adb/emulator under ${SDK_ROOT}`);
}

const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';
const LOCAL_PORT = Number(new URL(BASE_URL).port || '80');
const CDP_PORT = Number(process.env.CDP_PORT ?? '9222');
const OUT_DIR = process.env.OUT_DIR ?? 'docs/audits';
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR ?? join(OUT_DIR, 'android-screenshots', AVD_NAME);
const SEED_EMAIL = process.env.TEST_SEED_EMAIL ?? 'owner@north.example.test';
const SEED_PASSWORD = process.env.DEV_SEED_PASSWORD ?? '';
const TAKE_SHOTS = process.env.NO_SCREENSHOTS !== '1';
const BOOT_TIMEOUT_MS = Number(process.env.BOOT_TIMEOUT_MS ?? '180000');

const DEMO_ROUTES = process.env.FULL_ROUTES === '1'
  ? [
      '/', '/pricing', '/trust', '/track', '/legal',
      '/platform', '/solutions', '/marketplace', '/fleet-management',
      '/route-intelligence', '/financial-intelligence', '/live-tracking',
      '/about', '/contact',
      '/legal/terms', '/legal/privacy', '/legal/cookies', '/legal/data-processing',
      '/legal/subscription', '/legal/acceptable-use', '/legal/routing', '/legal/marketplace',
      '/login', '/register', '/forgot-password', '/reset-password',
      '/verify-email', '/accept-invitation', '/onboarding', '/pilot-baslangic',
      '/app', '/app/overview', '/app/pilot', '/app/marketplace', '/app/listings',
      '/app/bids', '/app/jobs', '/app/shipments', '/app/freight', '/app/fleet',
      '/app/drivers', '/app/trips', '/app/planning', '/app/finance', '/app/cpie',
      '/app/messages', '/app/notifications', '/app/routes', '/app/live-tracking',
      '/app/documents', '/app/settings',
      '/private-workspace', '/private-workspace/operasyon',
      '/driver/invalid-demo-token', '/track/invalid-demo-token',
    ]
  : [
      '/', '/pricing', '/login', '/app/overview', '/app/marketplace',
      '/app/fleet', '/app/finance', '/app/routes', '/app/cpie',
      '/app/documents', '/app/planning', '/app/jobs',
    ];

function adb(args, serial, timeout = 30_000) {
  const full = serial ? ['-s', serial, ...args] : args;
  const r = spawnSync(ADB, full, { encoding: 'utf8', timeout });
  return { status: r.status ?? 1, stdout: (r.stdout ?? '').trim(), stderr: (r.stderr ?? '').trim() };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function capturePng(serial, fileName) {
  if (!TAKE_SHOTS) return null;
  const outPath = join(SCREENSHOT_DIR, fileName);
  await new Promise((resolve, reject) => {
    const child = spawn(ADB, ['-s', serial, 'exec-out', 'screencap', '-p'], { stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    child.stdout.on('data', d => chunks.push(d));
    child.on('error', reject);
    child.on('close', async code => {
      try {
        if (code === 0 && chunks.length) {
          await writeFile(outPath, Buffer.concat(chunks));
        }
        resolve();
      } catch (err) {
        reject(err);
      }
    });
  });
  return fileName;
}

async function hasDevtoolsSocket(serial) {
  const r = adb(['shell', 'cat', '/proc/net/unix'], serial, 10_000);
  return /chrome_devtools_remote/.test(r.stdout);
}

async function dismissChromeFre(serial) {
  const targetLabels = [
    'Use without an account',
    'Hesap olmadan kullan',
    'Accept & continue',
    'Kabul et ve devam et',
    'No thanks',
    'Hayır, teşekkürler',
    'Got it',
    'Anladım',
    'Don’t allow',
    "Don't allow",
    'Continue',
    'Skip',
    'Atla',
    'More',
    'Wait',
  ];
  const freIds = [
    'signin_fre_dismiss_button',
    'terms_accept',
    'negative_button',
    'positive_button',
    'ack_button',
    'button_secondary',
    'button_primary',
    'permission_deny_button',
    'aerr_wait',
  ];
  const deadline = Date.now() + 60_000;
  let lastNodes = [];
  while (Date.now() < deadline) {
    if (await hasDevtoolsSocket(serial)) return { ok: true, lastNodes };
    const dump = adb(['shell', 'uiautomator', 'dump', '/sdcard/ui.xml'], serial, 15_000);
    if (dump.status !== 0) {
      await sleep(2000);
      continue;
    }
    const xml = adb(['shell', 'cat', '/sdcard/ui.xml'], serial, 10_000).stdout;
    if (!xml || xml.includes('com.android.chrome:id/url_bar')) {
      if (await hasDevtoolsSocket(serial)) return { ok: true, lastNodes };
      await sleep(1500);
      continue;
    }
    lastNodes = [...xml.matchAll(/<node[^>]+>/g)]
      .map(m => m[0])
      .filter(n => /clickable="true"|text="[^"]+"/.test(n))
      .map(n => ({
        text: n.match(/text="([^"]*)"/)?.[1] ?? '',
        id: n.match(/resource-id="([^"]*)"/)?.[1] ?? '',
        bounds: n.match(/bounds="([^"]*)"/)?.[1] ?? '',
      }))
      .slice(0, 12);

    let tapped = false;
    for (const id of freIds) {
      const re = new RegExp(`resource-id="com\\.android\\.chrome:id/${id}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`);
      const m = xml.match(re);
      if (m) {
        const cx = Math.round((Number(m[1]) + Number(m[3])) / 2);
        const cy = Math.round((Number(m[2]) + Number(m[4])) / 2);
        adb(['shell', 'input', 'tap', String(cx), String(cy)], serial);
        tapped = true;
        await sleep(2000);
        break;
      }
    }
    if (!tapped) {
      for (const label of targetLabels) {
        const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`text="[^"]*${escaped}[^"]*"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`, 'i');
        const m = xml.match(re);
        if (m) {
          const cx = Math.round((Number(m[1]) + Number(m[3])) / 2);
          const cy = Math.round((Number(m[2]) + Number(m[4])) / 2);
          adb(['shell', 'input', 'tap', String(cx), String(cy)], serial);
          tapped = true;
          await sleep(2000);
          break;
        }
      }
    }
    if (!tapped) await sleep(2000);
  }
  return { ok: false, lastNodes };
}

async function waitForCdp(timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) return await res.json();
    } catch {}
    await sleep(1000);
  }
  throw new Error('Android Chrome CDP endpoint did not respond in time.');
}

function getChromeMemMb(serial) {
  const r = adb(['shell', 'dumpsys', 'meminfo', 'com.android.chrome'], serial, 15_000);
  const m = r.stdout.match(/TOTAL PSS:\s+(\d+)/) || r.stdout.match(/TOTAL:\s+(\d+)/);
  return m ? Math.round(Number(m[1]) / 1024) : null;
}

function getAndroidMemMb(serial) {
  const r = adb(['shell', 'cat', '/proc/meminfo'], serial);
  const total = r.stdout.match(/MemTotal:\s+(\d+)/);
  const avail = r.stdout.match(/MemAvailable:\s+(\d+)/);
  return {
    totalMb: total ? Math.round(Number(total[1]) / 1024) : null,
    availableMb: avail ? Math.round(Number(avail[1]) / 1024) : null,
  };
}

function isImeShown(serial) {
  const r = adb(['shell', 'dumpsys', 'input_method'], serial, 10_000);
  return /mInputShown=true/.test(r.stdout);
}

async function run() {
  await mkdir(OUT_DIR, { recursive: true });
  if (TAKE_SHOTS) await mkdir(SCREENSHOT_DIR, { recursive: true });

  adb(['start-server']);
  const startedAt = Date.now();
  const emu = spawn(EMULATOR, [
    '-avd', AVD_NAME,
    '-no-window',
    '-no-audio',
    '-no-boot-anim',
    '-gpu', 'swiftshader_indirect',
    '-no-snapshot-save',
  ], { stdio: 'ignore' });

  let serial = null;
  let browser = null;
  const report = {
    avd: AVD_NAME,
    generatedAt: new Date().toISOString(),
    device: {},
    bootMs: null,
    routeResults: [],
    checks: {},
    screenshots: [],
    errors: [],
    status: 'PASS',
  };

  try {
    // 1. Wait for boot
    const deadline = Date.now() + BOOT_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (emu.exitCode !== null) throw new Error(`Emulator exited early with code ${emu.exitCode}`);
      const list = adb(['devices']).stdout;
      const match = list.match(/(emulator-\d+)\s+device/);
      if (match) {
        serial = match[1];
        const bc = adb(['shell', 'getprop', 'sys.boot_completed'], serial).stdout;
        if (bc === '1') break;
      }
      await sleep(2500);
    }
    if (!serial) throw new Error(`AVD ${AVD_NAME} boot timed out.`);
    report.bootMs = Date.now() - startedAt;

    // 2. Collect exact OS / hardware / Chrome info
    adb(['reverse', `tcp:${LOCAL_PORT}`, `tcp:${LOCAL_PORT}`], serial);
    adb(['shell', 'settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1'], serial);
    adb(['shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0'], serial);
    adb(['shell', 'settings', 'put', 'system', 'user_rotation', '0'], serial);
    adb(['shell', 'settings', 'put', 'system', 'font_scale', '1.0'], serial);

    const chromeDump = adb(['shell', 'dumpsys', 'package', 'com.android.chrome'], serial).stdout;
    const chromeVer = chromeDump.match(/versionName=([^\s]+)/)?.[1] ?? 'unknown';
    const webviewDump = adb(['shell', 'dumpsys', 'package', 'com.google.android.webview'], serial).stdout;
    const webviewVer = webviewDump.match(/versionName=([^\s]+)/)?.[1] ?? 'unknown';
    const memStart = getAndroidMemMb(serial);

    report.device = {
      serial,
      androidRelease: adb(['shell', 'getprop', 'ro.build.version.release'], serial).stdout,
      sdkApi: Number(adb(['shell', 'getprop', 'ro.build.version.sdk'], serial).stdout),
      model: adb(['shell', 'getprop', 'ro.product.model'], serial).stdout,
      screenSize: adb(['shell', 'wm', 'size'], serial).stdout.replace('Physical size: ', ''),
      screenDensity: adb(['shell', 'wm', 'density'], serial).stdout.replace('Physical density: ', ''),
      chromeVersion: chromeVer,
      webviewVersion: webviewVer,
      memTotalMb: memStart.totalMb,
      memAvailableAtBootMb: memStart.availableMb,
      reverseTunnel: adb(['reverse', '--list'], serial).stdout,
    };

    // 3. Launch real Android Chrome and bypass FRE
    adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${BASE_URL}/`, 'com.android.chrome'], serial);
    await sleep(4000);
    const fre = await dismissChromeFre(serial);
    report.checks.chromeFre = { ok: fre.ok, lastNodes: fre.ok ? undefined : fre.lastNodes };
    await capturePng(serial, '00_after_fre.png');
    await sleep(1500);
    adb(['forward', `tcp:${CDP_PORT}`, 'localabstract:chrome_devtools_remote'], serial);
    const cdpInfo = await waitForCdp(45_000);
    report.device.cdpBrowser = cdpInfo.Browser;

    browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? await context.newPage();
    page.setDefaultTimeout(20_000);

    // Ensure TR dark defaults only if unset
    await page.addInitScript(() => {
      try {
        if (!localStorage.getItem('freightos-account-language')) localStorage.setItem('freightos-account-language', 'tr');
        if (!localStorage.getItem('freightos-theme')) localStorage.setItem('freightos-theme', 'dark');
      } catch {}
    });

    // 4. Core routes audit inside real Android Chrome
    for (const route of DEMO_ROUTES) {
      const consoleErrors = [];
      const pageErrors = [];
      const failedHttp = [];
      const onConsole = msg => {
        if (msg.type() === 'error') {
          const txt = msg.text();
          // Keep full record
          consoleErrors.push(txt.slice(0, 180));
        }
      };
      const onPageErr = err => pageErrors.push(String(err.message).slice(0, 180));
      const onResp = resp => {
        if (resp.status() >= 400 && !resp.url().includes('favicon')) {
          failedHttp.push({ url: resp.url().replace(BASE_URL, ''), status: resp.status() });
        }
      };
      page.on('console', onConsole);
      page.on('pageerror', onPageErr);
      page.on('response', onResp);

      const t0 = Date.now();
      await page.goto(`${BASE_URL}${route}`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
      if (route.startsWith('/app/')) {
        await page.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 12_000 }).catch(() => {});
      }
      await page.evaluate(() => document.fonts?.ready).catch(() => {});
      await sleep(300);
      const navMs = Date.now() - t0;

      const metrics = await page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0];
        const fcp = performance.getEntriesByName('first-contentful-paint')[0];
        const sideNav = document.querySelector('.side-nav');
        const sideBottom = document.querySelector('.side-bottom');
        const navOverlap = Boolean(sideNav && sideBottom && sideNav.getBoundingClientRect().bottom > sideBottom.getBoundingClientRect().top + 1);
        const inputs = Array.from(document.querySelectorAll('input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]), select, textarea'))
          .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
        const smallFontInputs = inputs.filter(el => parseFloat(getComputedStyle(el).fontSize) < 15.5).length;
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          dpr: window.devicePixelRatio,
          scrollWidth: document.documentElement.scrollWidth,
          overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          navOverlap,
          smallFontInputs,
          hasDateInput: document.querySelectorAll('input[type="date"]').length,
          hasSelect: document.querySelectorAll('select').length,
          hasFileInput: document.querySelectorAll('input[type="file"]').length,
          dclMs: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
          loadMs: nav ? Math.round(nav.loadEventEnd) : null,
          fcpMs: fcp ? Math.round(fcp.startTime) : null,
        };
      });

      page.off('console', onConsole);
      page.off('pageerror', onPageErr);
      page.off('response', onResp);

      const routeStatus = metrics.overflowX <= 1 && !metrics.navOverlap && pageErrors.length === 0 ? 'PASS' : 'FAIL';
      if (routeStatus === 'FAIL') report.status = 'FAIL';
      report.routeResults.push({
        route,
        navMs,
        ...metrics,
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
        failedHttpCount: failedHttp.length,
        consoleErrors: consoleErrors.slice(0, 3),
        pageErrors: pageErrors.slice(0, 3),
        failedHttp: failedHttp.slice(0, 3),
        status: routeStatus,
      });

      if (route === '/app/overview' || route === '/app/marketplace' || route === '/app/documents' || route === '/app/routes') {
        const shot = await capturePng(serial, `01_${route.replace(/\W+/g, '_')}_portrait.png`);
        if (shot) report.screenshots.push(shot);
      }
    }

    report.checks.chromeMemMb = getChromeMemMb(serial);
    report.checks.androidMemAfterRoutesMb = getAndroidMemMb(serial);

    // 5. Native virtual keyboard & input scrolling on /login
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
    await sleep(500);
    const emailInput = page.locator('input[type="email"]').first();
    await emailInput.scrollIntoViewIfNeeded();
    await emailInput.click();
    await sleep(1200);
    const imeShown = isImeShown(serial);
    const kbShot = await capturePng(serial, '02_login_keyboard.png');
    if (kbShot) report.screenshots.push(kbShot);
    const emailVisible = await emailInput.evaluate(el => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    adb(['shell', 'input', 'keyevent', 'KEYCODE_BACK'], serial); // hide IME
    await sleep(600);
    report.checks.virtualKeyboard = { imeShown, emailVisible, status: imeShown && emailVisible ? 'PASS' : 'WARN' };

    // 6. Native swipe gesture scrolling on /app/marketplace
    await page.goto(`${BASE_URL}/app/marketplace`, { waitUntil: 'domcontentloaded' });
    await page.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 10_000 }).catch(() => {});
    await sleep(500);
    const yBefore = await page.evaluate(() => window.scrollY);
    const [wStr, hStr] = report.device.screenSize.split('x');
    const sw = Number(wStr);
    const sh = Number(hStr);
    adb(['shell', 'input', 'swipe', String(Math.round(sw * 0.5)), String(Math.round(sh * 0.72)), String(Math.round(sw * 0.5)), String(Math.round(sh * 0.25)), '450'], serial);
    await sleep(700);
    const yAfter = await page.evaluate(() => window.scrollY);
    report.checks.touchScroll = { yBefore, yAfter, status: yAfter > yBefore ? 'PASS' : 'WARN' };

    // 7. Portrait <-> Landscape transition on /app/overview (real OS wm user-rotation lock)
    await page.goto(`${BASE_URL}/app/overview`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    await page.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 10_000 }).catch(() => {});
    const initialW = await page.evaluate(() => window.innerWidth);
    adb(['shell', 'wm', 'user-rotation', 'lock', '1'], serial);
    let landscapeMetrics = null;
    for (let i = 0; i < 16; i++) {
      await sleep(500);
      landscapeMetrics = await page.evaluate(() => ({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      })).catch(() => null);
      if (landscapeMetrics && landscapeMetrics.innerWidth !== initialW) break;
    }
    const landShot = await capturePng(serial, '03_overview_landscape.png');
    if (landShot) report.screenshots.push(landShot);
    adb(['shell', 'wm', 'user-rotation', 'lock', '0'], serial);
    let portraitAgain = null;
    for (let i = 0; i < 16; i++) {
      await sleep(500);
      portraitAgain = await page.evaluate(() => ({
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      })).catch(() => null);
      if (portraitAgain && portraitAgain.innerWidth === initialW) break;
    }
    const rotated = Boolean(landscapeMetrics && landscapeMetrics.innerWidth !== initialW);
    report.checks.orientation = {
      rotated,
      landscape: landscapeMetrics,
      portraitAgain,
      status: rotated && landscapeMetrics.overflowX <= 1 && portraitAgain && portraitAgain.overflowX <= 1 ? 'PASS' : 'WARN',
    };

    // 8. Native dropdown (LanguageSelect) switch TR -> EN -> DE -> TR
    const langSel = page.locator('.language-select select, select[aria-label*="Dil"], select[aria-label*="Language"]').first();
    let langSwitchOk = false;
    let langValues = [];
    if (await langSel.count() > 0) {
      await langSel.selectOption('en');
      await sleep(300);
      langValues.push(await langSel.inputValue());
      await langSel.selectOption('de');
      await sleep(300);
      langValues.push(await langSel.inputValue());
      await langSel.selectOption('tr');
      await sleep(300);
      langValues.push(await langSel.inputValue());
      langSwitchOk = langValues.join(',') === 'en,de,tr';
    }
    report.checks.languageSelect = { langValues, status: langSwitchOk ? 'PASS' : 'WARN' };

    // 9. Navigation & browser history (overview -> marketplace -> back; Android Chrome bfcache-safe)
    await page.goto(`${BASE_URL}/app/marketplace`, { waitUntil: 'domcontentloaded' });
    await sleep(400);
    await page.evaluate(() => history.back());
    let backUrl = page.url();
    for (let i = 0; i < 16; i++) {
      await sleep(250);
      backUrl = page.url();
      if (backUrl.includes('/app/overview')) break;
    }
    report.checks.browserHistory = { backUrl: backUrl.replace(BASE_URL, ''), status: backUrl.includes('/app/overview') ? 'PASS' : 'WARN' };

    // 10. File / camera / date inputs & CMR/ePOD tabs on /app/documents
    await page.goto(`${BASE_URL}/app/documents`, { waitUntil: 'domcontentloaded', timeout: 35_000 });
    await page.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 10_000 }).catch(() => {});
    await sleep(400);
    const cmrTab = page.locator('[role="tab"], button').filter({ hasText: /Dijital CMR|CMR \/ e-CMR/i }).first();
    let cmrOverflow = null;
    let cmrAriaSelected = null;
    let panelId = null;
    if (await cmrTab.count() > 0) {
      await cmrTab.click();
      await sleep(400);
      cmrAriaSelected = await cmrTab.getAttribute('aria-selected');
      panelId = await page.getByRole('tabpanel').getAttribute('id').catch(() => null);
      cmrOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    }
    const epodTab = page.locator('[role="tab"], button').filter({ hasText: /Mobil ePOD|ePOD & Fotoğraf/i }).first();
    let fileInputInfo = [];
    if (await epodTab.count() > 0) {
      await epodTab.click();
      await sleep(400);
      fileInputInfo = await page.evaluate(() =>
        Array.from(document.querySelectorAll('input[type="file"]')).map(el => ({
          accept: el.getAttribute('accept'),
          capture: el.getAttribute('capture'),
          multiple: el.hasAttribute('multiple'),
        })),
      );
    }
    report.checks.documentsCmrAndEpod = {
      cmrOverflow,
      cmrAriaSelected,
      panelId,
      fileInputInfo,
      status: cmrOverflow !== null && cmrOverflow <= 1 && cmrAriaSelected === 'true' && panelId === 'docs-panel-cmr' ? 'PASS' : 'WARN',
    };

    // 11. Real authenticated session persistence (if DEV_SEED_PASSWORD provided)
    if (SEED_PASSWORD) {
      await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
      await sleep(400);
      const loginResp = await page.evaluate(async ({ email, password }) => {
        const r = await fetch('/api/v1/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ email, password }),
        });
        const body = await r.json().catch(() => null);
        return { status: r.status, email: body?.user?.email ?? null };
      }, { email: SEED_EMAIL, password: SEED_PASSWORD });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await sleep(300);
      const meResp = await page.evaluate(async () => {
        const r = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
        const body = await r.json().catch(() => null);
        return { status: r.status, email: body?.user?.email ?? body?.email ?? null };
      });
      report.checks.sessionPersistence = {
        loginStatus: loginResp.status,
        meAfterReloadStatus: meResp.status,
        persistedEmailMatches: Boolean(meResp.email && meResp.email === SEED_EMAIL),
        status: loginResp.status === 200 && meResp.status === 200 ? 'PASS' : 'FAIL',
      };
      if (report.checks.sessionPersistence.status === 'FAIL') report.status = 'FAIL';
      // Logout cleanly
      await page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {}));
    } else {
      report.checks.sessionPersistence = { status: 'SKIPPED_NO_SEED_PASSWORD' };
    }

    // 12. Driver portal fallback / ePOD input check
    await page.goto(`${BASE_URL}/driver/invalid-demo-token`, { waitUntil: 'domcontentloaded' });
    await sleep(600);
    const driverCheck = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      textLen: document.body.innerText.trim().length,
      showsHonestInvalidState: /geçersiz|süresi|bulunamadı|invalid|expired|ungültig/i.test(document.body.innerText),
    }));
    report.checks.driverPortal = {
      ...driverCheck,
      status: driverCheck.overflowX <= 1 && driverCheck.showsHonestInvalidState ? 'PASS' : 'WARN',
    };

    // 13. Slow network, offline disconnection & recovery on /pricing via CDP
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 400,
      downloadThroughput: 50_000,
      uploadThroughput: 25_000,
    });
    const slowStart = Date.now();
    await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const slowLoadMs = Date.now() - slowStart;
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    let offlineHandled = false;
    try {
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 8_000 });
    } catch {
      offlineHandled = true; // expected ERR_INTERNET_DISCONNECTED
    }
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await page.goto(`${BASE_URL}/pricing`, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await sleep(500);
    const recoveredH1 = await page.locator('h1').first().textContent().catch(() => null);
    report.checks.networkResilience = {
      slow3gLoadMs: slowLoadMs,
      offlineTriggeredDisconnect: offlineHandled,
      recoveredH1: recoveredH1?.trim() ?? null,
      status: recoveredH1 ? 'PASS' : 'FAIL',
    };
    if (report.checks.networkResilience.status === 'FAIL') report.status = 'FAIL';

    // 14. Android OS Large Text (font_scale = 1.3) accessibility check (reconnect CDP if Android recreates Chrome)
    adb(['shell', 'settings', 'put', 'system', 'font_scale', '1.3'], serial);
    await sleep(2500);
    if (browser) await browser.close().catch(() => {});
    adb(['shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `${BASE_URL}/app/overview`, 'com.android.chrome'], serial);
    await sleep(3000);
    adb(['forward', `tcp:${CDP_PORT}`, 'localabstract:chrome_devtools_remote'], serial);
    await waitForCdp(30_000);
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
    const ltCtx = browser.contexts()[0];
    const ltPage = ltCtx.pages()[0] ?? await ltCtx.newPage();
    await ltPage.goto(`${BASE_URL}/app/overview`, { waitUntil: 'domcontentloaded', timeout: 25_000 });
    await ltPage.locator('.private-app[data-ready=true]').first().waitFor({ timeout: 10_000 }).catch(() => {});
    await sleep(600);
    const largeTextOverview = await ltPage.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      computedBodyFontPx: parseFloat(getComputedStyle(document.body).fontSize),
    }));
    const ltShot = await capturePng(serial, '04_overview_large_text_130.png');
    if (ltShot) report.screenshots.push(ltShot);
    adb(['shell', 'settings', 'put', 'system', 'font_scale', '1.0'], serial);
    report.checks.largeText130 = {
      ...largeTextOverview,
      status: largeTextOverview.overflowX <= 1 ? 'PASS' : 'FAIL',
    };
    if (report.checks.largeText130.status === 'FAIL') report.status = 'FAIL';

  } catch (err) {
    report.status = 'FAIL';
    report.errors.push(String(err?.stack ?? err));
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (serial) {
      adb(['shell', 'settings', 'put', 'system', 'font_scale', '1.0'], serial);
      adb(['shell', 'settings', 'put', 'system', 'user_rotation', '0'], serial);
      adb(['forward', '--remove-all'], serial);
      adb(['reverse', '--remove-all'], serial);
      adb(['emu', 'kill'], serial);
    }
    await sleep(1500);
    if (emu.exitCode === null) {
      try {
        if (process.platform === 'win32') {
          spawnSync('taskkill', ['/pid', String(emu.pid), '/T', '/F'], { stdio: 'ignore' });
        } else {
          emu.kill('SIGKILL');
        }
      } catch {}
    }
    const outFile = join(OUT_DIR, `android-vd-qa-${AVD_NAME}.json`);
    await writeFile(outFile, JSON.stringify(report, null, 2), 'utf8');
    console.log(JSON.stringify({
      avd: report.avd,
      status: report.status,
      bootMs: report.bootMs,
      device: report.device,
      routesPass: report.routeResults.filter(r => r.status === 'PASS').length,
      routesTotal: report.routeResults.length,
      checks: report.checks,
      errors: report.errors,
      outFile,
    }, null, 2));
    if (report.status === 'FAIL') {
      process.exitCode = 1;
    }
  }
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});

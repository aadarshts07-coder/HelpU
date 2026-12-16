/* eslint-disable no-console */
const { chromium, devices } = require('playwright');

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

async function checkNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      bodyScrollWidth: document.body ? document.body.scrollWidth : 0,
    };
  });
  const maxW = Math.max(metrics.scrollWidth, metrics.bodyScrollWidth);
  if (maxW > metrics.innerWidth + 1) {
    throw new Error(
      `Horizontal overflow on ${label}: scrollWidth=${maxW}px > innerWidth=${metrics.innerWidth}px`
    );
  }
  return metrics;
}

async function checkInputFontSizes(page, label) {
  const badInputs = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('input, select, textarea'));
    return els
      .filter((el) => {
        const style = window.getComputedStyle(el);
        const type = el.getAttribute('type') || 'text';
        if (type === 'hidden' || type === 'checkbox' || type === 'radio' || type === 'range') {
          return false;
        }
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return false;
        return parseFloat(style.fontSize) < 16;
      })
      .map((el) => ({
        tag: el.tagName,
        id: el.id || el.name || el.getAttribute('placeholder') || '(input)',
        fontSize: window.getComputedStyle(el).fontSize,
      }));
  });
  if (badInputs.length > 0) {
    throw new Error(`Input font-size < 16px on ${label}: ${JSON.stringify(badInputs)}`);
  }
}

async function runDeviceSuite(browser, deviceName, deviceDescriptor) {
  console.log(`\n=== Running Mobile Suite: ${deviceName} (${deviceDescriptor.viewport.width}x${deviceDescriptor.viewport.height}) ===`);
  const context = await browser.newContext({
    ...deviceDescriptor,
    baseURL: BASE_URL,
  });
  const page = await context.newPage();

  const shortId = Math.random().toString(36).slice(2, 10);
  const username = `mob_${shortId}`;
  const email = `mobtest_${Date.now()}_${shortId}@example.com`;
  const password = 'TestPassword123!';

  try {
    // 1. Login page checks
    await page.goto('/login', { waitUntil: 'networkidle' });
    await checkNoHorizontalOverflow(page, `${deviceName} /login`);
    await checkInputFontSizes(page, `${deviceName} /login`);

    // Verify marketing panel is hidden under 1024px
    const marketingVisible = await page.evaluate(() => {
      const el = document.querySelector('aside, .lg\\:flex');
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && window.getComputedStyle(el).display !== 'none';
    });
    if (marketingVisible && deviceDescriptor.viewport.width < 1024) {
      throw new Error(`Desktop split panel should be hidden on ${deviceName}`);
    }
    console.log(`  [PASS] /login: zero overflow, single-column, inputs >= 16px`);

    // 2. Signup flow via mobile UI
    await page.goto('/signup', { waitUntil: 'networkidle' });
    await checkNoHorizontalOverflow(page, `${deviceName} /signup`);
    await checkInputFontSizes(page, `${deviceName} /signup`);

    await page.fill('input[name="name"], #signup-name, input[autocomplete="name"]', 'Mobile Test User');
    await page.fill('input[name="username"], #signup-username, input[autocomplete="username"]', username);
    await page.fill('input[name="email"], #signup-email, input[autocomplete="email"]', email);
    const pwInputs = page.locator('input[type="password"]');
    await pwInputs.nth(0).fill(password);
    if ((await pwInputs.count()) > 1) {
      await pwInputs.nth(1).fill(password);
    }

    // Dismiss Cookie Banner if covering button
    const cookieDismiss = page.locator('aside[aria-label="Cookie consent banner"] button').last();
    if (await cookieDismiss.isVisible().catch(() => false)) {
      await cookieDismiss.click().catch(() => { });
    }

    // Wait briefly for availability debounce so submit button is clear
    await page.waitForTimeout(600);
    const submitBtn = page.getByRole('button', { name: /create account/i });
    await submitBtn.scrollIntoViewIfNeeded();

    const [signupRes] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/api/auth/signup'), { timeout: 15000 }).catch(() => null),
      submitBtn.click(),
    ]);
    if (!signupRes) {
      const alertText = await page.locator('[role="alert"]').allTextContents().catch(() => []);
      throw new Error(`Signup submit did not fire /api/auth/signup. URL=${page.url()} alerts=${JSON.stringify(alertText)}`);
    }
    if (!signupRes.ok()) {
      const bodyText = await signupRes.text().catch(() => '');
      throw new Error(`Signup API returned ${signupRes.status()}: ${bodyText}`);
    }
    await page.waitForURL(/\/(welcome|dashboard)/, { timeout: 15000 });

    if (page.url().includes('/welcome')) {
      await page.waitForLoadState('networkidle');
      await checkNoHorizontalOverflow(page, `${deviceName} /welcome`);
      const skipBtn = page.getByRole('button', { name: /skip for now/i });
      if (await skipBtn.count()) {
        await Promise.all([
          page.waitForURL(/\/dashboard/, { timeout: 15000 }),
          skipBtn.first().click(),
        ]);
      }
    }
    console.log(`  [PASS] /signup -> /welcome -> /dashboard flow succeeded`);

    // 3. Verify MobileBottomNav works and tap targets are >= 44px
    await page.waitForLoadState('networkidle');
    await checkNoHorizontalOverflow(page, `${deviceName} /dashboard`);

    const bottomNavInfo = await page.evaluate(() => {
      const nav = document.querySelector('nav[aria-label="Mobile Primary Navigation"]');
      if (!nav) return null;
      const links = Array.from(nav.querySelectorAll('a'));
      return {
        visible: window.getComputedStyle(nav).display !== 'none',
        count: links.length,
        labels: links.map((a) => a.textContent?.trim()),
        minHeight: Math.min(...links.map((a) => a.getBoundingClientRect().height)),
        minWidth: Math.min(...links.map((a) => a.getBoundingClientRect().width)),
      };
    });

    if (!bottomNavInfo || !bottomNavInfo.visible || bottomNavInfo.count < 4) {
      throw new Error(`MobileBottomNav missing or incomplete on ${deviceName}: ${JSON.stringify(bottomNavInfo)}`);
    }
    if (bottomNavInfo.minHeight < 44 || bottomNavInfo.minWidth < 44) {
      throw new Error(`Bottom nav tap target below 44px on ${deviceName}: ${JSON.stringify(bottomNavInfo)}`);
    }
    console.log(`  [PASS] MobileBottomNav rendered (${bottomNavInfo.count} tabs, min=${Math.round(bottomNavInfo.minWidth)}x${Math.round(bottomNavInfo.minHeight)}px)`);

    // 4. Test tab navigation across Jobs, Resume, Apps (Tracker), Profile
    const navTargets = [
      { label: 'Jobs', urlPart: '/jobs' },
      { label: 'Resume', urlPart: '/resume' },
      { label: 'Apps', urlPart: '/tracker' },
      { label: 'Profile', urlPart: '/profile' },
    ];

    for (const target of navTargets) {
      await page.locator('nav[aria-label="Mobile Primary Navigation"] a', { hasText: target.label }).click();
      await page.waitForURL(new RegExp(target.urlPart), { timeout: 15000 });
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(250);
      await checkNoHorizontalOverflow(page, `${deviceName} ${target.urlPart}`);
      await checkInputFontSizes(page, `${deviceName} ${target.urlPart}`);
      console.log(`  [PASS] Bottom tab -> ${target.urlPart}: zero overflow & >= 16px inputs`);
    }

    // 5. Interact with Profile form on mobile (test focus & sticky bar)
    const nameInput = page.locator('main input').first();
    if (await nameInput.count()) {
      await nameInput.click();
      await page.waitForTimeout(100);
    }

    // 6. Check Goal-to-Achieve, Find Jobs, Resume Builder & Global Search routes
    for (const extraRoute of ['/goal-to-achieve', '/find-jobs', '/resume-builder', '/search', '/notifications', '/settings']) {
      await page.goto(extraRoute, { waitUntil: 'networkidle' });
      await page.waitForTimeout(250);
      await checkNoHorizontalOverflow(page, `${deviceName} ${extraRoute}`);
      await checkInputFontSizes(page, `${deviceName} ${extraRoute}`);
      console.log(`  [PASS] ${extraRoute}: zero overflow & >= 16px inputs`);
    }

    // 7. Full viewport sweep: 320, 390, 768, 1366, and 1920px on /dashboard, /settings, /find-jobs, /resume-builder
    for (const vp of [
      { width: 320, height: 640, label: '320px compact phone' },
      { width: 390, height: 844, label: '390px phone' },
      { width: 768, height: 1024, label: '768px tablet' },
      { width: 1366, height: 768, label: '1366px laptop' },
      { width: 1920, height: 1080, label: '1920px desktop' },
    ]) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      for (const route of ['/dashboard', '/settings', '/find-jobs', '/resume-builder']) {
        await page.goto(route, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(200);
        await checkNoHorizontalOverflow(page, `${deviceName} (${vp.label}) ${route}`);
      }
    }
    console.log(`  [PASS] Viewport sweep (320/390/768/1366/1920px): zero overflow`);

    // 8. Logout & cleanup test user session
    await page.evaluate(async () => {
      await fetch('/api/auth/logout', { method: 'POST' });
    });
  } finally {
    await context.close();
  }
}

const fs = require('fs');

async function launchMobileBrowser() {
  const candidates = [
    { label: 'system Chrome', opts: { channel: 'chrome', headless: true } },
    { label: 'system Edge', opts: { channel: 'msedge', headless: true } },
    { label: 'Playwright Chromium', opts: { headless: true } },
  ];
  for (const c of candidates) {
    try {
      return await chromium.launch(c.opts);
    } catch {
      // try next candidate
    }
  }
  const winPaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const executablePath of winPaths) {
    if (fs.existsSync(executablePath)) {
      return await chromium.launch({ executablePath, headless: true });
    }
  }
  return await chromium.launch({ headless: true });
}

async function main() {
  const browser = await launchMobileBrowser();
  try {
    await runDeviceSuite(browser, 'iPhone 13', devices['iPhone 13']);
    await runDeviceSuite(browser, 'Pixel 7', devices['Pixel 7']);
    console.log('\nALL MOBILE PLAYWRIGHT TESTS PASSED!');
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error('\nMOBILE PLAYWRIGHT TEST FAILED:', err);
  process.exit(1);
});

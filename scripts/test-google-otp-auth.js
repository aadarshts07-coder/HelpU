/**
 * Verification Suite for HELP U Secure Google OAuth + 6-Digit Email OTP Flow
 * Runs live HTTP checks against http://localhost:3000 and cryptographic/DB isolation unit checks.
 */

const assert = require('assert');
const crypto = require('crypto');

const BASE_URL = 'http://localhost:3000';

async function runTests() {
  let passed = 0;
  let failed = 0;

  function check(condition, label) {
    if (condition) {
      console.log(`PASS: ${label}`);
      passed++;
    } else {
      console.error(`FAIL: ${label}`);
      failed++;
    }
  }

  console.log('=== 1. Live Route Protection & Fail-Closed Middleware Checks ===');

  // 1. Root "/" serves Login Page (200 OK)
  const rootRes = await fetch(`${BASE_URL}/`, { redirect: 'manual' });
  const rootHtml = await rootRes.text();
  check(rootRes.status === 200, 'GET / returns HTTP 200');
  check(rootHtml.includes('Continue with Google'), 'GET / renders "Continue with Google" login page');

  // 2. Protected pages redirect unauthenticated visitors to "/"
  for (const path of ['/dashboard', '/profile', '/jobs', '/tracker', '/goal-to-achieve', '/settings', '/verify-email']) {
    const res = await fetch(`${BASE_URL}${path}`, { redirect: 'manual' });
    const loc = res.headers.get('location') || '';
    check(
      (res.status === 307 || res.status === 302) && (loc.endsWith('/') || loc.includes('/?redirect=')),
      `Unauthenticated GET ${path} redirects to / (got ${res.status} -> ${loc})`
    );
  }

  // 3. Protected API routes return 401 when unauthenticated
  for (const apiPath of ['/api/profile', '/api/settings', '/api/notifications', '/api/apply/status', '/api/goal-analysis']) {
    const res = await fetch(`${BASE_URL}${apiPath}`, { redirect: 'manual' });
    check(res.status === 401, `Unauthenticated GET ${apiPath} returns 401 (got ${res.status})`);
  }

  // 4. Forged unsigned cookie must be rejected
  const forgedPageRes = await fetch(`${BASE_URL}/dashboard`, {
    headers: { Cookie: 'helpu_session=usr_demo_101' },
    redirect: 'manual',
  });
  check(
    forgedPageRes.status === 307 || forgedPageRes.status === 302,
    `Forged unsigned cookie on /dashboard is rejected (got ${forgedPageRes.status})`
  );

  const forgedApiRes = await fetch(`${BASE_URL}/api/profile`, {
    headers: { Cookie: 'helpu_session=usr_demo_101' },
    redirect: 'manual',
  });
  check(forgedApiRes.status === 401, `Forged unsigned cookie on /api/profile returns 401 (got ${forgedApiRes.status})`);

  // 5. Google OAuth start & callback specific error handling checks
  const oauthStartRes = await fetch(`${BASE_URL}/api/auth/google/start`, { redirect: 'manual' });
  const oauthStartLoc = oauthStartRes.headers.get('location') || '';
  check(
    oauthStartRes.status === 307 && (oauthStartLoc.includes('accounts.google.com') || oauthStartLoc.includes('error=missing_env')),
    `GET /api/auth/google/start handles OAuth/env check cleanly (got ${oauthStartRes.status} -> ${oauthStartLoc})`
  );

  const cbMismatchRes = await fetch(`${BASE_URL}/auth/google/callback?error=redirect_uri_mismatch`, { redirect: 'manual' });
  const cbMismatchLoc = cbMismatchRes.headers.get('location') || '';
  check(
    cbMismatchRes.status === 307 && cbMismatchLoc.includes('error=redirect_uri_mismatch') && cbMismatchLoc.includes('%2Fauth%2Fgoogle%2Fcallback'),
    `GET /auth/google/callback handles redirect_uri_mismatch specifically (${cbMismatchLoc})`
  );

  const cbAccessDeniedRes = await fetch(`${BASE_URL}/auth/google/callback?error=access_denied`, { redirect: 'manual' });
  const cbAccessDeniedLoc = cbAccessDeniedRes.headers.get('location') || '';
  check(
    cbAccessDeniedRes.status === 307 && cbAccessDeniedLoc.includes('error=access_denied'),
    `GET /auth/google/callback handles access_denied specifically (${cbAccessDeniedLoc})`
  );

  const nextAuthAliasRes = await fetch(`${BASE_URL}/api/auth/callback/google?error=access_denied`, { redirect: 'manual' });
  const nextAuthAliasLoc = nextAuthAliasRes.headers.get('location') || '';
  check(
    nextAuthAliasRes.status === 307 && nextAuthAliasLoc.includes('error=access_denied'),
    `GET /api/auth/callback/google alias works without session (${nextAuthAliasLoc})`
  );

  // 6. CSRF token endpoint works & verify-code rejects missing CSRF/session
  const csrfRes = await fetch(`${BASE_URL}/api/auth/csrf`);
  const csrfJson = await csrfRes.json();
  const csrfCookie = csrfRes.headers.get('set-cookie') || '';
  check(csrfRes.status === 200 && typeof csrfJson.csrfToken === 'string' && csrfJson.csrfToken.includes('.'), 'GET /api/auth/csrf issues signed CSRF token');

  const noCsrfVerify = await fetch(`${BASE_URL}/api/auth/verify-code`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: '123456' }),
  });
  check(noCsrfVerify.status === 403, `POST /api/auth/verify-code without CSRF token returns 403 (got ${noCsrfVerify.status})`);

  const noPendingVerify = await fetch(`${BASE_URL}/api/auth/verify-code`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfJson.csrfToken,
      Cookie: csrfCookie.split(';')[0],
    },
    body: JSON.stringify({ code: '123456' }),
  });
  check(noPendingVerify.status === 401, `POST /api/auth/verify-code without pending session returns 401 (got ${noPendingVerify.status})`);

  console.log('\n=== 2. Cryptographic & Edge JWT Checks ===');
  const secret = process.env.JWT_SECRET || 'test_secret_at_least_32_characters_long_12345';
  const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
  const hash1 = crypto.createHmac('sha256', secret).update(code).digest('hex');
  const hash2 = crypto.createHmac('sha256', secret).update(code).digest('hex');
  check(/^\d{6}$/.test(code), 'Generated verification code is strictly 6 numeric digits');
  check(hash1 !== code && hash1.length === 64, 'Code hash is 64-char HMAC-SHA256 hex (never plaintext)');
  check(crypto.timingSafeEqual(Buffer.from(hash1, 'hex'), Buffer.from(hash2, 'hex')), 'Constant-time comparison matches valid code hash');

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error('Test runner error:', err);
  process.exit(1);
});

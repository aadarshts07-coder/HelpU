/**
 * End-to-End Integration Test for Username + Password Auth, Onboarding,
 * Google Optional Fallback, and Route Protection against http://localhost:3000.
 */

const BASE_URL = 'http://localhost:3000';

function mergeCookies(existing, setCookieHeaders) {
  const jar = new Map();
  if (existing) {
    for (const part of existing.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  for (const header of setCookieHeaders) {
    const first = header.split(';')[0];
    const idx = first.indexOf('=');
    if (idx > 0) {
      const k = first.slice(0, idx).trim();
      const v = first.slice(idx + 1).trim();
      if (v === '') jar.delete(k);
      else jar.set(k, v);
    }
  }
  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function getSetCookies(res) {
  if (typeof res.headers.getSetCookie === 'function') {
    return res.headers.getSetCookie();
  }
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

async function run() {
  let passed = 0;
  let failed = 0;

  function check(cond, msg) {
    if (cond) {
      console.log(`PASS: ${msg}`);
      passed++;
    } else {
      console.error(`FAIL: ${msg}`);
      failed++;
    }
  }

  const ts = Date.now().toString().slice(-6);
  const testUsername = `user_${ts}`;
  const testEmail = `user_${ts}@example.com`;
  const testPassword = 'StrongPass2026!';

  // 1. Login & Signup pages render cleanly without big red Missing Env banner
  const loginRes = await fetch(`${BASE_URL}/login`, { redirect: 'manual' });
  const loginHtml = await loginRes.text();
  check(loginRes.status === 200, 'GET /login returns 200');
  check(loginHtml.includes('Username or Email'), 'GET /login includes Username or Email field');
  check(loginHtml.includes('Forgot password?'), 'GET /login includes Forgot password? link');
  check(loginHtml.includes('Create an account'), 'GET /login includes Create an account link');
  check(
    !loginHtml.includes('Missing environment variables'),
    'GET /login does not show big red Missing environment variables banner'
  );
  check(
    loginHtml.includes('Google sign-in not configured') || loginHtml.includes('Continue with Google'),
    'GET /login renders Google button / disabled note cleanly'
  );

  // 2. Unauthenticated protected pages redirect to /login
  for (const p of ['/dashboard', '/welcome', '/profile']) {
    const r = await fetch(`${BASE_URL}${p}`, { redirect: 'manual' });
    const loc = r.headers.get('location') || '';
    check(r.status === 307 && loc.includes('/login'), `Unauthenticated GET ${p} redirects to /login (got ${r.status} -> ${loc})`);
  }

  // 3. Forgot password page is accessible while logged out
  const forgotRes = await fetch(`${BASE_URL}/forgot-password`, { redirect: 'manual' });
  check(forgotRes.status === 200, `GET /forgot-password is accessible unauthenticated (got ${forgotRes.status})`);

  // 4. Availability check API
  const availRes = await fetch(
    `${BASE_URL}/api/auth/check-availability?username=${testUsername}&email=${encodeURIComponent(testEmail)}`
  );
  const availJson = await availRes.json();
  check(
    availRes.status === 200 && availJson.usernameAvailable === true && availJson.emailAvailable === true,
    'GET /api/auth/check-availability reports new username & email available'
  );

  // 5. Signup creates user, starts HttpOnly session, redirects to /welcome
  const signupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Taylor SwiftTester',
      username: testUsername,
      email: testEmail,
      password: testPassword,
      confirmPassword: testPassword,
    }),
  });
  const signupJson = await signupRes.json();
  let cookieJar = mergeCookies('', getSetCookies(signupRes));
  check(
    signupRes.status === 200 && signupJson.success === true && signupJson.redirect === '/welcome',
    `POST /api/auth/signup succeeds and redirects to /welcome`
  );
  check(cookieJar.includes('helpu_session=') && cookieJar.includes('helpu_refresh='), 'Signup issues JWT session + refresh cookies');

  // 6. Duplicate username rejected
  const dupRes = await fetch(`${BASE_URL}/api/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Another Person',
      username: testUsername,
      email: `other_${ts}@example.com`,
      password: testPassword,
      confirmPassword: testPassword,
    }),
  });
  check(dupRes.status === 409, `Duplicate username returns 409 (got ${dupRes.status})`);

  // 7. GET /api/auth/me returns authenticated user with onboardingCompleted: false
  const meRes = await fetch(`${BASE_URL}/api/auth/me`, {
    headers: { Cookie: cookieJar },
  });
  const meJson = await meRes.json();
  check(
    meRes.status === 200 && meJson.user?.username === testUsername && meJson.user?.onboardingCompleted === false,
    'GET /api/auth/me returns new user with onboardingCompleted: false'
  );

  // 8. Logged-in user visiting /login or /signup redirects to /dashboard
  for (const authPath of ['/login', '/signup']) {
    const r = await fetch(`${BASE_URL}${authPath}`, {
      headers: { Cookie: cookieJar },
      redirect: 'manual',
    });
    const loc = r.headers.get('location') || '';
    check(r.status === 307 && loc.endsWith('/dashboard'), `Authenticated GET ${authPath} redirects to /dashboard (got ${r.status} -> ${loc})`);
  }

  // 9. Complete onboarding via POST /api/auth/onboarding
  const onboardRes = await fetch(`${BASE_URL}/api/auth/onboarding`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieJar },
    body: JSON.stringify({
      targetRoles: ['Backend Engineer'],
      preferredLocations: ['Remote'],
      workPreference: 'remote',
      resumeSummary: '5 years Node.js and PostgreSQL',
    }),
  });
  const onboardJson = await onboardRes.json();
  check(onboardRes.status === 200 && onboardJson.redirect === '/dashboard', 'POST /api/auth/onboarding marks complete and redirects to /dashboard');

  // 10. Verify isolated user profile saved onboarding data
  const profRes = await fetch(`${BASE_URL}/api/profile`, { headers: { Cookie: cookieJar } });
  const profJson = await profRes.json();
  check(
    profRes.status === 200 &&
      profJson.profile?.email === testEmail &&
      Array.isArray(profJson.profile?.targetJobTitles) &&
      profJson.profile.targetJobTitles.includes('Backend Engineer'),
    'GET /api/profile returns strictly isolated user profile with saved onboarding targets'
  );

  // 11. Logout destroys server session (even replaying old cookies fails!)
  const oldCookies = cookieJar;
  const logoutRes = await fetch(`${BASE_URL}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookieJar },
  });
  check(logoutRes.status === 200, 'POST /api/auth/logout succeeds');

  const replayMe = await fetch(`${BASE_URL}/api/auth/me`, { headers: { Cookie: oldCookies } });
  check(replayMe.status === 401, `Replaying revoked session cookies after logout returns 401 (got ${replayMe.status})`);

  // 12. Wrong password rejected with generic message
  const badLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: testUsername, password: 'WrongPassword123!' }),
  });
  check(badLogin.status === 401, `Wrong password returns 401 (got ${badLogin.status})`);

  // 13. Returning user login with USERNAME + password succeeds and goes to /dashboard
  const goodLogin = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: testUsername, password: testPassword, rememberMe: true }),
  });
  const goodLoginJson = await goodLogin.json();
  const newCookieJar = mergeCookies('', getSetCookies(goodLogin));
  check(
    goodLogin.status === 200 &&
      goodLoginJson.success === true &&
      goodLoginJson.redirect === '/dashboard',
    `Returning user login with username redirects directly to /dashboard`
  );

  // Cleanup test user via /api/data/delete
  const delRes = await fetch(`${BASE_URL}/api/data/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: newCookieJar },
    body: JSON.stringify({ confirmText: 'DELETE' }),
  });
  check(delRes.status === 200, 'Cleaned up synthetic test user account cleanly');

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) process.exit(1);
}

run().catch((err) => {
  console.error('Test failure:', err);
  process.exit(1);
});

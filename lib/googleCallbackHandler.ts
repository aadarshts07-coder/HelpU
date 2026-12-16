import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { checkRateLimit, recordFailedAttempt, sanitizeRedirectUrl } from '@/lib/auth';
import {
  exchangeGoogleAuthCode,
  getGoogleRedirectUri,
  GoogleOAuthError,
  verifyGoogleIdToken,
} from '@/lib/googleAuth';
import { generateSecureSixDigitCode } from '@/lib/security';
import { sendLoginVerificationCodeEmail } from '@/lib/email';
import { issuePendingVerificationCookies } from '@/lib/authServer';
import {
  OAUTH_STATE_COOKIE_NAME,
  OAuthStatePayload,
  clearCookie,
  isRequestHttps,
  parseCookieFromHeader,
  verifyJwt,
} from '@/lib/session';

export async function handleGoogleCallback(req: Request): Promise<NextResponse> {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/$/, '');
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
  const isHttps = isRequestHttps(req);
  const expectedRedirectUri = getGoogleRedirectUri(req);

  const clearStateAndRedirect = (pathWithQuery: string) => {
    const res = NextResponse.redirect(`${appUrl}${pathWithQuery}`);
    res.headers.append('Set-Cookie', clearCookie(OAUTH_STATE_COOKIE_NAME, isHttps, true));
    return res;
  };

  const rate = checkRateLimit(`oauth_cb:${ip}`);
  if (!rate.allowed) {
    return clearStateAndRedirect('/?error=rate_limited');
  }

  try {
    const url = new URL(req.url);
    const oauthError = url.searchParams.get('error');
    if (oauthError) {
      if (oauthError === 'redirect_uri_mismatch') {
        return clearStateAndRedirect(
          `/?error=redirect_uri_mismatch&redirect_uri=${encodeURIComponent(expectedRedirectUri)}`
        );
      }
      if (oauthError === 'access_denied') {
        return clearStateAndRedirect('/?error=access_denied');
      }
      return clearStateAndRedirect(`/?error=${encodeURIComponent(oauthError)}`);
    }

    const code = url.searchParams.get('code');
    const returnedState = url.searchParams.get('state');
    if (!code || !returnedState) {
      recordFailedAttempt(`oauth_cb:${ip}`);
      return clearStateAndRedirect('/?error=oauth_invalid_request');
    }

    // 1. Validate OAuth CSRF state cookie
    const stateCookie = parseCookieFromHeader(req.headers.get('cookie'), OAUTH_STATE_COOKIE_NAME);
    const statePayload = await verifyJwt<OAuthStatePayload>(stateCookie, 'oauth_state');
    if (!statePayload) {
      recordFailedAttempt(`oauth_cb:${ip}`);
      return clearStateAndRedirect('/?error=oauth_state_expired');
    }

    const a = Buffer.from(returnedState, 'utf8');
    const b = Buffer.from(statePayload.state, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      recordFailedAttempt(`oauth_cb:${ip}`);
      return clearStateAndRedirect('/?error=oauth_state_mismatch');
    }

    // 2. Exchange authorization code & cryptographically validate Google ID token on server
    const { idToken } = await exchangeGoogleAuthCode(code, req);
    const claims = await verifyGoogleIdToken(idToken, statePayload.nonce);

    // 3. Create new user or load existing user account by Gmail address
    const { user, isNew } = await db.createOrLoadGoogleUser({
      email: claims.email,
      name: claims.name,
      googleId: claims.sub,
      avatarUrl: claims.picture,
    });

    if (user.status === 'SUSPENDED') {
      return clearStateAndRedirect('/?error=account_unavailable');
    }

    // 4. Enforce 15-minute verification lockout after 5 wrong attempts
    if (user.verificationLockedUntil && new Date(user.verificationLockedUntil).getTime() > Date.now()) {
      const retryMinutes = Math.ceil(
        (new Date(user.verificationLockedUntil).getTime() - Date.now()) / 60000
      );
      return clearStateAndRedirect(`/?error=verification_locked&retry=${retryMinutes}`);
    }

    // 5. Do NOT log the user in yet! Generate cryptographic 6-digit code (10-min expiry, stored hashed only)
    const { code: otpCode, codeHash } = generateSecureSixDigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await db.createLoginVerificationCode({
      userId: user.id,
      email: user.email,
      codeHash,
      expiresAt,
      isResend: false,
    });

    // 6. Send verification code to the user's Gmail address
    const emailResult = await sendLoginVerificationCodeEmail({
      to: user.email,
      name: user.name,
      code: otpCode,
    });

    if (!emailResult.success) {
      const reason = emailResult.errorCode || 'smtp_send_failed';
      return clearStateAndRedirect(`/?error=email_delivery_failed&reason=${encodeURIComponent(reason)}`);
    }

    await db.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'GOOGLE_OAUTH_SUCCESS',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
      metadata: { isNewUser: isNew, stage: 'otp_dispatched' },
    });

    // 7. Set signed pending-verification cookie & redirect to /verify-email
    const safeRedirect = sanitizeRedirectUrl(statePayload.redirect, '/dashboard');
    const response = NextResponse.redirect(`${appUrl}/verify-email`);
    response.headers.append('Set-Cookie', clearCookie(OAUTH_STATE_COOKIE_NAME, isHttps, true));

    await issuePendingVerificationCookies({
      user,
      redirect: safeRedirect,
      req,
      headers: response.headers,
    });

    return response;
  } catch (err: any) {
    console.error('[Google OAuth Callback] Verification error:', err);
    await db
      .recordAuditLog({
        email: 'unknown',
        event: 'GOOGLE_OAUTH_FAILURE',
        ipAddress: ip,
        userAgent: req.headers.get('user-agent') || 'Unknown',
        metadata: { code: err?.code || 'unknown', message: err?.message || 'OAuth failure' },
      })
      .catch(() => {});

    if (err instanceof GoogleOAuthError) {
      if (err.code === 'redirect_uri_mismatch') {
        return clearStateAndRedirect(
          `/?error=redirect_uri_mismatch&redirect_uri=${encodeURIComponent(
            err.redirectUri || expectedRedirectUri
          )}`
        );
      }
      if (err.code === 'invalid_client') {
        return clearStateAndRedirect('/?error=invalid_client');
      }
      if (err.code === 'missing_env') {
        return clearStateAndRedirect('/?error=missing_env');
      }
    }

    return clearStateAndRedirect('/?error=google_auth_failed');
  }
}

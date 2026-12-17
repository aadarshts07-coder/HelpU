import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sha256Hash } from '@/lib/security';
import { sanitizeRedirectUrl } from '@/lib/auth';
import { clearAllAuthCookies } from '@/lib/authServer';
import {
  ACCESS_COOKIE_NAME,
  ACCESS_TOKEN_TTL_SEC,
  AccessTokenPayload,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_SEC,
  RefreshTokenPayload,
  buildCookie,
  isRequestHttps,
  parseCookieFromHeader,
  resolvePublicAppOrigin,
  signJwt,
  verifyJwt,
} from '@/lib/session';

export const dynamic = 'force-dynamic';

type RefreshOutcome =
  | { ok: true; newAccessJwt: string; newRefreshJwt: string; user: { id: string; email: string } }
  | { ok: false; reason: string };

async function handleRefresh(req: Request): Promise<RefreshOutcome> {
  const cookieHeader = req.headers.get('cookie');
  const refreshToken = parseCookieFromHeader(cookieHeader, REFRESH_COOKIE_NAME);
  if (!refreshToken) {
    return { ok: false, reason: 'missing_refresh_cookie' };
  }

  const payload = await verifyJwt<RefreshTokenPayload>(refreshToken, 'refresh');
  if (!payload || !payload.sub || !payload.sid) {
    return { ok: false, reason: 'invalid_or_expired_refresh_jwt' };
  }

  const session = await db.getSessionById(payload.sid);
  if (!session || session.userId !== payload.sub || session.revokedAt) {
    return { ok: false, reason: 'session_missing_or_revoked' };
  }

  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    return { ok: false, reason: 'session_expired' };
  }

  // Verify refresh token matches hashed copy stored in DB (prevents token replay after rotation)
  const presentedHash = sha256Hash(refreshToken);
  if (session.refreshTokenHash !== presentedHash) {
    await db.revokeSession(session.id);
    return { ok: false, reason: 'refresh_token_reuse_detected' };
  }

  const user = await db.getUserById(payload.sub);
  if (!user || user.status !== 'ACTIVE') {
    return { ok: false, reason: 'user_missing_or_inactive' };
  }

  // Rotate refresh token + mint fresh short-lived access JWT
  const newJti = crypto.randomUUID();
  const newExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SEC * 1000).toISOString();

  const newAccessJwt = await signJwt<AccessTokenPayload>(
    {
      sub: user.id,
      email: user.email,
      sid: session.id,
      type: 'access',
    },
    ACCESS_TOKEN_TTL_SEC
  );

  const newRefreshJwt = await signJwt<RefreshTokenPayload>(
    {
      sub: user.id,
      sid: session.id,
      jti: newJti,
      type: 'refresh',
    },
    REFRESH_TOKEN_TTL_SEC
  );

  await db.rotateSessionRefreshHash(session.id, sha256Hash(newRefreshJwt), newExpiresAt);

  return { ok: true, newAccessJwt, newRefreshJwt, user };
}

function buildLoginRedirectUrl(appOrigin: string, redirectTarget: string, reason?: string): string {
  const loginUrl = new URL('/login', appOrigin);
  if (redirectTarget && redirectTarget !== '/') {
    loginUrl.searchParams.set('redirect', redirectTarget);
  }
  if (reason) {
    loginUrl.searchParams.set('session', reason);
  }
  return loginUrl.toString();
}

export async function GET(req: Request) {
  const appOrigin = resolvePublicAppOrigin(req);
  let redirectTarget = '/dashboard';

  try {
    const parsedUrl = new URL(req.url, appOrigin);
    redirectTarget = sanitizeRedirectUrl(parsedUrl.searchParams.get('redirect'), '/dashboard');
    const isHttps = isRequestHttps(req);

    const outcome = await handleRefresh(req);
    if (!outcome.ok) {
      console.warn('[Auth Refresh GET] Unsuccessful refresh, redirecting to /login:', {
        reason: outcome.reason,
        appOrigin,
        host: req.headers.get('x-forwarded-host') || req.headers.get('host'),
        proto: req.headers.get('x-forwarded-proto'),
      });
      const res = NextResponse.redirect(
        buildLoginRedirectUrl(appOrigin, redirectTarget, 'expired')
      );
      clearAllAuthCookies(req, res.headers);
      return res;
    }

    const destinationUrl = new URL(redirectTarget, appOrigin).toString();
    const res = NextResponse.redirect(destinationUrl);
    res.headers.append(
      'Set-Cookie',
      buildCookie(ACCESS_COOKIE_NAME, outcome.newAccessJwt, ACCESS_TOKEN_TTL_SEC, {
        httpOnly: true,
        isHttps,
        sameSite: 'Lax',
      })
    );
    res.headers.append(
      'Set-Cookie',
      buildCookie(REFRESH_COOKIE_NAME, outcome.newRefreshJwt, REFRESH_TOKEN_TTL_SEC, {
        httpOnly: true,
        isHttps,
        sameSite: 'Lax',
      })
    );
    return res;
  } catch (err: any) {
    console.error('[Auth Refresh GET] Unexpected error during refresh:', {
      message: err?.message,
      stack: err?.stack,
      appOrigin,
      hasJwtSecret: Boolean(process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET),
      rawAppUrlEnv: process.env.NEXT_PUBLIC_APP_URL || null,
      host: req.headers.get('x-forwarded-host') || req.headers.get('host'),
      proto: req.headers.get('x-forwarded-proto'),
    });

    const res = NextResponse.redirect(
      buildLoginRedirectUrl(appOrigin, redirectTarget, 'refresh_error')
    );
    try {
      clearAllAuthCookies(req, res.headers);
    } catch {
      // ignore cookie cleanup failure on fallback
    }
    return res;
  }
}

export async function POST(req: Request) {
  try {
    const isHttps = isRequestHttps(req);
    const outcome = await handleRefresh(req);

    if (!outcome.ok) {
      const res = NextResponse.json(
        { error: 'Session expired. Please sign in again.', reason: outcome.reason },
        { status: 401 }
      );
      clearAllAuthCookies(req, res.headers);
      return res;
    }

    const res = NextResponse.json({ success: true });
    res.headers.append(
      'Set-Cookie',
      buildCookie(ACCESS_COOKIE_NAME, outcome.newAccessJwt, ACCESS_TOKEN_TTL_SEC, {
        httpOnly: true,
        isHttps,
        sameSite: 'Lax',
      })
    );
    res.headers.append(
      'Set-Cookie',
      buildCookie(REFRESH_COOKIE_NAME, outcome.newRefreshJwt, REFRESH_TOKEN_TTL_SEC, {
        httpOnly: true,
        isHttps,
        sameSite: 'Lax',
      })
    );
    return res;
  } catch (err: any) {
    console.error('[Auth Refresh POST] Unexpected error during refresh:', {
      message: err?.message,
      stack: err?.stack,
      hasJwtSecret: Boolean(process.env.JWT_SECRET || process.env.NEXTAUTH_SECRET),
    });
    return NextResponse.json(
      { error: 'Failed to refresh session. Please sign in again.' },
      { status: 500 }
    );
  }
}

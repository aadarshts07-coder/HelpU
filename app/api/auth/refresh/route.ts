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
  signJwt,
  verifyJwt,
} from '@/lib/session';

export const dynamic = 'force-dynamic';

async function handleRefresh(req: Request) {
  const cookieHeader = req.headers.get('cookie');
  const refreshToken = parseCookieFromHeader(cookieHeader, REFRESH_COOKIE_NAME);
  if (!refreshToken) return null;

  const payload = await verifyJwt<RefreshTokenPayload>(refreshToken, 'refresh');
  if (!payload || !payload.sub || !payload.sid) return null;

  const session = await db.getSessionById(payload.sid);
  if (!session || session.userId !== payload.sub || session.revokedAt) {
    return null;
  }

  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    return null;
  }

  // Verify refresh token matches hashed copy stored in DB (prevents token replay after rotation)
  const presentedHash = sha256Hash(refreshToken);
  if (session.refreshTokenHash !== presentedHash) {
    // Possible refresh token reuse: revoke the entire session immediately
    await db.revokeSession(session.id);
    return null;
  }

  const user = await db.getUserById(payload.sub);
  if (!user || user.status !== 'ACTIVE') {
    return null;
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

  return { newAccessJwt, newRefreshJwt, user };
}

export async function GET(req: Request) {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const url = new URL(req.url);
  const redirectTarget = sanitizeRedirectUrl(url.searchParams.get('redirect'), '/dashboard');
  const isHttps = isRequestHttps(req);

  const refreshed = await handleRefresh(req);
  if (!refreshed) {
    const res = NextResponse.redirect(`${appUrl}/`);
    clearAllAuthCookies(req, res.headers);
    return res;
  }

  const res = NextResponse.redirect(`${appUrl}${redirectTarget}`);
  res.headers.append(
    'Set-Cookie',
    buildCookie(ACCESS_COOKIE_NAME, refreshed.newAccessJwt, ACCESS_TOKEN_TTL_SEC, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  res.headers.append(
    'Set-Cookie',
    buildCookie(REFRESH_COOKIE_NAME, refreshed.newRefreshJwt, REFRESH_TOKEN_TTL_SEC, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  return res;
}

export async function POST(req: Request) {
  const isHttps = isRequestHttps(req);
  const refreshed = await handleRefresh(req);

  if (!refreshed) {
    const res = NextResponse.json({ error: 'Session expired. Please sign in again.' }, { status: 401 });
    clearAllAuthCookies(req, res.headers);
    return res;
  }

  const res = NextResponse.json({ success: true });
  res.headers.append(
    'Set-Cookie',
    buildCookie(ACCESS_COOKIE_NAME, refreshed.newAccessJwt, ACCESS_TOKEN_TTL_SEC, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  res.headers.append(
    'Set-Cookie',
    buildCookie(REFRESH_COOKIE_NAME, refreshed.newRefreshJwt, REFRESH_TOKEN_TTL_SEC, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  return res;
}

import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { db } from './db';
import { sha256Hash } from './security';
import { UserAccount } from './types';
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  PENDING_AUTH_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  ACCESS_TOKEN_TTL_SEC,
  REFRESH_TOKEN_TTL_SEC,
  PENDING_AUTH_TTL_SEC,
  CSRF_TTL_SEC,
  AccessTokenPayload,
  RefreshTokenPayload,
  PendingAuthPayload,
  signJwt,
  verifyJwt,
  buildCookie,
  clearCookie,
  isRequestHttps,
  parseCookieFromHeader,
  generateSignedCsrfToken,
} from './session';

export interface AuthenticatedSession {
  user: UserAccount;
  sessionId: string;
}

/**
 * Issues a signed short-lived pending-verification cookie (does NOT grant app access).
 */
export async function issuePendingVerificationCookies(params: {
  user: UserAccount;
  redirect: string;
  req: Request;
  headers: Headers;
}): Promise<void> {
  const isHttps = isRequestHttps(params.req);
  const pendingJwt = await signJwt<PendingAuthPayload>(
    {
      sub: params.user.id,
      email: params.user.email,
      redirect: params.redirect || '/dashboard',
      type: 'pending_verification',
    },
    PENDING_AUTH_TTL_SEC
  );
  const csrfToken = await generateSignedCsrfToken();

  params.headers.append(
    'Set-Cookie',
    buildCookie(PENDING_AUTH_COOKIE_NAME, pendingJwt, PENDING_AUTH_TTL_SEC, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  params.headers.append(
    'Set-Cookie',
    buildCookie(CSRF_COOKIE_NAME, csrfToken, CSRF_TTL_SEC, {
      httpOnly: false,
      isHttps,
      sameSite: 'Lax',
    })
  );
}

/**
 * Issues full authenticated session cookies:
 * - Short-lived access JWT (`helpu_session`, 15 min)
 * - Revocable refresh JWT (`helpu_refresh`, 7 days, stored hashed in DB)
 * - Clears `helpu_pending_auth`
 */
export async function issueFullSessionCookies(params: {
  user: UserAccount;
  rememberMe?: boolean;
  req: Request;
  headers: Headers;
}): Promise<{ sessionId: string }> {
  const isHttps = isRequestHttps(params.req);
  const ipAddress = params.req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
  const userAgent = params.req.headers.get('user-agent') || 'Unknown';

  const refreshTtlSec = params.rememberMe ? 30 * 24 * 60 * 60 : REFRESH_TOKEN_TTL_SEC;
  const jti = crypto.randomUUID();
  const refreshExpiresAt = new Date(Date.now() + refreshTtlSec * 1000).toISOString();

  // First create session record with placeholder hash, then update with actual token hash
  const sessionRecord = await db.createSession({
    userId: params.user.id,
    refreshTokenHash: `pending_${jti}`,
    ipAddress,
    userAgent,
    expiresAt: refreshExpiresAt,
  });

  const accessJwt = await signJwt<AccessTokenPayload>(
    {
      sub: params.user.id,
      email: params.user.email,
      sid: sessionRecord.id,
      type: 'access',
    },
    ACCESS_TOKEN_TTL_SEC
  );

  const refreshJwt = await signJwt<RefreshTokenPayload>(
    {
      sub: params.user.id,
      sid: sessionRecord.id,
      jti,
      type: 'refresh',
    },
    refreshTtlSec
  );

  await db.rotateSessionRefreshHash(sessionRecord.id, sha256Hash(refreshJwt), refreshExpiresAt);
  const csrfToken = await generateSignedCsrfToken();

  params.headers.append(
    'Set-Cookie',
    buildCookie(ACCESS_COOKIE_NAME, accessJwt, ACCESS_TOKEN_TTL_SEC, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  params.headers.append(
    'Set-Cookie',
    buildCookie(REFRESH_COOKIE_NAME, refreshJwt, refreshTtlSec, {
      httpOnly: true,
      isHttps,
      sameSite: 'Lax',
    })
  );
  params.headers.append(
    'Set-Cookie',
    buildCookie(CSRF_COOKIE_NAME, csrfToken, CSRF_TTL_SEC, {
      httpOnly: false,
      isHttps,
      sameSite: 'Lax',
    })
  );
  params.headers.append('Set-Cookie', clearCookie(PENDING_AUTH_COOKIE_NAME, isHttps, true));

  return { sessionId: sessionRecord.id };
}

/**
 * Clears all session & pending verification cookies.
 */
export function clearAllAuthCookies(req: Request, headers: Headers): void {
  const isHttps = isRequestHttps(req);
  headers.append('Set-Cookie', clearCookie(ACCESS_COOKIE_NAME, isHttps, true));
  headers.append('Set-Cookie', clearCookie(REFRESH_COOKIE_NAME, isHttps, true));
  headers.append('Set-Cookie', clearCookie(PENDING_AUTH_COOKIE_NAME, isHttps, true));
}

/**
 * Verifies the caller's pending-verification cookie and loads the corresponding user.
 */
export async function requirePendingVerification(req: Request): Promise<{
  user: UserAccount;
  redirect: string;
} | null> {
  const cookieHeader = req.headers.get('cookie');
  const pendingToken = parseCookieFromHeader(cookieHeader, PENDING_AUTH_COOKIE_NAME);
  if (!pendingToken) return null;

  const payload = await verifyJwt<PendingAuthPayload>(pendingToken, 'pending_verification');
  if (!payload || !payload.sub) return null;

  const user = await db.getUserById(payload.sub);
  if (!user || user.status === 'SUSPENDED') return null;

  return {
    user,
    redirect: payload.redirect || '/dashboard',
  };
}

/**
 * Verifies the caller's active session (access JWT + non-revoked DB session).
 */
export async function requireAuth(req: Request): Promise<AuthenticatedSession | null> {
  const cookieHeader = req.headers.get('cookie');
  const accessToken = parseCookieFromHeader(cookieHeader, ACCESS_COOKIE_NAME);
  if (!accessToken) return null;

  const payload = await verifyJwt<AccessTokenPayload>(accessToken, 'access');
  if (!payload || !payload.sub || !payload.sid) return null;

  const session = await db.getSessionById(payload.sid);
  if (!session || session.userId !== payload.sub || session.revokedAt) {
    return null;
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    return null;
  }

  const user = await db.getUserById(payload.sub);
  if (!user || user.status !== 'ACTIVE') {
    return null;
  }

  return { user, sessionId: session.id };
}

/**
 * Returns authenticated user or a standardized 401 Unauthorized NextResponse.
 */
export async function requireAuthOr401(
  req: Request
): Promise<{ auth: AuthenticatedSession; errorResponse?: never } | { auth?: never; errorResponse: NextResponse }> {
  const auth = await requireAuth(req);
  if (!auth) {
    return {
      errorResponse: NextResponse.json(
        { error: 'Authentication required. Please sign in to continue.' },
        { status: 401 }
      ),
    };
  }
  return { auth };
}

/**
 * Masks an email address for UI display (e.g. "a***n@gmail.com").
 */
export function maskEmailAddress(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return 'your email';
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local[0]}${'*'.repeat(Math.min(5, local.length - 2))}${local[local.length - 1]}@${domain}`;
}

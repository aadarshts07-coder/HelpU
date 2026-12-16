import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { clearAllAuthCookies } from '@/lib/authServer';
import {
  ACCESS_COOKIE_NAME,
  AccessTokenPayload,
  REFRESH_COOKIE_NAME,
  RefreshTokenPayload,
  parseCookieFromHeader,
  verifyCsrfProtection,
  verifyJwt,
} from '@/lib/session';

export async function POST(req: Request) {
  const csrf = await verifyCsrfProtection(req, { requireCsrfHeader: false });
  if (!csrf.valid) {
    return NextResponse.json({ error: csrf.reason || 'Security check failed.' }, { status: 403 });
  }

  const cookieHeader = req.headers.get('cookie');
  const accessToken = parseCookieFromHeader(cookieHeader, ACCESS_COOKIE_NAME);
  const refreshToken = parseCookieFromHeader(cookieHeader, REFRESH_COOKIE_NAME);

  const accessPayload = await verifyJwt<AccessTokenPayload>(accessToken, 'access');
  const refreshPayload = !accessPayload
    ? await verifyJwt<RefreshTokenPayload>(refreshToken, 'refresh')
    : null;

  const sid = accessPayload?.sid || refreshPayload?.sid;
  const userId = accessPayload?.sub || refreshPayload?.sub;

  if (sid) {
    await db.revokeSession(sid);
  }
  if (userId) {
    const user = await db.getUserById(userId);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    await db.recordAuditLog({
      userId,
      email: user?.email || 'unknown',
      event: 'LOGOUT',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
    });
  }

  const response = NextResponse.json({ success: true, message: 'Logged out completely.' });
  clearAllAuthCookies(req, response.headers);
  return response;
}

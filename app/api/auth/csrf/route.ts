import { NextResponse } from 'next/server';
import {
  CSRF_COOKIE_NAME,
  CSRF_TTL_SEC,
  buildCookie,
  generateSignedCsrfToken,
  isRequestHttps,
  parseCookieFromHeader,
  verifySignedCsrfToken,
} from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const existing = parseCookieFromHeader(req.headers.get('cookie'), CSRF_COOKIE_NAME);
  if (existing && (await verifySignedCsrfToken(existing))) {
    return NextResponse.json({ csrfToken: existing });
  }

  const csrfToken = await generateSignedCsrfToken();
  const isHttps = isRequestHttps(req);
  const res = NextResponse.json({ csrfToken });
  res.headers.set(
    'Set-Cookie',
    buildCookie(CSRF_COOKIE_NAME, csrfToken, CSRF_TTL_SEC, {
      httpOnly: false,
      isHttps,
      sameSite: 'Lax',
    })
  );
  return res;
}

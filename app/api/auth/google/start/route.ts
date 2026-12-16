import { NextResponse } from 'next/server';
import { checkRateLimit, sanitizeRedirectUrl } from '@/lib/auth';
import { buildGoogleAuthUrl } from '@/lib/googleAuth';
import { getAuthEnvStatus } from '@/lib/env';
import {
  OAUTH_STATE_COOKIE_NAME,
  OAUTH_STATE_TTL_SEC,
  OAuthStatePayload,
  buildCookie,
  generateRandomHexEdge,
  isRequestHttps,
  signJwt,
} from '@/lib/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin).replace(/\/$/, '');
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

  const rate = checkRateLimit(`oauth_start:${ip}`);
  if (!rate.allowed) {
    return NextResponse.redirect(`${appUrl}/?error=rate_limited`);
  }

  const envStatus = getAuthEnvStatus();
  if (!envStatus.googleConfigured || !envStatus.jwtConfigured) {
    const missing = [...envStatus.missingGoogleVars, ...envStatus.missingJwtVars];
    return NextResponse.redirect(
      `${appUrl}/?error=missing_env&missing=${encodeURIComponent(missing.join(','))}`
    );
  }

  try {
    const url = new URL(req.url);
    const redirectTarget = sanitizeRedirectUrl(url.searchParams.get('redirect'), '/dashboard');
    const state = generateRandomHexEdge(32);
    const nonce = generateRandomHexEdge(32);

    const stateJwt = await signJwt<OAuthStatePayload>(
      {
        state,
        nonce,
        redirect: redirectTarget,
        type: 'oauth_state',
      },
      OAUTH_STATE_TTL_SEC
    );

    const authUrl = buildGoogleAuthUrl({ req, state, nonce });
    const isHttps = isRequestHttps(req);

    const response = NextResponse.redirect(authUrl);
    response.headers.append(
      'Set-Cookie',
      buildCookie(OAUTH_STATE_COOKIE_NAME, stateJwt, OAUTH_STATE_TTL_SEC, {
        httpOnly: true,
        isHttps,
        sameSite: 'Lax',
      })
    );
    return response;
  } catch (err) {
    console.error('[Google OAuth Start] Error:', err);
    return NextResponse.redirect(`${appUrl}/?error=oauth_start_failed`);
  }
}

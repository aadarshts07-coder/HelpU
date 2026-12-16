import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { checkRateLimit, recordFailedAttempt, sanitizeRedirectUrl } from '@/lib/auth';
import { verifyGoogleIdToken, isGoogleOAuthConfigured } from '@/lib/googleAuth';
import { generateSecureSixDigitCode } from '@/lib/security';
import { sendLoginVerificationCodeEmail } from '@/lib/email';
import { issuePendingVerificationCookies } from '@/lib/authServer';
import { verifyCsrfProtection } from '@/lib/session';

const GoogleIdTokenSchema = z.object({
  idToken: z.string().min(20, 'Valid Google ID token is required.'),
  redirect: z.string().optional(),
});

/**
 * POST /api/auth/google
 * Server-side Google ID token verification endpoint.
 * Never logs the user in directly — always creates/loads the account and sends
 * a 6-digit verification code to the user's Gmail address.
 */
export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

  try {
    const csrf = await verifyCsrfProtection(req, { requireCsrfHeader: true });
    if (!csrf.valid) {
      return NextResponse.json({ error: csrf.reason || 'CSRF validation failed.' }, { status: 403 });
    }

    const rate = checkRateLimit(`google_login:${ip}`);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Too many sign-in attempts. Please wait ${rate.retryAfterSeconds} seconds.` },
        { status: 429 }
      );
    }

    if (!isGoogleOAuthConfigured()) {
      return NextResponse.json(
        { error: 'Google OAuth is not configured on the server.' },
        { status: 503 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = GoogleIdTokenSchema.safeParse(rawBody);
    if (!parsed.success) {
      recordFailedAttempt(`google_login:${ip}`);
      return NextResponse.json({ error: 'Authentication could not be verified.' }, { status: 400 });
    }

    const claims = await verifyGoogleIdToken(parsed.data.idToken);
    const { user, isNew } = await db.createOrLoadGoogleUser({
      email: claims.email,
      name: claims.name,
      googleId: claims.sub,
      avatarUrl: claims.picture,
    });

    if (user.status === 'SUSPENDED') {
      return NextResponse.json({ error: 'Unable to complete sign-in.' }, { status: 403 });
    }

    if (user.verificationLockedUntil && new Date(user.verificationLockedUntil).getTime() > Date.now()) {
      const retryAfterSeconds = Math.ceil(
        (new Date(user.verificationLockedUntil).getTime() - Date.now()) / 1000
      );
      return NextResponse.json(
        {
          error: 'Too many incorrect verification attempts. Please wait 15 minutes before trying again.',
          locked: true,
          retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    const { code, codeHash } = generateSecureSixDigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await db.createLoginVerificationCode({
      userId: user.id,
      email: user.email,
      codeHash,
      expiresAt,
      isResend: false,
    });

    const emailRes = await sendLoginVerificationCodeEmail({
      to: user.email,
      name: user.name,
      code,
    });

    if (!emailRes.success) {
      return NextResponse.json(
        { error: 'Unable to send verification email. Please try again.' },
        { status: 500 }
      );
    }

    await db.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'GOOGLE_OAUTH_SUCCESS',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
      metadata: { isNewUser: isNew, method: 'id_token' },
    });

    const safeRedirect = sanitizeRedirectUrl(parsed.data.redirect, '/dashboard');
    const response = NextResponse.json({
      success: true,
      requiresVerification: true,
      nextUrl: '/verify-email',
    });

    await issuePendingVerificationCookies({
      user,
      redirect: safeRedirect,
      req,
      headers: response.headers,
    });

    return response;
  } catch (err) {
    recordFailedAttempt(`google_login:${ip}`);
    console.error('[API POST /api/auth/google] Error:', err);
    return NextResponse.json(
      { error: 'Google authentication could not be verified.' },
      { status: 401 }
    );
  }
}

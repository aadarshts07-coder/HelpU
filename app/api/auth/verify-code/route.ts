import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { checkRateLimit, recordFailedAttempt, resetRateLimit, sanitizeRedirectUrl } from '@/lib/auth';
import { verifyHashedCode } from '@/lib/security';
import { issueFullSessionCookies, requirePendingVerification } from '@/lib/authServer';
import { verifyCsrfProtection } from '@/lib/session';

const VerifyCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Please enter a valid 6-digit verification code.'),
});

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

  try {
    const csrf = await verifyCsrfProtection(req, { requireCsrfHeader: true });
    if (!csrf.valid) {
      return NextResponse.json({ error: csrf.reason || 'Security check failed.' }, { status: 403 });
    }

    const ipRate = checkRateLimit(`verify_ip:${ip}`);
    if (!ipRate.allowed) {
      return NextResponse.json(
        {
          error: `Too many verification attempts. Please wait ${ipRate.retryAfterSeconds} seconds.`,
          locked: true,
          retryAfterSeconds: ipRate.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    // 1. Validate pending verification session (never reveal account existence if missing)
    const pending = await requirePendingVerification(req);
    if (!pending) {
      recordFailedAttempt(`verify_ip:${ip}`);
      return NextResponse.json(
        { error: 'Verification session is invalid or has expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const { user, redirect } = pending;

    // 2. Check 15-minute user verification lockout
    if (user.verificationLockedUntil && new Date(user.verificationLockedUntil).getTime() > Date.now()) {
      const retryAfterSeconds = Math.ceil(
        (new Date(user.verificationLockedUntil).getTime() - Date.now()) / 1000
      );
      const mins = Math.ceil(retryAfterSeconds / 60);
      return NextResponse.json(
        {
          error: `Too many incorrect attempts. Verification is locked for ${mins} minute${mins === 1 ? '' : 's'}.`,
          locked: true,
          retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    // 3. Validate 6-digit input
    const rawBody = await req.json().catch(() => ({}));
    const parsed = VerifyCodeSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Please enter a valid 6-digit code.' },
        { status: 400 }
      );
    }

    // 4. Load latest unused verification code
    const codeRecord = await db.getLatestActiveVerificationCode(user.id);
    if (!codeRecord) {
      return NextResponse.json(
        { error: 'Verification code is invalid or expired. Please request a new code.' },
        { status: 400 }
      );
    }

    // 5. Enforce 10-minute expiry
    if (new Date(codeRecord.expiresAt).getTime() <= Date.now()) {
      await db.consumeVerificationCode(codeRecord.id, user.id);
      return NextResponse.json(
        {
          error: 'This verification code has expired (10-minute limit). Please click Resend code.',
          expired: true,
        },
        { status: 400 }
      );
    }

    // 6. Constant-time comparison against stored HMAC hash
    const isValid = verifyHashedCode(parsed.data.code, codeRecord.codeHash);
    if (!isValid) {
      recordFailedAttempt(`verify_ip:${ip}`);
      const failure = await db.recordVerificationFailure(codeRecord.id, user.id, 5, 15);

      await db.recordAuditLog({
        userId: user.id,
        email: user.email,
        event: failure.locked ? 'VERIFICATION_LOCKED' : 'VERIFICATION_FAILED',
        ipAddress: ip,
        userAgent: req.headers.get('user-agent') || 'Unknown',
        metadata: { attempts: failure.attempts },
      });

      if (failure.locked) {
        return NextResponse.json(
          {
            error: 'Too many wrong attempts (5/5). Verification is locked for 15 minutes.',
            locked: true,
            retryAfterSeconds: 15 * 60,
          },
          { status: 429 }
        );
      }

      const remaining = Math.max(0, 5 - failure.attempts);
      return NextResponse.json(
        {
          error: `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
          attemptsRemaining: remaining,
        },
        { status: 400 }
      );
    }

    // 7. Code is valid -> consume immediately (single-use), activate user, update lastLoginAt
    await db.consumeVerificationCode(codeRecord.id, user.id);
    const nowIso = new Date().toISOString();
    const updatedUser = await db.updateUser(user.id, {
      status: 'ACTIVE',
      emailVerified: user.emailVerified || nowIso,
      lastLoginAt: nowIso,
      verificationLockedUntil: null,
      failedLoginAttempts: 0,
      lockedUntil: null,
    });
    resetRateLimit(`verify_ip:${ip}`);

    await db.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'LOGIN_SUCCESS',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
      metadata: { method: 'google_oauth_email_otp' },
    });

    // 8. Create revocable session & issue short-lived JWT + refresh cookies
    const safeRedirect =
      updatedUser?.onboardingCompleted === false
        ? '/welcome'
        : sanitizeRedirectUrl(redirect, '/dashboard');
    const response = NextResponse.json({
      success: true,
      message: 'Verification successful! Redirecting to your workspace...',
      redirect: safeRedirect,
    });

    await issueFullSessionCookies({
      user: updatedUser || user,
      req,
      headers: response.headers,
    });

    return response;
  } catch (err) {
    console.error('[API POST /api/auth/verify-code] Error:', err);
    return NextResponse.json(
      { error: 'Unable to verify code. Please try again.' },
      { status: 500 }
    );
  }
}

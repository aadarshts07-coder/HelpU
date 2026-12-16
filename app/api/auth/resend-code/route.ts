import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { checkRateLimit, recordFailedAttempt } from '@/lib/auth';
import { generateSecureSixDigitCode } from '@/lib/security';
import { sendLoginVerificationCodeEmail } from '@/lib/email';
import { requirePendingVerification } from '@/lib/authServer';
import { verifyCsrfProtection } from '@/lib/session';

export async function POST(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

  try {
    const csrf = await verifyCsrfProtection(req, { requireCsrfHeader: true });
    if (!csrf.valid) {
      return NextResponse.json({ error: csrf.reason || 'Security check failed.' }, { status: 403 });
    }

    const ipRate = checkRateLimit(`resend_ip:${ip}`);
    if (!ipRate.allowed) {
      return NextResponse.json(
        { error: `Please wait ${ipRate.retryAfterSeconds} seconds before trying again.` },
        { status: 429 }
      );
    }

    const pending = await requirePendingVerification(req);
    if (!pending) {
      recordFailedAttempt(`resend_ip:${ip}`);
      // Generic response so account existence cannot be probed
      return NextResponse.json(
        { error: 'Verification session is invalid or has expired. Please sign in again.' },
        { status: 401 }
      );
    }

    const { user } = pending;

    // 1. Check 15-minute verification lockout
    if (user.verificationLockedUntil && new Date(user.verificationLockedUntil).getTime() > Date.now()) {
      const retryAfterSeconds = Math.ceil(
        (new Date(user.verificationLockedUntil).getTime() - Date.now()) / 1000
      );
      const mins = Math.ceil(retryAfterSeconds / 60);
      return NextResponse.json(
        {
          error: `Verification is locked due to too many failed attempts. Please wait ${mins} minute${mins === 1 ? '' : 's'}.`,
          locked: true,
          retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    // 2. Enforce 60-second cooldown
    const lastSentAt = await db.getLastVerificationCodeCreatedAt(user.id);
    if (lastSentAt) {
      const elapsedMs = Date.now() - new Date(lastSentAt).getTime();
      if (elapsedMs < 60 * 1000) {
        const retryAfterSeconds = Math.ceil((60 * 1000 - elapsedMs) / 1000);
        return NextResponse.json(
          {
            error: `Please wait ${retryAfterSeconds} seconds before requesting another code.`,
            retryAfterSeconds,
          },
          { status: 429 }
        );
      }
    }

    // 3. Enforce max 3 resends per hour
    const recentResends = await db.countRecentResends(user.id, 60 * 60 * 1000);
    if (recentResends >= 3) {
      return NextResponse.json(
        {
          error: 'Maximum limit of 3 code resends per hour reached. Please try again later.',
          resendsRemainingThisHour: 0,
        },
        { status: 429 }
      );
    }

    // 4. Generate & store hashed 6-digit code (10-min expiry)
    const { code, codeHash } = generateSecureSixDigitCode();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

    await db.createLoginVerificationCode({
      userId: user.id,
      email: user.email,
      codeHash,
      expiresAt,
      isResend: true,
    });

    const emailRes = await sendLoginVerificationCodeEmail({
      to: user.email,
      name: user.name,
      code,
    });

    if (!emailRes.success) {
      return NextResponse.json(
        { error: 'Unable to send verification email right now. Please try again.' },
        { status: 500 }
      );
    }

    await db.recordAuditLog({
      userId: user.id,
      email: user.email,
      event: 'TOKEN_RESENT',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
    });

    return NextResponse.json({
      success: true,
      message: 'A new 6-digit verification code has been sent to your email.',
      cooldownSeconds: 60,
      resendsRemainingThisHour: Math.max(0, 3 - (recentResends + 1)),
    });
  } catch (err) {
    console.error('[API POST /api/auth/resend-code] Error:', err);
    return NextResponse.json(
      { error: 'Unable to resend verification code.' },
      { status: 500 }
    );
  }
}

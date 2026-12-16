import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { verifyPassword } from '@/lib/security';
import {
  checkRateLimit,
  recordFailedAttempt,
  resetRateLimit,
  sanitizeRedirectUrl,
} from '@/lib/auth';
import { issueFullSessionCookies } from '@/lib/authServer';

const LoginSchema = z.object({
  identifier: z.string().trim().min(1, 'Please enter your username or email.').optional(),
  email: z.string().trim().optional(),
  username: z.string().trim().optional(),
  password: z.string().min(1, 'Please enter your password.'),
  rememberMe: z.boolean().optional().default(false),
  redirect: z.string().optional(),
});

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
    const rawBody = await req.json().catch(() => ({}));
    const parsed = LoginSchema.safeParse(rawBody);

    if (!parsed.success) {
      const first = parsed.error.issues[0];
      return NextResponse.json(
        { error: first?.message || 'Username/email and password are required.' },
        { status: 400 }
      );
    }

    const rawIdentifier = (
      parsed.data.identifier ||
      parsed.data.username ||
      parsed.data.email ||
      ''
    )
      .trim()
      .toLowerCase();

    if (!rawIdentifier) {
      return NextResponse.json(
        { error: 'Please enter your username or email.', field: 'identifier' },
        { status: 400 }
      );
    }

    const { password, rememberMe, redirect } = parsed.data;
    const rateLimitKey = `${ip}:${rawIdentifier}`;

    // 1. IP & identifier rate limit check
    const rateCheck = checkRateLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Too many unsuccessful login attempts. Please wait ${rateCheck.retryAfterSeconds} seconds before trying again.`,
          locked: true,
          retryAfter: rateCheck.retryAfterSeconds,
        },
        { status: 429 }
      );
    }

    // 2. Lookup user by username OR email
    const user = await db.getUserByIdentifier(rawIdentifier);

    if (user) {
      // Check user-level lockout
      if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
        const retrySeconds = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 1000);
        return NextResponse.json(
          {
            error: `Account temporarily locked due to repeated failed attempts. Please retry in ${retrySeconds} seconds.`,
            locked: true,
          },
          { status: 429 }
        );
      }

      // Verify password hash (constant-time via scrypt + timingSafeEqual)
      const passwordMatches = await verifyPassword(password, user.passwordHash);

      if (!passwordMatches) {
        const newFailed = (user.failedLoginAttempts || 0) + 1;
        const willLock = newFailed >= 5;
        const lockedUntil = willLock ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;

        await db.updateUser(user.id, {
          failedLoginAttempts: newFailed,
          lockedUntil,
        });

        recordFailedAttempt(rateLimitKey);

        await db.recordAuditLog({
          userId: user.id,
          email: user.email,
          event: willLock ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILURE',
          ipAddress: ip,
          userAgent: req.headers.get('user-agent') || 'Unknown',
        });

        if (willLock) {
          return NextResponse.json(
            {
              error: 'Too many failed login attempts. Your account is temporarily locked for 5 minutes.',
              locked: true,
            },
            { status: 429 }
          );
        }

        return NextResponse.json(
          { error: 'Invalid username/email or password.' },
          { status: 401 }
        );
      }

      if (user.status === 'SUSPENDED') {
        return NextResponse.json(
          { error: 'Your account has been suspended. Please contact support.' },
          { status: 403 }
        );
      }

      // Optional TOTP 2FA if user explicitly enabled it in Settings
      if (user.twoFactorEnabled) {
        return NextResponse.json({
          requires2FA: true,
          userId: user.id,
          email: user.email,
        });
      }

      // Username/password authentication succeeds directly (never blocked by email OTP)
      const nowIso = new Date().toISOString();
      const updatedUser = await db.updateUser(user.id, {
        status: 'ACTIVE',
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: nowIso,
      });
      resetRateLimit(rateLimitKey);

      const safeRedirect =
        user.onboardingCompleted === false
          ? '/welcome'
          : sanitizeRedirectUrl(redirect, '/dashboard');

      await db.recordAuditLog({
        userId: user.id,
        email: user.email,
        event: 'LOGIN_SUCCESS',
        ipAddress: ip,
        userAgent: req.headers.get('user-agent') || 'Unknown',
        metadata: { method: 'password' },
      });

      const response = NextResponse.json({
        success: true,
        redirect: safeRedirect,
        user: {
          id: user.id,
          name: user.name,
          username: user.username || null,
          email: user.email,
          onboardingCompleted: Boolean(user.onboardingCompleted),
        },
      });

      await issueFullSessionCookies({
        user: updatedUser || user,
        rememberMe: Boolean(rememberMe),
        req,
        headers: response.headers,
      });

      return response;
    }

    // Unknown account -> generic error without revealing whether account exists
    recordFailedAttempt(rateLimitKey);
    await db.recordAuditLog({
      email: rawIdentifier,
      event: 'LOGIN_FAILURE',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
    });

    return NextResponse.json(
      { error: 'Invalid username/email or password.' },
      { status: 401 }
    );
  } catch (err: any) {
    console.error('[API POST /api/auth/login] Error:', err);
    return NextResponse.json(
      { error: 'An unexpected error occurred during login. Please try again.' },
      { status: 500 }
    );
  }
}

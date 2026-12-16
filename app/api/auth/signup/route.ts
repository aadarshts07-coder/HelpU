import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { hashPassword, isDisposableEmail } from '@/lib/security';
import { checkRateLimit, recordFailedAttempt } from '@/lib/auth';
import { issueFullSessionCookies } from '@/lib/authServer';

const SignupSchema = z
  .object({
    name: z.string().trim().min(2, 'Full name must be at least 2 characters.'),
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9_]{3,20}$/,
        'Username must be 3-20 characters using only letters, numbers, and underscores.'
      ),
    email: z.string().trim().toLowerCase().email('Please provide a valid email address.'),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters long.')
      .regex(/[A-Z]/, 'Password must include at least one uppercase letter.')
      .regex(/[a-z]/, 'Password must include at least one lowercase letter.')
      .regex(/\d/, 'Password must include at least one number.'),
    confirmPassword: z.string().optional(),
  })
  .refine((data) => data.confirmPassword === undefined || data.password === data.confirmPassword, {
    message: 'Passwords do not match.',
    path: ['confirmPassword'],
  });

export async function POST(req: Request) {
  try {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';

    const rateCheck = checkRateLimit(`signup:${ip}`);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Too many sign-up attempts from this network. Please wait ${rateCheck.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => ({}));
    const parsed = SignupSchema.safeParse(rawBody);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          error: firstIssue?.message || 'Please check your registration details.',
          field: firstIssue?.path?.[0] || undefined,
        },
        { status: 400 }
      );
    }

    const { name, username, email, password } = parsed.data;

    if (isDisposableEmail(email)) {
      recordFailedAttempt(`signup:${ip}`);
      return NextResponse.json(
        {
          error: 'Temporary and disposable email addresses are not permitted.',
          field: 'email',
        },
        { status: 400 }
      );
    }

    // Check username availability
    const existingUsername = await db.getUserByUsername(username);
    if (existingUsername) {
      return NextResponse.json(
        {
          error: 'That username is already taken. Please choose another one.',
          field: 'username',
        },
        { status: 409 }
      );
    }

    // Check email availability
    const existingEmail = await db.getUserByEmail(email);
    if (existingEmail) {
      return NextResponse.json(
        {
          error: 'An account with this email already exists. Try signing in instead.',
          field: 'email',
        },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(password);
    const nowIso = new Date().toISOString();

    const newUser = await db.createUser({
      email,
      username,
      name,
      avatarUrl: null,
      googleId: null,
      authProvider: 'password',
      onboardingCompleted: false,
      status: 'ACTIVE',
      emailVerified: null,
      passwordHash,
      failedLoginAttempts: 0,
      lockedUntil: null,
      verificationLockedUntil: null,
      twoFactorEnabled: false,
      lastLoginAt: nowIso,
    });

    await db.recordAuditLog({
      userId: newUser.id,
      email: newUser.email,
      event: 'SIGNUP',
      ipAddress: ip,
      userAgent: req.headers.get('user-agent') || 'Unknown',
      metadata: { username, method: 'password' },
    });

    const response = NextResponse.json({
      success: true,
      redirect: '/welcome',
      user: {
        id: newUser.id,
        name: newUser.name,
        username: newUser.username,
        email: newUser.email,
        onboardingCompleted: false,
      },
    });

    await issueFullSessionCookies({
      user: newUser,
      rememberMe: true,
      req,
      headers: response.headers,
    });

    return response;
  } catch (err: any) {
    console.error('[API POST /api/auth/signup] Error:', err);
    return NextResponse.json(
      { error: 'An unexpected error occurred during account creation. Please try again.' },
      { status: 500 }
    );
  }
}

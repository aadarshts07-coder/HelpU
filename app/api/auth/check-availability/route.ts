import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { checkRateLimit } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || '127.0.0.1';
  const rate = checkRateLimit(`avail:${ip}`);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429 });
  }

  const { searchParams } = new URL(req.url);
  const rawUsername = searchParams.get('username');
  const rawEmail = searchParams.get('email');

  const result: {
    usernameAvailable?: boolean;
    usernameValid?: boolean;
    usernameReason?: string;
    emailAvailable?: boolean;
    emailValid?: boolean;
    emailReason?: string;
  } = {};

  if (rawUsername !== null) {
    const clean = rawUsername.trim().toLowerCase();
    const validFormat = /^[a-z0-9_]{3,20}$/.test(clean);
    result.usernameValid = validFormat;
    if (!validFormat) {
      result.usernameAvailable = false;
      result.usernameReason = 'Use 3-20 characters: letters, numbers, or underscore.';
    } else {
      const existing = await db.getUserByUsername(clean);
      result.usernameAvailable = !existing;
      if (existing) result.usernameReason = 'Username is already taken.';
    }
  }

  if (rawEmail !== null) {
    const clean = rawEmail.trim().toLowerCase();
    const validFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
    result.emailValid = validFormat;
    if (!validFormat) {
      result.emailAvailable = false;
      result.emailReason = 'Enter a valid email address.';
    } else {
      const existing = await db.getUserByEmail(clean);
      result.emailAvailable = !existing;
      if (existing) result.emailReason = 'An account with this email already exists.';
    }
  }

  return NextResponse.json(result);
}

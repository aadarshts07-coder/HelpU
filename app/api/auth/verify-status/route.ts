import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { maskEmailAddress, requirePendingVerification } from '@/lib/authServer';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const pending = await requirePendingVerification(req);
  if (!pending) {
    return NextResponse.json({ pending: false }, { status: 401 });
  }

  const { user } = pending;
  const activeCode = await db.getLatestActiveVerificationCode(user.id);
  const lastSentAt = await db.getLastVerificationCodeCreatedAt(user.id);
  const recentResends = await db.countRecentResends(user.id, 60 * 60 * 1000);

  const now = Date.now();
  const lockRemainingSeconds =
    user.verificationLockedUntil && new Date(user.verificationLockedUntil).getTime() > now
      ? Math.ceil((new Date(user.verificationLockedUntil).getTime() - now) / 1000)
      : 0;

  const cooldownRemainingSeconds = lastSentAt
    ? Math.max(0, Math.ceil((new Date(lastSentAt).getTime() + 60 * 1000 - now) / 1000))
    : 0;

  return NextResponse.json({
    pending: true,
    maskedEmail: maskEmailAddress(user.email),
    name: user.name,
    expiresAt: activeCode?.expiresAt || null,
    attemptsUsed: activeCode?.attempts || 0,
    maxAttempts: 5,
    cooldownRemainingSeconds,
    resendsRemainingThisHour: Math.max(0, 3 - recentResends),
    locked: lockRemainingSeconds > 0,
    lockRemainingSeconds,
  });
}

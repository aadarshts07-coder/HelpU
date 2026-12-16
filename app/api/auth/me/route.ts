import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/authServer';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (!auth) {
    return NextResponse.json({ authenticated: false, user: null }, { status: 401 });
  }

  return NextResponse.json({
    authenticated: true,
    user: {
      id: auth.user.id,
      name: auth.user.name,
      username: auth.user.username || null,
      email: auth.user.email,
      avatarUrl: auth.user.avatarUrl || null,
      onboardingCompleted: Boolean(auth.user.onboardingCompleted),
      createdAt: auth.user.createdAt,
      lastLoginAt: auth.user.lastLoginAt || null,
    },
  });
}

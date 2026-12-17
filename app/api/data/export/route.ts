import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuthOr401 } from '@/lib/authServer';
import {
  sanitizeApplicationForPublic,
  sanitizeNotificationForPublic,
} from '@/lib/careers/sanitizer';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const rawData = await db.exportAllUserData(auth.user.id);
    const data = {
      ...rawData,
      applications: Array.isArray(rawData.applications)
        ? rawData.applications.map((a: any) => sanitizeApplicationForPublic(a))
        : [],
      notifications: Array.isArray(rawData.notifications)
        ? rawData.notifications.map((n: any) => sanitizeNotificationForPublic(n))
        : [],
    };
    return new NextResponse(JSON.stringify(data, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="helpu_user_data_export.json"',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

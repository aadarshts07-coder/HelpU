import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuthOr401 } from '@/lib/authServer';
import { sanitizeNotificationForPublic } from '@/lib/careers/sanitizer';

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const rawNotifications = await db.getNotifications(auth.user.id);
    const notifications = rawNotifications.map((n) => sanitizeNotificationForPublic(n));
    const unreadCount = notifications.filter(n => !n.read).length;
    return NextResponse.json({ notifications, unreadCount });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const { action, id } = await req.json();

    if (action === 'mark_all_read') {
      await db.markAllNotificationsRead(auth.user.id);
      return NextResponse.json({ success: true });
    }

    if (action === 'mark_read' && id) {
      await db.markNotificationRead(auth.user.id, id);
      return NextResponse.json({ success: true });
    }

    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

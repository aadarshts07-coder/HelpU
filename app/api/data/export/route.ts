import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuthOr401 } from '@/lib/authServer';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const data = await db.exportAllUserData(auth.user.id);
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

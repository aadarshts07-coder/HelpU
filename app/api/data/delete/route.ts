import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { deleteUserToolsData } from '@/lib/userToolsStore';
import { clearAllAuthCookies, requireAuthOr401 } from '@/lib/authServer';

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const { confirmText } = await req.json();

    if (confirmText !== 'DELETE') {
      return NextResponse.json(
        { error: 'Confirmation required. Please type DELETE to purge your account data.' },
        { status: 400 }
      );
    }

    await db.deleteAllUserData(auth.user.id);
    deleteUserToolsData(auth.user.id);

    const res = NextResponse.json({
      success: true,
      message: 'All your profile, credentials, applications, and logs have been permanently deleted.',
    });
    clearAllAuthCookies(req, res.headers);
    return res;
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

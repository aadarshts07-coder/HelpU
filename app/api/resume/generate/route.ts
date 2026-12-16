import { NextResponse } from 'next/server';
import { generateATSResume } from '@/lib/ai';
import { requireAuthOr401 } from '@/lib/authServer';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const body = await req.json().catch(() => ({}));
    const profile = await getEffectiveCandidateProfile(auth.user.id);
    const targetRole = body.targetRole || profile.targetJobTitles[0];

    const resume = await generateATSResume(profile, targetRole);
    return NextResponse.json({ resume, success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

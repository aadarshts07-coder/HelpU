import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { triggerProfilePipeline } from '@/lib/pipeline';
import { requireAuthOr401 } from '@/lib/authServer';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const status = await db.getPipelineStatus(auth.user.id);
    const resumeVersions = await db.getResumeVersions(auth.user.id);
    return NextResponse.json({
      status,
      resumeVersions,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const profile = await getEffectiveCandidateProfile(auth.user.id);
    // Immediate pipeline execution triggered manually
    triggerProfilePipeline(profile, true);
    return NextResponse.json({ success: true, message: 'Pipeline triggered immediately' });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuthOr401 } from '@/lib/authServer';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const profile = await getEffectiveCandidateProfile(auth.user.id);
    const versions = await db.getResumeVersions(auth.user.id);
    const latest = versions[versions.length - 1];
    console.log(`[DIAGNOSE /resume/versions] User: ${auth.user.id} | Profile updatedAt: ${profile.updatedAt} | Displayed Resume: ${latest?.label}`);
    return NextResponse.json({ versions, profileUpdatedAt: profile.updatedAt });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { generateTailoredCoverLetter } from '@/lib/ai';
import { requireAuthOr401 } from '@/lib/authServer';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const { title, company, description } = await req.json();
    if (!title || !company) {
      return NextResponse.json({ error: 'Job title and company are required' }, { status: 400 });
    }

    const profile = await getEffectiveCandidateProfile(auth.user.id);
    const coverLetter = await generateTailoredCoverLetter(profile, {
      title,
      company,
      description: description || `Software role at ${company}`,
    });

    return NextResponse.json({ coverLetter, success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

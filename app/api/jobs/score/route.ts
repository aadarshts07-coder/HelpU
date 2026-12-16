import { NextResponse } from 'next/server';
import { scoreJobMatch } from '@/lib/ai';
import { requireAuthOr401 } from '@/lib/authServer';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const { title, company, description, location } = await req.json();
    if (!title || !description) {
      return NextResponse.json({ error: 'Title and description required' }, { status: 400 });
    }

    const profile = await getEffectiveCandidateProfile(auth.user.id);
    const result = await scoreJobMatch(profile, { title, company, description, location });

    return NextResponse.json(result);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

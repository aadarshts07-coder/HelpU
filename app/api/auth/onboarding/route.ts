import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireAuthOr401 } from '@/lib/authServer';

const OnboardingSchema = z.object({
  skip: z.boolean().optional().default(false),
  resumeSummary: z.string().trim().max(4000).optional(),
  targetRoles: z.array(z.string().trim().min(1)).optional(),
  preferredLocations: z.array(z.string().trim().min(1)).optional(),
  workPreference: z.enum(['remote', 'hybrid', 'onsite', 'any']).optional(),
});

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const rawBody = await req.json().catch(() => ({}));
    const parsed = OnboardingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid onboarding details.' },
        { status: 400 }
      );
    }

    const { skip, resumeSummary, targetRoles, preferredLocations, workPreference } = parsed.data;

    if (!skip) {
      const profilePatch: Record<string, any> = {};
      if (resumeSummary && resumeSummary.length > 0) {
        profilePatch.summary = resumeSummary;
      }
      if (targetRoles && targetRoles.length > 0) {
        profilePatch.targetJobTitles = targetRoles;
      }
      if (preferredLocations && preferredLocations.length > 0) {
        profilePatch.preferredLocations = preferredLocations;
      }
      if (workPreference) {
        profilePatch.workPreference = workPreference;
      }

      if (Object.keys(profilePatch).length > 0) {
        await db.updateProfile(auth.user.id, profilePatch);
      }
    }

    await db.updateUser(auth.user.id, { onboardingCompleted: true });

    return NextResponse.json({
      success: true,
      redirect: '/dashboard',
    });
  } catch (err: any) {
    console.error('[API POST /api/auth/onboarding] Error:', err);
    return NextResponse.json({ error: 'Unable to save onboarding progress.' }, { status: 500 });
  }
}

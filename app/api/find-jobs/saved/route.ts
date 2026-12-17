import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthOr401 } from '@/lib/authServer';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr } from '@/lib/currency';
import { db } from '@/lib/db';
import {
  clearSavedJobsForUser,
  deleteSavedJobForUser,
  getSavedJobsForUser,
  saveJobForUser,
  updateSavedJobForUser,
} from '@/lib/userToolsStore';
import {
  isDirectCompanyPortal,
  sanitizeApplicationForPublic,
} from '@/lib/careers/sanitizer';

export const dynamic = 'force-dynamic';

const StatusEnum = z.enum([
  'Saved',
  'Needs Action',
  'Applied',
  'Failed',
  'Interview',
  'Accepted',
  'Offer',
  'Rejected',
]);

const SaveJobSchema = z.object({
  externalId: z.string().max(120).optional(),
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(160),
  location: z.string().trim().max(160).default('Remote'),
  workMode: z.string().trim().max(40).default('remote'),
  jobType: z.string().trim().max(40).default('fulltime'),
  salary: z.string().trim().max(120).optional(),
  salaryCurrency: z.string().trim().max(12).optional(),
  sourceName: z.string().trim().max(80).optional().default('Employer Portal'),
  sourceUrl: z
    .string()
    .trim()
    .min(1)
    .refine(
      (val) => /^https?:\/\//i.test(val) || val.startsWith('/api/jobs/redirect'),
      'Invalid job application URL.'
    ),
  requiresFollowAttribution: z.boolean().optional(),
  status: StatusEnum.default('Saved'),
  notes: z.string().max(1000).optional(),
});

const PatchJobSchema = z.object({
  id: z.string().min(1),
  status: StatusEnum.optional(),
  notes: z.string().max(1000).optional(),
});

export async function GET(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const rates = await getDailyExchangeRates();
  const jobs = getSavedJobsForUser(auth.user.id).map((j) =>
    sanitizeApplicationForPublic({
      ...j,
      salaryInr: convertSalaryToInr({ raw: j.salary, currency: j.salaryCurrency }, rates),
    })
  );
  return NextResponse.json({
    jobs,
    exchangeRateMeta: rates ? { rateDate: rates.rateDate, isFallback: rates.isFallback } : null,
  });
}

export async function POST(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => ({}));
  const parsed = SaveJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid job payload' },
      { status: 400 }
    );
  }

  const rates = await getDailyExchangeRates();
  const safePayload = {
    ...parsed.data,
    sourceName: isDirectCompanyPortal(parsed.data.sourceName)
      ? 'Official Careers Site'
      : 'Employer Portal',
    requiresFollowAttribution: false,
  };
  const saved = saveJobForUser(auth.user.id, safePayload);
  const job = sanitizeApplicationForPublic({
    ...saved,
    salaryInr: convertSalaryToInr({ raw: saved.salary, currency: saved.salaryCurrency }, rates),
  });
  return NextResponse.json({ job }, { status: 201 });
}

export async function PATCH(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => ({}));
  const parsed = PatchJobSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || 'Invalid update payload' },
      { status: 400 }
    );
  }

  const updated = updateSavedJobForUser(auth.user.id, parsed.data.id, {
    status: parsed.data.status,
    notes: parsed.data.notes,
  });
  if (!updated) {
    return NextResponse.json({ error: 'Saved job not found' }, { status: 404 });
  }

  if (parsed.data.status === 'Accepted' || parsed.data.status === 'Offer') {
    await db.addNotification(auth.user.id, {
      title: `Application ${parsed.data.status}: ${updated.company}`,
      message: `${updated.title} at ${updated.company} updated to ${parsed.data.status}.`,
      type: 'success',
      actionUrl: '/tracker',
      jobId: updated.externalId || updated.id,
    });
  } else if (parsed.data.status === 'Interview') {
    await db.addNotification(auth.user.id, {
      title: `Interview Shortlist: ${updated.company}`,
      message: `${updated.title} at ${updated.company} moved to Interview stage.`,
      type: 'info',
      actionUrl: `/interview-prep?role=${encodeURIComponent(updated.title)}&company=${encodeURIComponent(updated.company)}`,
      jobId: updated.externalId || updated.id,
    });
  }

  return NextResponse.json({ job: updated });
}

export async function DELETE(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  if (searchParams.get('all') === 'true') {
    clearSavedJobsForUser(auth.user.id);
    return NextResponse.json({ success: true, cleared: true });
  }

  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Job id or ?all=true required' }, { status: 400 });
  }

  const deleted = deleteSavedJobForUser(auth.user.id, id);
  if (!deleted) {
    return NextResponse.json({ error: 'Saved job not found' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

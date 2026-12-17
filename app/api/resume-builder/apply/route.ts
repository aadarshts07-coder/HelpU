import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthOr401 } from '@/lib/authServer';
import { checkRateLimit } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSavedJobsForUser, readPrivateOriginalResumeFile, saveJobForUser } from '@/lib/userToolsStore';
import { classifySubmissionSupport } from '@/lib/resumeJobMatcher';
import {
  isDirectCompanyPortal,
  sanitizeApplicationForPublic,
} from '@/lib/careers/sanitizer';

export const dynamic = 'force-dynamic';

function normalizeAppKey(company: string, title: string): string {
  return `${company.toLowerCase().trim()}__${title.toLowerCase().trim()}`;
}

const ApplyRequestSchema = z.object({
  action: z.enum([
    'check_and_submit',
    'confirm_external_applied',
    'paused_at_verification',
    'save_needs_action',
    'record_failed',
  ]),
  approved: z.boolean(),
  isAutoApply: z.boolean().optional().default(false),
  job: z.object({
    id: z.string().min(1),
    title: z.string().trim().min(1).max(200),
    company: z.string().trim().min(1).max(160),
    location: z.string().trim().max(160).default('Remote'),
    workMode: z.string().trim().max(40).default('remote'),
    jobType: z.string().trim().max(40).default('fulltime'),
    salary: z.string().trim().max(120).optional(),
    salaryCurrency: z.string().trim().max(12).optional(),
    source: z.string().trim().max(80).optional().default('Employer'),
    url: z
      .string()
      .trim()
      .min(1)
      .refine(
        (val) => /^https?:\/\//i.test(val) || val.startsWith('/api/jobs/redirect'),
        'Invalid job application URL.'
      ),
    matchScore: z.number().min(0).max(100).optional(),
  }),
  resumeVersionId: z.string().trim().max(80).optional(),
  resumeVersionLabel: z.string().trim().max(120).default('Active Resume'),
  useOriginalFile: z.boolean().optional().default(false),
  originalFileId: z.string().max(80).optional(),
  resumeSnapshot: z.object({
    fullName: z.string().trim(),
    email: z.string().trim(),
    phone: z.string().trim().optional().default(''),
    location: z.string().trim().optional().default(''),
    headline: z.string().trim().optional().default(''),
  }),
  coverLetter: z.string().trim().max(8000).default(''),
  screeningAnswers: z.object({
    noticePeriod: z.string().trim(),
    expectedSalaryInr: z.string().trim(),
    additionalNote: z.string().trim().max(1000).optional().default(''),
  }),
  obstacleReason: z.string().trim().max(240).optional(),
});

const APPLIED_STAGE_STATUSES = new Set(['Applied', 'Interview', 'Accepted', 'Offer']);

async function isAlreadyApplied(userId: string, jobId: string, company: string, title: string): Promise<boolean> {
  const targetKey = normalizeAppKey(company, title);
  const trackedSaved = getSavedJobsForUser(userId);
  if (
    trackedSaved.some(
      (s) =>
        APPLIED_STAGE_STATUSES.has(s.status) &&
        (s.externalId === jobId || normalizeAppKey(s.company, s.title) === targetKey)
    )
  ) {
    return true;
  }

  const dbApps = await db.getApplications(userId);
  return dbApps.some(
    (a) =>
      APPLIED_STAGE_STATUSES.has(a.status) &&
      (a.jobId === jobId || normalizeAppKey(a.company, a.jobTitle) === targetKey)
  );
}

export async function GET(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const [dbApps, saved] = await Promise.all([
    db.getApplications(auth.user.id),
    Promise.resolve(getSavedJobsForUser(auth.user.id)),
  ]);

  const appliedJobIds = new Set<string>();
  const appliedCompanyTitles = new Set<string>();

  for (const a of dbApps) {
    if (APPLIED_STAGE_STATUSES.has(a.status)) {
      appliedJobIds.add(a.jobId);
      appliedCompanyTitles.add(normalizeAppKey(a.company, a.jobTitle));
    }
  }
  for (const s of saved) {
    if (APPLIED_STAGE_STATUSES.has(s.status)) {
      if (s.externalId) appliedJobIds.add(s.externalId);
      appliedCompanyTitles.add(normalizeAppKey(s.company, s.title));
    }
  }

  return NextResponse.json({
    appliedJobIds: Array.from(appliedJobIds),
    appliedCompanyTitles: Array.from(appliedCompanyTitles),
  });
}

export async function POST(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`resume-builder-apply:${auth.user.id}`);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many application requests. Please wait a minute and try again.' },
      { status: 429 }
    );
  }

  try {
    const raw = await req.json().catch(() => ({}));
    const parsed = ApplyRequestSchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return NextResponse.json(
        { error: `${issue?.path?.join('.') || 'Form'}: ${issue?.message || 'Invalid application data.'}` },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (!data.approved) {
      return NextResponse.json(
        { error: 'Explicit user approval is required before preparing or submitting any application.' },
        { status: 400 }
      );
    }

    // Never invent missing candidate details or screening answers
    if (!data.resumeSnapshot.fullName) {
      return NextResponse.json(
        { error: 'Full Name is missing from the active resume. Fill it in before applying.' },
        { status: 400 }
      );
    }
    if (!data.resumeSnapshot.email) {
      return NextResponse.json(
        { error: 'Email address is missing from the active resume. Fill it in before applying.' },
        { status: 400 }
      );
    }
    if (!data.screeningAnswers.noticePeriod) {
      return NextResponse.json(
        { error: 'Notice Period is required. Please enter your real notice period before continuing.' },
        { status: 400 }
      );
    }
    if (!data.screeningAnswers.expectedSalaryInr) {
      return NextResponse.json(
        { error: 'Expected Salary (INR) is required. Please enter your real salary expectation before continuing.' },
        { status: 400 }
      );
    }

    // Duplicate application check
    const duplicate = await isAlreadyApplied(auth.user.id, data.job.id, data.job.company, data.job.title);
    if (duplicate) {
      return NextResponse.json(
        {
          error: `Duplicate prevented: You already have a recorded "Applied" application for "${data.job.title}" at ${data.job.company}.`,
          isDuplicate: true,
        },
        { status: 409 }
      );
    }

    const support = classifySubmissionSupport(data.job.source, data.job.url);

    // Resolve resume attachment details accurately
    let attachedFileNote: string;
    let resolvedOriginalFileName: string | undefined;
    if (data.useOriginalFile && data.originalFileId) {
      const origRecord = readPrivateOriginalResumeFile(auth.user.id, data.originalFileId);
      if (!origRecord) {
        return NextResponse.json(
          { error: 'Original uploaded resume file was not found or belongs to another account.' },
          { status: 404 }
        );
      }
      resolvedOriginalFileName = origRecord.meta.fileName;
      attachedFileNote = `Original file (${origRecord.meta.fileName})`;
    } else {
      attachedFileNote = `Created version (${data.resumeVersionLabel})`;
    }

    const resumeUsedType: 'original' | 'created' =
      data.useOriginalFile && data.originalFileId ? 'original' : 'created';
    const resumeUsedLabel =
      resumeUsedType === 'original' && resolvedOriginalFileName
        ? `Original: ${resolvedOriginalFileName}`
        : data.resumeVersionLabel;
    const jobMatchScore = typeof data.job.matchScore === 'number' ? Math.round(data.job.matchScore) : 100;
    const formattedAnswers = [
      { question: 'Notice Period', answer: data.screeningAnswers.noticePeriod },
      { question: 'Expected Salary (INR)', answer: data.screeningAnswers.expectedSalaryInr },
      ...(data.screeningAnswers.additionalNote
        ? [{ question: 'Additional Note', answer: data.screeningAnswers.additionalNote }]
        : []),
    ];

    // Helper to record non-Applied states consistently in both stores
    const safePortalLabel = isDirectCompanyPortal(data.job.source)
      ? 'Official Careers Site'
      : 'Employer Portal';
    const recordNonAppliedTrackerEntry = async (
      statusValue: 'Needs Action' | 'Failed',
      reasonText: string,
      attentionReason?: 'CAPTCHA_DETECTED' | 'LOGIN_REQUIRED' | 'USER_REVIEW_REQUIRED'
    ) => {
      const nowIso = new Date().toISOString();
      const savedEntry = saveJobForUser(auth.user.id, {
        externalId: data.job.id,
        title: data.job.title,
        company: data.job.company,
        location: data.job.location,
        workMode: data.job.workMode,
        jobType: data.job.jobType,
        salary: data.job.salary,
        salaryCurrency: data.job.salaryCurrency,
        sourceName: safePortalLabel,
        sourceUrl: data.job.url,
        status: statusValue,
        resumeUsedLabel,
        resumeUsedType,
        originalFileId: resumeUsedType === 'original' ? data.originalFileId : undefined,
        originalFileName: resolvedOriginalFileName,
        failureReason: statusValue === 'Failed' ? reasonText : undefined,
        matchScore: jobMatchScore,
        notes: `${reasonText} | Resume: ${attachedFileNote} | Notice: ${data.screeningAnswers.noticePeriod} | Expected: ${data.screeningAnswers.expectedSalaryInr}`,
      });

      const appId = `app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const existingApps = await db.getApplications(auth.user.id);
      const normKey = normalizeAppKey(data.job.company, data.job.title);
      const prevApp = existingApps.find(
        (a) => a.jobId === data.job.id || normalizeAppKey(a.company, a.jobTitle) === normKey
      );

      const appRecord = await db.saveApplication(auth.user.id, {
        id: prevApp?.id || appId,
        jobId: data.job.id,
        jobTitle: data.job.title,
        company: data.job.company,
        location: data.job.location,
        portal: safePortalLabel,
        applyUrl: data.job.url,
        salary: data.job.salary || 'Not disclosed',
        workMode: data.job.workMode,
        jobType: data.job.jobType,
        matchScore: jobMatchScore,
        status: statusValue,
        statusReason: reasonText,
        failureReason: statusValue === 'Failed' ? reasonText : undefined,
        tailoredResumeId: data.resumeVersionId,
        tailoredResumeVersion: resumeUsedLabel,
        resumeUsedType,
        originalFileId: resumeUsedType === 'original' ? data.originalFileId : undefined,
        originalFileName: resolvedOriginalFileName,
        coverLetter: data.coverLetter || undefined,
        questionsAnswered: formattedAnswers,
        requiresAttentionReason: attentionReason,
        screenshots: prevApp?.screenshots || [],
        createdAt: prevApp?.createdAt || nowIso,
        updatedAt: nowIso,
      });

      return { savedEntry, appRecord };
    };

    // Enforce Auto-Apply rules when automated/direct submission is attempted
    if (data.isAutoApply || (data.action === 'check_and_submit' && support.canAutoSubmit)) {
      const [settings, metrics] = await Promise.all([
        db.getSettings(auth.user.id),
        db.getMetrics(auth.user.id),
      ]);

      if (settings.isPaused) {
        const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
          'Failed',
          'Auto-Apply is currently paused. Click Play in the top bar or resume in Settings to submit.'
        );
        return NextResponse.json(
          {
            error: 'Auto-Apply is currently paused. Resume automation via the Play button before submitting.',
            status: 'failed',
            markedApplied: false,
            trackerRecord: sanitizeApplicationForPublic(savedEntry),
            applicationRecord: sanitizeApplicationForPublic(appRecord),
          },
          { status: 400 }
        );
      }

      const isBlocked = (settings.blacklistedCompanies || []).some(
        (c) => c.toLowerCase().trim() === data.job.company.toLowerCase().trim()
      );
      if (isBlocked) {
        const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
          'Failed',
          `Blocked company: "${data.job.company}" is in your Auto-Apply blocked companies list.`
        );
        return NextResponse.json(
          {
            error: `${data.job.company} is in your blocked companies list.`,
            status: 'failed',
            markedApplied: false,
            trackerRecord: sanitizeApplicationForPublic(savedEntry),
            applicationRecord: sanitizeApplicationForPublic(appRecord),
          },
          { status: 400 }
        );
      }

      if (metrics.dailyApplicationsCount >= settings.dailyApplicationLimit) {
        const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
          'Failed',
          `Daily auto-apply limit (${settings.dailyApplicationLimit}) reached for today.`
        );
        return NextResponse.json(
          {
            error: `Daily application limit (${settings.dailyApplicationLimit}) reached. Increase your limit in Settings.`,
            status: 'failed',
            markedApplied: false,
            trackerRecord: sanitizeApplicationForPublic(savedEntry),
            applicationRecord: sanitizeApplicationForPublic(appRecord),
          },
          { status: 429 }
        );
      }

      if (typeof data.job.matchScore === 'number' && data.job.matchScore < settings.jobMatchThreshold) {
        const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
          'Failed',
          `Match score (${jobMatchScore}%) is below your Auto-Apply minimum (${settings.jobMatchThreshold}%).`
        );
        return NextResponse.json(
          {
            error: `Match score (${jobMatchScore}%) is below your minimum threshold (${settings.jobMatchThreshold}%).`,
            status: 'failed',
            markedApplied: false,
            trackerRecord: sanitizeApplicationForPublic(savedEntry),
            applicationRecord: sanitizeApplicationForPublic(appRecord),
          },
          { status: 400 }
        );
      }
    }

    // Case A: User paused because external site showed Login / CAPTCHA / Verification
    if (data.action === 'paused_at_verification') {
      const reasonText = `Stopped safely at external check (${data.obstacleReason || 'Login / CAPTCHA / verification'}) — not submitted.`;
      const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
        'Needs Action',
        reasonText,
        'LOGIN_REQUIRED'
      );

      return NextResponse.json({
        status: 'paused_at_verification',
        markedApplied: false,
        trackerRecord: sanitizeApplicationForPublic(savedEntry),
        applicationRecord: sanitizeApplicationForPublic(appRecord),
        message: 'Stopped safely before login/CAPTCHA. Saved as Needs Action in Application Tracker (not marked Applied).',
      });
    }

    // Case A2: Explicit save as Needs Action (user clicked Apply and has not confirmed submission yet)
    if (data.action === 'save_needs_action') {
      const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
        'Needs Action',
        data.obstacleReason || support.reason,
        'USER_REVIEW_REQUIRED'
      );
      return NextResponse.json({
        status: 'requires_manual_submit',
        markedApplied: false,
        applyUrl: data.job.url,
        reason: support.reason,
        trackerRecord: sanitizeApplicationForPublic(savedEntry),
        applicationRecord: sanitizeApplicationForPublic(appRecord),
      });
    }

    // Case A3: Record failure explicitly for Retry support
    if (data.action === 'record_failed') {
      const reasonText = data.obstacleReason || 'Application submission could not be completed.';
      const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry('Failed', reasonText);
      return NextResponse.json({
        status: 'failed',
        markedApplied: false,
        trackerRecord: sanitizeApplicationForPublic(savedEntry),
        applicationRecord: sanitizeApplicationForPublic(appRecord),
        message: reasonText,
      });
    }

    // Case B: User wants to submit, check whether official auto-submit is allowed
    if (data.action === 'check_and_submit' && !support.canAutoSubmit) {
      const { savedEntry, appRecord } = await recordNonAppliedTrackerEntry(
        'Needs Action',
        support.reason,
        'USER_REVIEW_REQUIRED'
      );
      return NextResponse.json({
        status: 'requires_manual_submit',
        markedApplied: false,
        applyUrl: data.job.url,
        reason: support.reason,
        trackerRecord: sanitizeApplicationForPublic(savedEntry),
        applicationRecord: sanitizeApplicationForPublic(appRecord),
      });
    }

    // Case C: Official direct submit OR confirmed external manual submission -> mark Applied in Application Tracker!
    const nowIso = new Date().toISOString();
    const safeConfirmLabel = isDirectCompanyPortal(data.job.source)
      ? 'Official Careers Site'
      : 'Employer Portal';
    const noteText = [
      `Submitted via ${data.action === 'confirm_external_applied' ? `employer careers page (${data.job.company}) after user confirmation` : `direct application at ${data.job.company}`}`,
      `Resume attachment: ${attachedFileNote}`,
      `Notice period: ${data.screeningAnswers.noticePeriod}`,
      `Expected salary (INR): ${data.screeningAnswers.expectedSalaryInr}`,
      data.coverLetter ? `Cover letter attached (${data.coverLetter.length} chars)` : null,
    ]
      .filter(Boolean)
      .join(' | ');

    const savedTrackerJob = saveJobForUser(auth.user.id, {
      externalId: data.job.id,
      title: data.job.title,
      company: data.job.company,
      location: data.job.location,
      workMode: data.job.workMode,
      jobType: data.job.jobType,
      salary: data.job.salary,
      salaryCurrency: data.job.salaryCurrency,
      sourceName: safeConfirmLabel,
      sourceUrl: data.job.url,
      status: 'Applied',
      resumeUsedLabel,
      resumeUsedType,
      originalFileId: resumeUsedType === 'original' ? data.originalFileId : undefined,
      originalFileName: resolvedOriginalFileName,
      matchScore: jobMatchScore,
      appliedAt: nowIso,
      notes: noteText,
    });

    const existingApps = await db.getApplications(auth.user.id);
    const normKey = normalizeAppKey(data.job.company, data.job.title);
    const prevApp = existingApps.find(
      (a) => a.jobId === data.job.id || normalizeAppKey(a.company, a.jobTitle) === normKey
    );

    const appRecord = {
      id: prevApp?.id || `app_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      jobId: data.job.id,
      jobTitle: data.job.title,
      company: data.job.company,
      location: data.job.location,
      portal: safeConfirmLabel,
      applyUrl: data.job.url,
      salary: data.job.salary || 'Not disclosed',
      workMode: data.job.workMode,
      jobType: data.job.jobType,
      matchScore: jobMatchScore,
      status: 'Applied' as const,
      statusReason: noteText,
      appliedAt: nowIso,
      tailoredResumeId: data.resumeVersionId,
      tailoredResumeVersion: resumeUsedLabel,
      resumeUsedType,
      originalFileId: resumeUsedType === 'original' ? data.originalFileId : undefined,
      originalFileName: resolvedOriginalFileName,
      coverLetter: data.coverLetter || undefined,
      questionsAnswered: formattedAnswers,
      screenshots: prevApp?.screenshots || [],
      createdAt: prevApp?.createdAt || nowIso,
      updatedAt: nowIso,
    };

    await db.saveApplication(auth.user.id, appRecord);
    await db.addNotification(auth.user.id, {
      title: `Application Recorded: ${data.job.company}`,
      message: `${data.job.title} marked Applied after your approval.`,
      type: 'success',
      actionUrl: '/tracker',
      jobId: data.job.id,
    });

    console.info(
      `[API POST /api/resume-builder/apply] user=${auth.user.id} action=${data.action} company="${data.job.company}" status=Applied`
    );

    return NextResponse.json({
      status: 'applied',
      markedApplied: true,
      trackerRecord: sanitizeApplicationForPublic(savedTrackerJob),
      applicationRecord: sanitizeApplicationForPublic(appRecord),
      message: `Application for "${data.job.title}" at ${data.job.company} confirmed and recorded as Applied in Application Tracker.`,
    });
  } catch (err: any) {
    console.error('[API POST /api/resume-builder/apply] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to record job application.' },
      { status: 500 }
    );
  }
}

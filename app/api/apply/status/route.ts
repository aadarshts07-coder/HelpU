import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuthOr401 } from '@/lib/authServer';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr } from '@/lib/currency';
import { getSavedJobsForUser } from '@/lib/userToolsStore';
import { sanitizeApplicationForPublic } from '@/lib/careers/sanitizer';
import type { ApplicationRecord, ApplicationStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export type CanonicalTrackerStatus =
  | 'Saved'
  | 'Needs Action'
  | 'Applied'
  | 'Failed'
  | 'Interview'
  | 'Accepted'
  | 'Offer'
  | 'Rejected';

function normalizeTrackerStatus(status: string): CanonicalTrackerStatus {
  const s = (status || '').trim();
  if (s === 'Saved' || s === 'Found' || s === 'Tailored') return 'Saved';
  if (
    s === 'Needs Action' ||
    s === 'Pending review' ||
    s === 'Awaiting Review' ||
    s === 'Needs manual action' ||
    s === 'Needs attention'
  ) {
    return 'Needs Action';
  }
  if (s === 'Applied') return 'Applied';
  if (s === 'Failed') return 'Failed';
  if (s === 'Interview') return 'Interview';
  if (s === 'Accepted') return 'Accepted';
  if (s === 'Offer') return 'Offer';
  if (s === 'Rejected') return 'Rejected';
  return 'Saved';
}

function makeAppKey(company: string, title: string): string {
  return `${(company || '').toLowerCase().trim()}__${(title || '').toLowerCase().trim()}`;
}

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const statusFilter = searchParams.get('status');
    const portalFilter = searchParams.get('portal');
    const query = searchParams.get('q')?.toLowerCase();

    const [dbApps, savedJobs, rates, metrics, settings] = await Promise.all([
      db.getApplications(auth.user.id),
      Promise.resolve(getSavedJobsForUser(auth.user.id)),
      getDailyExchangeRates(),
      db.getMetrics(auth.user.id),
      db.getSettings(auth.user.id),
    ]);

    // Merge ApplicationRecords and SavedTrackedJobs into one deduplicated user-scoped list
    const mergedMap = new Map<
      string,
      ApplicationRecord & {
        savedJobId?: string;
        canonicalStatus: CanonicalTrackerStatus;
        requiresFollowAttribution?: boolean;
      }
    >();

    for (const app of dbApps) {
      const key = app.jobId ? `id:${app.jobId}` : `ct:${makeAppKey(app.company, app.jobTitle)}`;
      mergedMap.set(key, {
        ...app,
        status: normalizeTrackerStatus(app.status) as ApplicationStatus,
        canonicalStatus: normalizeTrackerStatus(app.status),
        failureReason: app.failureReason || (app.status === 'Failed' ? app.statusReason : undefined),
      });
    }

    for (const saved of savedJobs) {
      const idKey = saved.externalId ? `id:${saved.externalId}` : '';
      const ctKey = `ct:${makeAppKey(saved.company, saved.title)}`;
      const existingEntry =
        (idKey && mergedMap.get(idKey)) ||
        Array.from(mergedMap.values()).find(
          (item) => makeAppKey(item.company, item.jobTitle) === makeAppKey(saved.company, saved.title)
        );

      const savedCanonical = normalizeTrackerStatus(saved.status);

      if (existingEntry) {
        const savedUpdated = new Date(saved.updatedAt).getTime();
        const appUpdated = new Date(existingEntry.updatedAt).getTime();
        existingEntry.savedJobId = saved.id;
        existingEntry.requiresFollowAttribution = saved.requiresFollowAttribution;
        existingEntry.workMode = existingEntry.workMode || saved.workMode;
        existingEntry.jobType = existingEntry.jobType || saved.jobType;
        if (!existingEntry.tailoredResumeVersion && saved.resumeUsedLabel) {
          existingEntry.tailoredResumeVersion = saved.resumeUsedLabel;
        }
        if (!existingEntry.resumeUsedType && saved.resumeUsedType) {
          existingEntry.resumeUsedType = saved.resumeUsedType;
        }
        if (!existingEntry.originalFileName && saved.originalFileName) {
          existingEntry.originalFileName = saved.originalFileName;
        }
        if (saved.notes !== undefined && saved.notes !== '') {
          existingEntry.notes = saved.notes;
        }
        if (savedUpdated >= appUpdated) {
          existingEntry.status = savedCanonical as ApplicationStatus;
          existingEntry.canonicalStatus = savedCanonical;
          existingEntry.appliedAt = saved.appliedAt || existingEntry.appliedAt;
          existingEntry.failureReason = saved.failureReason || existingEntry.failureReason;
          existingEntry.updatedAt = saved.updatedAt;
        }
      } else {
        mergedMap.set(idKey || ctKey, {
          id: saved.id,
          savedJobId: saved.id,
          jobId: saved.externalId || saved.id,
          jobTitle: saved.title,
          company: saved.company,
          location: saved.location,
          portal: saved.sourceName,
          applyUrl: saved.sourceUrl,
          salary: saved.salary || 'Not disclosed',
          workMode: saved.workMode,
          jobType: saved.jobType,
          matchScore: saved.matchScore ?? 0,
          status: savedCanonical as ApplicationStatus,
          canonicalStatus: savedCanonical,
          statusReason:
            saved.failureReason ||
            (savedCanonical === 'Needs Action'
              ? 'External portal submission pending your confirmation.'
              : savedCanonical === 'Saved'
              ? 'Saved from Jobs search.'
              : undefined),
          failureReason: saved.failureReason,
          notes: saved.notes,
          tailoredResumeVersion: saved.resumeUsedLabel,
          resumeUsedType: saved.resumeUsedType,
          originalFileId: saved.originalFileId,
          originalFileName: saved.originalFileName,
          appliedAt: saved.appliedAt,
          requiresFollowAttribution: saved.requiresFollowAttribution,
          screenshots: [],
          createdAt: saved.savedAt,
          updatedAt: saved.updatedAt,
        });
      }
    }

    let applications = Array.from(mergedMap.values()).sort(
      (a, b) => new Date(b.updatedAt || b.createdAt).getTime() - new Date(a.updatedAt || a.createdAt).getTime()
    );

    if (statusFilter && statusFilter !== 'ALL') {
      const normalizedFilter = normalizeTrackerStatus(statusFilter);
      applications = applications.filter(
        (a) => a.canonicalStatus === normalizedFilter || a.status === statusFilter
      );
    }

    if (portalFilter && portalFilter !== 'ALL') {
      applications = applications.filter(
        (a) =>
          (a.company || '').toLowerCase() === portalFilter.toLowerCase() ||
          (a.portal || '').toLowerCase() === portalFilter.toLowerCase()
      );
    }

    if (query) {
      applications = applications.filter(
        (a) =>
          a.jobTitle.toLowerCase().includes(query) ||
          a.company.toLowerCase().includes(query) ||
          a.location.toLowerCase().includes(query) ||
          (a.notes || '').toLowerCase().includes(query)
      );
    }

    // Compute unified dashboard metrics from the complete merged tracker list (no fake values)
    const allUnified = Array.from(mergedMap.values());
    const submittedList = allUnified.filter(
      (a) =>
        a.canonicalStatus === 'Applied' ||
        a.canonicalStatus === 'Interview' ||
        a.canonicalStatus === 'Accepted' ||
        a.canonicalStatus === 'Offer'
    );
    const failedCount = allUnified.filter((a) => a.canonicalStatus === 'Failed').length;
    const rejectedCount = allUnified.filter((a) => a.canonicalStatus === 'Rejected').length;
    const pendingSavedCount = allUnified.filter((a) => a.canonicalStatus === 'Saved').length;
    const needsActionCount = allUnified.filter((a) => a.canonicalStatus === 'Needs Action').length;
    const interviewCount = allUnified.filter((a) => a.canonicalStatus === 'Interview').length;
    const acceptedCount = allUnified.filter(
      (a) => a.canonicalStatus === 'Accepted' || a.canonicalStatus === 'Offer'
    ).length;
    const todayStr = new Date().toISOString().split('T')[0];
    const dailyCount = allUnified.filter(
      (a) =>
        (a.canonicalStatus === 'Applied' ||
          a.canonicalStatus === 'Interview' ||
          a.canonicalStatus === 'Accepted' ||
          a.canonicalStatus === 'Offer') &&
        ((a.appliedAt && a.appliedAt.startsWith(todayStr)) ||
          (!a.appliedAt && a.createdAt && a.createdAt.startsWith(todayStr)))
    ).length;
    const resolvedTotal = submittedList.length + failedCount + rejectedCount;
    const unifiedSuccessRate = resolvedTotal > 0 ? Math.round((submittedList.length / resolvedTotal) * 100) : 0;
    const avgScore =
      allUnified.length > 0
        ? Math.round(allUnified.reduce((acc, curr) => acc + (curr.matchScore || 0), 0) / allUnified.length)
        : 0;

    const unifiedMetrics = {
      ...metrics,
      applicationsSent: submittedList.length,
      successRate: unifiedSuccessRate,
      pendingReview: pendingSavedCount,
      needsManualAction: needsActionCount,
      interviewsReceived: interviewCount,
      acceptedCount,
      failedCount,
      dailyApplicationsCount: dailyCount,
      dailyLimit: settings.dailyApplicationLimit,
      averageMatchScore: avgScore,
    };

    const enrichedApps = applications.map((a) =>
      sanitizeApplicationForPublic({
        ...a,
        salaryInr: convertSalaryToInr({ raw: a.salary }, rates),
      })
    );

    const companies = Array.from(
      new Set(allUnified.map((a) => (a.company || '').trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    return NextResponse.json({
      applications: enrichedApps,
      companies,
      metrics: unifiedMetrics,
      settings: {
        isPaused: settings.isPaused,
        dailyApplicationLimit: settings.dailyApplicationLimit,
        jobMatchThreshold: settings.jobMatchThreshold,
      },
      total: enrichedApps.length,
      exchangeRateMeta: rates ? { rateDate: rates.rateDate, isFallback: rates.isFallback } : null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthOr401 } from '@/lib/authServer';
import { checkRateLimit } from '@/lib/auth';
import { db } from '@/lib/db';
import { aggregateJobsFromAllSources } from '@/lib/pipeline/aggregator';
import { fetchFromRegisteredPortals } from '@/lib/portals/registry';
import { getEmployerDirectJobs } from '@/app/api/jobs/direct/route';
import { loadAllJobsFromStore } from '@/lib/pipeline/store';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr } from '@/lib/currency';
import { buildExternalBoardCards } from '@/lib/findJobsUrls';
import {
  buildBroaderSearchSuggestions,
  classifySubmissionSupport,
  JobMatchResult,
  ResumeSearchProfile,
  scoreJobAgainstResumeCriteria,
} from '@/lib/resumeJobMatcher';
import type { NormalizedJob } from '@/app/api/search/jobs/route';

export const dynamic = 'force-dynamic';

const MatchJobsPayloadSchema = z.object({
  jobTitle: z.string().trim().min(1, 'Please provide a target job title.').max(120),
  skills: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
  experienceLevel: z.enum(['all', 'intern', 'entry', 'mid', 'senior']).default('all'),
  location: z.string().trim().max(120).default(''),
  workMode: z.enum(['all', 'remote', 'hybrid', 'onsite']).default('all'),
});

function simplifyRoleQuery(title: string, skills: string[]): string {
  const cleaned = title
    .replace(/\b(senior|sr\.?|staff|principal|lead|junior|jr\.?|i{1,3})\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length >= 3) return cleaned;
  return skills[0] || 'Software Engineer';
}

export async function POST(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`resume-job-match:${auth.user.id}`);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many job matching searches. Please wait a minute and try again.' },
      { status: 429 }
    );
  }

  try {
    const rawBody = await req.json().catch(() => ({}));
    const parsed = MatchJobsPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid search parameters.' },
        { status: 400 }
      );
    }

    const criteria: ResumeSearchProfile = parsed.data;
    const broaderQuery = simplifyRoleQuery(criteria.jobTitle, criteria.skills);

    const queriesToRun = Array.from(
      new Set([criteria.jobTitle, broaderQuery].filter((q) => q.trim().length > 0))
    );

    const withSoftTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T): Promise<T> =>
      Promise.race([
        promise.catch(() => fallback),
        new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms)),
      ]);

    const [portalRes, aggPrimary, aggSecondary] = await Promise.all([
      withSoftTimeout(
        fetchFromRegisteredPortals('all', {
          query: queriesToRun[0],
          location: criteria.location,
          workMode: criteria.workMode === 'all' ? 'all' : criteria.workMode,
          experienceLevel: criteria.experienceLevel === 'intern' ? 'internship' : criteria.experienceLevel,
          type: 'all',
          page: 1,
          limit: 40,
        }),
        6000,
        { jobs: [], errors: { registeredPortals: 'Timed out after 6s' } } as any
      ),
      withSoftTimeout(
        aggregateJobsFromAllSources({
          query: queriesToRun[0],
          workMode: criteria.workMode === 'all' ? 'all' : criteria.workMode,
          limit: 60,
          page: 1,
        }),
        6000,
        { jobs: [], sourceStats: {}, sourceErrors: { aggregator: 'Timed out after 6s' } }
      ),
      queriesToRun[1]
        ? withSoftTimeout(
            aggregateJobsFromAllSources({
              query: queriesToRun[1],
              workMode: criteria.workMode === 'all' ? 'all' : criteria.workMode,
              limit: 40,
              page: 1,
            }),
            6000,
            { jobs: [], sourceStats: {}, sourceErrors: {} }
          )
        : Promise.resolve({ jobs: [], sourceStats: {}, sourceErrors: {} }),
    ]);

    const directJobs = getEmployerDirectJobs();
    const pipelineJobs = loadAllJobsFromStore();
    const combinedRaw: NormalizedJob[] = [
      ...aggPrimary.jobs,
      ...aggSecondary.jobs,
      ...portalRes.jobs,
      ...directJobs,
      ...pipelineJobs,
    ];

    const [fxRates, settings] = await Promise.all([
      getDailyExchangeRates(),
      db.getSettings(auth.user.id),
    ]);
    const blacklistSet = new Set(
      (settings.blacklistedCompanies || []).map((c) => c.toLowerCase().trim())
    );

    // Deduplicate and enrich INR salary
    const seen = new Set<string>();
    const uniqueJobs: NormalizedJob[] = [];
    for (const job of combinedRaw) {
      const dedupeKey = `${(job.company || '').toLowerCase().trim()}_${(job.title || '').toLowerCase().trim()}_${(job.location || '').toLowerCase().trim()}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const salary_inr =
        job.salary_inr ||
        convertSalaryToInr(
          {
            raw: job.salary_or_stipend,
            min: job.salary_min,
            max: job.salary_max,
            currency: job.salary_currency,
            period: job.salary_period,
          },
          fxRates
        );

      uniqueJobs.push({ ...job, salary_inr });
    }

    // Apply optional workMode & location filters while preserving matching results
    const locLower = criteria.location.trim().toLowerCase();
    const filteredPool = uniqueJobs.filter((job) => {
      if (criteria.workMode !== 'all' && job.work_mode !== criteria.workMode) {
        return false;
      }
      if (locLower) {
        const jobLoc = `${job.location || ''} ${job.city || ''} ${job.state || ''} ${job.country || ''}`.toLowerCase();
        // Allow explicit matching location or Remote when workMode is not strictly onsite
        if (!jobLoc.includes(locLower) && !(criteria.workMode !== 'onsite' && job.work_mode === 'remote')) {
          return false;
        }
      }
      return true;
    });

    const scored: JobMatchResult[] = [];
    for (const job of filteredPool) {
      const { isRelevant, matchScore, matchedSkills, missingSkills } =
        scoreJobAgainstResumeCriteria(job, criteria);
      if (!isRelevant) continue;
      scored.push({
        job,
        matchScore,
        matchedSkills,
        missingSkills,
      });
    }

    scored.sort((a, b) => {
      if (b.matchScore !== a.matchScore) return b.matchScore - a.matchScore;
      return new Date(b.job.posted_at).getTime() - new Date(a.job.posted_at).getTime();
    });

    const topMatches = scored.slice(0, 40).map((item) => {
      const policy = classifySubmissionSupport(item.job.source, item.job.url);
      return {
        ...item,
        isBlacklisted: blacklistSet.has((item.job.company || '').toLowerCase().trim()),
        supportsDirectSubmit: policy.canAutoSubmit,
        applyPolicyReason: policy.reason,
      };
    });

    const findJobsQuery = {
      jobTitle: criteria.jobTitle,
      location: criteria.location,
      workMode: criteria.workMode,
      experienceLevel: criteria.experienceLevel === 'intern' ? ('internship' as const) : criteria.experienceLevel,
      jobType: 'all' as const,
    };

    const boardCounts: Record<string, number> = {};
    for (const m of topMatches) {
      const sKey = (m.job.source || '').replace(/\s+/g, '').toLowerCase();
      boardCounts[sKey] = (boardCounts[sKey] || 0) + 1;
    }

    const externalBoards = buildExternalBoardCards(findJobsQuery).map((card) => ({
      ...card,
      liveMatchCount: boardCounts[card.sourceFilterKey] || 0,
    }));

    const broaderSuggestions =
      topMatches.length === 0 ? buildBroaderSearchSuggestions(criteria) : [];

    console.info(
      `[API POST /api/resume-builder/match-jobs] user=${auth.user.id} role="${criteria.jobTitle}" pool=${uniqueJobs.length} matches=${topMatches.length}`
    );

    return NextResponse.json({
      matches: topMatches,
      totalMatches: scored.length,
      externalBoards,
      broaderSuggestions,
      exchangeRateMeta: fxRates
        ? {
            rateDate: fxRates.rateDate,
            isFallback: fxRates.isFallback,
            source: fxRates.source,
          }
        : null,
      sourceWarnings: Object.keys({ ...portalRes.errors, ...aggPrimary.sourceErrors }),
    });
  } catch (err: any) {
    console.error('[API POST /api/resume-builder/match-jobs] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to match jobs for your resume.' },
      { status: 500 }
    );
  }
}

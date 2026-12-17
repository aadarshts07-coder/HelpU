import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthOr401 } from '@/lib/authServer';
import { checkRateLimit } from '@/lib/auth';
import { db } from '@/lib/db';
import { getEmployerDirectJobs } from '@/app/api/jobs/direct/route';
import { loadAllJobsFromStore } from '@/lib/pipeline/store';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr } from '@/lib/currency';
import {
  deduplicateCareerJobs,
  getEmployerFacets,
  getUnifiedCareersCached,
} from '@/lib/careers/aggregator';
import {
  buildOpaqueJobId,
  canonicalizeEmployerUrl,
  extractSkillsFromDescription,
  isDirectCompanyPortal,
  toPublic,
} from '@/lib/careers/sanitizer';
import type { CareerJob } from '@/lib/careers/types';
import {
  buildBroaderSearchSuggestions,
  classifySubmissionSupport,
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

function toCareerJobFromStored(job: NormalizedJob): CareerJob {
  const direct = isDirectCompanyPortal(job.source);
  const rawUrl = job.url || '';
  const canonicalUrl = canonicalizeEmployerUrl(rawUrl, job.company, job.title);
  const skills = extractSkillsFromDescription(
    job.description,
    job.title,
    Array.isArray(job.requirements) ? job.requirements : []
  );

  return {
    id: buildOpaqueJobId(job.company, job.title, job.location, job.id),
    title: job.title,
    company: job.company,
    location: job.location,
    country: job.country,
    state: job.state,
    city: job.city,
    latitude: job.latitude,
    longitude: job.longitude,
    distance_km: job.distance_km,
    workMode: job.work_mode,
    work_mode: job.work_mode,
    type: job.type,
    job_type: job.type,
    description: job.description,
    skills,
    requirements:
      Array.isArray(job.requirements) && job.requirements.length > 0
        ? job.requirements
        : skills.slice(0, 6),
    tags: job.tags,
    postedAt: job.posted_at,
    posted_at: job.posted_at,
    applyUrl: canonicalUrl || rawUrl,
    url: canonicalUrl || rawUrl,
    isOfficialCareersSite: direct,
    officialCareersBadge: direct ? 'Official Careers Site' : null,
    canAutoSubmit: false,
    requiresManualAction: Boolean(job.requires_manual_login),
    experience_level: job.experience_level,
    salary_or_stipend: job.salary_or_stipend || 'Not disclosed',
    salary_currency: job.salary_currency,
    salary_min: job.salary_min,
    salary_max: job.salary_max,
    salary_period: job.salary_period,
    salary_inr: job.salary_inr,
    is_paid: job.is_paid,
    duration: job.duration,
    _source: job.source || 'aggregator',
    _internalMeta: {
      originKind: direct ? 'company_portal' : 'job_platform',
      rawApplyUrl: rawUrl,
      canonicalEmployerUrl: canonicalUrl || undefined,
    },
  };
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

    // Serve from pre-warmed 30-min SWR unified cache so results stay fast (< 1s)
    const [{ jobs: unifiedCachedJobs, cached }, fxRates, settings] = await Promise.all([
      getUnifiedCareersCached(),
      getDailyExchangeRates(),
      db.getSettings(auth.user.id),
    ]);

    const directJobs = getEmployerDirectJobs().map(toCareerJobFromStored);
    const pipelineJobs = loadAllJobsFromStore().map(toCareerJobFromStored);
    const uniqueJobs = deduplicateCareerJobs([
      ...unifiedCachedJobs,
      ...directJobs,
      ...pipelineJobs,
    ]);

    const blacklistSet = new Set(
      (settings.blacklistedCompanies || []).map((c) => c.toLowerCase().trim())
    );

    const enrichedPool = uniqueJobs.map((job) => ({
      ...job,
      salary_inr:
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
        ),
    }));

    const locLower = criteria.location.trim().toLowerCase();
    const filteredPool = enrichedPool.filter((job) => {
      if (criteria.workMode !== 'all' && job.work_mode !== criteria.workMode) {
        return false;
      }
      if (locLower) {
        const jobLoc = `${job.location || ''} ${job.city || ''} ${job.state || ''} ${job.country || ''}`.toLowerCase();
        if (!jobLoc.includes(locLower) && !(criteria.workMode !== 'onsite' && job.work_mode === 'remote')) {
          return false;
        }
      }
      return true;
    });

    const scored: Array<{
      job: CareerJob;
      matchScore: number;
      matchedSkills: string[];
      missingSkills: string[];
    }> = [];

    for (const job of filteredPool) {
      const matcherInput: NormalizedJob = {
        id: job.id,
        title: job.title,
        company: job.company,
        location: job.location,
        country: job.country,
        state: job.state,
        city: job.city,
        latitude: job.latitude,
        longitude: job.longitude,
        distance_km: job.distance_km,
        work_mode: job.work_mode,
        type: job.type,
        salary_or_stipend: job.salary_or_stipend,
        salary_inr: job.salary_inr,
        posted_at: job.posted_at,
        source: job._source as any,
        url: job.applyUrl,
        tags: job.skills,
        description: job.description,
        requirements: job.requirements,
        experience_level: job.experience_level,
      };
      const { isRelevant, matchScore, matchedSkills, missingSkills } =
        scoreJobAgainstResumeCriteria(matcherInput, criteria);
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

    const companies = getEmployerFacets(scored.map((s) => s.job));

    const topMatches = scored.slice(0, 60).map((item) => {
      const policy = classifySubmissionSupport(item.job._source, item.job.applyUrl);
      const publicJob = toPublic(item.job);
      return {
        job: publicJob,
        matchScore: item.matchScore,
        matchedSkills: item.matchedSkills,
        missingSkills: item.missingSkills,
        isBlacklisted: blacklistSet.has((publicJob.company || '').toLowerCase().trim()),
        supportsDirectSubmit: policy.canAutoSubmit,
        applyPolicyReason: policy.reason,
      };
    });

    const broaderSuggestions =
      topMatches.length === 0 ? buildBroaderSearchSuggestions(criteria) : [];

    console.info(
      `[API POST /api/resume-builder/match-jobs] user=${auth.user.id} role="${criteria.jobTitle}" pool=${uniqueJobs.length} matches=${topMatches.length} cached=${cached}`
    );

    return NextResponse.json({
      matches: topMatches,
      totalMatches: scored.length,
      companies,
      cached,
      broaderSuggestions,
      exchangeRateMeta: fxRates
        ? {
            rateDate: fxRates.rateDate,
            isFallback: fxRates.isFallback,
          }
        : null,
    });
  } catch (err: any) {
    console.error('[API POST /api/resume-builder/match-jobs] Error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to match jobs for your resume.' },
      { status: 500 }
    );
  }
}

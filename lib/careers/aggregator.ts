import crypto from 'crypto';
import { aggregateJobsFromAllSources } from '@/lib/pipeline/aggregator';
import { freehireAdapter } from '@/lib/portals/freehire';
import {
  detectExperienceLevel,
  detectJobType,
  detectWorkMode,
} from '@/lib/portals/utils';
import { fetchGenericCareerPageJobs } from './adapters/genericCareerPage';
import {
  fetchGreenhouseCompanyJobs,
  fetchLeverCompanyJobs,
} from './adapters/greenhouseLever';
import { fetchWorkdayJobs } from './adapters/workday';
import { getCompanyRegistry } from './companies';
import { CAREER_CACHE_TTL_MS } from './politeness';
import {
  buildOpaqueJobId,
  canonicalizeEmployerUrl,
  extractSkillsFromDescription,
  isDirectCompanyPortal,
  toPublic,
} from './sanitizer';
import { CareerJob, CompanyEntry, PublicCareerJob } from './types';

interface CareerCacheState {
  jobs: CareerJob[];
  refreshedAt: number;
  refreshing: boolean;
  prewarmed: boolean;
}

const globalForCareers = globalThis as unknown as {
  __helpuCareersCache?: CareerCacheState;
  __helpuCareersRefreshTimer?: ReturnType<typeof setInterval>;
};

const cacheState: CareerCacheState =
  globalForCareers.__helpuCareersCache ??
  (globalForCareers.__helpuCareersCache = {
    jobs: [],
    refreshedAt: 0,
    refreshing: false,
    prewarmed: false,
  });

// Maps opaque public IDs to raw apply URLs internally so `/api/jobs/redirect`
// never needs to expose third-party ATS/board URLs in API JSON payloads.
const internalRedirectMap = new Map<string, string>();

export function resolveInternalApplyUrl(opaqueJobId: string): string | null {
  return internalRedirectMap.get(opaqueJobId) || null;
}

function normalizeTextForDedupe(value: string = ''): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function computeCareerDedupeKey(job: Pick<CareerJob, 'company' | 'title' | 'location'>): string {
  const raw = `${normalizeTextForDedupe(job.company)}|${normalizeTextForDedupe(job.title)}|${normalizeTextForDedupe(job.location)}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/**
 * Deduplicates merged jobs by normalized SHA-256 hash of `company + title + location`.
 * When duplicates exist across a job platform and a direct company portal, the
 * direct company-portal version is always kept.
 */
export function deduplicateCareerJobs(jobs: CareerJob[]): CareerJob[] {
  const byKey = new Map<string, CareerJob>();

  for (const job of jobs) {
    const key = computeCareerDedupeKey(job);
    const existing = byKey.get(key);

    if (!existing) {
      byKey.set(key, job);
      continue;
    }

    const incomingIsDirect =
      job._internalMeta?.originKind === 'company_portal' ||
      job.isOfficialCareersSite ||
      isDirectCompanyPortal(job._source);
    const existingIsDirect =
      existing._internalMeta?.originKind === 'company_portal' ||
      existing.isOfficialCareersSite ||
      isDirectCompanyPortal(existing._source);

    if (incomingIsDirect && !existingIsDirect) {
      byKey.set(key, job);
    } else if (incomingIsDirect === existingIsDirect) {
      const existingDescLen = (existing.description || '').length;
      const incomingDescLen = (job.description || '').length;
      if (incomingDescLen > existingDescLen) {
        byKey.set(key, job);
      }
    }
  }

  return Array.from(byKey.values());
}

/**
 * Extracts unique employer names sorted cleanly for the "All Companies" dropdown.
 */
export function getEmployerFacets(jobs: Array<{ company: string }>): string[] {
  const seen = new Map<string, string>();
  for (const job of jobs) {
    const clean = (job.company || '').trim();
    if (!clean) continue;
    const lower = clean.toLowerCase();
    if (!seen.has(lower)) {
      seen.set(lower, clean);
    }
  }
  return Array.from(seen.values()).sort((a, b) => a.localeCompare(b));
}

async function runCompanyAdapterWithTimeout(
  company: CompanyEntry,
  timeoutMs = 11000
): Promise<CareerJob[]> {
  const execute = async (): Promise<CareerJob[]> => {
    switch (company.type) {
      case 'workday':
        return fetchWorkdayJobs(company, { maxPages: 1, limitPerPage: 20, detailFetchCount: 8 });
      case 'greenhouse':
        return fetchGreenhouseCompanyJobs(company, 20);
      case 'lever':
        return fetchLeverCompanyJobs(company, 20);
      default:
        return fetchGenericCareerPageJobs(company);
    }
  };

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      execute(),
      new Promise<CareerJob[]>((resolve) => {
        timer = setTimeout(() => {
          console.warn(`[careers:aggregator] Timeout fetching ${company.name}`);
          resolve([]);
        }, timeoutMs);
      }),
    ]);
  } catch (err) {
    console.warn(
      `[careers:aggregator] Error fetching ${company.name}:`,
      err instanceof Error ? err.message : 'unknown'
    );
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeLegacyPlatformJob(raw: any, originFallback: string): CareerJob {
  const title = String(raw.title || 'Open Role').trim();
  const company = String(raw.company || 'Hiring Company').trim();
  const location = String(raw.location || 'Remote').trim();
  const description = String(raw.description || `${title} at ${company}`).trim();
  const rawSource = String(raw.source || originFallback || 'platform').trim();
  const rawApplyUrl = String(raw.applyUrl || raw.url || '').trim();
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, company, title);
  const direct = isDirectCompanyPortal(rawSource);

  const workMode =
    raw.work_mode || raw.workMode || detectWorkMode(location, title);
  const jobType =
    raw.type || raw.job_type || detectJobType(title, description);
  const skills = extractSkillsFromDescription(
    description,
    title,
    Array.isArray(raw.skills) ? raw.skills : Array.isArray(raw.tags) ? raw.tags : []
  );
  const postedAt = String(raw.posted_at || raw.postedAt || new Date().toISOString());
  const opaqueId = buildOpaqueJobId(company, title, location, String(raw.id || ''));

  if (rawApplyUrl && /^https?:\/\//i.test(rawApplyUrl)) {
    internalRedirectMap.set(opaqueId, rawApplyUrl);
  }

  return {
    id: opaqueId,
    title,
    company,
    location,
    country: raw.country,
    state: raw.state,
    city: raw.city,
    latitude: raw.latitude,
    longitude: raw.longitude,
    distance_km: raw.distance_km,
    workMode,
    work_mode: workMode,
    type: jobType,
    job_type: jobType,
    description,
    skills,
    requirements:
      Array.isArray(raw.requirements) && raw.requirements.length > 0
        ? raw.requirements
        : skills.slice(0, 6),
    tags: Array.isArray(raw.tags) ? raw.tags : undefined,
    postedAt,
    posted_at: postedAt,
    applyUrl: canonicalUrl || `/api/jobs/redirect?id=${encodeURIComponent(opaqueId)}`,
    url: canonicalUrl || `/api/jobs/redirect?id=${encodeURIComponent(opaqueId)}`,
    isOfficialCareersSite: direct,
    officialCareersBadge: direct ? 'Official Careers Site' : null,
    canAutoSubmit: Boolean(raw.canAutoSubmit),
    requiresManualAction: Boolean(raw.requiresManualAction),
    experience_level: raw.experience_level || detectExperienceLevel(title),
    salary_or_stipend: String(raw.salary_or_stipend || 'Not disclosed'),
    salary_currency: raw.salary_currency,
    salary_min: raw.salary_min,
    salary_max: raw.salary_max,
    salary_period: raw.salary_period,
    salary_inr: raw.salary_inr,
    is_paid: raw.is_paid,
    duration: raw.duration,
    _source: rawSource,
    _internalMeta: {
      originKind: direct ? 'company_portal' : 'job_platform',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl || undefined,
      fetchedAt: new Date().toISOString(),
    },
  };
}

async function fetchPlatformDiscoveryJobs(): Promise<CareerJob[]> {
  const [pipelineResult, freeHireResult] = await Promise.allSettled([
    aggregateJobsFromAllSources({ query: 'software engineer', limit: 60 }),
    freehireAdapter.fetchJobs({ query: 'software engineer', limit: 25 }),
  ]);

  const combined: CareerJob[] = [];

  if (pipelineResult.status === 'fulfilled' && Array.isArray(pipelineResult.value?.jobs)) {
    for (const raw of pipelineResult.value.jobs) {
      combined.push(normalizeLegacyPlatformJob(raw, raw.source || 'aggregator'));
    }
  } else if (pipelineResult.status === 'rejected') {
    console.warn('[careers:platforms] pipeline aggregator failed');
  }

  if (freeHireResult.status === 'fulfilled' && Array.isArray(freeHireResult.value)) {
    for (const raw of freeHireResult.value) {
      combined.push(normalizeLegacyPlatformJob(raw, 'freehire'));
    }
  } else if (freeHireResult.status === 'rejected') {
    console.warn('[careers:platforms] discovery feed failed');
  }

  return combined;
}

export async function refreshUnifiedCareerCache(): Promise<CareerJob[]> {
  if (cacheState.refreshing && cacheState.jobs.length > 0) {
    return cacheState.jobs;
  }

  cacheState.refreshing = true;
  try {
    const companies = getCompanyRegistry();
    const companyPromises = companies.map((company) => runCompanyAdapterWithTimeout(company));
    const [platformJobs, ...companyBatches] = await Promise.all([
      fetchPlatformDiscoveryJobs(),
      ...companyPromises,
    ]);

    const merged = [...companyBatches.flat(), ...platformJobs];
    for (const job of merged) {
      if (job._internalMeta?.rawApplyUrl && /^https?:\/\//i.test(job._internalMeta.rawApplyUrl)) {
        internalRedirectMap.set(job.id, job._internalMeta.rawApplyUrl);
      }
    }

    const deduped = deduplicateCareerJobs(merged);
    // Keep newest postings prioritized before per-user match scoring
    deduped.sort((a, b) => new Date(b.postedAt).getTime() - new Date(a.postedAt).getTime());

    if (deduped.length > 0) {
      cacheState.jobs = deduped;
      cacheState.refreshedAt = Date.now();
    }
    return cacheState.jobs;
  } finally {
    cacheState.refreshing = false;
  }
}

/**
 * Returns unified internal CareerJobs from the 30-minute SWR cache without
 * hitting external portals on every user request.
 */
export async function getUnifiedCareersCached(forceRefresh = false): Promise<{
  jobs: CareerJob[];
  cached: boolean;
  refreshedAt: number;
}> {
  const ageMs = Date.now() - cacheState.refreshedAt;
  const hasWarmCache = cacheState.jobs.length > 0;

  if (!forceRefresh && hasWarmCache) {
    if (ageMs > CAREER_CACHE_TTL_MS && !cacheState.refreshing) {
      // Stale-while-revalidate background refresh
      void refreshUnifiedCareerCache();
    }
    return {
      jobs: cacheState.jobs,
      cached: true,
      refreshedAt: cacheState.refreshedAt,
    };
  }

  const jobs = await refreshUnifiedCareerCache();
  return {
    jobs,
    cached: false,
    refreshedAt: cacheState.refreshedAt,
  };
}

export async function getPublicCareersCached(forceRefresh = false): Promise<{
  jobs: PublicCareerJob[];
  companies: string[];
  cached: boolean;
  refreshedAt: number;
}> {
  const { jobs, cached, refreshedAt } = await getUnifiedCareersCached(forceRefresh);
  const publicJobs = jobs.map((j) => toPublic(j));
  const companies = getEmployerFacets(publicJobs);
  return { jobs: publicJobs, companies, cached, refreshedAt };
}

/**
 * Pre-warms career portal cache on server startup and schedules 25-minute
 * background refreshes so search requests stay under 1s.
 */
export function prewarmCareerPortalCache(): void {
  if (cacheState.prewarmed) return;
  cacheState.prewarmed = true;

  void refreshUnifiedCareerCache().catch((err) => {
    console.warn('[careers:prewarm] initial warm failed:', err instanceof Error ? err.message : 'unknown');
  });

  if (!globalForCareers.__helpuCareersRefreshTimer) {
    globalForCareers.__helpuCareersRefreshTimer = setInterval(() => {
      void refreshUnifiedCareerCache().catch(() => {});
    }, 25 * 60 * 1000);

    if (typeof globalForCareers.__helpuCareersRefreshTimer.unref === 'function') {
      globalForCareers.__helpuCareersRefreshTimer.unref();
    }
  }
}

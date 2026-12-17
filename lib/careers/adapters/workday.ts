import * as cheerio from 'cheerio';
import {
  detectExperienceLevel,
  detectJobType,
  detectWorkMode,
} from '@/lib/portals/utils';
import { politeFetch } from '../politeness';
import {
  buildOpaqueJobId,
  canonicalizeEmployerUrl,
  extractSkillsFromDescription,
} from '../sanitizer';
import { CareerJob, CompanyEntry } from '../types';

export interface WorkdayPostingRaw {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
  timeType?: string;
}

export interface WorkdayDetailRaw {
  jobPostingInfo?: {
    id?: string;
    title?: string;
    jobDescription?: string;
    location?: string;
    timeType?: string;
    startDate?: string;
    externalUrl?: string;
  };
}

function stripHtml(html: string = ''): string {
  if (!html) return '';
  const $ = cheerio.load(html);
  return $.text().replace(/\s+/g, ' ').trim();
}

export function parseWorkdayRelativeDate(postedOn?: string): string {
  if (!postedOn) return new Date().toISOString();
  const lower = postedOn.toLowerCase();
  const now = Date.now();
  if (lower.includes('today')) return new Date(now).toISOString();
  if (lower.includes('yesterday')) return new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const daysMatch = lower.match(/(\d+)\+?\s*day/);
  if (daysMatch) {
    const days = Math.min(Number(daysMatch[1]) || 1, 90);
    return new Date(now - days * 24 * 60 * 60 * 1000).toISOString();
  }
  return new Date(now).toISOString();
}

export function normalizeWorkdayPosting(
  posting: WorkdayPostingRaw,
  company: CompanyEntry,
  detail?: WorkdayDetailRaw | null
): CareerJob {
  const info = detail?.jobPostingInfo;
  const title = (info?.title || posting.title || 'Open Role').trim();
  const location = (info?.location || posting.locationsText || 'Multiple Locations').trim();
  const description =
    stripHtml(info?.jobDescription || '') ||
    (Array.isArray(posting.bulletFields) ? posting.bulletFields.join(' · ') : '') ||
    `${title} at ${company.name} in ${location}.`;

  const rawApplyUrl =
    info?.externalUrl ||
    (posting.externalPath
      ? `https://${company.config.wdHost}/${company.config.site}${posting.externalPath}`
      : company.careersUrl);

  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, company.name, title);
  const workMode = detectWorkMode(location, title);
  const jobType = detectJobType(title, description);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = info?.startDate
    ? new Date(info.startDate).toISOString()
    : parseWorkdayRelativeDate(posting.postedOn);

  return {
    id: buildOpaqueJobId(company.name, title, location, info?.id || posting.externalPath),
    title,
    company: company.name,
    location,
    workMode,
    work_mode: workMode,
    type: jobType,
    job_type: jobType,
    description,
    skills,
    requirements: skills.slice(0, 6),
    postedAt,
    posted_at: postedAt,
    applyUrl: canonicalUrl,
    url: canonicalUrl,
    isOfficialCareersSite: true,
    officialCareersBadge: 'Official Careers Site',
    canAutoSubmit: false,
    requiresManualAction: true,
    experience_level: expLevel,
    salary_or_stipend: 'Not disclosed',
    _source: 'workday',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      fetchedAt: new Date().toISOString(),
    },
  };
}

/**
 * Workday public CXS JSON adapter:
 * POST /wday/cxs/{tenant}/{site}/jobs with pagination, then fetches detail JSON.
 */
export async function fetchWorkdayJobs(
  company: CompanyEntry,
  options: { searchText?: string; maxPages?: number; limitPerPage?: number; detailFetchCount?: number } = {}
): Promise<CareerJob[]> {
  const { tenant, site, wdHost, respectRobots = true } = company.config;
  if (!tenant || !site || !wdHost) return [];

  const searchText = options.searchText ?? '';
  const limitPerPage = options.limitPerPage ?? 20;
  const maxPages = options.maxPages ?? 2;
  const detailFetchCount = options.detailFetchCount ?? 10;

  const listEndpoint = `https://${wdHost}/wday/cxs/${tenant}/${site}/jobs`;
  const allPostings: WorkdayPostingRaw[] = [];

  for (let page = 0; page < maxPages; page++) {
    const offset = page * limitPerPage;
    try {
      const res = await politeFetch(listEndpoint, {
        method: 'POST',
        skipRobotsCheck: !respectRobots,
        timeoutMs: 9000,
        retries: 0,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          appliedFacets: {},
          limit: limitPerPage,
          offset,
          searchText,
        }),
      });

      if (!res.ok) {
        console.warn(`[careers:workday] ${company.name} returned HTTP ${res.status} at offset ${offset}`);
        break;
      }

      const data = await res.json();
      const postings: WorkdayPostingRaw[] = Array.isArray(data?.jobPostings)
        ? data.jobPostings
        : [];
      if (postings.length === 0) break;

      allPostings.push(...postings);
      if (allPostings.length >= (data?.total || 0) || postings.length < limitPerPage) {
        break;
      }
    } catch (err) {
      console.warn(
        `[careers:workday] ${company.name} page ${page} failed:`,
        err instanceof Error ? err.message : 'unknown'
      );
      break;
    }
  }

  const jobs: CareerJob[] = [];
  for (let i = 0; i < allPostings.length; i++) {
    const posting = allPostings[i];
    let detail: WorkdayDetailRaw | null = null;
    if (i < detailFetchCount && posting.externalPath) {
      try {
        const detailUrl = `https://${wdHost}/wday/cxs/${tenant}/${site}${posting.externalPath}`;
        const dRes = await politeFetch(detailUrl, {
          skipRobotsCheck: !respectRobots,
          timeoutMs: 6000,
          retries: 0,
          headers: { Accept: 'application/json' },
        });
        if (dRes.ok) {
          detail = (await dRes.json()) as WorkdayDetailRaw;
        }
      } catch {
        // Detail enrichment failure is non-fatal
      }
    }
    jobs.push(normalizeWorkdayPosting(posting, company, detail));
  }

  return jobs;
}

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

export interface GreenhouseJobRaw {
  id: number | string;
  title: string;
  absolute_url?: string;
  updated_at?: string;
  content?: string;
  location?: { name?: string };
  departments?: Array<{ name?: string }>;
}

export interface LeverPostingRaw {
  id: string;
  text: string;
  hostedUrl?: string;
  applyUrl?: string;
  createdAt?: number;
  descriptionPlain?: string;
  description?: string;
  categories?: {
    location?: string;
    team?: string;
    commitment?: string;
  };
}

function decodeAndStripHtml(raw: string = ''): string {
  if (!raw) return '';
  const $ = cheerio.load(raw);
  const unescaped = $.text();
  // Greenhouse often double-encodes HTML entities inside `content`
  if (unescaped.includes('<') && unescaped.includes('>')) {
    return cheerio.load(unescaped).text().replace(/\s+/g, ' ').trim();
  }
  return unescaped.replace(/\s+/g, ' ').trim();
}

export function normalizeGreenhouseJob(
  raw: GreenhouseJobRaw,
  company: CompanyEntry
): CareerJob {
  const title = (raw.title || 'Open Role').trim();
  const location = (raw.location?.name || 'Remote / Multiple').trim();
  const description =
    decodeAndStripHtml(raw.content || '') || `${title} role at ${company.name} (${location}).`;
  const rawApplyUrl = raw.absolute_url || company.careersUrl;
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, company.name, title);
  const workMode = detectWorkMode(location, title);
  const jobType = detectJobType(title, description);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = raw.updated_at ? new Date(raw.updated_at).toISOString() : new Date().toISOString();

  return {
    id: buildOpaqueJobId(company.name, title, location, String(raw.id)),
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
    canAutoSubmit: true,
    requiresManualAction: false,
    experience_level: expLevel,
    salary_or_stipend: 'Not disclosed',
    _source: 'greenhouse',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      fetchedAt: new Date().toISOString(),
    },
  };
}

export function normalizeLeverJob(
  raw: LeverPostingRaw,
  company: CompanyEntry
): CareerJob {
  const title = (raw.text || 'Open Role').trim();
  const location = (raw.categories?.location || 'Remote / Multiple').trim();
  const description =
    (raw.descriptionPlain || decodeAndStripHtml(raw.description || '') || '').trim() ||
    `${title} role at ${company.name} (${location}).`;
  const rawApplyUrl = raw.applyUrl || raw.hostedUrl || company.careersUrl;
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, company.name, title);
  const workMode = detectWorkMode(location, title);
  const jobType = detectJobType(title, `${description} ${raw.categories?.commitment || ''}`);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = raw.createdAt
    ? new Date(raw.createdAt).toISOString()
    : new Date().toISOString();

  return {
    id: buildOpaqueJobId(company.name, title, location, raw.id),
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
    _source: 'lever',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      fetchedAt: new Date().toISOString(),
    },
  };
}

export async function fetchGreenhouseCompanyJobs(
  company: CompanyEntry,
  limit = 25
): Promise<CareerJob[]> {
  const token = company.config.boardToken;
  if (!token) return [];
  const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;

  try {
    const res = await politeFetch(apiUrl, {
      skipRobotsCheck: true,
      timeoutMs: 9000,
      retries: 1,
    });
    if (!res.ok) {
      console.warn(`[careers:greenhouse] ${company.name} returned HTTP ${res.status}`);
      return [];
    }
    const data = await res.json();
    const list: GreenhouseJobRaw[] = Array.isArray(data?.jobs) ? data.jobs : [];
    return list.slice(0, limit).map((item) => normalizeGreenhouseJob(item, company));
  } catch (err) {
    console.warn(
      `[careers:greenhouse] ${company.name} failed:`,
      err instanceof Error ? err.message : 'unknown'
    );
    return [];
  }
}

export async function fetchLeverCompanyJobs(
  company: CompanyEntry,
  limit = 25
): Promise<CareerJob[]> {
  const site = company.config.site;
  if (!site) return [];
  const apiUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`;

  try {
    const res = await politeFetch(apiUrl, {
      skipRobotsCheck: true,
      timeoutMs: 9000,
      retries: 1,
    });
    if (!res.ok) {
      console.warn(`[careers:lever] ${company.name} returned HTTP ${res.status}`);
      return [];
    }
    const list: LeverPostingRaw[] = await res.json();
    if (!Array.isArray(list)) return [];
    return list.slice(0, limit).map((item) => normalizeLeverJob(item, company));
  } catch (err) {
    console.warn(
      `[careers:lever] ${company.name} failed:`,
      err instanceof Error ? err.message : 'unknown'
    );
    return [];
  }
}

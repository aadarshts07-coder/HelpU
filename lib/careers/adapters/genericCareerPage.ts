import * as cheerio from 'cheerio';
import {
  detectExperienceLevel,
  detectJobType,
  detectWorkMode,
} from '@/lib/portals/utils';
import {
  isAllowedByRobots,
  politeFetch,
  TRANSPARENT_BOT_USER_AGENT,
} from '../politeness';
import {
  buildOpaqueJobId,
  canonicalizeEmployerUrl,
  extractSkillsFromDescription,
} from '../sanitizer';
import { CareerJob, CompanyEntry } from '../types';

export interface JsonLdJobPostingRaw {
  '@type'?: string | string[];
  title?: string;
  description?: string;
  datePosted?: string;
  url?: string;
  hiringOrganization?: { name?: string };
  jobLocation?:
    | { address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string } }
    | Array<{
        address?: { addressLocality?: string; addressRegion?: string; addressCountry?: string };
      }>;
  jobLocationType?: string;
}

function stripHtml(html: string = ''): string {
  if (!html) return '';
  return cheerio.load(html).text().replace(/\s+/g, ' ').trim();
}

function extractLocationFromJsonLd(raw: JsonLdJobPostingRaw): string {
  if (raw.jobLocationType && /telecommute/i.test(raw.jobLocationType)) return 'Remote';
  const locObj = Array.isArray(raw.jobLocation) ? raw.jobLocation[0] : raw.jobLocation;
  const addr = locObj?.address;
  const parts = [addr?.addressLocality, addr?.addressRegion, addr?.addressCountry]
    .filter(Boolean)
    .map((x) => String(x).trim());
  return parts.length > 0 ? parts.join(', ') : 'Multiple Locations';
}

export function normalizeJsonLdJob(
  raw: JsonLdJobPostingRaw,
  company: CompanyEntry,
  fallbackUrl: string
): CareerJob | null {
  const title = (raw.title || '').trim();
  if (!title) return null;

  const location = extractLocationFromJsonLd(raw);
  const description = stripHtml(raw.description || '') || `${title} at ${company.name}.`;
  const rawApplyUrl = raw.url || fallbackUrl || company.careersUrl;
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, company.name, title);
  const workMode = detectWorkMode(
    `${location} ${raw.jobLocationType || ''}`,
    title
  );
  const jobType = detectJobType(title, description);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = raw.datePosted ? new Date(raw.datePosted).toISOString() : new Date().toISOString();

  return {
    id: buildOpaqueJobId(company.name, title, location, canonicalUrl),
    title,
    company: raw.hiringOrganization?.name?.trim() || company.name,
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
    _source: 'generic-portal',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      fetchedAt: new Date().toISOString(),
    },
  };
}

/** (a) Extract schema.org JobPosting JSON-LD from HTML */
export function extractJsonLdJobsFromHtml(
  html: string,
  company: CompanyEntry,
  pageUrl: string
): CareerJob[] {
  const $ = cheerio.load(html);
  const jobs: CareerJob[] = [];

  $('script[type="application/ld+json"]').each((_, el) => {
    const content = $(el).html();
    if (!content) return;
    try {
      const parsed = JSON.parse(content);
      const nodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed['@graph'])
          ? parsed['@graph']
          : [parsed];

      for (const node of nodes) {
        const typeVal = Array.isArray(node?.['@type']) ? node['@type'].join(' ') : String(node?.['@type'] || '');
        if (/JobPosting/i.test(typeVal)) {
          const normalized = normalizeJsonLdJob(node, company, pageUrl);
          if (normalized) jobs.push(normalized);
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  });

  return jobs;
}

/** Dedicated normalizer for Cisco Phenom widgets API (`careers.cisco.com/widgets`) */
export function normalizeCiscoWidgetJob(raw: any, company: CompanyEntry): CareerJob {
  const title = String(raw.title || 'Cisco Engineering Role').trim();
  const location = String(
    raw.location || raw.cityStateCountry || raw.country || 'Bangalore / San Jose / Remote'
  ).trim();
  const description =
    stripHtml(raw.descriptionTeaser || raw.description || '') ||
    `${title} at Cisco Systems (${location}).`;
  const jobSeqNo = raw.jobSeqNo || (raw.jobId ? `CISCISGLOBAL${raw.jobId}EXTERNALENGLOBAL` : undefined);
  const rawApplyUrl = raw.applyUrl || (jobSeqNo ? `https://careers.cisco.com/global/en/job/${jobSeqNo}` : company.careersUrl);
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, 'Cisco', title, jobSeqNo);
  const workMode = detectWorkMode(location, title);
  const jobType = detectJobType(title, description);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = raw.postedDate ? new Date(raw.postedDate).toISOString() : new Date().toISOString();

  return {
    id: buildOpaqueJobId('Cisco', title, location, String(jobSeqNo || raw.jobId || title)),
    title,
    company: 'Cisco',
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
    _source: 'cisco-widgets',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      jobSeqNo,
      fetchedAt: new Date().toISOString(),
    },
  };
}

/** Dedicated normalizer for Bosch postings + detail descriptions */
export function normalizeBoschPosting(
  raw: any,
  company: CompanyEntry,
  detailHtmlDesc = '',
  detailApplyUrl = ''
): CareerJob {
  const title = String(raw.name || 'Bosch Engineering Role').trim();
  const loc = raw.location || {};
  const location =
    [loc.city, loc.region, loc.country].filter(Boolean).join(', ') || 'Bengaluru / Stuttgart';
  const description =
    stripHtml(detailHtmlDesc) ||
    `${title} — ${raw.department?.label || 'Engineering & Technology'} at Bosch (${location}).`;
  const rawApplyUrl = detailApplyUrl || company.careersUrl;
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, 'Bosch', title);
  const workMode = detectWorkMode(`${location} ${loc.remote ? 'remote' : ''}`, title);
  const jobType = detectJobType(title, description);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = raw.releasedDate ? new Date(raw.releasedDate).toISOString() : new Date().toISOString();

  return {
    id: buildOpaqueJobId('Bosch', title, location, String(raw.id || title)),
    title,
    company: 'Bosch',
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
    _source: 'bosch-smartrecruiters',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      fetchedAt: new Date().toISOString(),
    },
  };
}

/** Dedicated normalizer for Pricol WordPress REST API jobs (`pricol.com/wp-json/wp/v2/jobs`) */
export function normalizePricolJob(raw: any, company: CompanyEntry): CareerJob {
  const title = stripHtml(raw?.title?.rendered || 'Pricol Career Opportunity');
  const location = 'Coimbatore, Tamil Nadu, India';
  const description =
    stripHtml(raw?.content?.rendered || raw?.excerpt?.rendered || '') ||
    `${title} at Pricol Limited (Automotive & Engineering Manufacturing) in ${location}.`;
  const rawApplyUrl = raw?.link || company.careersUrl;
  const canonicalUrl = canonicalizeEmployerUrl(rawApplyUrl, 'Pricol', title);
  const workMode = detectWorkMode(location, title);
  const jobType = detectJobType(title, description);
  const expLevel = detectExperienceLevel(title);
  const skills = extractSkillsFromDescription(description, title);
  const postedAt = raw?.date_gmt
    ? new Date(`${raw.date_gmt}Z`).toISOString()
    : raw?.date
      ? new Date(raw.date).toISOString()
      : new Date().toISOString();

  return {
    id: buildOpaqueJobId('Pricol', title, location, String(raw?.id || rawApplyUrl)),
    title,
    company: 'Pricol',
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
    _source: 'pricol-wp',
    _internalMeta: {
      originKind: 'company_portal',
      rawApplyUrl,
      canonicalEmployerUrl: canonicalUrl,
      portalId: company.id,
      fetchedAt: new Date().toISOString(),
    },
  };
}

async function fetchCiscoWidgetJobs(company: CompanyEntry, query = ''): Promise<CareerJob[]> {
  const endpoint = company.config.widgetsEndpoint || 'https://careers.cisco.com/widgets';
  try {
    const res = await politeFetch(endpoint, {
      method: 'POST',
      skipRobotsCheck: false,
      timeoutMs: 9000,
      retries: 1,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        lang: 'en_global',
        deviceType: 'desktop',
        country: 'global',
        pageName: 'search-results',
        ddoKey: 'refineSearch',
        sortBy: '',
        subsearch: '',
        from: 0,
        jobs: true,
        counts: true,
        all_fields: ['country', 'city', 'type'],
        size: 25,
        clearAll: false,
        jdsource: 'facets',
        isSliderEnable: false,
        pageId: 'page11',
        siteType: 'external',
        keywords: query,
        global: true,
      }),
    });

    if (!res.ok) {
      console.warn(`[careers:cisco] returned HTTP ${res.status}`);
      return [];
    }
    const json = await res.json();
    const rawList: any[] = json?.refineSearch?.data?.jobs || [];
    return rawList.map((j) => normalizeCiscoWidgetJob(j, company));
  } catch (err) {
    console.warn('[careers:cisco] fetch error:', err instanceof Error ? err.message : 'unknown');
    return [];
  }
}

async function fetchBoschPostingJobs(company: CompanyEntry, query = ''): Promise<CareerJob[]> {
  const apiBase =
    company.config.apiBase || 'https://api.smartrecruiters.com/v1/companies/BoschGroup/postings';
  const url = `${apiBase}?limit=20${query ? `&q=${encodeURIComponent(query)}` : ''}`;

  try {
    const res = await politeFetch(url, {
      skipRobotsCheck: !company.config.respectRobots,
      timeoutMs: 9000,
      retries: 1,
    });
    if (!res.ok) {
      console.warn(`[careers:bosch] returned HTTP ${res.status}`);
      return [];
    }
    const json = await res.json();
    const content: any[] = Array.isArray(json?.content) ? json.content : [];
    const results: CareerJob[] = [];

    for (let i = 0; i < content.length; i++) {
      const item = content[i];
      let detailDesc = '';
      let detailApplyUrl = '';
      if (i < 8 && item?.id) {
        try {
          const dRes = await politeFetch(`${apiBase}/${encodeURIComponent(item.id)}`, {
            skipRobotsCheck: true,
            timeoutMs: 6000,
            retries: 0,
          });
          if (dRes.ok) {
            const dJson = await dRes.json();
            const jobAd = dJson?.jobAd?.sections || {};
            detailDesc = [
              jobAd?.jobDescription?.text,
              jobAd?.qualifications?.text,
              jobAd?.additionalInformation?.text,
            ]
              .filter(Boolean)
              .join(' ');
            detailApplyUrl = dJson?.applyUrl || dJson?.postingUrl || '';
          }
        } catch {
          // Non-fatal detail miss
        }
      }
      results.push(normalizeBoschPosting(item, company, detailDesc, detailApplyUrl));
    }

    return results;
  } catch (err) {
    console.warn('[careers:bosch] fetch error:', err instanceof Error ? err.message : 'unknown');
    return [];
  }
}

async function fetchPricolWpJobs(company: CompanyEntry): Promise<CareerJob[]> {
  const endpoint = company.config.wpEndpoint || 'https://pricol.com/wp-json/wp/v2/jobs?per_page=20';
  const target = endpoint.includes('per_page') ? endpoint : `${endpoint}?per_page=20`;

  try {
    const res = await politeFetch(target, {
      skipRobotsCheck: !company.config.respectRobots,
      timeoutMs: 9000,
      retries: 1,
    });
    if (!res.ok) {
      console.warn(`[careers:pricol] returned HTTP ${res.status}`);
      return [];
    }
    const list: any[] = await res.json();
    if (!Array.isArray(list)) return [];
    return list.map((item) => normalizePricolJob(item, company));
  } catch (err) {
    console.warn('[careers:pricol] fetch error:', err instanceof Error ? err.message : 'unknown');
    return [];
  }
}

/** (c)/(d) Playwright fallback for generic career portals when JSON-LD & XHR return 0 jobs */
async function fetchWithPlaywrightFallback(company: CompanyEntry): Promise<CareerJob[]> {
  if (company.config.respectRobots !== false) {
    const allowed = await isAllowedByRobots(company.careersUrl);
    if (!allowed) return [];
  }

  let browser: any = null;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      userAgent: TRANSPARENT_BOT_USER_AGENT,
      viewport: { width: 1280, height: 800 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(9000);

    await page.goto(company.careersUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
    await page.waitForTimeout(1200);

    // Handle optional "Load more" pagination button once
    const loadMoreBtn = page.locator('button:has-text("Load more"), button:has-text("Show more")').first();
    if ((await loadMoreBtn.count()) > 0 && (await loadMoreBtn.isVisible().catch(() => false))) {
      await loadMoreBtn.click().catch(() => {});
      await page.waitForTimeout(900);
    }

    const html = await page.content();
    const jsonLdJobs = extractJsonLdJobsFromHtml(html, company, company.careersUrl);
    if (jsonLdJobs.length > 0) {
      return jsonLdJobs.slice(0, 15);
    }

    // Extract candidate job detail anchors
    const extractedLinks: Array<{ title: string; href: string }> = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a[href]'));
      const seen = new Set<string>();
      const out: Array<{ title: string; href: string }> = [];
      for (const a of anchors) {
        const href = (a as HTMLAnchorElement).href;
        const text = (a.textContent || '').replace(/\s+/g, ' ').trim();
        if (
          text.length >= 6 &&
          text.length <= 120 &&
          /\/(job|jobs|career|position|opening|role)\b/i.test(href) &&
          !seen.has(href)
        ) {
          seen.add(href);
          out.push({ title: text, href });
        }
        if (out.length >= 10) break;
      }
      return out;
    });

    const jobs: CareerJob[] = [];
    for (const item of extractedLinks.slice(0, 6)) {
      let description = `${item.title} at ${company.name}.`;
      let location = 'Multiple Locations';
      try {
        await page.goto(item.href, { waitUntil: 'domcontentloaded', timeout: 7000 });
        const detailHtml = await page.content();
        const detailJsonLd = extractJsonLdJobsFromHtml(detailHtml, company, item.href);
        if (detailJsonLd.length > 0) {
          jobs.push(detailJsonLd[0]);
          continue;
        }
        const $d = cheerio.load(detailHtml);
        const bodyText = $d('main, article, .job-description, body').first().text().replace(/\s+/g, ' ').trim();
        if (bodyText.length > 80) description = bodyText.slice(0, 1200);
      } catch {
        // Non-fatal per detail page
      }

      const canonicalUrl = canonicalizeEmployerUrl(item.href, company.name, item.title);
      const skills = extractSkillsFromDescription(description, item.title);
      const workMode = detectWorkMode(location, item.title);
      const jobType = detectJobType(item.title, description);

      jobs.push({
        id: buildOpaqueJobId(company.name, item.title, location, canonicalUrl),
        title: item.title,
        company: company.name,
        location,
        workMode,
        work_mode: workMode,
        type: jobType,
        job_type: jobType,
        description,
        skills,
        requirements: skills.slice(0, 6),
        postedAt: new Date().toISOString(),
        posted_at: new Date().toISOString(),
        applyUrl: canonicalUrl,
        url: canonicalUrl,
        isOfficialCareersSite: true,
        officialCareersBadge: 'Official Careers Site',
        canAutoSubmit: false,
        requiresManualAction: true,
        experience_level: detectExperienceLevel(item.title),
        salary_or_stipend: 'Not disclosed',
        _source: 'generic-portal',
        _internalMeta: {
          originKind: 'company_portal',
          rawApplyUrl: item.href,
          canonicalEmployerUrl: canonicalUrl,
          portalId: company.id,
          fetchedAt: new Date().toISOString(),
        },
      });
    }

    return jobs;
  } catch (err) {
    console.warn(
      `[careers:generic-playwright] ${company.name} fallback failed:`,
      err instanceof Error ? err.message : 'unknown'
    );
    return [];
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
}

/**
 * Generic career-page adapter:
 * (a) schema.org JobPosting JSON-LD
 * (b) internal XHR / dedicated company search endpoints (Cisco, Bosch, Pricol, custom searchEndpoint)
 * (c) headless Playwright render + Load More / pagination
 * (d) job-detail page description enrichment
 */
export async function fetchGenericCareerPageJobs(
  company: CompanyEntry,
  query = ''
): Promise<CareerJob[]> {
  if (company.type === 'cisco-widgets') return fetchCiscoWidgetJobs(company, query);
  if (company.type === 'bosch-smartrecruiters') return fetchBoschPostingJobs(company, query);
  if (company.type === 'pricol-wp') return fetchPricolWpJobs(company);

  // (a) Try schema.org JSON-LD from careersUrl HTML first
  try {
    const res = await politeFetch(company.careersUrl, {
      skipRobotsCheck: company.config.respectRobots === false,
      timeoutMs: 9000,
      retries: 1,
    });
    if (res.ok) {
      const html = await res.text();
      const jsonLdJobs = extractJsonLdJobsFromHtml(html, company, company.careersUrl);
      if (jsonLdJobs.length > 0) return jsonLdJobs;
    }
  } catch {
    // Proceed to XHR / Playwright fallbacks
  }

  // (b) Optional configured internal XHR endpoint
  if (company.config.searchEndpoint) {
    try {
      const res = await politeFetch(company.config.searchEndpoint, {
        skipRobotsCheck: company.config.respectRobots === false,
        timeoutMs: 8000,
      });
      if (res.ok) {
        const json = await res.json();
        const items: any[] = Array.isArray(json)
          ? json
          : Array.isArray(json?.jobs)
            ? json.jobs
            : Array.isArray(json?.results)
              ? json.results
              : [];
        if (items.length > 0) {
          return items.slice(0, 20).map((item) => {
            const title = String(item.title || item.name || 'Open Role').trim();
            const location = String(item.location || 'Multiple Locations').trim();
            const desc = stripHtml(item.description || '') || `${title} at ${company.name}.`;
            const rawUrl = item.applyUrl || item.url || company.careersUrl;
            const canonicalUrl = canonicalizeEmployerUrl(rawUrl, company.name, title);
            const skills = extractSkillsFromDescription(desc, title);
            const workMode = detectWorkMode(location, title);
            const jobType = detectJobType(title, desc);
            return {
              id: buildOpaqueJobId(company.name, title, location, String(item.id || rawUrl)),
              title,
              company: company.name,
              location,
              workMode,
              work_mode: workMode,
              type: jobType,
              job_type: jobType,
              description: desc,
              skills,
              requirements: skills.slice(0, 6),
              postedAt: item.postedAt || new Date().toISOString(),
              posted_at: item.postedAt || new Date().toISOString(),
              applyUrl: canonicalUrl,
              url: canonicalUrl,
              isOfficialCareersSite: true,
              officialCareersBadge: 'Official Careers Site',
              canAutoSubmit: false,
              requiresManualAction: true,
              experience_level: detectExperienceLevel(title),
              salary_or_stipend: 'Not disclosed',
              _source: 'generic-portal',
              _internalMeta: {
                originKind: 'company_portal',
                rawApplyUrl: rawUrl,
                canonicalEmployerUrl: canonicalUrl,
                portalId: company.id,
                fetchedAt: new Date().toISOString(),
              },
            };
          });
        }
      }
    } catch {
      // Fall through to Playwright
    }
  }

  // (c) Headless Playwright fallback if explicitly enabled
  if (company.config.requiresPlaywrightFallback) {
    return fetchWithPlaywrightFallback(company);
  }

  return [];
}

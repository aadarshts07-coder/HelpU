import { NormalizedJob } from '@/app/api/search/jobs/route';
import { SourceAdapter, SourceSearchParams } from './types';
import { resolveCanonicalLocation } from '../geocoder';
import { cleanHtmlDescription } from '../quality';

function detectJobTypeFromText(title: string, extra: string = ''): 'fulltime' | 'parttime' | 'contract' | 'internship' {
  const combined = `${title} ${extra}`.toLowerCase();
  if (/\b(intern|internship|trainee|co-op|apprentice)\b/.test(combined)) return 'internship';
  if (/\b(part[-\s]?time)\b/.test(combined)) return 'parttime';
  if (/\b(contract|freelance|contractor|temporary)\b/.test(combined)) return 'contract';
  return 'fulltime';
}

function detectExperienceFromTitle(title: string): 'Intern' | 'Entry' | 'Mid' | 'Senior' {
  const t = title.toLowerCase();
  if (/\b(intern|internship|trainee|co-op)\b/.test(t)) return 'Intern';
  if (/\b(senior|sr\.?|staff|principal|lead|architect|director)\b/.test(t)) return 'Senior';
  if (/\b(junior|jr\.?|entry|associate|graduate)\b/.test(t)) return 'Entry';
  return 'Mid';
}

// Shared short feed cache for Remote OK public JSON API (reduces upstream calls)
let remoteOkCache: { fetchedAt: number; jobs: NormalizedJob[] } | null = null;
const REMOTEOK_CACHE_TTL_MS = 10 * 60 * 1000;

export const remoteokAdapter: SourceAdapter = {
  id: 'remoteok',
  name: 'Remote OK Public JSON API',
  type: 'remote_feed',
  termsCompliant: true,

  async fetchJobs(params: SourceSearchParams): Promise<NormalizedJob[]> {
    if (params.workMode && params.workMode !== 'all' && params.workMode !== 'remote') {
      return [];
    }

    const qLower = (params.query || '').toLowerCase().trim();
    const cityLower = (params.city || '').toLowerCase().trim();

    let baseJobs: NormalizedJob[];
    if (remoteOkCache && Date.now() - remoteOkCache.fetchedAt < REMOTEOK_CACHE_TTL_MS) {
      baseJobs = remoteOkCache.jobs;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      try {
        const res = await fetch('https://remoteok.com/api', {
          signal: controller.signal,
          headers: {
            'User-Agent': 'HelpU-JobSearch/1.0 (+https://localhost:3000)',
            Accept: 'application/json',
          },
          cache: 'no-store',
        });
        clearTimeout(timeoutId);
        if (!res.ok) return [];

        const payload = await res.json();
        if (!Array.isArray(payload)) return [];

        // Element [0] in Remote OK JSON is API legal terms & last-updated metadata.
        baseJobs = payload
          .slice(1, 60)
          .filter((item: any) => item && item.position && item.company && item.url)
          .map((item: any) => {
            const rawTitle = String(item.position);
            const rawLoc = item.location ? String(item.location) : 'Remote (Worldwide)';
            const resolved = resolveCanonicalLocation(rawLoc);
            const jobType = detectJobTypeFromText(rawTitle, (item.tags || []).join(' '));
            const jobUrl = String(item.url).startsWith('http')
              ? String(item.url)
              : `https://remoteok.com${item.url}`;

            let salary = '';
            let salaryMin: number | undefined;
            let salaryMax: number | undefined;
            if (item.salary_min && item.salary_max) {
              salaryMin = Number(item.salary_min);
              salaryMax = Number(item.salary_max);
              salary = `USD ${salaryMin.toLocaleString('en-US')} - ${salaryMax.toLocaleString('en-US')} per year`;
            } else if (item.salary_min) {
              salaryMin = Number(item.salary_min);
              salary = `USD ${salaryMin.toLocaleString('en-US')} per year`;
            }

            return {
              id: `remoteok_${item.id || item.slug || Math.random().toString(36).slice(2)}`,
              title: rawTitle,
              company: String(item.company),
              location: rawLoc,
              country: resolved.countryCode,
              state: resolved.stateCode,
              city: resolved.city,
              latitude: resolved.latitude,
              longitude: resolved.longitude,
              work_mode: 'remote' as const,
              type: jobType === 'internship' ? ('internship' as const) : ('job' as const),
              job_type: jobType,
              salary_or_stipend: salary,
              salary_currency: salaryMin ? 'USD' : undefined,
              salary_min: salaryMin,
              salary_max: salaryMax,
              salary_period: salaryMin ? 'year' : undefined,
              posted_at: item.date || new Date().toISOString(),
              source: 'Remote OK' as const,
              url: jobUrl,
              requires_follow_attribution: true,
              description: cleanHtmlDescription(String(item.description || '')),
              requirements: Array.isArray(item.tags) ? item.tags.slice(0, 6).map(String) : [],
              tags: Array.isArray(item.tags) ? item.tags.slice(0, 6).map(String) : [],
              experience_level: detectExperienceFromTitle(rawTitle),
            };
          });

        if (baseJobs.length > 0) {
          remoteOkCache = { fetchedAt: Date.now(), jobs: baseJobs };
        }
      } catch (err) {
        clearTimeout(timeoutId);
        throw err;
      }
    }

    return baseJobs.filter((job) => {
      if (qLower) {
        const hay = `${job.title} ${job.company} ${job.location} ${job.description} ${(job.tags || []).join(' ')}`.toLowerCase();
        const tokens = qLower.split(/\s+/).filter(Boolean);
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      if (cityLower && cityLower !== 'remote') {
        const loc = job.location.toLowerCase();
        if (!loc.includes(cityLower) && !loc.includes('worldwide') && !loc.includes('anywhere') && !loc.includes('remote')) {
          return false;
        }
      }
      return true;
    });
  },
};

export const themuseAdapter: SourceAdapter = {
  id: 'themuse',
  name: 'The Muse Public Jobs API',
  type: 'aggregator',
  termsCompliant: true,

  async fetchJobs(params: SourceSearchParams): Promise<NormalizedJob[]> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const url = new URL('https://www.themuse.com/api/public/jobs');
      url.searchParams.set('page', '1');
      if (params.city && params.city !== 'remote') {
        url.searchParams.set('location', params.city);
      }

      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      clearTimeout(timeoutId);
      if (!res.ok) return [];

      const payload = await res.json();
      const results = Array.isArray(payload?.results) ? payload.results : [];
      const qLower = (params.query || '').toLowerCase().trim();

      return results
        .filter((item: any) => item && item.name && item.company?.name && item.refs?.landing_page)
        .map((item: any) => {
          const title = String(item.name);
          const locs = Array.isArray(item.locations)
            ? item.locations.map((l: any) => l?.name).filter(Boolean)
            : [];
          const locStr = locs.join(', ') || 'Flexible / US';
          const resolved = resolveCanonicalLocation(locStr);
          const isRemote = /remote|flexible/i.test(locStr);
          const cats = Array.isArray(item.categories)
            ? item.categories.map((c: any) => c?.name).filter(Boolean)
            : [];
          const levels = Array.isArray(item.levels)
            ? item.levels.map((l: any) => l?.name).filter(Boolean)
            : [];
          const jobType = detectJobTypeFromText(title, levels.join(' '));

          return {
            id: `themuse_${item.id}`,
            title,
            company: String(item.company.name),
            location: locStr,
            country: resolved.countryCode,
            state: resolved.stateCode,
            city: resolved.city,
            latitude: resolved.latitude,
            longitude: resolved.longitude,
            work_mode: isRemote ? ('remote' as const) : ('onsite' as const),
            type: jobType === 'internship' ? ('internship' as const) : ('job' as const),
            job_type: jobType,
            salary_or_stipend: '',
            posted_at: item.publication_date || new Date().toISOString(),
            source: 'The Muse' as const,
            url: String(item.refs.landing_page),
            description: cleanHtmlDescription(String(item.contents || '')),
            requirements: [...cats.slice(0, 3), ...levels.slice(0, 2)],
            tags: [...cats.slice(0, 3), ...levels.slice(0, 2)],
            experience_level: /intern/i.test(levels.join(' ') + title)
              ? 'Intern'
              : /senior|management/i.test(levels.join(' ') + title)
              ? 'Senior'
              : /entry/i.test(levels.join(' ') + title)
              ? 'Entry'
              : 'Mid',
          };
        })
        .filter((job: NormalizedJob) => {
          if (!qLower) return true;
          const hay = `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
          return qLower.split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
        });
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  },
};

export const arbeitnowAdapter: SourceAdapter = {
  id: 'arbeitnow',
  name: 'Arbeitnow Public Job Board API',
  type: 'aggregator',
  termsCompliant: true,

  async fetchJobs(params: SourceSearchParams): Promise<NormalizedJob[]> {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch('https://www.arbeitnow.com/api/job-board-api', {
        signal: controller.signal,
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      clearTimeout(timeoutId);
      if (!res.ok) return [];

      const payload = await res.json();
      const list = Array.isArray(payload?.data) ? payload.data : [];
      const qLower = (params.query || '').toLowerCase().trim();

      return list
        .slice(0, 40)
        .filter((item: any) => item && item.title && item.url)
        .map((item: any) => {
          const title = String(item.title);
          const isRemote = Boolean(item.remote);
          const rawLoc = String(item.location || (isRemote ? 'Remote' : 'Global'));
          const resolved = resolveCanonicalLocation(rawLoc);
          const jobTypes = Array.isArray(item.job_types) ? item.job_types.join(' ') : '';
          const jobType = detectJobTypeFromText(title, jobTypes);

          return {
            id: `arbeitnow_${item.slug || Math.random().toString(36).slice(2)}`,
            title,
            company: String(item.company_name || 'Employer'),
            location: rawLoc,
            country: resolved.countryCode,
            state: resolved.stateCode,
            city: resolved.city,
            latitude: resolved.latitude,
            longitude: resolved.longitude,
            work_mode: isRemote ? ('remote' as const) : ('onsite' as const),
            type: jobType === 'internship' ? ('internship' as const) : ('job' as const),
            job_type: jobType,
            salary_or_stipend: '',
            posted_at: item.created_at
              ? new Date(Number(item.created_at) * 1000).toISOString()
              : new Date().toISOString(),
            source: 'Arbeitnow' as const,
            url: String(item.url),
            description: cleanHtmlDescription(String(item.description || '')),
            requirements: Array.isArray(item.tags) ? item.tags.slice(0, 5).map(String) : [],
            tags: Array.isArray(item.tags) ? item.tags.slice(0, 5).map(String) : [],
            experience_level: detectExperienceFromTitle(title),
          };
        })
        .filter((job: NormalizedJob) => {
          if (!qLower) return true;
          const hay = `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
          return qLower.split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
        });
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  },
};

function mapJSearchPublisherSource(publisher: string = ''): NormalizedJob['source'] {
  const p = publisher.toLowerCase();
  if (p.includes('linkedin')) return 'LinkedIn';
  if (p.includes('indeed')) return 'Indeed';
  if (p.includes('glassdoor')) return 'Glassdoor';
  if (p.includes('wellfound') || p.includes('angel')) return 'Wellfound';
  if (p.includes('jobcase')) return 'Jobcase';
  if (p.includes('remoteok') || p.includes('remote ok')) return 'Remote OK';
  return 'Direct Career Page';
}

// Optional licensed aggregator (JSearch on RapidAPI). Only active when RAPIDAPI_KEY is configured.
export const jsearchAdapter: SourceAdapter = {
  id: 'jsearch',
  name: 'JSearch Licensed Job Aggregator',
  type: 'aggregator',
  termsCompliant: true,

  async fetchJobs(params: SourceSearchParams): Promise<NormalizedJob[]> {
    const apiKey = process.env.RAPIDAPI_KEY;
    if (!apiKey) return [];

    const qParts = [params.query || 'Software Engineer'];
    if (params.city) qParts.push(`in ${params.city}`);
    else if (params.country) qParts.push(`in ${params.country.toUpperCase()}`);

    const url = new URL('https://jsearch.p.rapidapi.com/search');
    url.searchParams.set('query', qParts.join(' '));
    url.searchParams.set('page', String(params.page || 1));
    url.searchParams.set('num_pages', '1');
    if (params.workMode === 'remote') {
      url.searchParams.set('remote_jobs_only', 'true');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch(url.toString(), {
        signal: controller.signal,
        headers: {
          'X-RapidAPI-Key': apiKey,
          'X-RapidAPI-Host': process.env.RAPIDAPI_JSEARCH_HOST || 'jsearch.p.rapidapi.com',
        },
        cache: 'no-store',
      });
      clearTimeout(timeoutId);
      if (!res.ok) return [];

      const payload = await res.json();
      const items = Array.isArray(payload?.data) ? payload.data : [];

      return items
        .filter((r: any) => r && r.job_title && r.employer_name && r.job_apply_link)
        .map((r: any) => {
          const title = String(r.job_title);
          const rawLoc = [r.job_city, r.job_state, r.job_country].filter(Boolean).join(', ') || (r.job_is_remote ? 'Remote' : 'Global');
          const resolved = resolveCanonicalLocation(rawLoc);
          const empType = String(r.job_employment_type || '').toLowerCase();
          const jobType = empType.includes('intern')
            ? 'internship'
            : empType.includes('part')
            ? 'parttime'
            : empType.includes('contract')
            ? 'contract'
            : 'fulltime';
          const mappedSource = mapJSearchPublisherSource(String(r.job_publisher || ''));

          let salary = '';
          const explicitCurr = r.job_salary_currency ? String(r.job_salary_currency).trim().toUpperCase() : undefined;
          const explicitPeriod = r.job_salary_period ? String(r.job_salary_period).toLowerCase() : 'year';
          const sMin = typeof r.job_min_salary === 'number' ? r.job_min_salary : undefined;
          const sMax = typeof r.job_max_salary === 'number' ? r.job_max_salary : undefined;
          if (sMin && sMax) {
            salary = `${explicitCurr ? `${explicitCurr} ` : '$'}${sMin.toLocaleString('en-US')} - ${sMax.toLocaleString('en-US')} per ${explicitPeriod}`;
          } else if (sMin) {
            salary = `${explicitCurr ? `${explicitCurr} ` : '$'}${sMin.toLocaleString('en-US')} per ${explicitPeriod}`;
          }

          return {
            id: `jsearch_${r.job_id || Math.random().toString(36).slice(2)}`,
            title,
            company: String(r.employer_name),
            location: rawLoc,
            country: resolved.countryCode,
            state: resolved.stateCode,
            city: resolved.city,
            latitude: r.job_latitude || resolved.latitude,
            longitude: r.job_longitude || resolved.longitude,
            work_mode: r.job_is_remote ? ('remote' as const) : ('onsite' as const),
            type: jobType === 'internship' ? ('internship' as const) : ('job' as const),
            job_type: jobType,
            salary_or_stipend: salary,
            salary_currency: explicitCurr,
            salary_min: sMin,
            salary_max: sMax,
            salary_period: sMin ? explicitPeriod : undefined,
            posted_at: r.job_posted_at_datetime_utc || new Date().toISOString(),
            source: mappedSource,
            url: String(r.job_apply_link),
            description: cleanHtmlDescription(String(r.job_description || '')),
            requirements: Array.isArray(r.job_highlights?.Qualifications)
              ? r.job_highlights.Qualifications.slice(0, 4).map(String)
              : [],
            experience_level: detectExperienceFromTitle(title),
          };
        });
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  },
};

let ycHnCache: { fetchedAt: number; jobs: NormalizedJob[] } | null = null;
const YC_CACHE_TTL_MS = 15 * 60 * 1000;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#x2F;/g, '/')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

// Official Hacker News / Y Combinator Algolia API ("Ask HN: Who is hiring?")
export const ycHackerNewsAdapter: SourceAdapter = {
  id: 'yc',
  name: 'Y Combinator (Who is Hiring API)',
  type: 'aggregator',
  termsCompliant: true,

  async fetchJobs(params: SourceSearchParams): Promise<NormalizedJob[]> {
    const qLower = (params.query || '').toLowerCase().trim();
    const cityLower = (params.city || '').toLowerCase().trim();

    let baseJobs: NormalizedJob[];
    if (ycHnCache && Date.now() - ycHnCache.fetchedAt < YC_CACHE_TTL_MS) {
      baseJobs = ycHnCache.jobs;
    } else {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5500);
      try {
        const storyRes = await fetch(
          'https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=6',
          { signal: controller.signal, headers: { Accept: 'application/json' }, cache: 'no-store' }
        );
        if (!storyRes.ok) {
          clearTimeout(timeoutId);
          return [];
        }
        const storyData = await storyRes.json();
        const story = (storyData?.hits || []).find(
          (h: any) => typeof h?.title === 'string' && /who is hiring\?/i.test(h.title)
        );
        if (!story?.objectID) {
          clearTimeout(timeoutId);
          return [];
        }

        const commentsRes = await fetch(
          `https://hn.algolia.com/api/v1/search_by_date?tags=comment,story_${story.objectID}&hitsPerPage=80`,
          { signal: controller.signal, headers: { Accept: 'application/json' }, cache: 'no-store' }
        );
        clearTimeout(timeoutId);
        if (!commentsRes.ok) return [];

        const commentsData = await commentsRes.json();
        const topLevel = (commentsData?.hits || []).filter(
          (h: any) => Number(h?.parent_id) === Number(story.objectID) && typeof h?.comment_text === 'string'
        );

        baseJobs = [];
        for (const h of topLevel) {
          const decoded = decodeHtmlEntities(String(h.comment_text));
          const plainWithNewlines = decoded.replace(/<p>/gi, '\n').replace(/<[^>]+>/g, ' ').trim();
          const firstLine = plainWithNewlines.split('\n').map((l) => l.trim()).filter(Boolean)[0] || '';
          // Official HN Who's Hiring format requires pipe-delimited header: Company | Role | Location | ...
          if (!firstLine.includes('|')) continue;

          const parts = firstLine.split('|').map((p) => p.trim()).filter(Boolean);
          if (parts.length < 2) continue;

          const company = parts[0].slice(0, 80);
          const roleOrLoc = parts[1];
          const third = parts[2] || '';
          const fourth = parts[3] || '';
          const headerRest = [roleOrLoc, third, fourth].filter(Boolean).join(' | ');
          const urlMatch = decoded.match(/https?:\/\/[^\s"'<>)]+/i);
          const applyUrl = urlMatch ? urlMatch[0].replace(/[.,;]+$/, '') : `https://news.ycombinator.com/item?id=${h.objectID}`;

          const isRemote = /\bremote\b/i.test(firstLine);
          const inferredLoc = third && !/http/i.test(third)
            ? third
            : isRemote
            ? 'Remote'
            : 'San Francisco / Global';
          const resolved = resolveCanonicalLocation(inferredLoc);
          const cleanDesc = cleanHtmlDescription(decoded);
          const jobType = detectJobTypeFromText(roleOrLoc, headerRest);

          baseJobs.push({
            id: `yc_hn_${h.objectID}`,
            title: roleOrLoc.slice(0, 140),
            company,
            location: inferredLoc,
            country: resolved.countryCode,
            state: resolved.stateCode,
            city: resolved.city,
            latitude: resolved.latitude,
            longitude: resolved.longitude,
            work_mode: isRemote ? ('remote' as const) : /hybrid/i.test(firstLine) ? ('hybrid' as const) : ('onsite' as const),
            type: jobType === 'internship' ? ('internship' as const) : ('job' as const),
            job_type: jobType,
            salary_or_stipend: '',
            posted_at: h.created_at || new Date().toISOString(),
            source: 'Y Combinator' as const,
            url: applyUrl,
            description: cleanDesc,
            requirements: parts.slice(2, 5).filter((p) => !/^https?:/i.test(p)),
            experience_level: detectExperienceFromTitle(roleOrLoc),
          });
        }

        if (baseJobs.length > 0) {
          ycHnCache = { fetchedAt: Date.now(), jobs: baseJobs };
        }
      } catch (err) {
        clearTimeout(timeoutId);
        throw err;
      }
    }

    return baseJobs.filter((job) => {
      if (params.workMode && params.workMode !== 'all' && params.workMode !== job.work_mode) {
        if (!(params.workMode === 'remote' && /remote/i.test(job.location))) {
          return false;
        }
      }
      if (qLower) {
        const hay = `${job.title} ${job.company} ${job.location} ${job.description}`.toLowerCase();
        if (!qLower.split(/\s+/).filter(Boolean).every((t) => hay.includes(t))) return false;
      }
      if (cityLower && cityLower !== 'remote') {
        const loc = job.location.toLowerCase();
        if (!loc.includes(cityLower) && !loc.includes('remote') && !loc.includes('global')) {
          return false;
        }
      }
      return true;
    });
  },
};

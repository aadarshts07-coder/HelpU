import { NextResponse } from 'next/server';
import { requireAuthOr401 } from '@/lib/authServer';
import { LiveFeedJob } from '@/lib/findJobsUrls';
import { greenhouseAdapter } from '@/lib/pipeline/adapters/greenhouse';

export const dynamic = 'force-dynamic';

let cachedGeneralFeed: { fetchedAt: number; jobs: LiveFeedJob[] } | null = null;
const CACHE_TTL_MS = 5 * 60 * 1000;

function stripHtmlToSnippet(html: string, maxLen = 220): string {
  if (!html) return '';
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > maxLen ? `${text.slice(0, maxLen).trim()}…` : text;
}

async function fetchRemoteOkPublicApi(): Promise<LiveFeedJob[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://remoteok.com/api', {
      signal: controller.signal,
      headers: {
        'User-Agent': 'HelpU-CareerAssistant/1.0 (+https://localhost:3000)',
        Accept: 'application/json',
      },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const payload = await res.json();
    if (!Array.isArray(payload)) return [];

    // Item [0] in Remote OK API response contains legal terms & API metadata.
    return payload
      .slice(1, 31)
      .filter((item: any) => item && item.position && item.company && item.url)
      .map((item: any) => {
        let salary = '';
        if (item.salary_min && item.salary_max) {
          salary = `$${Number(item.salary_min).toLocaleString()} - $${Number(item.salary_max).toLocaleString()}`;
        }
        const jobUrl = String(item.url).startsWith('http')
          ? String(item.url)
          : `https://remoteok.com${item.url}`;

        return {
          id: `remoteok_${item.id || item.slug || Math.random().toString(36).slice(2)}`,
          title: String(item.position),
          company: String(item.company),
          location: item.location ? String(item.location) : 'Remote (Worldwide)',
          workMode: 'remote',
          jobType: /intern/i.test(item.position)
            ? 'internship'
            : /contract/i.test(item.position)
            ? 'contract'
            : 'fulltime',
          salary,
          tags: Array.isArray(item.tags) ? item.tags.slice(0, 5).map(String) : [],
          postedAt: item.date || new Date().toISOString(),
          sourceName: 'Remote OK' as const,
          sourceUrl: jobUrl,
          // Remote OK API terms require a direct follow link (no rel="nofollow") & text attribution.
          requiresFollowAttribution: true,
          descriptionSnippet: stripHtmlToSnippet(String(item.description || '')),
        };
      });
  } catch {
    return [];
  }
}

async function fetchRemotivePublicApi(query: string): Promise<LiveFeedJob[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = new URL('https://remotive.com/api/remote-jobs');
    if (query.trim()) url.searchParams.set('search', query.trim());
    url.searchParams.set('limit', '20');

    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const data = await res.json();
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    return jobs
      .filter((item: any) => item && item.title && item.company_name && item.url)
      .map((item: any) => ({
        id: `remotive_${item.id}`,
        title: String(item.title),
        company: String(item.company_name),
        location: item.candidate_required_location
          ? String(item.candidate_required_location)
          : 'Remote (Worldwide)',
        workMode: 'remote',
        jobType:
          item.job_type === 'contract'
            ? 'contract'
            : item.job_type === 'part_time'
            ? 'parttime'
            : /intern/i.test(item.title)
            ? 'internship'
            : 'fulltime',
        salary: item.salary ? String(item.salary) : '',
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 5).map(String) : [],
        postedAt: item.publication_date || new Date().toISOString(),
        sourceName: 'Remotive' as const,
        sourceUrl: String(item.url),
        requiresFollowAttribution: false,
        descriptionSnippet: stripHtmlToSnippet(String(item.description || '')),
      }));
  } catch {
    return [];
  }
}

async function fetchArbeitnowPublicApi(): Promise<LiveFeedJob[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch('https://www.arbeitnow.com/api/job-board-api', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const payload = await res.json();
    const list = Array.isArray(payload?.data) ? payload.data : [];
    return list.slice(0, 25).map((item: any) => {
      const title = String(item.title || '');
      const isRemote = Boolean(item.remote);
      const jobTypes = Array.isArray(item.job_types) ? item.job_types.join(' ').toLowerCase() : '';
      return {
        id: `arbeitnow_${item.slug || Math.random().toString(36).slice(2)}`,
        title,
        company: String(item.company_name || 'Employer'),
        location: String(item.location || (isRemote ? 'Remote' : 'Global')),
        workMode: isRemote ? 'remote' : 'onsite',
        jobType: /intern/i.test(title) || jobTypes.includes('intern')
          ? 'internship'
          : jobTypes.includes('part')
          ? 'parttime'
          : jobTypes.includes('contract') || jobTypes.includes('freelance')
          ? 'contract'
          : 'fulltime',
        salary: '',
        tags: Array.isArray(item.tags) ? item.tags.slice(0, 5).map(String) : [],
        postedAt: item.created_at
          ? new Date(Number(item.created_at) * 1000).toISOString()
          : new Date().toISOString(),
        sourceName: 'Arbeitnow' as const,
        sourceUrl: String(item.url || 'https://www.arbeitnow.com/'),
        requiresFollowAttribution: false,
        descriptionSnippet: stripHtmlToSnippet(String(item.description || '')),
      };
    });
  } catch {
    return [];
  }
}

async function fetchTheMusePublicApi(query: string, location: string): Promise<LiveFeedJob[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const url = new URL('https://www.themuse.com/api/public/jobs');
    url.searchParams.set('page', '1');
    if (location.trim()) url.searchParams.set('location', location.trim());
    if (/intern/i.test(query)) url.searchParams.append('level', 'Internship');

    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    clearTimeout(timer);
    if (!res.ok) return [];

    const payload = await res.json();
    const results = Array.isArray(payload?.results) ? payload.results : [];
    return results.slice(0, 20).map((item: any) => {
      const locs = Array.isArray(item.locations)
        ? item.locations.map((l: any) => l?.name).filter(Boolean)
        : [];
      const locStr = locs.join(', ') || 'Flexible / US';
      const isRemote = /remote|flexible/i.test(locStr);
      const cats = Array.isArray(item.categories)
        ? item.categories.map((c: any) => c?.name).filter(Boolean)
        : [];
      const levels = Array.isArray(item.levels)
        ? item.levels.map((l: any) => l?.name).filter(Boolean)
        : [];

      return {
        id: `themuse_${item.id}`,
        title: String(item.name || 'Open Role'),
        company: String(item.company?.name || 'Employer'),
        location: locStr,
        workMode: isRemote ? 'remote' : 'onsite',
        jobType: /intern/i.test(item.name || '') ? 'internship' : 'fulltime',
        salary: '',
        tags: [...cats.slice(0, 3), ...levels.slice(0, 2)],
        postedAt: item.publication_date || new Date().toISOString(),
        sourceName: 'The Muse' as const,
        sourceUrl: String(item.refs?.landing_page || 'https://www.themuse.com/jobs'),
        requiresFollowAttribution: false,
        descriptionSnippet: stripHtmlToSnippet(String(item.contents || '')),
      };
    });
  } catch {
    return [];
  }
}

async function fetchGreenhousePublicBoards(query: string, location: string): Promise<LiveFeedJob[]> {
  try {
    const normalized = await greenhouseAdapter.fetchJobs({
      query,
      city: location && location !== 'remote' ? location : undefined,
    });
    return normalized.slice(0, 25).map((item) => ({
      id: item.id,
      title: item.title,
      company: item.company,
      location: item.location,
      workMode: item.work_mode || 'hybrid',
      jobType: item.type === 'internship' ? 'internship' : 'fulltime',
      salary: item.salary_or_stipend || '',
      tags: ['Official ATS', item.experience_level || 'Mid'],
      postedAt: item.posted_at,
      sourceName: 'Greenhouse ATS' as const,
      sourceUrl: item.url,
      requiresFollowAttribution: false,
      descriptionSnippet: stripHtmlToSnippet(item.description),
    }));
  } catch {
    return [];
  }
}

export async function GET(req: Request) {
  const { errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const location = (searchParams.get('location') || '').trim().toLowerCase();
  const workMode = (searchParams.get('workMode') || 'all').trim().toLowerCase();
  const experienceLevel = (searchParams.get('experience') || 'all').trim().toLowerCase();
  const jobType = (searchParams.get('jobType') || 'all').trim().toLowerCase();
  const sourceFilter = (searchParams.get('source') || 'all').trim();

  let pool: LiveFeedJob[];
  if (cachedGeneralFeed && Date.now() - cachedGeneralFeed.fetchedAt < CACHE_TTL_MS && !q && !location) {
    pool = cachedGeneralFeed.jobs;
  } else {
    const [remoteOkJobs, remotiveJobs, arbeitnowJobs, museJobs, greenhouseJobs] =
      await Promise.all([
        fetchRemoteOkPublicApi(),
        fetchRemotivePublicApi(q),
        fetchArbeitnowPublicApi(),
        fetchTheMusePublicApi(q, location),
        fetchGreenhousePublicBoards(q, location),
      ]);
    pool = [
      ...remoteOkJobs,
      ...remotiveJobs,
      ...greenhouseJobs,
      ...arbeitnowJobs,
      ...museJobs,
    ];
    if (!q && !location && pool.length > 0) {
      cachedGeneralFeed = { fetchedAt: Date.now(), jobs: pool };
    }
  }

  const filtered = pool.filter((job) => {
    if (sourceFilter !== 'all' && job.sourceName !== sourceFilter) {
      return false;
    }
    if (workMode !== 'all' && job.workMode !== workMode) {
      if (!(workMode === 'remote' && /remote/i.test(job.location))) {
        return false;
      }
    }
    if (q) {
      const hay = `${job.title} ${job.company} ${job.tags.join(' ')} ${job.descriptionSnippet}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (location && location !== 'remote') {
      const locHay = job.location.toLowerCase();
      if (
        !locHay.includes(location) &&
        !locHay.includes('worldwide') &&
        !locHay.includes('anywhere') &&
        !locHay.includes('remote')
      ) {
        return false;
      }
    }
    if (jobType !== 'all' && job.jobType !== jobType) {
      return false;
    }
    if (experienceLevel !== 'all') {
      const t = job.title.toLowerCase();
      if (experienceLevel === 'senior' && !/(senior|sr\.?|staff|lead|principal)/.test(t)) return false;
      if (experienceLevel === 'internship' && !/intern/.test(t)) return false;
      if (experienceLevel === 'entry' && /(senior|sr\.?|staff|lead|principal)/.test(t)) return false;
    }
    return true;
  });

  return NextResponse.json({
    jobs: filtered.slice(0, 45),
    sources: [
      {
        name: 'Remote OK',
        url: 'https://remoteok.com/',
        note: 'Official Remote OK JSON API (attribution & follow link provided)',
      },
      {
        name: 'Remotive',
        url: 'https://remotive.com/',
        note: 'Official Remotive Open Remote Jobs API',
      },
      {
        name: 'Greenhouse ATS',
        url: 'https://boards-api.greenhouse.io/',
        note: 'Official Greenhouse public company job boards API',
      },
      {
        name: 'Arbeitnow',
        url: 'https://www.arbeitnow.com/',
        note: 'Official Arbeitnow Public Job Board API',
      },
      {
        name: 'The Muse',
        url: 'https://www.themuse.com/jobs',
        note: 'Official The Muse Public Jobs API',
      },
    ],
  });
}

import { NextResponse } from 'next/server';
import {
  remoteokAdapter,
  ycHackerNewsAdapter,
  jsearchAdapter,
} from '@/lib/pipeline/adapters/publicFeeds';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr, NormalizedSalaryInfo } from '@/lib/currency';

interface SuggestionResult {
  text: string;
  kind?: string;
  jobs?: number;
}

interface LiveJobPreview {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  source: string;
  salary?: string;
  salaryInr?: NormalizedSalaryInfo;
  requiresFollowAttribution?: boolean;
  url: string;
  type: 'job' | 'internship';
}

const cache = new Map<
  string,
  {
    data: {
      suggestions: SuggestionResult[];
      liveJobs: LiveJobPreview[];
    };
    expiresAt: number;
  }
>();
const CACHE_TTL = 5 * 60 * 1000;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get('q')?.trim() || '';
    const workMode = (searchParams.get('workMode') || 'all').toLowerCase();
    const location = (searchParams.get('location') || '').trim();
    const hasJSearch = Boolean(process.env.RAPIDAPI_KEY);

    const cacheKey = `${q.toLowerCase()}__${workMode}__${location.toLowerCase()}`;
    const cached = cache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return NextResponse.json(cached.data);
    }

    const effectiveQuery = q || 'engineer';
    const fxRates = await getDailyExchangeRates();

    const [suggestRes, searchRes, remoteOkRes, ycRes, jsearchRes] = await Promise.allSettled([
      q.length >= 2
        ? fetch(`https://freehire.me/api/v1/suggest?q=${encodeURIComponent(q)}&limit=5`, {
            headers: {
              Accept: 'application/json',
              'User-Agent': 'Mozilla/5.0 HelpU-Search/1.0',
            },
            signal: AbortSignal.timeout(3500),
          })
        : Promise.resolve(null),
      fetch(`https://freehire.me/api/v1/jobs/search?q=${encodeURIComponent(effectiveQuery)}&limit=4`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 HelpU-Search/1.0',
        },
        signal: AbortSignal.timeout(3500),
      }),
      remoteokAdapter.fetchJobs({
        query: q || undefined,
        city: location || undefined,
        workMode: workMode as any,
      }),
      ycHackerNewsAdapter.fetchJobs({
        query: q || undefined,
        city: location || undefined,
        workMode: workMode as any,
      }),
      hasJSearch
        ? jsearchAdapter.fetchJobs({
            query: effectiveQuery,
            city: location || undefined,
            workMode: workMode as any,
            page: 1,
          })
        : Promise.resolve([]),
    ]);

    let suggestions: SuggestionResult[] = [];
    if (suggestRes.status === 'fulfilled' && suggestRes.value && suggestRes.value.ok) {
      try {
        const json = await suggestRes.value.json();
        if (Array.isArray(json.data)) {
          suggestions = json.data.map((item: any) => ({
            text: item.text,
            kind: item.parts?.[0]?.kind || 'role',
            jobs: item.jobs || 0,
          }));
        }
      } catch {
        // ignore parse error
      }
    }

    const liveJobs: LiveJobPreview[] = [];

    if (remoteOkRes.status === 'fulfilled' && Array.isArray(remoteOkRes.value)) {
      for (const j of remoteOkRes.value.slice(0, 3)) {
        liveJobs.push({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          workMode: j.work_mode,
          source: 'Remote OK',
          salary: j.salary_or_stipend || undefined,
          salaryInr: convertSalaryToInr(
            {
              raw: j.salary_or_stipend,
              min: j.salary_min,
              max: j.salary_max,
              currency: j.salary_currency,
              period: j.salary_period,
            },
            fxRates
          ),
          requiresFollowAttribution: true,
          url: j.url,
          type: j.type,
        });
      }
    }

    if (ycRes.status === 'fulfilled' && Array.isArray(ycRes.value)) {
      for (const j of ycRes.value.slice(0, 3)) {
        liveJobs.push({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          workMode: j.work_mode,
          source: 'Y Combinator',
          salary: j.salary_or_stipend || undefined,
          salaryInr: convertSalaryToInr({ raw: j.salary_or_stipend }, fxRates),
          url: j.url,
          type: j.type,
        });
      }
    }

    if (jsearchRes.status === 'fulfilled' && Array.isArray(jsearchRes.value)) {
      for (const j of jsearchRes.value.slice(0, 3)) {
        liveJobs.push({
          id: j.id,
          title: j.title,
          company: j.company,
          location: j.location,
          workMode: j.work_mode,
          source: j.source,
          salary: j.salary_or_stipend || undefined,
          salaryInr: convertSalaryToInr(
            {
              raw: j.salary_or_stipend,
              min: j.salary_min,
              max: j.salary_max,
              currency: j.salary_currency,
              period: j.salary_period,
            },
            fxRates
          ),
          url: j.url,
          type: j.type,
        });
      }
    }

    if (searchRes.status === 'fulfilled' && searchRes.value.ok) {
      try {
        const json = await searchRes.value.json();
        if (Array.isArray(json.data)) {
          for (const j of json.data.slice(0, 3)) {
            const isIntern = /intern(ship)?|trainee/i.test(j.title || '');
            const curr = j.salary_currency ? String(j.salary_currency).trim().toUpperCase() : undefined;
            const period = j.salary_period ? String(j.salary_period).trim().toLowerCase() : 'year';
            const sMin = typeof j.salary_min === 'number' && j.salary_min > 0 ? j.salary_min : undefined;
            const sMax = typeof j.salary_max === 'number' && j.salary_max > 0 ? j.salary_max : undefined;
            const rawSal = sMin
              ? `${curr ? `${curr} ` : '$'}${sMin.toLocaleString('en-US')}${sMax ? ` - ${sMax.toLocaleString('en-US')}` : ''} per ${period}`
              : '';
            liveJobs.push({
              id: j.public_slug || j.external_id || Math.random().toString(),
              title: j.title || 'Tech Role',
              company: j.company || 'Direct Employer',
              location: j.location || 'Remote',
              workMode: j.work_mode || (j.location?.toLowerCase().includes('remote') ? 'remote' : 'onsite'),
              source: 'helpu.ai ATS',
              salary: rawSal || undefined,
              salaryInr: convertSalaryToInr(
                { raw: rawSal, min: sMin, max: sMax, currency: curr, period },
                fxRates
              ),
              url: j.url || `https://freehire.me/jobs/${j.public_slug}`,
              type: isIntern ? 'internship' : 'job',
            });
          }
        }
      } catch {
        // ignore parse error
      }
    }

    const result = { suggestions, liveJobs };
    cache.set(cacheKey, { data: result, expiresAt: Date.now() + CACHE_TTL });

    return NextResponse.json(result);
  } catch (error: any) {
    return NextResponse.json(
      { suggestions: [], liveJobs: [], error: error.message },
      { status: 200 }
    );
  }
}

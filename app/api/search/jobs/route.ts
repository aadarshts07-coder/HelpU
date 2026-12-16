import { NextResponse } from 'next/server';
import { fetchFromRegisteredPortals, PORTAL_REGISTRY } from '@/lib/portals/registry';
import { extractCountryCodeFromLocation } from '@/lib/countries';
import { normalizeLocation, calculateDistanceKm } from '@/lib/locations';
import { resolveCanonicalLocation } from '@/lib/pipeline/geocoder';
import { aggregateJobsFromAllSources } from '@/lib/pipeline/aggregator';
import { getEmployerDirectJobs } from '@/app/api/jobs/direct/route';
import { loadAllJobsFromStore } from '@/lib/pipeline/store';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr, NormalizedSalaryInfo } from '@/lib/currency';

export interface NormalizedJob {
  id: string;
  title: string;
  company: string;
  location: string;
  country?: string; // detected ISO alpha-2 country code
  state?: string;   // detected state code (e.g. 'ca', 'tn')
  city?: string;    // detected city name
  latitude?: number;
  longitude?: number;
  distance_km?: number;
  work_mode: 'remote' | 'hybrid' | 'onsite';
  type: 'job' | 'internship';
  job_type?: 'fulltime' | 'parttime' | 'contract' | 'internship';
  salary_or_stipend: string;
  salary_currency?: string;
  salary_min?: number;
  salary_max?: number;
  salary_period?: string;
  salary_inr?: NormalizedSalaryInfo;
  posted_at: string;
  source:
    | 'freehire'
    | 'FreeHire'
    | 'Cisco'
    | 'Red Hat'
    | 'Bosch'
    | 'Pricol'
    | 'LinkedIn'
    | 'Indeed'
    | 'Glassdoor'
    | 'Wellfound'
    | 'Y Combinator'
    | 'Remote OK'
    | 'Jobcase'
    | 'Remotive'
    | 'Arbeitnow'
    | 'The Muse'
    | 'SmartRecruiters'
    | 'Adzuna'
    | 'Naukri'
    | 'Greenhouse'
    | 'Lever'
    | 'Direct Career Page';
  url: string;
  requires_follow_attribution?: boolean;
  tags?: string[];
  description: string;
  requirements: string[];
  experience_level: 'Intern' | 'Entry' | 'Mid' | 'Senior';
  is_paid?: boolean;
  duration?: string;
  requires_manual_login?: boolean;
}

// In-memory query cache (15 minutes)
const globalSearchCache = new Map<string, { data: any; expiresAt: number }>();
const CACHE_TTL_MS = 15 * 60 * 1000;

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);

    const q = (searchParams.get('q') || '').trim();
    const type = (searchParams.get('type') || 'all').toLowerCase();
    const jobType = (searchParams.get('job_type') || 'all').toLowerCase();
    const location = (searchParams.get('location') || '').toLowerCase().trim();
    
    // Cascading Location parameters
    const countriesParam = (searchParams.get('countries') || '').toLowerCase().trim();
    const countries = countriesParam ? countriesParam.split(',').map((c) => c.trim()).filter(Boolean) : [];
    
    const statesParam = (searchParams.get('states') || '').toLowerCase().trim();
    const states = statesParam ? statesParam.split(',').map((s) => s.trim()).filter(Boolean) : [];

    const citiesParam = (searchParams.get('cities') || '').toLowerCase().trim();
    const cities = citiesParam ? citiesParam.split(',').map((c) => c.trim()).filter(Boolean) : [];

    // Distance & Geolocation parameters
    const latParam = searchParams.get('lat');
    const lngParam = searchParams.get('lng');
    const userLat = latParam !== null && latParam !== '' ? parseFloat(latParam) : null;
    const userLng = lngParam !== null && lngParam !== '' ? parseFloat(lngParam) : null;
    const radius = Math.max(0, parseInt(searchParams.get('radius') || '0', 10)); // 0 = any distance
    const includeRemote = searchParams.get('include_remote') !== 'false'; // default true

    const mode = (searchParams.get('mode') || 'all').toLowerCase();
    const level = (searchParams.get('level') || 'all').toLowerCase();
    const posted = (searchParams.get('posted') || 'all').toLowerCase();
    const source = (searchParams.get('source') || 'all').toLowerCase().trim();
    const paid = (searchParams.get('paid') || 'all').toLowerCase();
    const duration = (searchParams.get('duration') || '').toLowerCase();
    const minSalaryLpaRaw = searchParams.get('min_salary_lpa');
    const minSalaryLpa = minSalaryLpaRaw ? Math.max(0, parseFloat(minSalaryLpaRaw)) : 0;
    const sort = (searchParams.get('sort') || 'newest').toLowerCase();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.max(1, parseInt(searchParams.get('limit') || '10', 10));

    const cacheKey = JSON.stringify({
      q,
      type,
      jobType,
      location,
      countries,
      states,
      cities,
      userLat,
      userLng,
      radius,
      includeRemote,
      mode,
      level,
      posted,
      source,
      paid,
      duration,
      minSalaryLpa,
      sort,
      page,
      limit,
    });

    const cached = globalSearchCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return NextResponse.json(cached.data);
    }

    let allResults: NormalizedJob[] = [];
    let portalErrors: Record<string, string> = {};
    let aggregatorStats: Record<string, number> = {};

    // 1. Fetch from Portal Registry or Multi-Source Live Aggregator
    if (PORTAL_REGISTRY[source]) {
      const { jobs, errors } = await fetchFromRegisteredPortals(source, {
        query: q,
        location,
        countries,
        workMode: mode,
        experienceLevel: level,
        datePosted: posted,
        type: type as any,
        page,
        limit,
      });
      allResults = jobs;
      portalErrors = errors;
    } else {
      // "All Portals": Fetch in parallel from official company portals + live public feeds (zero fake data)
      const [portalRes, aggRes] = await Promise.all([
        fetchFromRegisteredPortals('all', {
          query: q,
          location,
          countries,
          workMode: mode,
          experienceLevel: level,
          datePosted: posted,
          type: type as any,
          page,
          limit,
        }),
        aggregateJobsFromAllSources({
          query: q,
          country: countries[0] || (location.length === 2 ? location : undefined),
          state: states[0],
          city: cities[0] || (location.length > 2 ? location : undefined),
          workMode: mode as any,
          limit: 60,
          page,
        }),
      ]);

      portalErrors = { ...portalRes.errors, ...aggRes.sourceErrors };
      aggregatorStats = aggRes.sourceStats;

      // Employer direct postings & real ingested pipeline jobs
      const employerDirectJobs = getEmployerDirectJobs();
      const storedPipelineJobs = loadAllJobsFromStore();

      allResults = [
        ...aggRes.jobs,
        ...portalRes.jobs,
        ...employerDirectJobs,
        ...storedPipelineJobs,
      ];
    }

    const fxRates = await getDailyExchangeRates();

    // 2. Location Normalization, Salary Conversion & Deduplication
    const seen = new Set<string>();
    const deduplicatedAndEnriched: NormalizedJob[] = [];

    for (const job of allResults) {
      const key = `${job.company.toLowerCase().trim()}_${job.title.toLowerCase().trim()}_${(job.location || '').toLowerCase().trim()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      // Structure and normalize the location string with canonical resolution
      const canonical = resolveCanonicalLocation(job.location);
      const structured = normalizeLocation(job.location);
      const detectedCountry = (canonical.countryCode && canonical.countryCode !== 'unknown' ? canonical.countryCode : job.country || structured.countryCode || extractCountryCodeFromLocation(job.location) || '').toLowerCase();
      const detectedState = (canonical.stateCode || structured.stateCode || '').toLowerCase();
      const detectedCity = canonical.city || structured.city || undefined;
      const latitude = canonical.latitude || structured.latitude || job.latitude;
      const longitude = canonical.longitude || structured.longitude || job.longitude;

      let distance_km: number | undefined = undefined;
      if (userLat !== null && userLng !== null && latitude !== undefined && longitude !== undefined) {
        distance_km = calculateDistanceKm(userLat, userLng, latitude, longitude);
      }

      const salary_inr = convertSalaryToInr(
        {
          raw: job.salary_or_stipend,
          min: job.salary_min,
          max: job.salary_max,
          currency: job.salary_currency,
          period: job.salary_period,
        },
        fxRates
      );

      deduplicatedAndEnriched.push({
        ...job,
        salary_inr,
        country: detectedCountry || undefined,
        state: detectedState || undefined,
        city: detectedCity,
        latitude,
        longitude,
        distance_km,
      });
    }

    // 3. Global Filters (Keywords Query, Type, Mode, Experience Level, Date Posted, Source Portal, Location text)
    let filteredList = deduplicatedAndEnriched;

    // A. Keywords Search Query (Searches title, company, location, description, requirements, tags with word boundary matching)
    if (q) {
      const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
      const tokenRegexes = tokens.map((t) => {
        const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        // Word boundary matching prevents false positives (e.g. "sify" in "classify", "cisco" in "san francisco")
        return new RegExp(`\\b${escaped}`, 'i');
      });

      filteredList = filteredList.filter((job) => {
        const searchable = [
          job.title,
          job.company,
          job.location,
          job.city || '',
          job.state || '',
          job.country || '',
          job.description || '',
          (job.requirements || []).join(' '),
          job.work_mode || '',
          job.type || '',
          job.experience_level || '',
          job.source || '',
        ].join(' ');

        return tokenRegexes.every((regex) => regex.test(searchable));
      });
    }

    // B. Job vs Internship & Detailed Job Type Filter
    if (type !== 'all') {
      if (type === 'internship' || type === 'internships') {
        filteredList = filteredList.filter((job) => job.type === 'internship');
      } else if (type === 'job' || type === 'jobs') {
        filteredList = filteredList.filter((job) => job.type === 'job');
      }
    }

    if (jobType !== 'all') {
      filteredList = filteredList.filter((job) => {
        const inferred =
          job.job_type ||
          (job.type === 'internship'
            ? 'internship'
            : /\b(part[-\s]?time)\b/i.test(job.title + ' ' + job.description)
            ? 'parttime'
            : /\b(contract|freelance|contractor)\b/i.test(job.title + ' ' + job.description)
            ? 'contract'
            : 'fulltime');
        return inferred === jobType;
      });
    }

    // C. Work Mode (Remote / Hybrid / On-site)
    if (mode !== 'all') {
      filteredList = filteredList.filter((job) => {
        const m = (job.work_mode || '').toLowerCase();
        if (mode === 'remote') return m === 'remote' || (job.location || '').toLowerCase().includes('remote');
        if (mode === 'hybrid') return m === 'hybrid';
        if (mode === 'onsite') return m === 'onsite' || m === 'on-site';
        return true;
      });
    }

    // D. Experience Level
    if (level !== 'all') {
      filteredList = filteredList.filter((job) => (job.experience_level || '').toLowerCase() === level.toLowerCase());
    }

    // E. Date Posted Cutoff
    if (posted !== 'all') {
      const now = Date.now();
      const cutoffMap: Record<string, number> = {
        '24h': 24 * 60 * 60 * 1000,
        '7d': 7 * 24 * 60 * 60 * 1000,
        '30d': 30 * 24 * 60 * 60 * 1000,
      };
      const cutoff = cutoffMap[posted];
      if (cutoff) {
        filteredList = filteredList.filter((job) => {
          const jobTime = new Date(job.posted_at).getTime();
          return now - jobTime <= cutoff;
        });
      }
    }

    // F. Source Portal Filter
    if (source !== 'all') {
      const normalizedSource = source.replace(/[\s_-]+/g, '').toLowerCase();
      filteredList = filteredList.filter((job) =>
        (job.source || '').replace(/[\s_-]+/g, '').toLowerCase().includes(normalizedSource)
      );
    }

    // G. Free-form Location Text query (e.g. from searchbar or URL ?location=)
    if (location && location !== 'all') {
      const locLower = location.toLowerCase();
      if (locLower === 'remote') {
        filteredList = filteredList.filter(
          (job) => job.work_mode === 'remote' || (job.location || '').toLowerCase().includes('remote')
        );
      } else {
        filteredList = filteredList.filter(
          (job) =>
            (job.location || '').toLowerCase().includes(locLower) ||
            (job.city || '').toLowerCase().includes(locLower) ||
            (job.state || '').toLowerCase().includes(locLower) ||
            (job.country || '').toLowerCase().includes(locLower)
        );
      }
    }

    // 4. Cascading Location Filter Logic (Countries, States, Cities, Radius)
    // A. Country Filtering
    if (countries.length > 0) {
      const countrySet = new Set(countries.map((c) => c.toLowerCase()));
      const wantsRemoteWorldwide = countrySet.has('remote') || countrySet.has('worldwide');

      filteredList = filteredList.filter((job) => {
        const cCode = job.country?.toLowerCase();

        if (wantsRemoteWorldwide && (job.work_mode === 'remote' || (job.location || '').toLowerCase().includes('remote'))) {
          return true;
        }

        if (cCode && countrySet.has(cCode)) {
          return true;
        }

        const locLower = (job.location || '').toLowerCase();
        for (const code of countries) {
          if (code !== 'remote' && locLower.includes(code)) {
            return true;
          }
        }

        if (!job.location || locLower.includes('unknown') || locLower.includes('flexible')) {
          return true;
        }

        return false;
      });
    }

    // B. State / Region Filtering
    if (states.length > 0) {
      const stateSet = new Set(states.map((s) => s.toLowerCase()));
      filteredList = filteredList.filter((job) => {
        const sCode = job.state?.toLowerCase();
        if (sCode && stateSet.has(sCode)) {
          return true;
        }
        const locLower = (job.location || '').toLowerCase();
        for (const st of states) {
          if (locLower.includes(st)) {
            return true;
          }
        }
        // Remote jobs bypass state filter if user chose include_remote
        if (includeRemote && (job.work_mode === 'remote' || locLower.includes('remote'))) {
          return true;
        }
        return false;
      });
    }

    // C. City Filtering
    if (cities.length > 0) {
      const citySet = new Set(cities.map((c) => c.toLowerCase().replace(/[-_]/g, ' ')));
      filteredList = filteredList.filter((job) => {
        const jCity = (job.city || '').toLowerCase().replace(/[-_]/g, ' ');
        if (jCity && citySet.has(jCity)) {
          return true;
        }
        const locLower = (job.location || '').toLowerCase();
        for (const ct of cities) {
          if (locLower.includes(ct.toLowerCase().replace(/[-_]/g, ' '))) {
            return true;
          }
        }
        // Remote jobs bypass city filter if user chose include_remote
        if (includeRemote && (job.work_mode === 'remote' || locLower.includes('remote'))) {
          return true;
        }
        return false;
      });
    }

    // D. Distance Radius Filter (when user coordinates are provided and radius > 0)
    if (userLat !== null && userLng !== null && radius > 0) {
      filteredList = filteredList.filter((job) => {
        if (job.distance_km !== undefined && job.distance_km <= radius) {
          return true;
        }
        if (includeRemote && (job.work_mode === 'remote' || (job.location || '').toLowerCase().includes('remote'))) {
          return true;
        }
        return false;
      });
    }

    // 4. Internship compensation & duration filter
    if (paid !== 'all') {
      if (paid === 'paid') {
        filteredList = filteredList.filter((j) => j.type === 'internship' && j.is_paid !== false);
      } else if (paid === 'unpaid') {
        filteredList = filteredList.filter((j) => j.type === 'internship' && j.is_paid === false);
      }
    }

    if (duration) {
      filteredList = filteredList.filter((j) => j.duration && j.duration.toLowerCase().includes(duration));
    }

    // 4b. Minimum Yearly INR Salary Filter (LPA)
    if (minSalaryLpa > 0) {
      const minAnnualInr = minSalaryLpa * 100000;
      filteredList = filteredList.filter((j) => {
        const val = j.salary_inr?.annualMaxInr ?? j.salary_inr?.annualMinInr;
        return typeof val === 'number' && val >= minAnnualInr;
      });
    }

    // 5. Compute Facets for active counts in filters
    const facets = {
      countries: {} as Record<string, number>,
      states: {} as Record<string, number>,
      cities: {} as Record<string, number>,
    };

    for (const job of filteredList) {
      if (job.country) {
        facets.countries[job.country] = (facets.countries[job.country] || 0) + 1;
      }
      if (job.state) {
        facets.states[job.state] = (facets.states[job.state] || 0) + 1;
      }
      if (job.city) {
        const cityKey = job.city.toLowerCase().replace(/\s+/g, '-');
        facets.cities[cityKey] = (facets.cities[cityKey] || 0) + 1;
      }
    }

    // Also populate baseline facets from deduplicated pool so zero-count items don't vanish
    for (const job of deduplicatedAndEnriched) {
      if (job.country && !(job.country in facets.countries)) {
        facets.countries[job.country] = 0;
      }
      if (job.state && !(job.state in facets.states)) {
        facets.states[job.state] = 0;
      }
      if (job.city) {
        const cityKey = job.city.toLowerCase().replace(/\s+/g, '-');
        if (!(cityKey in facets.cities)) {
          facets.cities[cityKey] = 0;
        }
      }
    }

    // 6. Sort results
    if (sort === 'salary_desc') {
      filteredList.sort((a, b) => {
        const salA = a.salary_inr?.annualMaxInr ?? a.salary_inr?.annualMinInr ?? -1;
        const salB = b.salary_inr?.annualMaxInr ?? b.salary_inr?.annualMinInr ?? -1;
        return salB - salA;
      });
    } else if (sort === 'salary_asc') {
      filteredList.sort((a, b) => {
        const salA = a.salary_inr?.annualMinInr ?? a.salary_inr?.annualMaxInr ?? Number.MAX_SAFE_INTEGER;
        const salB = b.salary_inr?.annualMinInr ?? b.salary_inr?.annualMaxInr ?? Number.MAX_SAFE_INTEGER;
        return salA - salB;
      });
    } else if (sort === 'nearest' && userLat !== null && userLng !== null) {
      filteredList.sort((a, b) => {
        const distA = a.distance_km ?? 999999;
        const distB = b.distance_km ?? 999999;
        return distA - distB;
      });
    } else if (sort === 'newest') {
      filteredList.sort((a, b) => new Date(b.posted_at).getTime() - new Date(a.posted_at).getTime());
    } else {
      // Relevance sorting with smart scoring (exact title match > partial title > company > description)
      if (q) {
        const qLower = q.toLowerCase().trim();
        const tokens = qLower.split(/\s+/).filter(Boolean);

        filteredList.sort((a, b) => {
          let scoreA = 0;
          let scoreB = 0;

          const aTitle = (a.title || '').toLowerCase();
          const bTitle = (b.title || '').toLowerCase();
          const aCompany = (a.company || '').toLowerCase();
          const bCompany = (b.company || '').toLowerCase();

          // Full title match
          if (aTitle === qLower) scoreA += 50;
          if (bTitle === qLower) scoreB += 50;

          // Substring query in title
          if (aTitle.includes(qLower)) scoreA += 30;
          if (bTitle.includes(qLower)) scoreB += 30;

          // Company match
          if (aCompany.includes(qLower)) scoreA += 25;
          if (bCompany.includes(qLower)) scoreB += 25;

          // Word tokens
          for (const t of tokens) {
            const rx = new RegExp(`\\b${t}`, 'i');
            if (rx.test(aTitle)) scoreA += 15;
            if (rx.test(bTitle)) scoreB += 15;
            if (rx.test(aCompany)) scoreA += 10;
            if (rx.test(bCompany)) scoreB += 10;
          }

          return scoreB - scoreA;
        });
      }
    }

    // 7. Pagination
    const total = filteredList.length;
    const totalPages = Math.ceil(total / limit);
    const startIndex = (page - 1) * limit;
    const paginated = filteredList.slice(startIndex, startIndex + limit);

    // 8. No-Dead-Ends Fallback Cascade
    let fallbackJobs: NormalizedJob[] = [];
    let fallbackInfo: {
      hasFallback: boolean;
      scope: 'radius' | 'state' | 'country' | 'remote' | 'none';
      message: string;
      originalTarget: string;
    } | undefined = undefined;

    if (total === 0 && (cities.length > 0 || states.length > 0 || countries.length > 0 || userLat !== null)) {
      const qTokens = q ? q.toLowerCase().split(/\s+/).filter(Boolean) : [];
      const queryMatchedPool = qTokens.length > 0
        ? deduplicatedAndEnriched.filter((j) => {
            const text = `${j.title} ${j.company} ${j.location} ${j.description} ${(j.requirements || []).join(' ')}`.toLowerCase();
            return qTokens.every((t) => text.includes(t));
          })
        : [];
      const pool = queryMatchedPool.length > 0 ? queryMatchedPool : deduplicatedAndEnriched;

      // Priority 1: Within 100km radius
      if (userLat !== null && userLng !== null) {
        const radiusMatches = pool.filter(
          (j) => j.distance_km !== undefined && j.distance_km <= 100
        );
        if (radiusMatches.length > 0) {
          fallbackJobs = radiusMatches.slice(0, 10);
          fallbackInfo = {
            hasFallback: true,
            scope: 'radius',
            message: `No exact matches in your selected area, but here are ${radiusMatches.length} openings within 100 km`,
            originalTarget: cities[0] || 'selected location',
          };
        }
      }

      // Priority 2: In same state / region
      if (fallbackJobs.length === 0 && states.length > 0) {
        const stateSet = new Set(states.map((s) => s.toLowerCase()));
        const stateMatches = pool.filter(
          (j) => (j.state && stateSet.has(j.state.toLowerCase())) || j.work_mode === 'remote'
        );
        if (stateMatches.length > 0) {
          fallbackJobs = stateMatches.slice(0, 10);
          fallbackInfo = {
            hasFallback: true,
            scope: 'state',
            message: `No exact matches in ${cities.join(', ') || 'selected city'}, but found ${stateMatches.length} opportunities across ${states.join(', ').toUpperCase()} & Remote`,
            originalTarget: cities[0] || 'selected city',
          };
        }
      }

      // Priority 3: In same country or nationwide
      if (fallbackJobs.length === 0 && countries.length > 0) {
        const countrySet = new Set(countries.map((c) => c.toLowerCase()));
        const countryMatches = pool.filter(
          (j) => (j.country && countrySet.has(j.country.toLowerCase())) || j.work_mode === 'remote'
        );
        if (countryMatches.length > 0) {
          fallbackJobs = countryMatches.slice(0, 10);
          fallbackInfo = {
            hasFallback: true,
            scope: 'country',
            message: `No openings in ${cities[0] || states[0] || 'this city'}, but found ${countryMatches.length} openings nationwide & Remote Worldwide`,
            originalTarget: cities[0] || states[0] || 'selected location',
          };
        }
      }

      // Priority 4: Remote Worldwide fallback
      if (fallbackJobs.length === 0) {
        const remoteMatches = pool.filter(
          (j) => j.work_mode === 'remote' || (j.location || '').toLowerCase().includes('remote')
        );
        if (remoteMatches.length > 0) {
          fallbackJobs = remoteMatches.slice(0, 8);
          fallbackInfo = {
            hasFallback: true,
            scope: 'remote',
            message: `No local listings found yet, but here are ${remoteMatches.length} open Remote positions you can apply to today`,
            originalTarget: cities[0] || states[0] || 'your location',
          };
        }
      }
    }

    const hasJSearch = Boolean(process.env.RAPIDAPI_KEY);
    const boardCounts: Record<string, number> = {};
    for (const job of deduplicatedAndEnriched) {
      const sKey = (job.source || '').replace(/\s+/g, '').toLowerCase();
      boardCounts[sKey] = (boardCounts[sKey] || 0) + 1;
    }

    const responsePayload = {
      jobs: paginated,
      total,
      page,
      totalPages,
      hasMore: page < totalPages,
      facets,
      fallbackJobs: fallbackJobs.length > 0 ? fallbackJobs : undefined,
      fallbackInfo,
      portalWarnings: Object.keys(portalErrors).length > 0 ? portalErrors : undefined,
      sourceStats: aggregatorStats,
      exchangeRateMeta: fxRates
        ? {
            rateDate: fxRates.rateDate,
            isFallback: fxRates.isFallback,
            source: fxRates.source,
          }
        : null,
      sevenBoardsStatus: {
        remoteok: { live: true, count: boardCounts['remoteok'] || 0, mode: 'live_api' },
        yc: { live: true, count: boardCounts['ycombinator'] || 0, mode: 'live_api' },
        linkedin: { live: hasJSearch, count: boardCounts['linkedin'] || 0, mode: hasJSearch ? 'jsearch_aggregator' : 'prefilled_link' },
        indeed: { live: hasJSearch, count: boardCounts['indeed'] || 0, mode: hasJSearch ? 'jsearch_aggregator' : 'prefilled_link' },
        glassdoor: { live: hasJSearch, count: boardCounts['glassdoor'] || 0, mode: hasJSearch ? 'jsearch_aggregator' : 'prefilled_link' },
        wellfound: { live: false, count: boardCounts['wellfound'] || 0, mode: 'prefilled_link' },
        jobcase: { live: false, count: boardCounts['jobcase'] || 0, mode: 'prefilled_link' },
      },
    };

    globalSearchCache.set(cacheKey, {
      data: responsePayload,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });

    return NextResponse.json(responsePayload);
  } catch (error: any) {
    return NextResponse.json(
      { error: 'Failed to execute multi-portal search', message: error.message },
      { status: 500 }
    );
  }
}

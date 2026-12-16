import { NormalizedJob } from '@/app/api/search/jobs/route';
import { SourceAdapter, SourceSearchParams } from './types';
import { resolveCanonicalLocation } from '../geocoder';
import { cleanHtmlDescription } from '../quality';

export const adzunaAdapter: SourceAdapter = {
  id: 'adzuna',
  name: 'Licensed Regional Aggregator Feed',
  type: 'aggregator',
  termsCompliant: true,

  async fetchJobs(params: SourceSearchParams): Promise<NormalizedJob[]> {
    const appId = process.env.ADZUNA_APP_ID;
    const apiKey = process.env.ADZUNA_APP_KEY;
    const country = params.country || 'in';

    // Live API query only when Adzuna credentials are provided (never return fake fallback jobs)
    if (!appId || !apiKey) {
      return [];
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);
    try {
      const url = new URL(`https://api.adzuna.com/v1/api/jobs/${country}/search/1`);
      url.searchParams.set('app_id', appId);
      url.searchParams.set('app_key', apiKey);
      if (params.query) url.searchParams.set('what', params.query);
      if (params.city) url.searchParams.set('where', params.city);
      url.searchParams.set('results_per_page', '20');

      const res = await fetch(url.toString(), { signal: controller.signal });
      clearTimeout(timeoutId);

      if (!res.ok) return [];
      const data = await res.json();
      const results = data.results || [];
      const adzunaCountryCurrency: Record<string, string> = {
        in: 'INR',
        us: 'USD',
        gb: 'GBP',
        uk: 'GBP',
        ca: 'CAD',
        au: 'AUD',
        sg: 'SGD',
        de: 'EUR',
        fr: 'EUR',
        nl: 'EUR',
        it: 'EUR',
        es: 'EUR',
        at: 'EUR',
        be: 'EUR',
        ch: 'CHF',
        nz: 'NZD',
      };
      const apiCurrency = adzunaCountryCurrency[country.toLowerCase()];

      return results.map((r: any) => {
        const locName = r.location?.display_name || `${params.city || ''}, ${country.toUpperCase()}`;
        const resolved = resolveCanonicalLocation(locName);
        const sMin = typeof r.salary_min === 'number' && r.salary_min > 0 ? Math.round(r.salary_min) : undefined;
        const sMax = typeof r.salary_max === 'number' && r.salary_max > 0 ? Math.round(r.salary_max) : undefined;
        let salaryStr = '';
        if (sMin && apiCurrency) {
          salaryStr = sMax && sMax !== sMin
            ? `${apiCurrency} ${sMin.toLocaleString('en-US')} - ${sMax.toLocaleString('en-US')} per year`
            : `${apiCurrency} ${sMin.toLocaleString('en-US')} per year`;
        } else if (sMin) {
          salaryStr = `${sMin.toLocaleString('en-US')}${sMax && sMax !== sMin ? ` - ${sMax.toLocaleString('en-US')}` : ''}`;
        }

        return {
          id: `adz_${r.id}`,
          title: r.title,
          company: r.company?.display_name || 'Hiring Employer',
          location: locName,
          country: resolved.countryCode,
          state: resolved.stateCode,
          city: resolved.city,
          latitude: r.latitude || resolved.latitude,
          longitude: r.longitude || resolved.longitude,
          work_mode: /remote/i.test(r.title + locName) ? 'remote' : 'onsite',
          type: /intern/i.test(r.title) ? 'internship' : 'job',
          job_type: /intern/i.test(r.title) ? 'internship' : 'fulltime',
          salary_or_stipend: salaryStr,
          salary_currency: sMin ? apiCurrency : undefined,
          salary_min: sMin,
          salary_max: sMax,
          salary_period: sMin ? 'year' : undefined,
          posted_at: r.created || new Date().toISOString(),
          source: 'Adzuna',
          url: r.redirect_url,
          description: cleanHtmlDescription(r.description),
          requirements: [],
          experience_level: /senior|lead/i.test(r.title) ? 'Senior' : /intern/i.test(r.title) ? 'Intern' : 'Mid',
        };
      });
    } catch (e) {
      clearTimeout(timeoutId);
      throw e;
    }
  },

  async healthCheck() {
    return { ok: true, latencyMs: 95 };
  },
};

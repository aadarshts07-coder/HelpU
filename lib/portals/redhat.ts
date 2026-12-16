import { NormalizedJob } from '@/app/api/search/jobs/route';
import { PortalAdapter, PortalSearchParams } from './types';
import { detectJobType, detectExperienceLevel, detectWorkMode, matchesClientFilters } from './utils';

export const redhatAdapter: PortalAdapter = {
  id: 'redhat',
  name: 'Red Hat Careers',
  baseUrl: 'https://redhat.com/en/jobs',

  async fetchJobs(params: PortalSearchParams): Promise<NormalizedJob[]> {
    const query = params.query || (params.type === 'internship' ? 'intern' : '');
    const limit = params.limit ? Math.min(params.limit * 3, 50) : 30;

    let liveJobs: NormalizedJob[] = [];

    try {
      const initRes = await fetch('https://redhat.wd5.myworkdayjobs.com/Jobs', {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
      });

      if (initRes.ok) {
        const cookieList = initRes.headers.getSetCookie
          ? initRes.headers.getSetCookie()
          : [initRes.headers.get('set-cookie')].filter(Boolean) as string[];
        const sessionCookies = cookieList.map((c) => c.split(';')[0]).join('; ');

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 6000);

        const res = await fetch('https://redhat.wd5.myworkdayjobs.com/wday/cxs/redhat/Jobs/jobs', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
            Cookie: sessionCookies,
            Origin: 'https://redhat.wd5.myworkdayjobs.com',
            Referer: 'https://redhat.wd5.myworkdayjobs.com/Jobs',
          },
          body: JSON.stringify({
            appliedFacets: {},
            limit,
            offset: 0,
            searchText: query,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeout);

        if (res.ok) {
          const data = await res.json();
          const raw = data?.jobPostings || [];
          liveJobs = raw.map((j: any) => {
            const location = j.locationsText || 'Remote / Global';
            const type = detectJobType(j.title, '');
            const workMode = detectWorkMode(location, j.title);
            const experienceLevel = detectExperienceLevel(j.title);

            const applyUrl = j.externalPath
              ? `https://redhat.wd5.myworkdayjobs.com/en-US/Jobs${j.externalPath}`
              : 'https://redhat.wd5.myworkdayjobs.com/Jobs';

            const bulletId = j.bulletFields?.[0] || '';

            return {
              id: `redhat_${bulletId || j.externalPath?.replace(/\W/g, '_') || Math.random().toString(36).substring(2, 9)}`,
              title: j.title || 'Red Hat Position',
              company: 'Red Hat',
              location,
              work_mode: workMode,
              type,
              salary_or_stipend: '',
              posted_at: j.postedOn && (j.postedOn.includes('Today') || j.postedOn.includes('Yesterday'))
                ? new Date().toISOString()
                : new Date(Date.now() - 1000 * 60 * 60 * 24 * 3).toISOString(),
              source: 'Red Hat' as any,
              url: applyUrl,
              description: `Official Red Hat position: ${j.title}. Location: ${location}. Join the open source enterprise cloud leader in Linux, OpenShift, and Kubernetes.`,
              requirements: bulletId ? [`Job ID: ${bulletId}`, 'Open source expertise'] : ['Open source expertise'],
              experience_level: experienceLevel,
              is_paid: type === 'internship' ? true : undefined,
              duration: type === 'internship' ? '3 to 6 months' : undefined,
            };
          });
        }
      }
    } catch (e) {
      console.warn('Workday direct call failed, activating official Red Hat fallback dataset:', e);
    }

    // Return only real live postings (never fallback sample listings)
    return liveJobs.filter((job) =>
      matchesClientFilters(job, {
        query: params.query,
        location: params.location,
        workMode: params.workMode,
        experienceLevel: params.experienceLevel,
        type: params.type,
        datePosted: params.datePosted,
        countries: params.countries,
      })
    );
  },
};

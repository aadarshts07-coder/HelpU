import { NextResponse } from 'next/server';
import { requireAuthOr401 } from '@/lib/authServer';
import { getPublicCareersCached, getEmployerFacets } from '@/lib/careers/aggregator';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const { errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get('q') || '').trim().toLowerCase();
  const location = (searchParams.get('location') || '').trim().toLowerCase();
  const workMode = (searchParams.get('workMode') || 'all').trim().toLowerCase();
  const experienceLevel = (searchParams.get('experience') || 'all').trim().toLowerCase();
  const jobType = (searchParams.get('jobType') || 'all').trim().toLowerCase();
  const companyFilter = (searchParams.get('company') || 'all').trim();

  const { jobs: pool, companies } = await getPublicCareersCached();

  const filtered = pool.filter((job) => {
    if (
      companyFilter &&
      companyFilter !== 'all' &&
      companyFilter !== 'ALL' &&
      job.company.toLowerCase() !== companyFilter.toLowerCase()
    ) {
      return false;
    }
    if (workMode !== 'all' && job.workMode !== workMode) {
      if (!(workMode === 'remote' && /remote/i.test(job.location))) {
        return false;
      }
    }
    if (q) {
      const hay = `${job.title} ${job.company} ${job.skills.join(' ')} ${job.description}`.toLowerCase();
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
    if (jobType !== 'all') {
      const normalizedJobType = job.type === 'internship' ? 'internship' : 'fulltime';
      if (normalizedJobType !== jobType && job.type !== jobType) return false;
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
    jobs: filtered.slice(0, 60).map((job) => ({
      id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      workMode: job.workMode,
      jobType: job.type === 'internship' ? 'internship' : 'fulltime',
      salary: job.salary_or_stipend || '',
      tags: job.skills.slice(0, 4),
      postedAt: job.postedAt,
      isOfficialCareersSite: job.isOfficialCareersSite,
      sourceBadge: job.sourceBadge,
      url: job.applyUrl,
      applyUrl: job.applyUrl,
      descriptionSnippet: job.description.slice(0, 260),
    })),
    companies: getEmployerFacets(filtered.length > 0 ? filtered : pool).length
      ? getEmployerFacets(filtered.length > 0 ? filtered : pool)
      : companies,
  });
}

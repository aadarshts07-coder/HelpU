import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { searchJobsAcrossPortals } from '@/workers/jobScraper';
import { requireAuthOr401 } from '@/lib/authServer';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr } from '@/lib/currency';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';
import { sanitizeApplicationForPublic } from '@/lib/careers/sanitizer';

export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const triggerScrape = searchParams.get('scrape') === 'true';

    let jobs = await db.getJobs();

    if (triggerScrape || jobs.length === 0) {
      const profile = await getEffectiveCandidateProfile(auth.user.id);
      const newJobs = await searchJobsAcrossPortals(profile);
      jobs = await db.saveJobs(newJobs);
    }

    // Filter out blacklisted companies & enrich salaries in INR
    const [settings, rates] = await Promise.all([
      db.getSettings(auth.user.id),
      getDailyExchangeRates(),
    ]);
    const blacklistSet = new Set(settings.blacklistedCompanies.map(c => c.toLowerCase()));
    const enriched = jobs.map(j =>
      sanitizeApplicationForPublic({
        ...j,
        isBlacklisted: blacklistSet.has(j.company.toLowerCase()),
        salaryInr: convertSalaryToInr({ raw: j.salary }, rates),
      })
    );

    return NextResponse.json({
      jobs: enriched,
      count: enriched.length,
      exchangeRateMeta: rates ? { rateDate: rates.rateDate, isFallback: rates.isFallback } : null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const profile = await getEffectiveCandidateProfile(auth.user.id);
    const newJobs = await searchJobsAcrossPortals(profile, {
      titles: body.titles,
      locations: body.locations,
    });
    const saved = await db.saveJobs(newJobs);
    const rates = await getDailyExchangeRates();
    const enriched = saved.map(j =>
      sanitizeApplicationForPublic({
        ...j,
        salaryInr: convertSalaryToInr({ raw: j.salary }, rates),
      })
    );
    return NextResponse.json({ jobs: enriched, count: enriched.length });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

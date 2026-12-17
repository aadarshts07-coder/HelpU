import { NextResponse } from 'next/server';
import { getPublicCareersCached } from '@/lib/careers/aggregator';
import { getDailyExchangeRates } from '@/lib/exchangeRates';
import { convertSalaryToInr, NormalizedSalaryInfo } from '@/lib/currency';

export const dynamic = 'force-dynamic';

export interface SearchSuggestion {
  text: string;
  kind: 'role' | 'company' | 'location';
  jobs: number;
}

export interface LiveJobPreview {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  isOfficialCareersSite: boolean;
  sourceBadge: 'Official Careers Site' | null;
  salary?: string;
  salaryInr?: NormalizedSalaryInfo;
  url: string;
  type: 'job' | 'internship';
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = (searchParams.get('q') || '').trim();
    const qLower = q.toLowerCase();

    const [{ jobs, companies }, fxRates] = await Promise.all([
      getPublicCareersCached(),
      getDailyExchangeRates(),
    ]);

    const matchingJobs = qLower
      ? jobs.filter((job) => {
          const hay = `${job.title} ${job.company} ${job.location} ${job.skills.join(' ')}`.toLowerCase();
          return hay.includes(qLower);
        })
      : jobs;

    // Build title suggestions sorted by frequency
    const titleCounts = new Map<string, number>();
    for (const j of matchingJobs) {
      titleCounts.set(j.title, (titleCounts.get(j.title) || 0) + 1);
    }
    const suggestions: SearchSuggestion[] = Array.from(titleCounts.entries())
      .slice(0, 6)
      .map(([text, count]) => ({
        text,
        kind: 'role',
        jobs: count,
      }));

    // Prioritize official career site roles first, then other matching roles
    const prioritized = [...matchingJobs].sort(
      (a, b) => Number(b.isOfficialCareersSite) - Number(a.isOfficialCareersSite)
    );

    const liveJobs: LiveJobPreview[] = prioritized.slice(0, 8).map((j) => ({
      id: j.id,
      title: j.title,
      company: j.company,
      location: j.location,
      workMode: j.workMode,
      isOfficialCareersSite: j.isOfficialCareersSite,
      sourceBadge: j.sourceBadge,
      salary: j.salary_or_stipend && j.salary_or_stipend !== 'Not disclosed' ? j.salary_or_stipend : undefined,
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
      url: j.applyUrl,
      type: j.type,
    }));

    return NextResponse.json({
      suggestions,
      liveJobs,
      companies,
    });
  } catch (error: any) {
    return NextResponse.json(
      { suggestions: [], liveJobs: [], companies: [], error: error.message },
      { status: 200 }
    );
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { getUnifiedCareersCached, resolveInternalApplyUrl } from '@/lib/careers/aggregator';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ error: 'Missing job identifier' }, { status: 400 });
  }

  let targetUrl = resolveInternalApplyUrl(id);
  if (!targetUrl) {
    // Ensure cache is warmed so lookup succeeds after server restart
    const { jobs } = await getUnifiedCareersCached();
    const matched = jobs.find((j) => j.id === id);
    targetUrl = matched?._internalMeta?.rawApplyUrl || matched?.applyUrl || null;
  }

  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return NextResponse.json(
      { error: 'Application link is no longer available' },
      { status: 404 }
    );
  }

  return NextResponse.redirect(targetUrl, 302);
}

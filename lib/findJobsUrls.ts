export interface FindJobsQuery {
  jobTitle: string;
  location: string;
  workMode: 'all' | 'remote' | 'hybrid' | 'onsite';
  experienceLevel: 'all' | 'internship' | 'entry' | 'mid' | 'senior';
  jobType: 'all' | 'fulltime' | 'parttime' | 'contract' | 'internship';
}

export interface ExternalBoardCard {
  id: 'linkedin' | 'indeed' | 'wellfound' | 'yc' | 'remoteok' | 'glassdoor' | 'jobcase';
  name: string;
  shortCode: string;
  badgeBg: string;
  description: string;
  supportsPrefillNote: string;
  liveMode: 'live_api' | 'optional_aggregator' | 'direct_link';
  sourceFilterKey: string;
  url: string;
}

export interface LiveFeedJob {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  jobType: string;
  salary?: string;
  tags: string[];
  postedAt: string;
  sourceName: 'Remote OK' | 'Remotive' | 'Arbeitnow' | 'The Muse' | 'Greenhouse ATS' | 'LinkedIn' | 'Indeed' | 'Glassdoor';
  sourceUrl: string;
  requiresFollowAttribution: boolean;
  descriptionSnippet: string;
}

function toSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildLinkedInSearchUrl(q: FindJobsQuery): string {
  const url = new URL('https://www.linkedin.com/jobs/search/');
  if (q.jobTitle.trim()) url.searchParams.set('keywords', q.jobTitle.trim());
  if (q.location.trim()) url.searchParams.set('location', q.location.trim());

  const wtMap: Record<string, string> = { onsite: '1', remote: '2', hybrid: '3' };
  if (wtMap[q.workMode]) url.searchParams.set('f_WT', wtMap[q.workMode]);

  const jtMap: Record<string, string> = {
    fulltime: 'F',
    parttime: 'P',
    contract: 'C',
    internship: 'I',
  };
  if (jtMap[q.jobType]) url.searchParams.set('f_JT', jtMap[q.jobType]);

  const expMap: Record<string, string> = {
    internship: '1',
    entry: '2',
    mid: '3',
    senior: '4',
  };
  if (expMap[q.experienceLevel]) url.searchParams.set('f_E', expMap[q.experienceLevel]);

  return url.toString();
}

export function buildIndeedSearchUrl(q: FindJobsQuery): string {
  const url = new URL('https://www.indeed.com/jobs');
  const keywordParts = [q.jobTitle.trim()];
  if (q.experienceLevel !== 'all') {
    keywordParts.push(q.experienceLevel === 'entry' ? 'entry level' : q.experienceLevel);
  }
  const combinedQ = keywordParts.filter(Boolean).join(' ');
  if (combinedQ) url.searchParams.set('q', combinedQ);

  if (q.workMode === 'remote' && !q.location.trim()) {
    url.searchParams.set('l', 'Remote');
  } else if (q.location.trim()) {
    url.searchParams.set('l', q.location.trim());
  }

  const jtMap: Record<string, string> = {
    fulltime: 'fulltime',
    parttime: 'parttime',
    contract: 'contract',
    internship: 'internship',
  };
  if (jtMap[q.jobType]) url.searchParams.set('jt', jtMap[q.jobType]);

  return url.toString();
}

export function buildWellfoundSearchUrl(q: FindJobsQuery): string {
  const roleSlug = toSlug(q.jobTitle);
  const locSlug =
    q.workMode === 'remote' && !q.location.trim() ? 'remote' : toSlug(q.location);

  if (roleSlug && locSlug) {
    return `https://wellfound.com/role/l/${roleSlug}/${locSlug}`;
  }
  if (roleSlug) {
    return `https://wellfound.com/role/${roleSlug}`;
  }
  if (locSlug) {
    return `https://wellfound.com/location/${locSlug}`;
  }
  return 'https://wellfound.com/jobs';
}

export function buildWorkAtAStartupUrl(q: FindJobsQuery): string {
  const url = new URL('https://www.workatastartup.com/jobs');
  if (q.jobTitle.trim()) url.searchParams.set('query', q.jobTitle.trim());
  if (q.workMode === 'remote') url.searchParams.set('remote', 'true');
  if (q.jobType === 'internship') url.searchParams.set('job_type', 'intern');
  else if (q.jobType === 'fulltime') url.searchParams.set('job_type', 'fulltime');
  return url.toString();
}

export function buildRemoteOkUrl(q: FindJobsQuery): string {
  const parts = [q.jobTitle.trim()];
  if (q.jobType !== 'all' && q.jobType !== 'fulltime') {
    parts.push(q.jobType);
  }
  const term = parts.filter(Boolean).join(' ');
  if (!term) return 'https://remoteok.com/';
  const url = new URL('https://remoteok.com/');
  url.searchParams.set('search', term);
  return url.toString();
}

export function buildGlassdoorSearchUrl(q: FindJobsQuery): string {
  const url = new URL('https://www.glassdoor.com/Job/jobs.htm');
  if (q.jobTitle.trim()) url.searchParams.set('sc.keyword', q.jobTitle.trim());
  if (q.workMode === 'remote' && !q.location.trim()) {
    url.searchParams.set('locKeyword', 'Remote');
  } else if (q.location.trim()) {
    url.searchParams.set('locKeyword', q.location.trim());
  }
  if (q.jobType !== 'all') {
    url.searchParams.set('jobType', q.jobType);
  }
  return url.toString();
}

export function buildJobcaseSearchUrl(q: FindJobsQuery): string {
  const url = new URL('https://www.jobcase.com/jobs/search');
  const kw = [q.jobTitle.trim(), q.workMode === 'remote' ? 'remote' : '']
    .filter(Boolean)
    .join(' ');
  if (kw) url.searchParams.set('q', kw);
  if (q.location.trim()) url.searchParams.set('l', q.location.trim());
  return url.toString();
}

export function buildExternalBoardCards(q: FindJobsQuery): ExternalBoardCard[] {
  return [
    {
      id: 'linkedin',
      name: 'LinkedIn',
      shortCode: 'IN',
      badgeBg: 'bg-sky-50 text-sky-700 border-sky-200',
      description: 'Professional network openings with workplace, experience & job-type filters.',
      supportsPrefillNote: 'Prefills keywords, location, remote & type',
      liveMode: 'optional_aggregator',
      sourceFilterKey: 'linkedin',
      url: buildLinkedInSearchUrl(q),
    },
    {
      id: 'indeed',
      name: 'Indeed',
      shortCode: 'ID',
      badgeBg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
      description: 'Broad job aggregator spanning enterprise, local & remote postings.',
      supportsPrefillNote: 'Prefills title, location & job type',
      liveMode: 'optional_aggregator',
      sourceFilterKey: 'indeed',
      url: buildIndeedSearchUrl(q),
    },
    {
      id: 'glassdoor',
      name: 'Glassdoor',
      shortCode: 'GD',
      badgeBg: 'bg-teal-50 text-teal-700 border-teal-200',
      description: 'Job listings paired with salary estimates & employee company reviews.',
      supportsPrefillNote: 'Prefills keyword, location & job type',
      liveMode: 'optional_aggregator',
      sourceFilterKey: 'glassdoor',
      url: buildGlassdoorSearchUrl(q),
    },
    {
      id: 'wellfound',
      name: 'Wellfound',
      shortCode: 'WF',
      badgeBg: 'bg-rose-50 text-rose-700 border-rose-200',
      description: 'Startup & tech roles with transparent salary & equity bands.',
      supportsPrefillNote: 'Prefills role & location path filters',
      liveMode: 'direct_link',
      sourceFilterKey: 'wellfound',
      url: buildWellfoundSearchUrl(q),
    },
    {
      id: 'yc',
      name: 'Y Combinator',
      shortCode: 'YC',
      badgeBg: 'bg-amber-50 text-amber-800 border-amber-200',
      description: 'Work at a Startup board across Y Combinator-backed teams.',
      supportsPrefillNote: 'Prefills query, remote & role type',
      liveMode: 'direct_link',
      sourceFilterKey: 'yc',
      url: buildWorkAtAStartupUrl(q),
    },
    {
      id: 'remoteok',
      name: 'Remote OK',
      shortCode: 'RO',
      badgeBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      description: 'Global remote engineering, product, design & operations jobs.',
      supportsPrefillNote: 'Live official JSON feed + prefilled board link',
      liveMode: 'live_api',
      sourceFilterKey: 'remoteok',
      url: buildRemoteOkUrl(q),
    },
    {
      id: 'jobcase',
      name: 'Jobcase',
      shortCode: 'JC',
      badgeBg: 'bg-violet-50 text-violet-700 border-violet-200',
      description: 'Community-powered job search across hourly, tech & regional employers.',
      supportsPrefillNote: 'Prefills keyword & location query',
      liveMode: 'direct_link',
      sourceFilterKey: 'jobcase',
      url: buildJobcaseSearchUrl(q),
    },
  ];
}

import crypto from 'crypto';
import { resolveCompanyEntry } from './companies';
import { CareerJob, PublicCareerJob } from './types';

/**
 * Terms that MUST NEVER appear in any user-facing JSON, API output,
 * UI text, notifications, tracker rows, or exported data.
 */
export const BANNED_PLATFORM_TERMS = [
  'freehire',
  'greenhouse',
  'lever',
  'workday',
  'myworkdayjobs',
  'smartrecruiters',
  'remoteok',
  'remote ok',
  'remotive',
  'arbeitnow',
  'themuse',
  'the muse',
  'adzuna',
  'jsearch',
  'gh_jid',
];

const BANNED_KEY_NAMES = new Set([
  '_source',
  '_internalmeta',
  'source',
  'sourcename',
  'portal',
  'portalid',
  'requiresfollowattribution',
  'sourceurl',
  'boardtoken',
  'board_id',
  'tenant',
  'externalboards',
  'sourcewarnings',
  'portalwarnings',
  'sevenboardsstatus',
  'sourcestats',
]);

const PLATFORM_SCRUB_REGEX =
  /\b(freehire\.me|freehire|greenhouse\.io|greenhouse|boards\.greenhouse|lever\.co|jobs\.lever|lever|workday|myworkdayjobs|smartrecruiters|remoteok|remote\s+ok|remotive|arbeitnow|the\s+muse|adzuna|jsearch)\b/gi;

const COMMON_SKILL_DICTIONARY: Array<{ label: string; pattern: RegExp }> = [
  { label: 'Python', pattern: /\bpython\b/i },
  { label: 'JavaScript', pattern: /\b(javascript|js|ecmascript)\b/i },
  { label: 'TypeScript', pattern: /\btypescript\b/i },
  { label: 'React', pattern: /\breact(\.js|js)?\b/i },
  { label: 'Next.js', pattern: /\bnext(\.js|js)?\b/i },
  { label: 'Node.js', pattern: /\bnode(\.js|js)?\b/i },
  { label: 'Java', pattern: /\bjava\b(?!\s*script)/i },
  { label: 'Spring Boot', pattern: /\bspring\s*boot\b/i },
  { label: 'Go', pattern: /\b(golang|\bgo\b)\b/i },
  { label: 'Rust', pattern: /\brust\b/i },
  { label: 'C++', pattern: /(?:^|[\s,/])c\+\+(?:$|[\s,/])/i },
  { label: 'C', pattern: /(?:^|[\s,/])c\s+programming(?:$|[\s,/])/i },
  { label: 'C#', pattern: /(?:^|[\s,/])c#(?:$|[\s,/])/i },
  { label: 'SQL', pattern: /\b(sql|postgresql|postgres|mysql|sqlite)\b/i },
  { label: 'NoSQL', pattern: /\b(mongodb|dynamodb|nosql|cassandra|redis)\b/i },
  { label: 'Docker', pattern: /\bdocker\b/i },
  { label: 'Kubernetes', pattern: /\b(kubernetes|k8s)\b/i },
  { label: 'AWS', pattern: /\b(aws|amazon web services)\b/i },
  { label: 'Azure', pattern: /\bazure\b/i },
  { label: 'GCP', pattern: /\b(gcp|google cloud)\b/i },
  { label: 'Terraform', pattern: /\bterraform\b/i },
  { label: 'Linux', pattern: /\blinux\b/i },
  { label: 'Git', pattern: /\bgit\b/i },
  { label: 'CI/CD', pattern: /\b(ci\/cd|github actions|jenkins|gitlab ci)\b/i },
  { label: 'REST API', pattern: /\b(rest\s*api|restful|graphql)\b/i },
  { label: 'Microservices', pattern: /\bmicroservices\b/i },
  { label: 'Networking', pattern: /\b(tcp\/ip|bgp|ospf|dns|vlan|sd-wan|cisco ios|networking)\b/i },
  { label: 'Cybersecurity', pattern: /\b(cybersecurity|infosec|iam|siem|zero trust|firewall)\b/i },
  { label: 'Embedded Systems', pattern: /\b(embedded|rtos|firmware|can\s*bus|autosar|microcontroller)\b/i },
  { label: 'Machine Learning', pattern: /\b(machine learning|deep learning|pytorch|tensorflow|nlp|llm)\b/i },
  { label: 'Data Engineering', pattern: /\b(spark|kafka|airflow|etl|snowflake|databricks)\b/i },
  { label: 'QA & Testing', pattern: /\b(playwright|cypress|selenium|jest|vitest|unit testing)\b/i },
  { label: 'Agile', pattern: /\b(agile|scrum)\b/i },
  { label: 'Mechanical CAD', pattern: /\b(autocad|solidworks|catia|cad|fea)\b/i },
  { label: 'Automotive', pattern: /\b(automotive|ev|powertrain|adas)\b/i },
];

export function extractSkillsFromDescription(
  description: string = '',
  title: string = '',
  existing: string[] = []
): string[] {
  const combined = `${title}\n${description}`;
  const seen = new Set<string>();
  const result: string[] = [];

  for (const item of existing) {
    const cleaned = item.trim();
    if (cleaned && !seen.has(cleaned.toLowerCase()) && !containsPlatformName(cleaned)) {
      seen.add(cleaned.toLowerCase());
      result.push(cleaned);
    }
  }

  for (const entry of COMMON_SKILL_DICTIONARY) {
    if (entry.pattern.test(combined) && !seen.has(entry.label.toLowerCase())) {
      seen.add(entry.label.toLowerCase());
      result.push(entry.label);
    }
  }

  return result.slice(0, 14);
}

export function containsPlatformName(text?: string | null): boolean {
  if (!text) return false;
  const lower = text.toLowerCase();
  return BANNED_PLATFORM_TERMS.some((term) => {
    if (term === 'lever') {
      return /\blever\b/i.test(lower) || lower.includes('lever.co');
    }
    return lower.includes(term);
  });
}

export function scrubPlatformMentionsFromText(text?: string | null): string {
  if (!text) return '';
  return text
    .replace(PLATFORM_SCRUB_REGEX, 'Employer Careers Site')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function isDirectCompanyPortal(source?: string | null): boolean {
  if (!source) return false;
  const s = source.toLowerCase().trim();
  return (
    s === 'cisco' ||
    s === 'cisco-widgets' ||
    s === 'redhat' ||
    s === 'workday' ||
    s === 'bosch' ||
    s === 'bosch-smartrecruiters' ||
    s === 'pricol' ||
    s === 'pricol-wp' ||
    s === 'greenhouse' ||
    s === 'lever' ||
    s === 'generic-portal' ||
    s === 'company-portal' ||
    s === 'direct career page' ||
    s === 'official careers site'
  );
}

/**
 * Resolves the cleanest employer-owned apply URL so users open the employer's
 * own job/careers page wherever possible and internal ATS/board tokens never leak.
 */
export function canonicalizeEmployerUrl(
  rawUrl?: string | null,
  companyName?: string | null,
  title?: string | null,
  jobSeqNo?: string | null
): string {
  const companyEntry = resolveCompanyEntry(companyName);
  const urlStr = (rawUrl || '').trim();

  if (companyEntry?.id === 'cisco' || /cisco/i.test(companyName || '')) {
    const seqMatch =
      jobSeqNo ||
      urlStr.match(/CISCISGLOBAL[A-Z0-9]+/i)?.[0] ||
      urlStr.match(/_([0-9]{5,})/)?.[1];
    if (seqMatch) {
      const normalizedSeq = seqMatch.startsWith('CISCIS')
        ? seqMatch
        : `CISCISGLOBAL${seqMatch}EXTERNALENGLOBAL`;
      return `https://careers.cisco.com/global/en/job/${encodeURIComponent(normalizedSeq)}`;
    }
    if (urlStr && !containsPlatformName(urlStr)) {
      return urlStr;
    }
    return 'https://careers.cisco.com/global/en/search-results';
  }

  if (urlStr && /^https?:\/\//i.test(urlStr) && !containsPlatformName(urlStr)) {
    return urlStr;
  }

  if (companyEntry) {
    const encodedTitle = title ? encodeURIComponent(title) : '';
    if (companyEntry.id === 'stripe' && encodedTitle) {
      return `https://stripe.com/jobs/search?q=${encodedTitle}`;
    }
    if (companyEntry.id === 'netflix' && encodedTitle) {
      return `https://jobs.netflix.com/search?q=${encodedTitle}`;
    }
    if (companyEntry.id === 'redhat' && encodedTitle) {
      return `https://www.redhat.com/en/jobs?search=${encodedTitle}`;
    }
    return companyEntry.careersUrl;
  }

  if (urlStr && containsPlatformName(urlStr)) {
    return '';
  }

  return urlStr;
}

export function buildOpaqueJobId(
  company: string,
  title: string,
  location: string,
  existingId?: string
): string {
  if (
    existingId &&
    /^job_[a-f0-9]{10,}$/i.test(existingId) &&
    !containsPlatformName(existingId)
  ) {
    return existingId;
  }
  const normalized = `${company}|${title}|${location}|${existingId || ''}`.toLowerCase().trim();
  const hash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 16);
  return `job_${hash}`;
}

export function toPublic(job: CareerJob | Record<string, any>): PublicCareerJob {
  const rec = job as Record<string, any>;
  const rawSource = String(rec._source ?? rec.source ?? '');
  const originKind = rec._internalMeta?.originKind;
  const direct =
    typeof job.isOfficialCareersSite === 'boolean'
      ? job.isOfficialCareersSite
      : originKind === 'company_portal' || isDirectCompanyPortal(rawSource);

  const safeTitle = scrubPlatformMentionsFromText(String(job.title || 'Open Role'));
  const safeCompany = scrubPlatformMentionsFromText(String(job.company || 'Hiring Company'));
  const safeLocation = scrubPlatformMentionsFromText(String(job.location || 'Remote'));
  const safeDescription = scrubPlatformMentionsFromText(String(job.description || ''));

  const opaqueId = buildOpaqueJobId(safeCompany, safeTitle, safeLocation, String(job.id || ''));

  const rawApplyUrl =
    job._internalMeta?.canonicalEmployerUrl ||
    job._internalMeta?.rawApplyUrl ||
    job.applyUrl ||
    job.url ||
    '';

  let canonicalUrl = canonicalizeEmployerUrl(
    rawApplyUrl,
    safeCompany,
    safeTitle,
    job._internalMeta?.jobSeqNo
  );

  if (!canonicalUrl) {
    canonicalUrl = `/api/jobs/redirect?id=${encodeURIComponent(opaqueId)}`;
  }

  const rawSkills: string[] = Array.isArray(job.skills)
    ? job.skills.map((s: unknown) => String(s)).filter((s) => !containsPlatformName(s))
    : [];
  const extractedSkills = extractSkillsFromDescription(safeDescription, safeTitle, rawSkills);

  const rawReqs: string[] = Array.isArray(job.requirements)
    ? job.requirements.map((r: unknown) => scrubPlatformMentionsFromText(String(r))).filter(Boolean)
    : [];

  const workMode: 'remote' | 'hybrid' | 'onsite' =
    job.workMode === 'remote' || job.work_mode === 'remote'
      ? 'remote'
      : job.workMode === 'hybrid' || job.work_mode === 'hybrid'
        ? 'hybrid'
        : 'onsite';

  const jobType: 'job' | 'internship' =
    job.type === 'internship' || job.job_type === 'internship' ? 'internship' : 'job';

  const postedAt = String(job.postedAt || job.posted_at || new Date().toISOString());
  const badge: 'Official Careers Site' | null = direct ? 'Official Careers Site' : null;

  return {
    id: opaqueId,
    title: safeTitle,
    company: safeCompany,
    location: safeLocation,
    ...(job.country ? { country: String(job.country) } : {}),
    ...(job.state ? { state: String(job.state) } : {}),
    ...(job.city ? { city: String(job.city) } : {}),
    ...(typeof job.latitude === 'number' ? { latitude: job.latitude } : {}),
    ...(typeof job.longitude === 'number' ? { longitude: job.longitude } : {}),
    ...(typeof job.distance_km === 'number' ? { distance_km: job.distance_km } : {}),
    workMode,
    work_mode: workMode,
    type: jobType,
    job_type: jobType,
    description: safeDescription,
    skills: extractedSkills,
    requirements: rawReqs.length > 0 ? rawReqs : extractedSkills.slice(0, 6),
    ...(Array.isArray(job.tags)
      ? { tags: job.tags.map((t: unknown) => String(t)).filter((t) => !containsPlatformName(t)) }
      : {}),
    postedAt,
    posted_at: postedAt,
    applyUrl: canonicalUrl,
    url: canonicalUrl,
    isOfficialCareersSite: direct,
    sourceBadge: badge,
    officialCareersBadge: badge,
    ...(typeof job.canAutoSubmit === 'boolean' ? { canAutoSubmit: job.canAutoSubmit } : {}),
    ...(typeof job.requiresManualAction === 'boolean'
      ? { requiresManualAction: job.requiresManualAction }
      : {}),
    experience_level: (job.experience_level as any) || 'Mid',
    salary_or_stipend: scrubPlatformMentionsFromText(
      String(job.salary_or_stipend || 'Not disclosed')
    ),
    ...(job.salary_currency !== undefined ? { salary_currency: job.salary_currency } : {}),
    ...(job.salary_min !== undefined ? { salary_min: job.salary_min } : {}),
    ...(job.salary_max !== undefined ? { salary_max: job.salary_max } : {}),
    ...(job.salary_period !== undefined ? { salary_period: job.salary_period } : {}),
    ...(job.salary_inr !== undefined ? { salary_inr: job.salary_inr } : {}),
    ...(job.is_paid !== undefined ? { is_paid: job.is_paid } : {}),
    ...(job.duration !== undefined ? { duration: job.duration } : {}),
  };
}

/**
 * Recursively checks any serialized payload for leaked platform names, ATS terms,
 * or forbidden internal field names. Used by tests and API assertions.
 */
export function findLeakedPlatformTerms(payload: unknown, pathPrefix = '$'): string[] {
  const leaks: string[] = [];

  if (payload === null || payload === undefined) return leaks;

  if (typeof payload === 'string') {
    for (const term of BANNED_PLATFORM_TERMS) {
      if (term === 'lever') {
        if (/\blever\b/i.test(payload) || /lever\.co/i.test(payload)) {
          leaks.push(`${pathPrefix}: contains banned term "${term}"`);
        }
      } else if (payload.toLowerCase().includes(term)) {
        leaks.push(`${pathPrefix}: contains banned term "${term}"`);
      }
    }
    return leaks;
  }

  if (Array.isArray(payload)) {
    payload.forEach((item, idx) => {
      leaks.push(...findLeakedPlatformTerms(item, `${pathPrefix}[${idx}]`));
    });
    return leaks;
  }

  if (typeof payload === 'object') {
    for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
      const nextPath = `${pathPrefix}.${key}`;
      if (BANNED_KEY_NAMES.has(key.toLowerCase())) {
        leaks.push(`${nextPath}: contains forbidden internal key "${key}"`);
      }
      leaks.push(...findLeakedPlatformTerms(val, nextPath));
    }
  }

  return leaks;
}

export function sanitizeApplicationForPublic<T extends Record<string, any>>(record: T): Omit<T, 'portal' | 'sourceName' | 'requiresFollowAttribution'> & {
  sourceBadge: 'Official Careers Site' | null;
} {
  const rawSource = String(record.portal ?? record.sourceName ?? '');
  const isOfficial = isDirectCompanyPortal(rawSource);
  const canonicalUrl = canonicalizeEmployerUrl(
    record.applyUrl || record.sourceUrl || '',
    record.company,
    record.jobTitle || record.title
  );

  const rest: Record<string, any> = { ...record };
  delete rest.portal;
  delete rest.sourceName;
  delete rest.requiresFollowAttribution;
  delete rest._source;

  if (typeof rest.statusReason === 'string') {
    rest.statusReason = scrubPlatformMentionsFromText(rest.statusReason);
  }
  if (typeof rest.failureReason === 'string') {
    rest.failureReason = scrubPlatformMentionsFromText(rest.failureReason);
  }
  if (typeof rest.notes === 'string') {
    rest.notes = scrubPlatformMentionsFromText(rest.notes);
  }
  if (canonicalUrl) {
    if ('applyUrl' in rest) rest.applyUrl = canonicalUrl;
    if ('sourceUrl' in rest) rest.sourceUrl = canonicalUrl;
  } else if (rest.id && (containsPlatformName(rest.applyUrl) || containsPlatformName(rest.sourceUrl))) {
    const safeRedirect = `/api/jobs/redirect?id=${encodeURIComponent(String(rest.jobId || rest.id))}`;
    if ('applyUrl' in rest) rest.applyUrl = safeRedirect;
    if ('sourceUrl' in rest) rest.sourceUrl = safeRedirect;
  }

  return {
    ...(rest as any),
    sourceBadge: isOfficial ? 'Official Careers Site' : null,
  };
}

export function sanitizeNotificationForPublic<T extends Record<string, any>>(notif: T): T {
  return {
    ...notif,
    ...(typeof notif.title === 'string' ? { title: scrubPlatformMentionsFromText(notif.title) } : {}),
    ...(typeof notif.message === 'string' ? { message: scrubPlatformMentionsFromText(notif.message) } : {}),
  };
}

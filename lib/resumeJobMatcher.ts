import type { ResumeBuilderData } from './userToolsStore';
import type { NormalizedJob } from '@/app/api/search/jobs/route';

export type ResumeMatchLevel = 'all' | 'intern' | 'entry' | 'mid' | 'senior';
export type ResumeWorkMode = 'all' | 'remote' | 'hybrid' | 'onsite';

export interface ResumeSearchProfile {
  jobTitle: string;
  skills: string[];
  experienceLevel: ResumeMatchLevel;
  location: string;
  workMode: ResumeWorkMode;
}

export interface JobMatchResult {
  job: NormalizedJob;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
}

export interface BroaderSearchSuggestion {
  label: string;
  jobTitle: string;
  skills: string[];
  location: string;
  workMode: ResumeWorkMode;
  experienceLevel: ResumeMatchLevel;
}

const KNOWN_TECH_SKILLS = [
  'JavaScript',
  'TypeScript',
  'React',
  'Next.js',
  'Node.js',
  'Express',
  'Python',
  'Django',
  'FastAPI',
  'Flask',
  'Java',
  'Spring Boot',
  'Go',
  'Rust',
  'C++',
  'C#',
  '.NET',
  'PostgreSQL',
  'MySQL',
  'MongoDB',
  'Redis',
  'GraphQL',
  'REST API',
  'AWS',
  'GCP',
  'Azure',
  'Docker',
  'Kubernetes',
  'Terraform',
  'CI/CD',
  'Git',
  'Tailwind CSS',
  'HTML',
  'CSS',
  'SQL',
  'Supabase',
  'Firebase',
  'Linux',
  'Microservices',
  'System Design',
  'Machine Learning',
  'LLM',
  'Figma',
  'Playwright',
  'Jest',
];

const SKILL_ALIASES: Record<string, string[]> = {
  javascript: ['javascript', 'js', 'es6'],
  typescript: ['typescript', 'ts'],
  react: ['react', 'reactjs', 'react.js'],
  'next.js': ['next.js', 'nextjs', 'next'],
  'node.js': ['node.js', 'nodejs', 'node'],
  postgresql: ['postgresql', 'postgres', 'psql'],
  kubernetes: ['kubernetes', 'k8s'],
  aws: ['aws', 'amazon web services'],
  gcp: ['gcp', 'google cloud'],
  'tailwind css': ['tailwind css', 'tailwind', 'tailwindcss'],
  'ci/cd': ['ci/cd', 'cicd', 'github actions', 'gitlab ci'],
  'rest api': ['rest api', 'restful', 'rest apis'],
  'c++': ['c++', 'cpp'],
  'c#': ['c#', 'csharp'],
  '.net': ['.net', 'dotnet', 'asp.net'],
  'machine learning': ['machine learning', 'ml'],
};

function normalizeSkillKey(raw: string): string {
  return raw.trim().toLowerCase();
}

function skillAppearsInText(skill: string, lowerText: string): boolean {
  const norm = normalizeSkillKey(skill);
  if (!norm) return false;
  const candidates = SKILL_ALIASES[norm] || [norm];
  return candidates.some((alias) => {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    // Boundary-aware matching avoiding substrings inside unrelated words (allows c++, c#, .net)
    const boundaryStart = /^[a-z0-9]/i.test(alias) ? '(?:^|[^a-z0-9_])' : '';
    const boundaryEnd = /[a-z0-9]$/i.test(alias) ? '(?=$|[^a-z0-9_])' : '';
    const rx = new RegExp(`${boundaryStart}${escaped}${boundaryEnd}`, 'i');
    return rx.test(lowerText);
  });
}

function estimateTotalYears(resume: ResumeBuilderData): number {
  let years = 0;
  const nowYear = new Date().getFullYear();
  for (const exp of resume.experience) {
    const startM = exp.startDate.match(/(19|20)\d{2}/);
    const startY = startM ? parseInt(startM[0], 10) : 0;
    const endY = exp.current || /present|current/i.test(exp.endDate)
      ? nowYear
      : (() => {
          const m = exp.endDate.match(/(19|20)\d{2}/);
          return m ? parseInt(m[0], 10) : startY;
        })();
    if (startY > 1970 && endY >= startY) {
      years += Math.max(0.5, endY - startY);
    }
  }
  return years;
}

/**
 * Extracts editable job search criteria from the currently active resume version
 * (works equally for uploaded resumes and resumes created inside the builder).
 */
export function analyzeResumeForJobMatch(resume: ResumeBuilderData): ResumeSearchProfile {
  const rawTitle =
    resume.headline.trim() ||
    resume.experience[0]?.role?.trim() ||
    resume.summary
      .split(/[.!?\n]/)[0]
      ?.replace(/^I am an?\s+/i, '')
      .trim()
      .slice(0, 70) ||
    'Software Engineer';

  // Keep concise title without trailing company/email artifacts
  const jobTitle = rawTitle.split(/\s*[|•]\s*/)[0].trim().slice(0, 80) || 'Software Engineer';

  // Aggregate candidate skills from Skills list + known skills appearing in summary/experience/projects
  const skillMap = new Map<string, string>();
  for (const sk of resume.skills) {
    const clean = sk.trim();
    if (clean && clean.length <= 45 && !skillMap.has(clean.toLowerCase())) {
      skillMap.set(clean.toLowerCase(), clean);
    }
  }

  const corpusLower = [
    resume.headline,
    resume.summary,
    ...resume.experience.flatMap((e) => [e.role, ...e.bullets]),
    ...resume.projects.flatMap((p) => [p.name, p.techStack, ...p.bullets]),
  ]
    .join(' ')
    .toLowerCase();

  for (const known of KNOWN_TECH_SKILLS) {
    if (skillMap.size >= 22) break;
    if (!skillMap.has(known.toLowerCase()) && skillAppearsInText(known, corpusLower)) {
      skillMap.set(known.toLowerCase(), known);
    }
  }

  // Infer experience level from role/headline + total work duration
  const levelCorpus = `${resume.headline} ${resume.experience.map((e) => e.role).join(' ')} ${resume.summary.slice(0, 220)}`;
  let experienceLevel: ResumeMatchLevel = 'all';
  if (/\bintern\b|\binternship\b/i.test(levelCorpus)) {
    experienceLevel = 'intern';
  } else if (/\b(senior|sr\.?|staff|principal|lead|architect|manager|director)\b/i.test(levelCorpus)) {
    experienceLevel = 'senior';
  } else if (/\b(junior|jr\.?|entry[- ]level|fresher|graduate|associate)\b/i.test(levelCorpus)) {
    experienceLevel = 'entry';
  } else {
    const yrs = estimateTotalYears(resume);
    if (yrs >= 5) experienceLevel = 'senior';
    else if (yrs >= 2) experienceLevel = 'mid';
    else if (resume.experience.length > 0) experienceLevel = 'entry';
    else experienceLevel = 'all';
  }

  const rawLocation = (resume.location || resume.experience[0]?.location || '').trim();
  const isRemoteMention = /\bremote\b/i.test(rawLocation);
  const cleanedLocation = isRemoteMention
    ? rawLocation.replace(/\bremote\b[,/ -]*/gi, '').trim()
    : rawLocation;

  return {
    jobTitle,
    skills: Array.from(skillMap.values()).slice(0, 20),
    experienceLevel,
    location: cleanedLocation,
    workMode: isRemoteMention ? 'remote' : 'all',
  };
}

function mapJobLevelToMatchLevel(level: NormalizedJob['experience_level']): ResumeMatchLevel {
  if (level === 'Intern') return 'intern';
  if (level === 'Entry') return 'entry';
  if (level === 'Senior') return 'senior';
  return 'mid';
}

export function scoreJobAgainstResumeCriteria(
  job: NormalizedJob,
  criteria: ResumeSearchProfile
): {
  isRelevant: boolean;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
} {
  const jobTitleLower = (job.title || '').toLowerCase();
  const jobMetaLower = [
    job.title,
    (job.tags || []).join(' '),
    (job.requirements || []).join(' '),
    job.description,
  ]
    .join(' ')
    .toLowerCase();

  // 1. Title overlap (up to 32 pts)
  const titleWords = criteria.jobTitle
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((w) => w.length >= 2 && !['and', 'the', 'for', 'with', 'senior', 'junior', 'lead', 'staff'].includes(w));
  const titleMatches = titleWords.filter((w) => jobTitleLower.includes(w));
  const titleScore =
    titleWords.length > 0
      ? Math.round((titleMatches.length / titleWords.length) * 32)
      : 16;

  // 2. Matched candidate skills + missing skills required by this job posting (up to 50 pts)
  const matchedSkills: string[] = [];
  for (const sk of criteria.skills) {
    if (skillAppearsInText(sk, jobMetaLower)) {
      matchedSkills.push(sk);
    }
  }

  const missingSkillSet = new Set<string>();
  const jobTagAndReqItems = [
    ...(job.tags || []),
    ...KNOWN_TECH_SKILLS.filter((known) => skillAppearsInText(known, jobMetaLower)),
  ];
  for (const reqSkill of jobTagAndReqItems) {
    const clean = reqSkill.trim();
    if (!clean || clean.length < 2 || clean.length > 35) continue;
    // Skip generic non-skill tags
    if (/^(remote|full[- ]?time|part[- ]?time|contract|tech|engineering|software|developer|design)$/i.test(clean)) {
      continue;
    }
    const userHasIt = criteria.skills.some(
      (uSk) =>
        uSk.toLowerCase() === clean.toLowerCase() ||
        skillAppearsInText(uSk, clean.toLowerCase()) ||
        skillAppearsInText(clean, uSk.toLowerCase())
    );
    if (!userHasIt) {
      missingSkillSet.add(clean);
    }
    if (missingSkillSet.size >= 6) break;
  }

  const skillDenominator = Math.max(1, Math.min(criteria.skills.length, 6));
  const skillScore =
    criteria.skills.length > 0
      ? Math.min(50, Math.round((matchedSkills.length / skillDenominator) * 50))
      : 20;

  // 3. Experience level fit (up to 10 pts)
  const jobLvl = mapJobLevelToMatchLevel(job.experience_level);
  let levelScore = 8;
  if (criteria.experienceLevel !== 'all') {
    if (jobLvl === criteria.experienceLevel) levelScore = 10;
    else if (
      (criteria.experienceLevel === 'mid' && (jobLvl === 'entry' || jobLvl === 'senior')) ||
      (criteria.experienceLevel === 'entry' && jobLvl === 'mid') ||
      (criteria.experienceLevel === 'senior' && jobLvl === 'mid')
    ) {
      levelScore = 6;
    } else {
      levelScore = 2;
    }
  }

  // 4. Location & Work mode fit (up to 8 pts)
  let locationScore = 4;
  const locQuery = criteria.location.trim().toLowerCase();
  const jobLocLower = (job.location || '').toLowerCase();
  if (criteria.workMode !== 'all' && job.work_mode === criteria.workMode) {
    locationScore += 4;
  } else if (locQuery && (jobLocLower.includes(locQuery) || job.work_mode === 'remote')) {
    locationScore += 4;
  } else if (!locQuery) {
    locationScore += 2;
  }

  const isRelevant = titleMatches.length > 0 || matchedSkills.length > 0;
  const total = Math.min(99, Math.max(10, titleScore + skillScore + levelScore + locationScore));

  return {
    isRelevant,
    matchScore: total,
    matchedSkills,
    missingSkills: Array.from(missingSkillSet),
  };
}

export function classifySubmissionSupport(source: string, url: string): {
  canAutoSubmit: boolean;
  reason: string;
} {
  const srcLower = (source || '').trim().toLowerCase();
  if (srcLower === 'direct career page' || srcLower === 'freehire') {
    return {
      canAutoSubmit: true,
      reason: 'Employer accepts official direct application submissions through HELP U.',
    };
  }

  let host = source;
  try {
    host = new URL(url).hostname;
  } catch {}

  if (['linkedin', 'indeed', 'glassdoor', 'cisco', 'red hat'].some((k) => srcLower.includes(k))) {
    return {
      canAutoSubmit: false,
      reason: `${source} requires candidate account login, verification, or anti-bot checks. HELP U opens ${host} for you to submit manually.`,
    };
  }

  return {
    canAutoSubmit: false,
    reason: `${source} does not provide an unauthenticated public submit API (${host} may require custom ATS questions or CAPTCHA). HELP U opens the official posting for you to submit manually.`,
  };
}

export function buildBroaderSearchSuggestions(criteria: ResumeSearchProfile): BroaderSearchSuggestion[] {
  const suggestions: BroaderSearchSuggestion[] = [];
  const simplifiedTitle = criteria.jobTitle
    .replace(/\b(senior|sr\.?|staff|principal|lead|junior|jr\.?|architect)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (simplifiedTitle && simplifiedTitle.toLowerCase() !== criteria.jobTitle.toLowerCase()) {
    suggestions.push({
      label: `Broaden title to "${simplifiedTitle}"`,
      jobTitle: simplifiedTitle,
      skills: criteria.skills,
      location: criteria.location,
      workMode: criteria.workMode,
      experienceLevel: 'all',
    });
  }

  if (criteria.location.trim() || criteria.workMode !== 'all') {
    suggestions.push({
      label: `Search Worldwide & Remote for "${simplifiedTitle || criteria.jobTitle}"`,
      jobTitle: simplifiedTitle || criteria.jobTitle,
      skills: criteria.skills,
      location: '',
      workMode: 'all',
      experienceLevel: criteria.experienceLevel,
    });
  }

  if (criteria.skills.length > 0) {
    const topSkill = criteria.skills[0];
    suggestions.push({
      label: `Focus on primary skill "${topSkill}"`,
      jobTitle: `${topSkill} Engineer`,
      skills: criteria.skills.slice(0, 5),
      location: '',
      workMode: 'all',
      experienceLevel: 'all',
    });
  }

  suggestions.push({
    label: 'Explore general "Software Engineer" openings',
    jobTitle: 'Software Engineer',
    skills: criteria.skills,
    location: '',
    workMode: 'all',
    experienceLevel: 'all',
  });

  return suggestions.slice(0, 4);
}

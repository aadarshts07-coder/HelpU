import { jsPDF } from 'jspdf';
import {
  ResumeBuilderData,
  ResumeBuilderDesign,
  ResumeFontId,
  ResumeSectionKey,
  ResumeTemplateId,
} from './userToolsStore';

export const TEMPLATE_OPTIONS: {
  id: ResumeTemplateId;
  name: string;
  tagline: string;
  atsBadge: string;
}[] = [
  {
    id: 'classic-ats',
    name: 'Classic ATS',
    tagline: 'Single-column parser-first hierarchy with crisp hairline dividers.',
    atsBadge: 'ATS Optimized',
  },
  {
    id: 'clean-executive',
    name: 'Clean Executive',
    tagline: 'Bold accented header band with structured leadership spacing.',
    atsBadge: 'ATS Friendly',
  },
  {
    id: 'modern-split',
    name: 'Modern Split',
    tagline: 'Two-column sidebar highlights for skills, certs & contact details.',
    atsBadge: 'Visual + Clean',
  },
  {
    id: 'editorial-serif',
    name: 'Editorial Serif',
    tagline: 'Centered nameplate and classic typographic rhythm.',
    atsBadge: 'ATS Friendly',
  },
  {
    id: 'compact-impact',
    name: 'Compact Impact',
    tagline: 'Dense single-page technical layout designed for high bullet density.',
    atsBadge: '1-Page Focus',
  },
];

export const COLOR_PRESETS: { name: string; hex: string }[] = [
  { name: 'Indigo', hex: '#4f46e5' },
  { name: 'Slate', hex: '#0f172a' },
  { name: 'Emerald', hex: '#047857' },
  { name: 'Royal Blue', hex: '#1d4ed8' },
  { name: 'Crimson', hex: '#be123c' },
];

export const FONT_OPTIONS: {
  id: ResumeFontId;
  label: string;
  cssFamily: string;
  pdfFont: 'helvetica' | 'times' | 'courier';
  docxFont: string;
}[] = [
  {
    id: 'inter',
    label: 'Inter (Modern Sans)',
    cssFamily: 'var(--font-inter), Inter, system-ui, sans-serif',
    pdfFont: 'helvetica',
    docxFont: 'Calibri',
  },
  {
    id: 'calibri',
    label: 'Clean Sans (ATS Classic)',
    cssFamily: 'Arial, Helvetica, sans-serif',
    pdfFont: 'helvetica',
    docxFont: 'Arial',
  },
  {
    id: 'georgia',
    label: 'Georgia (Editorial Serif)',
    cssFamily: 'Georgia, Cambria, serif',
    pdfFont: 'times',
    docxFont: 'Georgia',
  },
  {
    id: 'mono',
    label: 'Mono (Engineering)',
    cssFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    pdfFont: 'courier',
    docxFont: 'Consolas',
  },
];

export const SECTION_LABELS: Record<ResumeSectionKey, string> = {
  summary: 'Professional Summary',
  experience: 'Work Experience',
  skills: 'Technical Skills',
  education: 'Education',
  projects: 'Projects',
  certifications: 'Certifications',
};

export const DEFAULT_DESIGN: ResumeBuilderDesign = {
  templateId: 'classic-ats',
  accentColor: '#4f46e5',
  fontId: 'inter',
  sectionOrder: ['summary', 'experience', 'skills', 'projects', 'education', 'certifications'],
  density: 'balanced',
  hiddenSections: [],
};

export const SUGGESTED_SUMMARIES: { category: string; text: string }[] = [
  {
    category: 'Full Stack Engineer',
    text: 'Full Stack Software Engineer with 4+ years building resilient TypeScript, React/Next.js, and Node.js web platforms. Proven record reducing API latency by 40%+, shipping accessible user interfaces, and scaling cloud-backed services with automated CI/CD.',
  },
  {
    category: 'Frontend Engineer',
    text: 'Product-focused Frontend Engineer specializing in React, Next.js, TypeScript, and mobile-first design systems. Experienced in improving Core Web Vitals, building WCAG AA accessible components, and partnering closely with design and product teams.',
  },
  {
    category: 'Backend & Cloud Engineer',
    text: 'Backend Engineer focused on distributed APIs, PostgreSQL query optimization, event queues, and containerized cloud deployments. Track record maintaining 99.95%+ uptime across high-throughput microservices.',
  },
  {
    category: 'Entry Level / New Grad',
    text: 'Computer Science graduate with hands-on internship and full-stack project experience in React, Python, SQL, and RESTful APIs. Eager to contribute clean, well-tested code to collaborative engineering teams.',
  },
];

export const SUGGESTED_BULLETS: { category: string; bullets: string[] }[] = [
  {
    category: 'Full Stack & API',
    bullets: [
      'Architected end-to-end TypeScript and Next.js features serving 100K+ monthly active users, cutting page load times by 38%.',
      'Designed PostgreSQL schemas and compound indexes that lowered p95 query latency from 420ms to 65ms.',
      'Built automated Playwright and unit test suites in CI, catching regressions early and raising release confidence.',
    ],
  },
  {
    category: 'Frontend & UX',
    bullets: [
      'Implemented mobile-first responsive component library using Tailwind CSS, improving mobile Lighthouse Accessibility score to 98+.',
      'Reduced client JavaScript bundle size by 32% via route-level code splitting and dynamic component imports.',
      'Partnered with product designers to ship WCAG AA accessible forms, keyboard navigation, and interactive state feedback.',
    ],
  },
  {
    category: 'Cloud, DevOps & Reliability',
    bullets: [
      'Containerized backend workers with Docker and automated zero-downtime CI/CD deployments.',
      'Added structured logging, rate limiting, and health-check probes to reduce mean time to recovery (MTTR) by 50%.',
      'Automated background job retries and idempotency keys for webhook and third-party API integrations.',
    ],
  },
  {
    category: 'Leadership & Cross-Functional',
    bullets: [
      'Mentored 3 junior engineers through weekly architecture reviews, pair programming, and constructive PR feedback.',
      'Scoped technical milestones with PMs and delivered 4 major product launches on schedule across quarterly sprints.',
    ],
  },
];

export const EXTERNAL_RESUME_TOOLS: {
  name: string;
  url: string;
  focus: string;
}[] = [
  {
    name: 'Teal',
    url: 'https://www.tealhq.com/',
    focus: 'Job tracking & resume keyword alignment workspace',
  },
  {
    name: 'Novoresume',
    url: 'https://novoresume.com/',
    focus: 'Structured modern single-page CV layouts',
  },
  {
    name: 'Kickresume',
    url: 'https://www.kickresume.com/',
    focus: 'Resume & matching cover letter editor',
  },
  {
    name: 'Resume.io',
    url: 'https://resume.io/',
    focus: 'Guided step-by-step resume formatting tool',
  },
  {
    name: 'Canva',
    url: 'https://www.canva.com/resumes/',
    focus: 'Visual & creative layout design studio',
  },
  {
    name: 'Zety',
    url: 'https://zety.com/',
    focus: 'Section-guided resume and phrasing builder',
  },
  {
    name: 'Jobscan',
    url: 'https://www.jobscan.co/',
    focus: 'ATS job-description keyword comparison checks',
  },
];

const STOPWORDS = new Set([
  'about', 'above', 'across', 'after', 'again', 'against', 'all', 'also', 'always', 'among',
  'and', 'any', 'are', 'around', 'as', 'at', 'be', 'because', 'been', 'before', 'being',
  'below', 'between', 'both', 'build', 'building', 'but', 'by', 'can', 'candidate', 'company',
  'collaborate', 'communication', 'computer', 'create', 'creating', 'data', 'day', 'degree',
  'deliver', 'delivering', 'design', 'designing', 'develop', 'developing', 'development', 'do',
  'does', 'drive', 'during', 'each', 'engineer', 'engineering', 'ensure', 'environment', 'equal',
  'etc', 'every', 'excellent', 'experience', 'fast', 'field', 'first', 'for', 'from', 'full',
  'good', 'great', 'growth', 'have', 'having', 'help', 'high', 'highly', 'hiring', 'ideal',
  'impact', 'including', 'industry', 'into', 'is', 'it', 'its', 'job', 'join', 'just', 'key',
  'knowledge', 'large', 'lead', 'leading', 'learning', 'level', 'like', 'looking', 'maintain',
  'make', 'making', 'manage', 'management', 'many', 'may', 'more', 'most', 'must', 'need',
  'new', 'not', 'of', 'on', 'one', 'only', 'open', 'opportunity', 'or', 'other', 'our', 'out',
  'over', 'own', 'part', 'passion', 'people', 'perform', 'performance', 'plus', 'position',
  'preferred', 'problems', 'product', 'products', 'project', 'projects', 'proven', 'provide',
  'qualifications', 'quality', 'related', 'reliable', 'remote', 'required', 'requirements',
  'responsibilities', 'role', 'roles', 'same', 'scale', 'science', 'self', 'senior', 'services',
  'should', 'similar', 'skills', 'software', 'solutions', 'some', 'stack', 'strong', 'such',
  'support', 'systems', 'team', 'teams', 'technical', 'technologies', 'technology', 'that', 'the',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'through', 'time', 'to',
  'tools', 'understand', 'understanding', 'up', 'use', 'used', 'user', 'users', 'using', 'very',
  'want', 'we', 'web', 'well', 'what', 'when', 'where', 'which', 'while', 'who', 'will', 'with',
  'within', 'work', 'working', 'world', 'write', 'writing', 'year', 'years', 'you', 'your',
]);

const KNOWN_TECH_TERMS = [
  'typescript', 'javascript', 'react', 'next.js', 'nextjs', 'node.js', 'nodejs', 'python',
  'java', 'go', 'golang', 'rust', 'c#', 'c++', 'sql', 'postgresql', 'postgres', 'mysql',
  'mongodb', 'redis', 'graphql', 'rest', 'grpc', 'docker', 'kubernetes', 'k8s', 'aws',
  'azure', 'gcp', 'terraform', 'ci/cd', 'github actions', 'jenkins', 'linux', 'git',
  'tailwind', 'css', 'html', 'accessibility', 'wcag', 'playwright', 'jest', 'vitest',
  'cypress', 'microservices', 'distributed systems', 'kafka', 'rabbitmq', 'prisma',
  'supabase', 'firebase', 'vercel', 'oauth', 'jwt', 'security', 'agile', 'scrum',
  'figma', 'testing', 'tdd', 'llm', 'ai', 'machine learning', 'fastapi', 'express',
  'nestjs', 'django', 'flask', 'spring boot', 'vue', 'angular', 'svelte', 'redux',
];

export interface JobMatchAnalysis {
  score: number;
  matchingKeywords: string[];
  missingKeywords: string[];
  hardSkillsMatched: string[];
  hardSkillsMissing: string[];
  softDomainMatched: string[];
  softDomainMissing: string[];
  formattingTips: string[];
  atsChecks: { label: string; ok: boolean }[];
  wordCount: number;
}

const SOFT_DOMAIN_TERMS = new Set([
  'leadership', 'mentoring', 'agile', 'scrum', 'collaboration', 'communication',
  'architecture', 'scalability', 'reliability', 'security', 'testing', 'accessibility',
  'ownership', 'cross-functional', 'strategy', 'optimization', 'automation',
]);

const WEAK_PHRASES: { pattern: RegExp; tip: string; strongVerbs: string[] }[] = [
  {
    pattern: /^(worked on|helped with|assisted with|responsible for|duties included|tasked with)\b/i,
    tip: 'Replace passive phrase with a direct action verb + measurable outcome.',
    strongVerbs: ['Engineered', 'Architected', 'Spearheaded', 'Built', 'Delivered', 'Optimized'],
  },
];

export function enhanceBulletPoint(bullet: string): {
  improved: string;
  changed: boolean;
  reason?: string;
} {
  const trimmed = bullet.trim();
  if (!trimmed) return { improved: trimmed, changed: false };

  let next = trimmed;
  let changed = false;
  let reason = '';

  for (const rule of WEAK_PHRASES) {
    if (rule.pattern.test(next)) {
      next = next.replace(rule.pattern, rule.strongVerbs[0]);
      changed = true;
      reason = rule.tip;
      break;
    }
  }

  // Capitalize first letter
  if (/^[a-z]/.test(next)) {
    next = next.charAt(0).toUpperCase() + next.slice(1);
    changed = true;
  }

  // Prompt metric addition if missing numbers
  if (!/(\d+%|\$\d+|\d+\+|\d+x|\d+\s*(ms|s|users|requests|clients|hrs|hours))/i.test(next)) {
    if (!next.endsWith('.')) next += '.';
    next = `${next.replace(/\.$/, '')}, improving throughput/reliability by [X%].`;
    changed = true;
    reason = reason || 'Added placeholder metric — replace [X%] with your real impact number.';
  }

  return { improved: next, changed, reason };
}

export function rewriteSummaryWithTone(
  resume: ResumeBuilderData,
  tone: 'technical' | 'executive' | 'leadership' | 'early-career'
): string {
  const role = resume.headline.trim() || 'Software Engineer';
  const topSkills = resume.skills.slice(0, 5).join(', ') || 'modern web technologies';
  const companyCount = resume.experience.length;

  if (tone === 'technical') {
    return `${role} specializing in ${topSkills}. Proven track record architecting low-latency APIs, resilient databases, and accessible responsive web applications with automated CI/CD and end-to-end testing.`;
  }
  if (tone === 'executive') {
    return `Results-driven ${role} aligning engineering architecture with business outcomes across ${Math.max(1, companyCount)}+ organizations. Core strengths in ${topSkills}, system scalability, and on-time product delivery.`;
  }
  if (tone === 'leadership') {
    return `${role} experienced in leading cross-functional sprints, mentoring engineers through architecture and code reviews, and scaling ${topSkills} platforms reliably in production.`;
  }
  return `Motivated ${role} with hands-on project and production experience in ${topSkills}. Focused on writing clean, tested code, fast iteration, and collaborative problem solving.`;
}

export function computeCompletenessScore(resume: ResumeBuilderData): {
  percent: number;
  checks: { label: string; done: boolean }[];
} {
  const checks = [
    { label: 'Name & Contact Info', done: Boolean(resume.fullName.trim() && resume.email.trim()) },
    { label: 'Summary (20+ words)', done: resume.summary.trim().split(/\s+/).filter(Boolean).length >= 20 },
    { label: 'Work Experience', done: resume.experience.some((e) => e.role.trim() && e.company.trim()) },
    {
      label: 'Quantified Metrics',
      done: resume.experience.some((e) =>
        e.bullets.some((b) => /(\d+%|\$\d+|\d+\+|\d+x|\d+\s*(ms|s|users|requests))/i.test(b))
      ),
    },
    { label: '6+ Skills Listed', done: resume.skills.length >= 6 },
    { label: 'Education or Projects', done: resume.education.length > 0 || resume.projects.length > 0 },
  ];
  const doneCount = checks.filter((c) => c.done).length;
  return {
    percent: Math.round((doneCount / checks.length) * 100),
    checks,
  };
}

export function analyzeResumeAgainstJob(
  resume: ResumeBuilderData,
  jobDescription: string
): JobMatchAnalysis {
  const resumeText = [
    resume.fullName,
    resume.headline,
    resume.summary,
    resume.skills.join(' '),
    ...resume.experience.map((e) => `${e.role} ${e.company} ${e.bullets.join(' ')}`),
    ...resume.projects.map((p) => `${p.name} ${p.techStack} ${p.bullets.join(' ')}`),
    ...resume.education.map((ed) => `${ed.degree} ${ed.field} ${ed.institution}`),
    ...resume.certifications,
  ]
    .join(' ')
    .trim();
  const resumeLower = resumeText.toLowerCase();
  const wordCount = resumeText.split(/\s+/).filter(Boolean).length;

  const jdLower = jobDescription.toLowerCase();
  const extractedTerms = new Set<string>();

  for (const term of KNOWN_TECH_TERMS) {
    if (jdLower.includes(term)) {
      extractedTerms.add(term);
    }
  }

  // Also gather high-frequency meaningful words from the JD
  const tokenCounts: Record<string, number> = {};
  const tokens = jdLower.match(/[a-z][a-z0-9.+#/-]{2,24}/g) || [];
  for (const tok of tokens) {
    const clean = tok.replace(/^[./-]+|[./-]+$/g, '');
    if (clean.length < 3 || STOPWORDS.has(clean)) continue;
    tokenCounts[clean] = (tokenCounts[clean] || 0) + 1;
  }

  Object.entries(tokenCounts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .forEach(([word]) => extractedTerms.add(word));

  const keywords = Array.from(extractedTerms).slice(0, 26);
  const matchingKeywords: string[] = [];
  const missingKeywords: string[] = [];
  const hardSkillsMatched: string[] = [];
  const hardSkillsMissing: string[] = [];
  const softDomainMatched: string[] = [];
  const softDomainMissing: string[] = [];

  for (const kw of keywords) {
    const found = resumeLower.includes(kw);
    const isSoft = SOFT_DOMAIN_TERMS.has(kw);
    if (found) {
      matchingKeywords.push(kw);
      if (isSoft) softDomainMatched.push(kw);
      else hardSkillsMatched.push(kw);
    } else {
      missingKeywords.push(kw);
      if (isSoft) softDomainMissing.push(kw);
      else hardSkillsMissing.push(kw);
    }
  }

  // Formatting & ATS parseability checks
  const formattingTips: string[] = [];
  if (!resume.summary || resume.summary.trim().split(/\s+/).length < 20) {
    formattingTips.push('Expand your Professional Summary to 2–4 concise lines (25–60 words) aligned with your target title.');
  }
  if (resume.skills.length < 6) {
    formattingTips.push('List at least 6–12 concrete skills matching the target job description for clean ATS parsing.');
  }

  const allBullets = resume.experience.flatMap((e) => e.bullets).filter((b) => b.trim().length > 0);
  const quantifiedCount = allBullets.filter((b) => /(\d+%|\$\d+|\d+\+|\d+x|\d+\s*(ms|s|users|requests|engineers))/i.test(b)).length;
  if (allBullets.length === 0) {
    formattingTips.push('Add experience bullet points starting with strong action verbs (Built, Reduced, Scaled).');
  } else if (quantifiedCount < Math.ceil(allBullets.length * 0.4)) {
    formattingTips.push(
      `Only ${quantifiedCount} of ${allBullets.length} bullets show measurable metrics. Add numbers (%, ms, revenue, scale) to strengthen impact.`
    );
  }

  if (wordCount > 850) {
    formattingTips.push(`Resume length is ${wordCount} words. Consider trimming under 750 words for crisp 1–2 page ATS scannability.`);
  }
  if (!resume.email || !resume.phone) {
    formattingTips.push('Include both a professional email and phone number in your header.');
  }

  if (formattingTips.length === 0) {
    formattingTips.push('Great structure: clear contact info, quantified impact bullets, and well-organized ATS sections.');
  }

  const atsChecks = [
    { label: 'Email & Phone Present', ok: Boolean(resume.email.trim() && resume.phone.trim()) },
    { label: 'Standard Section Headings', ok: resume.experience.length > 0 && resume.skills.length > 0 },
    { label: 'Quantified Bullets (>=40%)', ok: allBullets.length > 0 && quantifiedCount >= Math.ceil(allBullets.length * 0.4) },
    { label: 'Target Length (200–850 words)', ok: wordCount >= 200 && wordCount <= 850 },
  ];

  let score = 0;
  if (keywords.length === 0) {
    let pts = 30;
    if (resume.summary.trim().length > 40) pts += 15;
    if (resume.skills.length >= 6) pts += 20;
    if (allBullets.length >= 3) pts += 20;
    if (quantifiedCount >= 2) pts += 15;
    score = Math.min(100, pts);
  } else {
    const keywordRatio = matchingKeywords.length / keywords.length;
    const bonus = formattingTips.length === 1 && formattingTips[0].startsWith('Great') ? 10 : 0;
    score = Math.min(99, Math.round(keywordRatio * 88 + bonus + (allBullets.length > 0 ? 5 : 0)));
  }

  return {
    score,
    matchingKeywords,
    missingKeywords,
    hardSkillsMatched,
    hardSkillsMissing,
    softDomainMatched,
    softDomainMissing,
    formattingTips,
    atsChecks,
    wordCount,
  };
}

export function exportResumeToPdf(resume: ResumeBuilderData, design: ResumeBuilderDesign): void {
  const fontCfg = FONT_OPTIONS.find((f) => f.id === design.fontId) || FONT_OPTIONS[0];
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 44;
  const maxWidth = pageWidth - margin * 2;
  let y = 48;

  const checkPage = (needed = 24) => {
    if (y + needed > pageHeight - 44) {
      doc.addPage();
      y = 48;
    }
  };

  // Parse hex color to RGB
  const hex = design.accentColor.replace('#', '');
  const r = parseInt(hex.slice(0, 2), 16) || 79;
  const g = parseInt(hex.slice(2, 4), 16) || 70;
  const b = parseInt(hex.slice(4, 6), 16) || 229;

  // Name Header
  doc.setFont(fontCfg.pdfFont, 'bold');
  doc.setFontSize(20);
  doc.setTextColor(15, 23, 42);
  const alignCenter = design.templateId === 'editorial-serif' || design.templateId === 'classic-ats';
  doc.text(resume.fullName || 'Your Name', alignCenter ? pageWidth / 2 : margin, y, {
    align: alignCenter ? 'center' : 'left',
  });
  y += 18;

  if (resume.headline) {
    doc.setFont(fontCfg.pdfFont, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(r, g, b);
    doc.text(resume.headline, alignCenter ? pageWidth / 2 : margin, y, {
      align: alignCenter ? 'center' : 'left',
    });
    y += 15;
  }

  const contacts = [
    resume.email,
    resume.phone,
    resume.location,
    resume.linkedin,
    resume.github,
    resume.website,
  ]
    .filter(Boolean)
    .join('  •  ');
  if (contacts) {
    doc.setFont(fontCfg.pdfFont, 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    const contactLines = doc.splitTextToSize(contacts, maxWidth);
    doc.text(contactLines, alignCenter ? pageWidth / 2 : margin, y, {
      align: alignCenter ? 'center' : 'left',
    });
    y += contactLines.length * 12 + 4;
  }

  doc.setDrawColor(r, g, b);
  doc.setLineWidth(design.templateId === 'clean-executive' ? 2 : 0.8);
  doc.line(margin, y, pageWidth - margin, y);
  y += 16;

  const drawSectionHeading = (title: string) => {
    checkPage(32);
    doc.setFont(fontCfg.pdfFont, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(r, g, b);
    doc.text(title.toUpperCase(), margin, y);
    y += 5;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.6);
    doc.line(margin, y, pageWidth - margin, y);
    y += 13;
  };

  const hidden = new Set(design.hiddenSections || []);
  for (const section of design.sectionOrder) {
    if (hidden.has(section)) continue;
    if (section === 'summary' && resume.summary.trim()) {
      drawSectionHeading('Professional Summary');
      doc.setFont(fontCfg.pdfFont, 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      const lines = doc.splitTextToSize(resume.summary.trim(), maxWidth);
      for (const line of lines) {
        checkPage(14);
        doc.text(line, margin, y);
        y += 13;
      }
      y += 6;
    }

    if (section === 'skills' && resume.skills.length > 0) {
      drawSectionHeading('Technical Skills');
      doc.setFont(fontCfg.pdfFont, 'normal');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      const lines = doc.splitTextToSize(resume.skills.join('  •  '), maxWidth);
      for (const line of lines) {
        checkPage(14);
        doc.text(line, margin, y);
        y += 13;
      }
      y += 6;
    }

    if (section === 'experience' && resume.experience.length > 0) {
      drawSectionHeading('Work Experience');
      for (const exp of resume.experience) {
        checkPage(34);
        doc.setFont(fontCfg.pdfFont, 'bold');
        doc.setFontSize(10);
        doc.setTextColor(15, 23, 42);
        const dateStr = exp.current
          ? `${exp.startDate} – Present`
          : [exp.startDate, exp.endDate].filter(Boolean).join(' – ');
        doc.text(`${exp.role} — ${exp.company}`, margin, y);
        if (dateStr) {
          doc.setFont(fontCfg.pdfFont, 'normal');
          doc.setFontSize(9);
          doc.setTextColor(71, 85, 105);
          doc.text(dateStr, pageWidth - margin, y, { align: 'right' });
        }
        y += 13;
        if (exp.location) {
          doc.setFont(fontCfg.pdfFont, 'italic');
          doc.setFontSize(8.8);
          doc.setTextColor(100, 116, 139);
          doc.text(exp.location, margin, y);
          y += 12;
        }

        doc.setFont(fontCfg.pdfFont, 'normal');
        doc.setFontSize(9.3);
        doc.setTextColor(30, 41, 59);
        for (const bullet of exp.bullets.filter((item) => item.trim())) {
          const bLines = doc.splitTextToSize(`•  ${bullet.trim()}`, maxWidth - 8);
          for (const bl of bLines) {
            checkPage(13);
            doc.text(bl, margin + 6, y);
            y += 12.5;
          }
        }
        y += 6;
      }
    }

    if (section === 'projects' && resume.projects.length > 0) {
      drawSectionHeading('Projects');
      for (const proj of resume.projects) {
        checkPage(28);
        doc.setFont(fontCfg.pdfFont, 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(15, 23, 42);
        doc.text(
          proj.techStack ? `${proj.name} (${proj.techStack})` : proj.name,
          margin,
          y
        );
        y += 13;
        doc.setFont(fontCfg.pdfFont, 'normal');
        doc.setFontSize(9.2);
        doc.setTextColor(30, 41, 59);
        for (const bullet of proj.bullets.filter((item) => item.trim())) {
          const bLines = doc.splitTextToSize(`•  ${bullet.trim()}`, maxWidth - 8);
          for (const bl of bLines) {
            checkPage(13);
            doc.text(bl, margin + 6, y);
            y += 12.5;
          }
        }
        y += 5;
      }
    }

    if (section === 'education' && resume.education.length > 0) {
      drawSectionHeading('Education');
      for (const edu of resume.education) {
        checkPage(26);
        doc.setFont(fontCfg.pdfFont, 'bold');
        doc.setFontSize(9.8);
        doc.setTextColor(15, 23, 42);
        const degText = [edu.degree, edu.field].filter(Boolean).join(' in ');
        doc.text(`${degText || 'Degree'} — ${edu.institution}`, margin, y);
        if (edu.year) {
          doc.setFont(fontCfg.pdfFont, 'normal');
          doc.setFontSize(9);
          doc.setTextColor(71, 85, 105);
          doc.text(edu.year, pageWidth - margin, y, { align: 'right' });
        }
        y += 13;
        if (edu.grade) {
          doc.setFont(fontCfg.pdfFont, 'normal');
          doc.setFontSize(9);
          doc.setTextColor(71, 85, 105);
          doc.text(`Grade: ${edu.grade}`, margin, y);
          y += 12;
        }
        y += 4;
      }
    }

    if (section === 'certifications' && resume.certifications.length > 0) {
      drawSectionHeading('Certifications');
      doc.setFont(fontCfg.pdfFont, 'normal');
      doc.setFontSize(9.3);
      doc.setTextColor(30, 41, 59);
      for (const cert of resume.certifications.filter((c) => c.trim())) {
        checkPage(14);
        doc.text(`•  ${cert.trim()}`, margin + 6, y);
        y += 13;
      }
      y += 4;
    }
  }

  const safeFile = (resume.fullName || 'Resume').replace(/[^a-z0-9]+/gi, '_');
  doc.save(`${safeFile}_Resume.pdf`);
}

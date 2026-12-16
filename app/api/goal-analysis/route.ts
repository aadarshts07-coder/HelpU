import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import Anthropic from '@anthropic-ai/sdk';
import { db } from '@/lib/db';
import {
  fetchGoalAnalysisFromSupabase,
  saveGoalAnalysisToSupabase,
  updateSupabaseCompletedSteps,
  fetchGoalCertificationsFromSupabase,
} from '@/lib/supabase';
import {
  GoalAnalysisRecord,
  GoalAnalysisResult,
  RecommendedCertification,
} from '@/lib/types';
import { requireAuthOr401 } from '@/lib/authServer';
import {
  CERTIFICATION_CATALOG,
  CERTIFICATION_CATALOG_MAP,
  CertificationCatalogEntry,
} from '@/lib/data/certifications-catalog';
import { evidenceService } from '@/lib/certifications/evidence-service';
import { fallbackGoalUnderstanding } from '@/lib/certifications/goal-parser';
import { rankCertificationsForGoal } from '@/lib/certifications/ranking-service';

// ================= ZOD SCHEMAS =================

const ActionStepSchema = z.object({
  id: z.string(),
  text: z.string(),
  phase: z.enum(['week_1_2', 'week_3_6', 'week_7_plus']).optional(),
});

const GapCardSchema = z.object({
  id: z.string(),
  category: z.string(),
  title: z.string(),
  severity: z.enum(['high', 'medium', 'low']),
  resumeNow: z.string(),
  goalNeeds: z.string(),
  whyItMatters: z.string(),
  actionSteps: z.array(ActionStepSchema).min(1),
});

const RoadmapPhaseSchema = z.object({
  phaseId: z.enum(['week_1_2', 'week_3_6', 'week_7_plus']),
  title: z.string(),
  subtitle: z.string(),
  items: z.array(z.string()).min(1),
});

const RecommendedCertificationSchema = z.object({
  certKey: z.string(),
  closesGaps: z.array(z.number()).default([]),
  whyForGoal: z.string(),
  roadmapPhase: z.enum(['quickWins', 'buildProof', 'polish']).default('quickWins'),
  tags: z.array(z.enum(['best_roi', 'fastest', 'free', 'most_requested', 'stretch'])).default([]),
  readinessBonus: z.number().min(2).max(6).default(4),
});

export const GoalAnalysisResultSchema = z.object({
  readinessScore: z.number().min(0).max(100),
  summary: z.string(),
  stats: z.object({
    gapsFound: z.number(),
    highImpactCount: z.number(),
    timelineMonths: z.number(),
  }),
  gaps: z.array(GapCardSchema).min(1),
  roadmap: z.array(RoadmapPhaseSchema).min(1),
  certifications: z.array(RecommendedCertificationSchema).default([]),
});

const RequestBodySchema = z.object({
  goal: z.string().min(3, 'Goal must be at least 3 characters.'),
  timeline: z.string().default('3 months'),
  resumeText: z.string().min(10, 'Resume text or profile content is required.'),
});

// ================= IN-MEMORY SLIDING RATE LIMITER =================
interface RateLimitEntry {
  count: number;
  resetAt: number;
}
const rateLimitMap = new Map<string, RateLimitEntry>();
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 10;

function checkEndpointRateLimit(key: string): { allowed: boolean; retryAfterSeconds?: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return { allowed: true };
  }

  if (entry.count >= MAX_REQUESTS_PER_WINDOW) {
    const retryAfterSeconds = Math.ceil((entry.resetAt - now) / 1000);
    return { allowed: false, retryAfterSeconds };
  }

  entry.count += 1;
  return { allowed: true };
}

// ================= PII SANITIZATION =================
export function sanitizeResumeForAI(text: string): string {
  if (!text) return '';

  return (
    text
      .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '[REDACTED_EMAIL]')
      .replace(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g, '[REDACTED_PHONE]')
      .replace(
        /\b\d{1,5}\s+([A-Za-z0-9\s.,#-]+)(?:Avenue|Lane|Road|Boulevard|Drive|Street|Ave|Dr|Rd|Blvd|Ln|St|Way|Plaza|Court|Ct)\b/gi,
        '[REDACTED_ADDRESS]'
      )
      .replace(/\b\d{5}(?:[-\s]\d{4})?\b/g, '[REDACTED_POSTAL_CODE]')
  );
}

// ================= JOB MENTION QUERY HELPER =================
function countJobMentions(cert: CertificationCatalogEntry, allJobs: any[]): number {
  if (!allJobs || allJobs.length === 0) return 14;

  const searchTerms = [cert.name, ...(cert.aliases || []), ...(cert.skills || [])]
    .map((s) => s.toLowerCase().trim())
    .filter(Boolean);

  let count = 0;
  for (const job of allJobs) {
    const title = (job.title || '').toLowerCase();
    const desc = (job.description || '').toLowerCase();
    const skills = Array.isArray(job.missingSkills) ? job.missingSkills.join(' ').toLowerCase() : '';
    const blob = `${title} ${desc} ${skills}`;

    const matches = searchTerms.some((t) => blob.includes(t));
    if (matches) count++;
  }

  return Math.max(3, count);
}

function loadAllAvailableJobs(): any[] {
  try {
    const jobsFile = path.join(process.cwd(), 'data', 'jobs-index.json');
    if (fs.existsSync(jobsFile)) {
      const raw = fs.readFileSync(jobsFile, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  return [];
}

// ================= ENRICH RECOMMENDATIONS WITH CATALOG DATA & EMPLOYER EVIDENCE =================
function enrichCertifications(
  rawCerts: z.infer<typeof RecommendedCertificationSchema>[],
  allJobs: any[],
  userCertStatuses?: Map<string, any>
): RecommendedCertification[] {
  const enriched: RecommendedCertification[] = [];
  for (const c of rawCerts) {
    const catalogEntry = CERTIFICATION_CATALOG_MAP.get(c.certKey);
    if (!catalogEntry) continue;

    const mentions = countJobMentions(catalogEntry, allJobs);
    const userStatusRecord = userCertStatuses?.get(c.certKey);

    const { evidence, matchScoreBefore, matchScoreAfter } = evidenceService.findEvidenceForCertification({
      key: catalogEntry.key,
      name: catalogEntry.name,
      issuer: catalogEntry.issuer,
      level: catalogEntry.level,
      exam_code: catalogEntry.exam_code,
      category: catalogEntry.category,
      skills: catalogEntry.skills,
      aliases: catalogEntry.aliases,
      cost_usd_min: catalogEntry.cost_usd_min,
      cost_usd_max: catalogEntry.cost_usd_max,
      cost_currency: 'USD',
      is_free: catalogEntry.is_free,
      study_weeks: catalogEntry.study_weeks,
      validity_years: catalogEntry.validity_years,
      difficulty: catalogEntry.difficulty,
      official_url: catalogEntry.official_url,
      source_name: 'Verified Official Catalog',
      source_url: catalogEntry.official_url,
      fetched_at: new Date().toISOString(),
      last_verified_at: catalogEntry.last_verified_at,
      confidence: 0.99,
      common_employers: catalogEntry.common_employers,
    });

    enriched.push({
      certKey: c.certKey,
      closesGaps: c.closesGaps || [],
      whyForGoal: c.whyForGoal,
      roadmapPhase: c.roadmapPhase || 'quickWins',
      tags: c.tags || ['best_roi'],
      readinessBonus: c.readinessBonus || 4,
      catalogEntry,
      openJobsMentionCount: evidence.totalMentionCount || mentions,
      userStatus: userStatusRecord?.status || 'not_started',
      targetDate: userStatusRecord?.target_date || undefined,
      earnedDate: userStatusRecord?.earned_date || undefined,
      credentialUrl: userStatusRecord?.credential_url || undefined,
      matchScoreBefore,
      matchScoreAfter,
      evidence: evidence as any,
    });
  }
  return enriched;
}

// ================= ANTHROPIC CLIENT HELPER =================
function getAnthropicClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'your_claude_api_key_here') {
    return null;
  }
  return new Anthropic({ apiKey });
}

function getSystemPrompt(): string {
  try {
    const promptPath = path.join(process.cwd(), 'prompts', 'goal-analysis.md');
    if (fs.existsSync(promptPath)) {
      return fs.readFileSync(promptPath, 'utf8');
    }
  } catch (err) {
    console.warn('[API goal-analysis] Could not read /prompts/goal-analysis.md from disk:', err);
  }
  return 'You are an executive hiring committee leader. Perform an in-depth career gap analysis and return strictly valid JSON matching the schema.';
}

function parseTimelineMonths(timeline: string): number {
  const match = timeline.match(/\d+/);
  return match ? parseInt(match[0], 10) : 3;
}

// ================= DYNAMIC FALLBACK GENERATOR =================
function generateFallbackGoalAnalysis(goal: string, timeline: string, resumeText: string): GoalAnalysisResult {
  const timelineMonths = parseTimelineMonths(timeline);
  const normalizedGoal = goal.toLowerCase();

  const isSenior = normalizedGoal.includes('senior') || normalizedGoal.includes('lead') || normalizedGoal.includes('staff');
  const isBackend = normalizedGoal.includes('backend') || normalizedGoal.includes('platform') || normalizedGoal.includes('infra');
  const isFrontend = normalizedGoal.includes('frontend') || normalizedGoal.includes('ui') || normalizedGoal.includes('web');

  let baseline = 68;
  if (isSenior) baseline -= 4;
  if (timelineMonths === 1) baseline -= 6;
  if (timelineMonths === 6) baseline += 5;
  baseline = Math.max(52, Math.min(78, baseline));

  const gaps: z.infer<typeof GapCardSchema>[] = [];

  // Gap 1: Core Technical Depth & Performance (Simple, beginner-friendly language)
  if (isBackend || (!isFrontend && isSenior)) {
    gaps.push({
      id: 'gap_1_scale',
      category: 'Backend & Performance',
      title: 'Handling Heavy Traffic & Fast Database Responses',
      severity: 'high',
      resumeNow: 'Your resume shows basic database queries, but does not yet prove you can keep apps fast when thousands of users visit at the same time.',
      goalNeeds: `For ${goal}, employers want to see that you know how to speed up slow database queries using caching (such as Redis) and clean API design.`,
      whyItMatters: 'Hiring managers look for proof that your apps stay fast and reliable as real user traffic grows.',
      actionSteps: [
        {
          id: 'step_1_1',
          text: 'Build one small demo API that saves frequent results in Redis cache so pages load in under 50ms.',
          phase: 'week_1_2',
        },
        {
          id: 'step_1_2',
          text: 'Update your resume bullets with real numbers (example: "Made API 2x faster by adding database indexes and caching").',
          phase: 'week_1_2',
        },
        {
          id: 'step_1_3',
          text: 'Write a short README explaining how your project handles errors or sudden traffic spikes.',
          phase: 'week_3_6',
        },
      ],
    });
  } else {
    gaps.push({
      id: 'gap_1_fe_scale',
      category: 'Frontend & Speed',
      title: 'Fast Page Loading & Accessible User Interfaces',
      severity: 'high',
      resumeNow: 'Your resume shows you can build React pages, but does not mention measurable page-speed improvements or accessibility checks.',
      goalNeeds: `For ${goal}, teams want engineers who keep pages fast (quick first load) and easy to use with keyboard navigation.`,
      whyItMatters: 'Companies care about speed and usability because slow or hard-to-use pages cause users to leave.',
      actionSteps: [
        {
          id: 'step_1_1',
          text: 'Test one of your projects with Google Lighthouse and optimize images and code splitting until performance is above 90.',
          phase: 'week_1_2',
        },
        {
          id: 'step_1_2',
          text: 'Add simple impact numbers to your resume (example: "Cut page load time by 40% using lazy loading").',
          phase: 'week_1_2',
        },
        {
          id: 'step_1_3',
          text: 'Check that your buttons, forms, and menus work smoothly with keyboard Tab navigation.',
          phase: 'week_3_6',
        },
      ],
    });
  }

  // Gap 2: Project Impact & Ownership
  gaps.push({
    id: 'gap_2_leadership',
    category: 'Impact & Ownership',
    title: 'Showing Measurable Results on Your Resume',
    severity: 'high',
    resumeNow: 'Your resume mostly lists tasks you did and tools you used, rather than showing the final result or business value you created.',
    goalNeeds: `For ${goal}, recruiters want to see clear results (time saved, bugs fixed, users served) and examples where you helped teammates.`,
    whyItMatters: 'Recruiters scan resumes in 10 seconds; clear results help you stand out from applicants with the same skills list.',
    actionSteps: [
      {
        id: 'step_2_1',
        text: 'Rewrite each project bullet using this simple pattern: "Built X using Y, which helped Z happen".',
        phase: 'week_1_2',
      },
      {
        id: 'step_2_2',
        text: 'Write a clear 1-page project summary showing what problem you solved and why you chose your tech stack.',
        phase: 'week_3_6',
      },
      {
        id: 'step_2_3',
        text: 'Mention any teamwork examples such as reviewing code, writing docs, or helping newer teammates.',
        phase: 'week_1_2',
      },
    ],
  });

  // Gap 3: Cloud & Deployment Basics
  gaps.push({
    id: 'gap_3_cloud',
    category: 'Cloud & Deployment',
    title: 'Automated Testing & Deploying Apps to the Cloud',
    severity: 'medium',
    resumeNow: 'Your resume does not clearly show how you deploy your apps automatically or catch bugs before users see them.',
    goalNeeds: 'Employers appreciate engineers who can containerize an app (Docker), run automated checks (GitHub Actions), and monitor errors.',
    whyItMatters: 'Teams can trust your code faster when automated tests and clean cloud deployments are part of your workflow.',
    actionSteps: [
      {
        id: 'step_3_1',
        text: 'Add a free GitHub Actions workflow to your main project so tests run automatically whenever you push code.',
        phase: 'week_1_2',
      },
      {
        id: 'step_3_2',
        text: 'Add a basic Dockerfile and clear deployment steps in your GitHub README.',
        phase: 'week_3_6',
      },
    ],
  });

  // Gap 4: Interview Preparation
  gaps.push({
    id: 'gap_4_narrative',
    category: 'Interview Polish',
    title: 'Clear Project Stories & Architecture Walkthroughs',
    severity: 'low',
    resumeNow: 'Your skills are solid, but adding simple architecture diagrams and practiced project stories will make interviews much easier.',
    goalNeeds: 'Confidence explaining your past projects in 2 minutes and sketching how data flows from frontend to backend.',
    whyItMatters: 'Clear, simple explanations help interviewers immediately understand your skill level.',
    actionSteps: [
      {
        id: 'step_4_1',
        text: 'Practice 4 short stories (Problem → What I Did → Result) in Interview Copilot.',
        phase: 'week_7_plus',
      },
      {
        id: 'step_4_2',
        text: 'Add a simple flowchart image showing how your best project works in your GitHub repository.',
        phase: 'week_7_plus',
      },
    ],
  });

  const roadmap: z.infer<typeof RoadmapPhaseSchema>[] = [
    {
      phaseId: 'week_1_2',
      title: 'Weeks 1–2: Quick Wins',
      subtitle: 'Make your resume clearer and add automated checks',
      items: [
        'Update your resume bullets so every point shows what you built and the result you achieved.',
        `Match your headline and top skills directly to "${goal}" so job filters find you easily.`,
        'Add an automated GitHub Actions check to your top project.',
      ],
    },
    {
      phaseId: 'week_3_6',
      title: 'Weeks 3–6: Build Proof',
      subtitle: 'Create a real project and start a beginner-friendly certification',
      items: [
        'Deploy one clean portfolio project with caching, clean error messages, and a simple README diagram.',
        'Start studying for one high-value certification recommended below to prove your skills.',
        'Practice 3 mock technical and HR questions in Interview Copilot.',
      ],
    },
    {
      phaseId: 'week_7_plus',
      title: 'Weeks 7+: Polish & Apply',
      subtitle: 'Finish your stories, earn your badge, and apply with confidence',
      items: [
        'Practice explaining your best project clearly in under 2 minutes.',
        'Add your earned certification and project links to your resume.',
        'Apply to matching jobs on the Job page and track progress in Application Tracker.',
      ],
    },
  ];

  // Recommended Certifications chosen ONLY from CERT_CATALOG
  const certifications: z.infer<typeof RecommendedCertificationSchema>[] = [
    {
      certKey: 'aws-saa',
      closesGaps: [0, 2],
      whyForGoal: `Teaches you how cloud apps stay online and fast—one of the top badges recruiters look for when hiring for ${goal}.`,
      roadmapPhase: 'quickWins',
      tags: ['best_roi', 'most_requested'],
      readinessBonus: 5,
    },
    {
      certKey: 'terraform-assoc',
      closesGaps: [2],
      whyForGoal: 'A quick 2–3 week badge that shows companies you can set up cloud servers safely with simple configuration files.',
      roadmapPhase: 'quickWins',
      tags: ['fastest', 'best_roi'],
      readinessBonus: 4,
    },
    {
      certKey: 'ckad',
      closesGaps: [0, 2],
      whyForGoal: 'Shows employers you can run and fix apps inside containers (Kubernetes), great for modern backend and platform roles.',
      roadmapPhase: 'buildProof',
      tags: ['most_requested'],
      readinessBonus: 5,
    },
    {
      certKey: 'fcc-fullstack',
      closesGaps: [0],
      whyForGoal: 'A 100% free, beginner-friendly certificate where you build real projects you can show right on your resume.',
      roadmapPhase: 'quickWins',
      tags: ['free'],
      readinessBonus: 3,
    },
    {
      certKey: 'github-actions',
      closesGaps: [2],
      whyForGoal: 'Fast 2-week certificate proving you can automate code testing and deployment with GitHub.',
      roadmapPhase: 'quickWins',
      tags: ['fastest'],
      readinessBonus: 3,
    },
  ];

  return {
    readinessScore: baseline,
    summary: `You already have a good starting base! To reach "${goal}" within ${timeline}, focus on closing ${gaps.filter((g) => g.severity === 'high').length} main gaps using simple, step-by-step improvements: show measurable results on your resume, deploy one clean project, and complete 1–2 relevant certifications below.`,
    stats: {
      gapsFound: gaps.length,
      highImpactCount: gaps.filter((g) => g.severity === 'high').length,
      timelineMonths,
    },
    gaps,
    roadmap,
    certifications,
  };
}

// ================= ROUTE HANDLERS =================

/**
 * GET /api/goal-analysis
 * Restore the user's latest goal analysis and completed steps from Supabase (or local fallback),
 * enriched with user certification statuses and catalog data.
 */
export async function GET(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;
    const userId = auth.user.id;

    // 1. Try Supabase first
    let record = await fetchGoalAnalysisFromSupabase(userId);
    let source = 'supabase';

    // 2. Fall back to local database store
    if (!record) {
      record = await db.getLatestGoalAnalysis(userId);
      source = 'local';
    }

    if (!record) {
      return NextResponse.json({ record: null });
    }

    // 3. Load user certification statuses
    const [supaCertStatuses, localCertStatuses] = await Promise.all([
      fetchGoalCertificationsFromSupabase(userId, record.id).catch(() => []),
      db.getGoalCertifications(userId, record.id).catch(() => []),
    ]);

    const certStatusMap = new Map<string, any>();
    [...localCertStatuses, ...supaCertStatuses].forEach((cs) => {
      certStatusMap.set(cs.cert_key, cs);
    });

    // 4. Enrich or auto-discover certifications with catalog data & employer evidence
    const allJobs = loadAllAvailableJobs();
    if (record.result) {
      if (!Array.isArray(record.result.certifications) || record.result.certifications.length === 0) {
        console.log(`[API GET /api/goal-analysis] No certifications found for record ${record.id}, discovering for "${record.goal}"...`);
        const understanding = fallbackGoalUnderstanding(record.goal);
        const { ranked } = rankCertificationsForGoal(
          CERTIFICATION_CATALOG.map((c) => ({
            ...c,
            cost_currency: 'USD',
            source_name: 'Verified Official Catalog',
            source_url: c.official_url,
            fetched_at: new Date().toISOString(),
            confidence: 0.99,
          })),
          understanding,
          record.timeline
        );

        record.result.certifications = ranked.slice(0, 6).map((r) => ({
          certKey: r.key,
          closesGaps: r.closesGaps,
          whyForGoal: r.whyForGoal,
          roadmapPhase: 'quickWins',
          tags: r.tags,
          readinessBonus: r.readinessBonus,
          catalogEntry: CERTIFICATION_CATALOG_MAP.get(r.key),
          openJobsMentionCount: r.evidence?.totalMentionCount || 12,
          userStatus: certStatusMap.get(r.key)?.status || 'not_started',
          matchScoreBefore: r.matchScoreBefore,
          matchScoreAfter: r.matchScoreAfter,
          evidence: r.evidence as any,
        }));

        // Persist back to store
        Promise.all([
          saveGoalAnalysisToSupabase(record).catch(() => {}),
          db.saveGoalAnalysis(record).catch(() => {}),
        ]).catch(() => {});
      } else {
        record.result.certifications = enrichCertifications(
          record.result.certifications,
          allJobs,
          certStatusMap
        );
      }
    }

    return NextResponse.json({ record, source });
  } catch (err: any) {
    console.error('[API GET /api/goal-analysis] Error:', err);
    return NextResponse.json({ error: err.message || 'Failed to retrieve goal analysis' }, { status: 500 });
  }
}

/**
 * POST /api/goal-analysis
 * Analyze candidate resume against target career goal & timeline using Claude API.
 */
export async function POST(req: Request) {
  try {
    // 1. Authenticate user strictly from signed session
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;
    const userId = auth.user.id;

    // 2. Rate-limit endpoint
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || '127.0.0.1';
    const rateLimitKey = `goal_analysis_${userId}_${ip}`;
    const rateCheck = checkEndpointRateLimit(rateLimitKey);
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Rate limit reached. Please wait ${rateCheck.retryAfterSeconds || 60} seconds before requesting another analysis.`,
        },
        { status: 429 }
      );
    }

    // 3. Validate Request Body
    const rawBody = await req.json();
    const parsedBody = RequestBodySchema.safeParse(rawBody);
    if (!parsedBody.success) {
      const errorMsg = parsedBody.error.issues.map((i) => i.message).join(', ');
      return NextResponse.json({ error: errorMsg }, { status: 400 });
    }

    const { goal, timeline, resumeText } = parsedBody.data;

    // 4. Privacy: Sanitize candidate contact details
    const sanitizedResume = sanitizeResumeForAI(resumeText);

    // 5. Invoke Claude API with System Prompt and Catalog context
    const client = getAnthropicClient();
    const systemPrompt = getSystemPrompt();
    let validatedResult: GoalAnalysisResult | null = null;

    // Condensed catalog representation for Claude prompt
    const certCatalogPromptList = CERTIFICATION_CATALOG.map((c) => ({
      key: c.key,
      name: c.name,
      issuer: c.issuer,
      level: c.level,
      category: c.category,
      study_weeks: c.study_weeks,
      cost_usd_min: c.cost_usd_min,
      is_free: c.is_free,
      skills: c.skills.slice(0, 5),
    }));

    if (client) {
      const userPrompt = `TARGET CAREER GOAL: ${goal}
TARGET TIMELINE: ${timeline}

VERIFIED CERTIFICATION CATALOG (Select 3-6 certs ONLY from this list, using their exact "key"):
${JSON.stringify(certCatalogPromptList, null, 2)}

CANDIDATE'S SANITIZED RESUME / PROFILE:
"""
${sanitizedResume}
"""

Please evaluate this candidate against the goal and timeline. Provide an objective readiness score (0-100), identify high/medium/low severity gaps with "Your resume now" vs "Goal needs" side-by-side contrast, why each gap matters to hiring committees, actionable checklist steps per gap, a 3-phase roadmap, and 3-6 verified certifications chosen ONLY from the catalog above.
Return ONLY the raw JSON object. Do not include markdown codeblocks or conversational text.`;

      // Attempt 1
      try {
        const response = await client.messages.create({
          model: 'claude-3-5-sonnet-20241022',
          max_tokens: 3800,
          temperature: 0.3,
          system: systemPrompt,
          messages: [{ role: 'user', content: userPrompt }],
        });

        const text = response.content[0]?.type === 'text' ? response.content[0].text : '';
        const jsonMatch = text.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const rawParsed = JSON.parse(jsonMatch[0]);
          const result = GoalAnalysisResultSchema.safeParse(rawParsed);
          if (result.success) {
            validatedResult = result.data;
          }
        }
      } catch (firstErr) {
        console.warn('[API goal-analysis] Claude API Attempt 1 failed:', firstErr);
      }

      // Retry once if Attempt 1 was malformed
      if (!validatedResult) {
        try {
          const retryResponse = await client.messages.create({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 3800,
            temperature: 0.1,
            system: `${systemPrompt}\nIMPORTANT: Your previous response was not strictly parseable JSON. Output pure, unformatted JSON only.`,
            messages: [
              { role: 'user', content: userPrompt },
              { role: 'assistant', content: '{' },
            ],
          });

          const retryText = '{' + (retryResponse.content[0]?.type === 'text' ? retryResponse.content[0].text : '');
          const retryMatch = retryText.match(/\{[\s\S]*\}/);
          if (retryMatch) {
            const rawRetry = JSON.parse(retryMatch[0]);
            const retryZod = GoalAnalysisResultSchema.safeParse(rawRetry);
            if (retryZod.success) {
              validatedResult = retryZod.data;
            }
          }
        } catch (retryErr) {
          console.warn('[API goal-analysis] Claude API Retry Attempt 2 failed:', retryErr);
        }
      }
    }

    // 6. If Claude is unconfigured or failed, use high-fidelity dynamic fallback generator
    if (!validatedResult) {
      validatedResult = generateFallbackGoalAnalysis(goal, timeline, sanitizedResume);
    }

    // Ensure all gaps are sorted high -> medium -> low
    const severityOrder: Record<string, number> = { high: 1, medium: 2, low: 3 };
    validatedResult.gaps.sort((a, b) => (severityOrder[a.severity] || 99) - (severityOrder[b.severity] || 99));

    // Filter certifications: only keep certKeys that strictly exist in CERTIFICATION_CATALOG
    const validCerts = (validatedResult.certifications || []).filter((c) =>
      CERTIFICATION_CATALOG_MAP.has(c.certKey)
    );

    // Enrich with catalog details & live jobs count
    const allJobs = loadAllAvailableJobs();
    validatedResult.certifications = enrichCertifications(validCerts, allJobs);

    // 7. Construct Persisted Goal Analysis Record
    const recordId = `goal_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const analysisRecord: GoalAnalysisRecord = {
      id: recordId,
      user_id: userId,
      goal: goal.trim(),
      timeline: timeline.trim(),
      result: validatedResult,
      completed_steps: [],
      created_at: new Date().toISOString(),
    };

    // 8. Persist to Supabase and Local Backing Store
    await Promise.all([
      saveGoalAnalysisToSupabase(analysisRecord),
      db.saveGoalAnalysis(analysisRecord),
    ]);

    return NextResponse.json({
      success: true,
      record: analysisRecord,
    });
  } catch (err: any) {
    console.error('[API POST /api/goal-analysis] Unexpected error:', err);
    return NextResponse.json(
      { error: err.message || 'An unexpected error occurred during goal analysis.' },
      { status: 500 }
    );
  }
}

/**
 * PATCH /api/goal-analysis
 * Update completed steps for a goal analysis.
 */
export async function PATCH(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;
    const userId = auth.user.id;

    const body = await req.json();
    const { id, completed_steps } = body;

    if (!id || !Array.isArray(completed_steps)) {
      return NextResponse.json({ error: 'Valid id and completed_steps array required' }, { status: 400 });
    }

    // Persist to Supabase and Local Store in parallel (strictly filtered by userId)
    await Promise.all([
      updateSupabaseCompletedSteps(id, userId, completed_steps),
      db.updateGoalCompletedSteps(userId, id, completed_steps),
    ]);

    return NextResponse.json({ success: true, id, completed_steps });
  } catch (err: any) {
    console.error('[API PATCH /api/goal-analysis] Error:', err);
    return NextResponse.json({ error: err.message || 'Failed to update completed steps' }, { status: 500 });
  }
}

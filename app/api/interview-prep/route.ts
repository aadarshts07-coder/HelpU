import { NextResponse } from 'next/server';
import Anthropic from '@anthropic-ai/sdk';
import { requireAuthOr401 } from '@/lib/authServer';
import { getEffectiveCandidateProfile } from '@/lib/activeCandidateProfile';

function getAnthropicClient(): Anthropic | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey || apiKey.trim() === '' || apiKey === 'your_claude_api_key_here') {
    return null;
  }
  return new Anthropic({ apiKey });
}

export interface InterviewQuestion {
  id: string;
  category: 'Technical' | 'Behavioral (STAR)' | 'Scenario & Problem-Solving' | 'Culture & Values' | 'Reverse Interview';
  question: string;
  framework: string;
  keyTalkingPoints: string[];
  sampleModelAnswer: string;
  pitfallsToAvoid: string[];
}

function buildResumeContextSummary(profile: Awaited<ReturnType<typeof getEffectiveCandidateProfile>>): string {
  const topSkills = profile.skills.slice(0, 10).map((s) => s.name).join(', ') || 'General engineering';
  const latestRole = profile.experience[0]
    ? `${profile.experience[0].position} at ${profile.experience[0].company}`
    : profile.targetJobTitles[0] || 'Software Engineer';
  const topProject = profile.projects[0]?.title ? `Project: ${profile.projects[0].title}` : '';
  return `Role background: ${latestRole}. Skills: ${topSkills}. ${topProject}`.trim();
}

function evaluateLocallyWithMistakeDetection(params: {
  question: string;
  questionCategory?: string;
  keyTalkingPoints?: string[];
  sampleModelAnswer?: string;
  userResponse: string;
  jobTitle: string;
  company: string;
  profile: Awaited<ReturnType<typeof getEffectiveCandidateProfile>>;
}) {
  const { question, questionCategory = '', keyTalkingPoints = [], sampleModelAnswer = '', userResponse, jobTitle, company, profile } = params;
  const trimmed = userResponse.trim();
  const lower = trimmed.toLowerCase();
  const qLower = question.toLowerCase();
  const words = trimmed.split(/\s+/).filter(Boolean);
  const topSkills = profile.skills.slice(0, 5).map((s) => s.name);
  const resumeRole = profile.experience[0]?.position || profile.targetJobTitles[0] || jobTitle;
  const resumeCompany = profile.experience[0]?.company || 'my previous project';

  const mistakes: string[] = [];

  // 1. Detect explicit "I don't know" / refusal / filler
  if (/\b(don'?t know|dont know|no idea|not sure|idk|guess|random|nothing|skip|idk)\b/i.test(lower)) {
    mistakes.push('You stated uncertainty or admitted not knowing without offering a structured troubleshooting or reasoning approach.');
  }

  // 2. Detect glaring technical mismatch (e.g. CSS styling for backend/DB/architecture question, etc.)
  const asksAboutBackendScale = /\b(architect|scale|database|cache|latency|availability|migrating|legacy|service|api)\b/i.test(qLower);
  const mentionsFrontendStylingOnly = /\b(background-color|font-size|css|margin|padding|alert\()\b/i.test(lower);
  if (asksAboutBackendScale && mentionsFrontendStylingOnly) {
    mistakes.push(
      'Incorrect technical layer: UI styling/debugging syntax (CSS properties or browser alert()) does not solve backend scalability, database bottlenecks, or system architecture problems.'
    );
  }

  // 3. Check keyword overlap against question & key talking points
  const referenceWords = `${question} ${keyTalkingPoints.join(' ')} ${questionCategory}`
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !['what', 'would', 'about', 'with', 'that', 'this', 'your', 'from', 'when', 'were', 'how', 'time', 'tell', 'have'].includes(w));
  const uniqueRef = Array.from(new Set(referenceWords));
  const hitCount = uniqueRef.filter((w) => lower.includes(w)).length;
  const overlapRatio = uniqueRef.length > 0 ? hitCount / Math.min(uniqueRef.length, 8) : 0;

  if (words.length < 20) {
    mistakes.push(`Too brief (${words.length} words). Interviewers expect a complete 60–150 word explanation with context, concrete steps, and outcome.`);
  }
  if (overlapRatio < 0.15) {
    mistakes.push('Off-topic or missing core concepts: your answer did not address the main concepts asked in this question.');
  }
  if (!/\d+/.test(trimmed) && !/\b(metric|latency|percent|users|ms|seconds|reduced|improved|delivered)\b/i.test(lower)) {
    mistakes.push('Missing measurable impact or metrics (numbers, time saved, error reduction, or latency gains).');
  }
  if (/behavioral|star/i.test(questionCategory) && !/\b(situation|project|team|action|i led|i built|i fixed|result|outcome)\b/i.test(lower)) {
    mistakes.push('Did not follow the STAR structure (Situation → Task → Action → Result) highlighting what YOU personally did.');
  }

  // Compute honest score
  let score = 78;
  if (asksAboutBackendScale && mentionsFrontendStylingOnly) score -= 42;
  if (/\b(don'?t know|dont know|no idea|idk)\b/i.test(lower)) score -= 35;
  if (words.length < 15) score -= 30;
  else if (words.length < 30) score -= 12;
  if (overlapRatio < 0.15) score -= 22;
  else if (overlapRatio >= 0.45) score += 8;
  if (/\d+/.test(trimmed)) score += 6;
  if (mistakes.length === 0) score = Math.max(score, 84);
  score = Math.max(12, Math.min(95, score));

  const skillsStr = topSkills.length > 0 ? topSkills.join(', ') : 'TypeScript, React, Node.js, PostgreSQL';
  const improvedFallback =
    sampleModelAnswer && sampleModelAnswer.trim().length > 20
      ? `${sampleModelAnswer} Drawing from my hands-on work as a ${resumeRole} (${resumeCompany}) with ${skillsStr}, I would apply these exact steps carefully for ${company}.`
      : `In my experience as a ${resumeRole} working with ${skillsStr}, I approach this systematically: first clarifying constraints, executing incrementally with measurable metrics, and validating reliability in production for ${company}.`;

  const howToAnswer =
    /behavioral|star/i.test(questionCategory)
      ? 'Follow the STAR formula in 4 short parts: (1) Situation: 1–2 sentences setting context; (2) Task: what problem you owned; (3) Action: the specific technical steps YOU took; (4) Result: measurable outcome (time saved, latency reduced, or delivery achieved).'
      : /technical|scenario/i.test(questionCategory)
        ? 'Use the 4-step engineering answer method: (1) Clarify requirements and traffic/scale limits; (2) Propose a simple architecture from client to database; (3) Add caching, queues, or safe rollout strategies; (4) Call out bottlenecks, monitoring, and trade-offs.'
        : 'Keep your answer focused on ownership, collaboration, and real examples from your resume rather than generic statements.';

  const strengths: string[] = [];
  if (words.length >= 25 && overlapRatio >= 0.2) strengths.push('Attempted a structured explanation with relevant terms.');
  if (/\d+/.test(trimmed)) strengths.push('Included concrete numbers or measurable details.');
  if (topSkills.some((sk) => lower.includes(sk.toLowerCase()))) strengths.push('Referenced real skills from your resume.');
  if (strengths.length === 0) strengths.push('You submitted a practice attempt so we can spot gaps early before the real interview.');

  const feedback =
    score < 50
      ? `Needs major improvement (${score}/100): your answer has critical technical or structural gaps for "${jobTitle}" at ${company}. Review the mistakes below and study the corrected answer.`
      : score < 75
        ? `Decent start (${score}/100), though important details or metrics are missing. Tightening structure will raise your pass odds at ${company}.`
        : `Strong answer (${score}/100) aligned with what ${company} hiring panels expect for ${jobTitle}.`;

  const tipsToCrack = [
    `Mention concrete work from your resume (${resumeRole}${topSkills[0] ? ` using ${topSkills[0]}` : ''}) instead of abstract theory.`,
    keyTalkingPoints[0] ? `Be sure to hit: "${keyTalkingPoints[0]}".` : `Always connect engineering choices to user latency, reliability, or cost.`,
    `Pause 5 seconds before speaking to outline Situation → Action → Result (or Requirements → Design → Trade-offs).`,
  ];

  return {
    score,
    feedback,
    mistakes,
    correctedAnswer: improvedFallback,
    suggestedPolish: improvedFallback,
    howToAnswer,
    tipsToCrack,
    strengths,
    areasForImprovement: mistakes.length > 0 ? mistakes : ['Add an extra production trade-off or metric to push past 90/100.'],
  };
}

export async function POST(req: Request) {
  try {
    const { auth, errorResponse } = await requireAuthOr401(req);
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const {
      mode = 'generate',
      jobTitle = 'Software Engineer',
      company = 'Technology Company',
      jobDescription = '',
      question = '',
      questionCategory = '',
      keyTalkingPoints = [],
      sampleModelAnswer = '',
      userResponse = '',
    } = body;

    const profile = await getEffectiveCandidateProfile(auth.user.id);
    const resumeContext = buildResumeContextSummary(profile);
    const client = getAnthropicClient();

    // MODE 1: Evaluate candidate response (strictly checks mistakes + gives corrected answer + how-to + score + tips)
    if (mode === 'evaluate') {
      if (client) {
        try {
          const evalPrompt = `You are a Principal Engineering Hiring Manager at ${company}.
Evaluate the candidate's interview response honestly for the role of "${jobTitle}" at "${company}".
Candidate Resume Summary: ${resumeContext}
Job Description Context: ${jobDescription || `${jobTitle} at ${company}`}

Interview Question (${questionCategory}): "${question}"
Candidate's Response: "${userResponse}"

Be honest and strict: if the candidate wrote "I don't know", gave a factually wrong technical answer, or missed the question, score it LOW (10-40) and explain every mistake clearly.
Provide:
1. score (0-100)
2. feedback (2 clear, direct sentences)
3. mistakes (array of exact factual, structural, or missing-concept mistakes; empty only if genuinely strong)
4. correctedAnswer (a rewritten, accurate, high-scoring answer referencing the candidate's real resume skills)
5. howToAnswer (clear step-by-step guide explaining how to answer this kind of question)
6. tipsToCrack (3 practical tips to pass this interview at ${company})
7. strengths (1-3 real strengths found)
8. areasForImprovement (2-3 concrete fixes)

Return ONLY valid JSON with those exact keys.`;

          const response = await client.messages.create({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 1800,
            messages: [{ role: 'user', content: evalPrompt }],
          });

          const text = response.content[0].type === 'text' ? response.content[0].text : '';
          const match = text.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            return NextResponse.json({
              ...parsed,
              suggestedPolish: parsed.correctedAnswer || parsed.suggestedPolish || '',
              correctedAnswer: parsed.correctedAnswer || parsed.suggestedPolish || '',
              mistakes: Array.isArray(parsed.mistakes) ? parsed.mistakes : [],
              howToAnswer: parsed.howToAnswer || '',
              tipsToCrack: Array.isArray(parsed.tipsToCrack) ? parsed.tipsToCrack : [],
            });
          }
        } catch (err) {
          console.warn('Claude API evaluation error, using deterministic evaluator:', err);
        }
      }

      return NextResponse.json(
        evaluateLocallyWithMistakeDetection({
          question,
          questionCategory,
          keyTalkingPoints: Array.isArray(keyTalkingPoints) ? keyTalkingPoints : [],
          sampleModelAnswer,
          userResponse: String(userResponse || ''),
          jobTitle,
          company,
          profile,
        })
      );
    }

    // MODE 2: Generate 5 tailored questions grounded in job description + user's resume
    if (client) {
      try {
        const genPrompt = `You are an executive recruiter and tech interviewer preparing interview questions for:
Role: ${jobTitle}
Company: ${company}
Job Description: ${jobDescription || 'Standard modern tech stack and collaborative environment.'}
Candidate Resume Context: ${resumeContext}

Generate 5 high-yield interview questions (mix of Technical + HR/Behavioral tailored to the job and resume):
1. Category: "Technical" (architecture or domain skills matching ${jobTitle} and the candidate's stack)
2. Category: "Behavioral (STAR)" (HR / conflict / ownership / project challenge)
3. Category: "Scenario & Problem-Solving" (handling trade-offs, unexpected outages, or tight deadlines)
4. Category: "Culture & Values" (HR / collaboration, feedback reception, growth mindset)
5. Category: "Reverse Interview" (a strong question the candidate should ask the interviewer)

Return ONLY valid JSON matching:
{
  "questions": [
    {
      "id": "q1",
      "category": "Technical",
      "question": "...",
      "framework": "...",
      "keyTalkingPoints": ["...", "...", "..."],
      "sampleModelAnswer": "...",
      "pitfallsToAvoid": ["...", "..."]
    }
  ]
}`;

        const response = await client.messages.create({
          model: 'claude-3-5-sonnet-20241022',
          max_tokens: 3000,
          messages: [{ role: 'user', content: genPrompt }],
        });

        const text = response.content[0].type === 'text' ? response.content[0].text : '';
        const match = text.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          return NextResponse.json(parsed);
        }
      } catch (err) {
        console.warn('Claude API question gen error, using fallback:', err);
      }
    }

    const userSkills = profile.skills.slice(0, 4).map((s) => s.name).join(', ') || 'TypeScript, React, Node.js, SQL';
    const defaultQuestions: InterviewQuestion[] = [
      {
        id: 'q1',
        category: 'Technical',
        question: `For the ${jobTitle} role at ${company}, how would you design a reliable service using your stack (${userSkills}) that stays fast under high user traffic?`,
        framework: '4-Step Design: Clarify Requirements → Core API & Database → Caching/Queues → Bottlenecks & Monitoring',
        keyTalkingPoints: [
          `Explain how you use ${userSkills} to keep API responses fast`,
          'Add caching (e.g. Redis) and database indexing to avoid slow queries',
          'Move heavy background work to queues and handle errors cleanly',
        ],
        sampleModelAnswer: `Starting from ${company}'s reliability goals for ${jobTitle}, I keep the backend stateless, add proper database indexes and Redis caching for frequent reads, and push long-running tasks to background workers so users get instant feedback.`,
        pitfallsToAvoid: [
          'Proposing unrelated UI/CSS changes to fix backend database or scaling bottlenecks',
          'Forgetting error handling, rate limits, or database connection pooling',
        ],
      },
      {
        id: 'q2',
        category: 'Behavioral (STAR)',
        question: `HR / Behavioral: Tell me about a time a project deadline was at risk or requirements changed suddenly. How did you handle it?`,
        framework: 'STAR: Situation (Context) → Task (Your Responsibility) → Action (Steps You Took) → Result (Measurable Outcome)',
        keyTalkingPoints: [
          'Communicate early with teammates and managers instead of hiding delays',
          'Split essential launch work from nice-to-have tasks',
          'Share the exact measurable result at the end',
        ],
        sampleModelAnswer: `On a prior project using ${userSkills}, an upstream change broke our integration two days before release. I aligned the team in a 15-minute triage, shipped a clean fallback first so core flows worked, and delivered the milestone on time with zero customer impact.`,
        pitfallsToAvoid: [
          'Blaming coworkers or skipping what YOU personally did',
          'Leaving out the final measurable outcome',
        ],
      },
      {
        id: 'q3',
        category: 'Scenario & Problem-Solving',
        question: `If ${company} needed to upgrade an older production system without breaking active users, how would you roll it out safely?`,
        framework: 'Safe Rollout: Incremental Cutover → Shadow/Canary Testing → Instant Rollback Plan',
        keyTalkingPoints: [
          'Migrate one small route or feature at a time instead of everything at once',
          'Compare old vs new outputs with monitoring before switching 100% traffic',
          'Keep a feature flag ready to roll back immediately if error rates rise',
        ],
        sampleModelAnswer: `I avoid risky all-at-once rewrites. I route a small percentage of traffic to the new module behind a feature flag, verify logs and latency match expectations, and only switch full traffic once zero regressions appear.`,
        pitfallsToAvoid: [
          'Doing an untested big-bang replacement with no rollback plan',
          'Ignoring data consistency between old and new systems',
        ],
      },
      {
        id: 'q4',
        category: 'Culture & Values',
        question: `HR / Culture: How do you react when a teammate or manager disagrees with your approach during code review?`,
        framework: 'Curiosity → Objective Evidence/Benchmarks → Team Alignment',
        keyTalkingPoints: [
          'Focus on software quality rather than ego',
          'Ask clarifying questions to understand their concern',
          'Use quick tests or benchmarks to pick the best option together',
        ],
        sampleModelAnswer: `I welcome code review feedback as a chance to catch blind spots early. I ask what trade-off concerns them most, test both ideas with simple data if needed, and align quickly so the team ships smoothly.`,
        pitfallsToAvoid: [
          'Getting defensive or refusing feedback',
          'Agreeing without understanding the technical reason',
        ],
      },
      {
        id: 'q5',
        category: 'Reverse Interview',
        question: `What question should you ask the ${company} interviewer to stand out for the ${jobTitle} role?`,
        framework: 'Strategic Question Focused on 90-Day Impact & Team Bottlenecks',
        keyTalkingPoints: [
          'Ask what success looks like in the first 90 days',
          'Ask about the hardest technical or team bottleneck right now',
        ],
        sampleModelAnswer: `"Looking at the next 3 to 6 months for this ${jobTitle} role at ${company}, what is the single highest-impact problem you'd want someone joining the team to help solve first?"`,
        pitfallsToAvoid: [
          'Saying you have no questions at the end of the interview',
          'Asking only about basic facts already listed in the job post',
        ],
      },
    ];

    return NextResponse.json({ questions: defaultQuestions, resumeContext });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Failed to process interview prep' }, { status: 500 });
  }
}

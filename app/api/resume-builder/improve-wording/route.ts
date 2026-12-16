import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthOr401 } from '@/lib/authServer';
import { checkRateLimit } from '@/lib/auth';
import { formatZodResumeError } from '@/lib/resumeImporter';

export const dynamic = 'force-dynamic';

const ImproveWordingSchema = z.object({
  summary: z.string().max(4000).default(''),
  experience: z
    .array(
      z.object({
        id: z.string(),
        role: z.string().max(200).default(''),
        company: z.string().max(200).default(''),
        bullets: z.array(z.string().max(1000)).max(40).default([]),
      })
    )
    .max(40)
    .default([]),
  projects: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().max(200).default(''),
        bullets: z.array(z.string().max(1000)).max(25).default([]),
      })
    )
    .max(60)
    .default([]),
});

export interface WordingDiffItem {
  id: string;
  label: string;
  beforeBullets: string[];
  afterBullets: string[];
}

function deterministicPolishText(text: string): string {
  let out = text.trim();
  if (!out) return out;
  // Upgrade weak passive phrasing while preserving every original number/entity
  const replacements: [RegExp, string][] = [
    [/^(?:i\s+)?was\s+responsible\s+for\s+/i, 'Owned '],
    [/^(?:i\s+)?helped\s+(?:with|to)\s+/i, 'Contributed to '],
    [/^(?:i\s+)?worked\s+on\s+/i, 'Engineered '],
    [/^(?:i\s+)?assisted\s+in\s+/i, 'Supported '],
    [/^(?:i\s+)?made\s+/i, 'Built '],
    [/^(?:i\s+)?did\s+/i, 'Executed '],
    [/^(?:i\s+)?handled\s+/i, 'Managed '],
  ];
  for (const [rx, rep] of replacements) {
    if (rx.test(out)) {
      out = out.replace(rx, rep);
      break;
    }
  }
  // Capitalize first letter and strip double spaces
  out = out.replace(/\s+/g, ' ');
  out = out.charAt(0).toUpperCase() + out.slice(1);
  if (!/[.!?]$/.test(out)) {
    out += '.';
  }
  return out;
}

function deterministicPolishSummary(summary: string): string {
  const trimmed = summary.trim();
  if (!trimmed) return '';
  return trimmed
    .replace(/\bI\s+am\s+a\s+/gi, '')
    .replace(/\bMy\s+name\s+is\s+[^.,]+[.,]\s*/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^./, (c) => c.toUpperCase());
}

export async function POST(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`resume-improve:${auth.user.id}`);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Rate limit reached. Please wait a moment before trying again.' },
      { status: 429 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));
    const parsed = ImproveWordingSchema.safeParse(body);
    if (!parsed.success) {
      const fieldMsg = formatZodResumeError(parsed.error);
      return NextResponse.json(
        { error: fieldMsg },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const apiKey = process.env.ANTHROPIC_API_KEY;

    if (apiKey && apiKey.trim() !== '' && apiKey !== 'your_claude_api_key_here') {
      try {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': apiKey.trim(),
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: 'claude-3-5-sonnet-20241022',
            max_tokens: 2500,
            temperature: 0.2,
            system:
              'You polish resume wording for clarity and strong action verbs. STRICT RULES: Never invent or change numbers, metrics, company names, titles, dates, or qualifications. Return ONLY JSON: { "summaryAfter": string, "experience": [{ "id": string, "afterBullets": string[] }], "projects": [{ "id": string, "afterBullets": string[] }] }.',
            messages: [
              {
                role: 'user',
                content: `<resume_text>\n${JSON.stringify(input)}\n</resume_text>`,
              },
            ],
          }),
          signal: AbortSignal.timeout(25000),
        });

        if (res.ok) {
          const json = await res.json();
          const raw = (json?.content?.[0]?.text || '')
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/```$/i, '')
            .trim();
          const aiData = JSON.parse(raw);

          const experienceDiffs: WordingDiffItem[] = input.experience.map((exp) => {
            const match = (aiData.experience || []).find((x: any) => x.id === exp.id);
            return {
              id: exp.id,
              label: `${exp.role || 'Role'}${exp.company ? ` @ ${exp.company}` : ''}`,
              beforeBullets: exp.bullets,
              afterBullets:
                Array.isArray(match?.afterBullets) && match.afterBullets.length === exp.bullets.length
                  ? match.afterBullets.map(String)
                  : exp.bullets.map(deterministicPolishText),
            };
          });

          const projectDiffs: WordingDiffItem[] = input.projects.map((proj) => {
            const match = (aiData.projects || []).find((x: any) => x.id === proj.id);
            return {
              id: proj.id,
              label: proj.name || 'Project',
              beforeBullets: proj.bullets,
              afterBullets:
                Array.isArray(match?.afterBullets) && match.afterBullets.length === proj.bullets.length
                  ? match.afterBullets.map(String)
                  : proj.bullets.map(deterministicPolishText),
            };
          });

          return NextResponse.json({
            summaryBefore: input.summary,
            summaryAfter:
              typeof aiData.summaryAfter === 'string' && aiData.summaryAfter.trim()
                ? aiData.summaryAfter.trim()
                : input.summary,
            experienceDiffs,
            projectDiffs,
            mode: 'claude',
          });
        }
      } catch {
        // Fallback gracefully to deterministic wording polish
      }
    }

    const summaryAfter = deterministicPolishSummary(input.summary);
    const experienceDiffs: WordingDiffItem[] = input.experience.map((exp) => ({
      id: exp.id,
      label: `${exp.role || 'Role'}${exp.company ? ` @ ${exp.company}` : ''}`,
      beforeBullets: exp.bullets,
      afterBullets: exp.bullets.map(deterministicPolishText),
    }));
    const projectDiffs: WordingDiffItem[] = input.projects.map((proj) => ({
      id: proj.id,
      label: proj.name || 'Project',
      beforeBullets: proj.bullets,
      afterBullets: proj.bullets.map(deterministicPolishText),
    }));

    return NextResponse.json({
      summaryBefore: input.summary,
      summaryAfter,
      experienceDiffs,
      projectDiffs,
      mode: 'rule_based',
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Failed to improve resume wording' },
      { status: 500 }
    );
  }
}

import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthOr401 } from '@/lib/authServer';
import {
  activateResumeVersionForUser,
  clearResumeVersionsForUser,
  deleteResumeVersionForUser,
  getResumeVersionsForUser,
  upsertResumeVersionForUser,
} from '@/lib/userToolsStore';
import { formatZodResumeError } from '@/lib/resumeImporter';

export const dynamic = 'force-dynamic';

const VersionPayloadSchema = z.object({
  id: z.string().min(1).max(80).optional(),
  label: z.string().trim().min(1).max(100),
  targetRole: z.string().trim().max(120).default('Software Engineer'),
  resume: z.object({
    fullName: z.string().max(160),
    headline: z.string().max(160).default(''),
    email: z.string().max(160).default(''),
    phone: z.string().max(80).default(''),
    location: z.string().max(160).default(''),
    website: z.string().max(240).optional(),
    linkedin: z.string().max(240).optional(),
    github: z.string().max(240).optional(),
    summary: z.string().max(4000).default(''),
    skills: z.array(z.string().max(120)).max(120).default([]),
    experience: z
      .array(
        z.object({
          id: z.string(),
          company: z.string().max(200),
          role: z.string().max(200),
          location: z.string().max(160).default(''),
          startDate: z.string().max(60).default(''),
          endDate: z.string().max(60).default(''),
          current: z.boolean().default(false),
          bullets: z.array(z.string().max(1000)).max(40).default([]),
        })
      )
      .max(40)
      .default([]),
    education: z
      .array(
        z.object({
          id: z.string(),
          institution: z.string().max(240),
          degree: z.string().max(200),
          field: z.string().max(200).default(''),
          year: z.string().max(60).default(''),
          grade: z.string().max(80).optional(),
        })
      )
      .max(25)
      .default([]),
    projects: z
      .array(
        z.object({
          id: z.string(),
          name: z.string().max(200),
          techStack: z.string().max(300).default(''),
          link: z.string().max(300).optional(),
          bullets: z.array(z.string().max(1000)).max(25).default([]),
        })
      )
      .max(60)
      .default([]),
    certifications: z.array(z.string().max(240)).max(60).default([]),
    customSections: z
      .array(
        z.object({
          id: z.string(),
          heading: z.string().max(120),
          items: z.array(z.string().max(800)).max(60).default([]),
        })
      )
      .max(30)
      .optional(),
    sectionOrderPreserved: z.array(z.string().max(120)).max(40).optional(),
  }),
  design: z.object({
    templateId: z.enum([
      'classic-ats',
      'clean-executive',
      'modern-split',
      'editorial-serif',
      'compact-impact',
    ]),
    accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    fontId: z.enum(['inter', 'calibri', 'georgia', 'mono']),
    sectionOrder: z
      .array(
        z.enum([
          'summary',
          'experience',
          'skills',
          'education',
          'projects',
          'certifications',
        ])
      )
      .min(1),
    density: z.enum(['compact', 'balanced', 'airy']).optional(),
    hiddenSections: z
      .array(
        z.enum([
          'summary',
          'experience',
          'skills',
          'education',
          'projects',
          'certifications',
        ])
      )
      .optional(),
  }),
  coverLetter: z.object({
    recipientName: z.string().max(160).default('Hiring Manager'),
    companyName: z.string().max(160).default(''),
    targetRole: z.string().max(160).default(''),
    body: z.string().max(8000).default(''),
  }),
  targetJobDescription: z.string().max(10000).optional(),
  originalFile: z
    .object({
      fileId: z.string().min(1).max(80),
      fileName: z.string().min(1).max(240),
      fileType: z.enum(['pdf', 'docx', 'jpg', 'png']),
      mimeType: z.string().max(160),
      byteSize: z.number().int().positive(),
      sha256: z.string().min(16).max(128),
      uploadedAt: z.string(),
    })
    .optional(),
});

export async function GET(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const versions = getResumeVersionsForUser(auth.user.id);
  return NextResponse.json({ versions });
}

export async function POST(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => ({}));
  const parsed = VersionPayloadSchema.safeParse(body);
  if (!parsed.success) {
    const fieldMsg = formatZodResumeError(parsed.error);
    console.warn(`[API POST /api/resume-builder/versions] user=${auth.user.id} validationError="${fieldMsg}"`);
    return NextResponse.json(
      { error: fieldMsg },
      { status: 400 }
    );
  }

  const saved = upsertResumeVersionForUser(auth.user.id, {
    ...parsed.data,
    id: parsed.data.id || `rbv_${Date.now()}`,
  });
  return NextResponse.json({ version: saved }, { status: 201 });
}

export async function PATCH(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const body = await req.json().catch(() => ({}));
  const id = typeof body?.id === 'string' ? body.id.trim() : '';
  if (!id) {
    return NextResponse.json({ error: 'Version id required' }, { status: 400 });
  }

  const activated = activateResumeVersionForUser(auth.user.id, id);
  if (!activated) {
    return NextResponse.json({ error: 'Resume version not found' }, { status: 404 });
  }
  return NextResponse.json({ version: activated });
}

export async function DELETE(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  if (searchParams.get('all') === 'true') {
    clearResumeVersionsForUser(auth.user.id);
    return NextResponse.json({ success: true, cleared: true });
  }

  const id = searchParams.get('id');
  if (!id) {
    return NextResponse.json({ error: 'Version id or ?all=true required' }, { status: 400 });
  }

  const deleted = deleteResumeVersionForUser(auth.user.id, id);
  if (!deleted) {
    return NextResponse.json({ error: 'Resume version not found' }, { status: 404 });
  }
  return NextResponse.json({ success: true });
}

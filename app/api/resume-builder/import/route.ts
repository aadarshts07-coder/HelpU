import { NextResponse } from 'next/server';
import { requireAuthOr401 } from '@/lib/authServer';
import { checkRateLimit } from '@/lib/auth';
import {
  MAX_RESUME_UPLOAD_BYTES,
  detectValidatedFileType,
  processUploadedResumeFile,
} from '@/lib/resumeImporter';
import { savePrivateOriginalResumeFile } from '@/lib/userToolsStore';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const rate = checkRateLimit(`resume-import:${auth.user.id}`);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many resume uploads in a short time. Please wait a minute and try again.' },
      { status: 429 }
    );
  }

  try {
    const formData = await req.formData();
    const uploaded = formData.get('file');

    if (!uploaded || typeof uploaded === 'string' || typeof (uploaded as any).arrayBuffer !== 'function') {
      return NextResponse.json(
        { error: 'Please select a PDF, DOCX, JPG, or PNG file to upload.' },
        { status: 400 }
      );
    }

    const fileObj = uploaded as File;
    const fileName = fileObj.name || 'resume';
    const mimeType = fileObj.type || '';

    if (fileObj.size <= 0) {
      return NextResponse.json(
        { error: 'The selected file is empty. Please choose a readable resume file.' },
        { status: 400 }
      );
    }

    if (fileObj.size > MAX_RESUME_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'File is larger than 5 MB. Please compress or upload a file under 5 MB.' },
        { status: 413 }
      );
    }

    const arrayBuffer = await fileObj.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const fileType = detectValidatedFileType(buffer, fileName, mimeType);
    if (!fileType) {
      return NextResponse.json(
        { error: 'Unsupported file type. Please upload a valid PDF, DOCX, JPG, or PNG resume.' },
        { status: 400 }
      );
    }

    const { result, usedVision } = await processUploadedResumeFile({
      buffer,
      fileType,
      fileName,
    });

    if (result.isBlurryOrUnreadable) {
      return NextResponse.json(
        {
          error:
            result.unreadableReason ||
            'This image or scan is too blurry or dark to read reliably. Please upload a sharper photo or original PDF/DOCX.',
        },
        { status: 422 }
      );
    }

    const hasAnyContent =
      Boolean(result.resume.fullName) ||
      Boolean(result.resume.email) ||
      Boolean(result.resume.summary) ||
      result.resume.experience.length > 0 ||
      result.resume.education.length > 0 ||
      result.resume.skills.length > 0 ||
      (result.resume.customSections?.length || 0) > 0;

    if (!hasAnyContent) {
      return NextResponse.json(
        {
          error:
            'Could not extract resume details from this file. Please ensure the text is clear or try another format (PDF/DOCX/photo).',
        },
        { status: 422 }
      );
    }

    // Store the exact uploaded file privately under the owner's account
    const originalFile = savePrivateOriginalResumeFile(auth.user.id, {
      buffer,
      fileName,
      fileType,
      mimeType: mimeType || '',
    });

    console.info(
      `[API POST /api/resume-builder/import] user=${auth.user.id} type=${fileType} bytes=${buffer.length} fileId=${originalFile.fileId} usedVision=${usedVision}`
    );

    return NextResponse.json({
      resume: result.resume,
      unclearFields: result.unclearFields,
      usedVision,
      fileType,
      fileName,
      originalFile,
    });
  } catch (err: any) {
    const msg = err?.message || 'Failed to read resume file.';
    const status = msg.includes('ANTHROPIC_API_KEY') ? 503 : 422;
    console.error(`[API POST /api/resume-builder/import] user=${auth.user.id} status=${status} error=${msg}`);
    return NextResponse.json({ error: msg }, { status });
  }
}

import { NextResponse } from 'next/server';
import { requireAuthOr401 } from '@/lib/authServer';
import {
  deletePrivateOriginalResumeFile,
  readPrivateOriginalResumeFile,
} from '@/lib/userToolsStore';
import { renderDocxFaithfulPreviewHtml } from '@/lib/docxPreview';

export const dynamic = 'force-dynamic';

const MIME_BY_TYPE: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  jpg: 'image/jpeg',
  png: 'image/png',
};

function sanitizeContentDispositionName(name: string): string {
  return name.replace(/["\r\n\\]/g, '_').trim() || 'resume';
}

export async function GET(
  req: Request,
  context: { params: { fileId: string } }
) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const fileId = context.params?.fileId;
  if (!fileId) {
    return NextResponse.json({ error: 'File ID is required.' }, { status: 400 });
  }

  // Strictly scoped to the authenticated owner's private storage
  const found = readPrivateOriginalResumeFile(auth.user.id, fileId);
  if (!found) {
    return NextResponse.json(
      { error: 'Original uploaded file not found or not accessible.' },
      { status: 404 }
    );
  }

  const { searchParams } = new URL(req.url);
  const previewMode = searchParams.get('preview');
  const isDownload = searchParams.get('download') === '1';

  if (previewMode === 'docx' && found.meta.fileType === 'docx') {
    try {
      const html = await renderDocxFaithfulPreviewHtml(found.buffer);
      return NextResponse.json({
        html,
        fileName: found.meta.fileName,
        byteSize: found.meta.byteSize,
        fileType: 'docx',
      });
    } catch (err: any) {
      return NextResponse.json(
        { error: err?.message || 'Could not render DOCX preview.' },
        { status: 422 }
      );
    }
  }

  const contentType = found.meta.mimeType || MIME_BY_TYPE[found.meta.fileType] || 'application/octet-stream';
  const safeName = sanitizeContentDispositionName(found.meta.fileName);
  const disposition = isDownload ? 'attachment' : 'inline';

  return new NextResponse(new Uint8Array(found.buffer), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(found.buffer.length),
      'Content-Disposition': `${disposition}; filename="${safeName}"`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store, max-age=0',
    },
  });
}

export async function DELETE(
  req: Request,
  context: { params: { fileId: string } }
) {
  const { auth, errorResponse } = await requireAuthOr401(req);
  if (errorResponse) return errorResponse;

  const fileId = context.params?.fileId;
  if (!fileId) {
    return NextResponse.json({ error: 'File ID is required.' }, { status: 400 });
  }

  const deleted = deletePrivateOriginalResumeFile(auth.user.id, fileId);
  if (!deleted) {
    return NextResponse.json(
      { error: 'Original file not found or already deleted.' },
      { status: 404 }
    );
  }

  console.info(`[API DELETE /api/resume-builder/original/${fileId}] user=${auth.user.id} deleted=true`);
  return NextResponse.json({ success: true });
}

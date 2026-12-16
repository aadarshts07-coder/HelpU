'use client';

import React, { useState, useRef } from 'react';
import {
  Upload,
  Camera,
  FileText,
  X,
  AlertTriangle,
  Sparkles,
  Check,
  Loader2,
  CheckCircle2,
  Plus,
  Trash2,
} from 'lucide-react';
import { OriginalUploadedResumeMeta, ResumeBuilderData } from '@/lib/userToolsStore';
import { useLockBodyScroll } from '@/lib/useLockBodyScroll';

const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_EXT_RX = /\.(pdf|docx|jpg|jpeg|png)$/i;
const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

export interface UnclearFieldNotice {
  field: string;
  reason: string;
}

interface WordingDiffResponse {
  summaryBefore: string;
  summaryAfter: string;
  experienceDiffs: {
    id: string;
    label: string;
    beforeBullets: string[];
    afterBullets: string[];
  }[];
  projectDiffs: {
    id: string;
    label: string;
    beforeBullets: string[];
    afterBullets: string[];
  }[];
  mode?: string;
}

interface ResumeImportModalProps {
  isOpen: boolean;
  existingLabels: string[];
  onClose: () => void;
  onConfirmCreateVersion: (
    importedResume: ResumeBuilderData,
    suggestedVersionLabel: string,
    originalFile?: OriginalUploadedResumeMeta
  ) => Promise<void>;
}

export default function ResumeImportModal({
  isOpen,
  existingLabels,
  onClose,
  onConfirmCreateVersion,
}: ResumeImportModalProps) {
  const [stage, setStage] = useState<'upload' | 'review'>('upload');
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadPhaseLabel, setUploadPhaseLabel] = useState<string>('Uploading file…');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [usedVision, setUsedVision] = useState(false);

  const [draft, setDraft] = useState<ResumeBuilderData | null>(null);
  const [originalFileMeta, setOriginalFileMeta] = useState<OriginalUploadedResumeMeta | null>(null);
  const [unclearFields, setUnclearFields] = useState<UnclearFieldNotice[]>([]);
  const [versionName, setVersionName] = useState('Imported Resume');
  const [newSkillInput, setNewSkillInput] = useState('');

  // Opt-in Improve Wording state (Before vs After)
  const [improvingWording, setImprovingWording] = useState(false);
  const [wordingDiff, setWordingDiff] = useState<WordingDiffResponse | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  useLockBodyScroll(isOpen);

  if (!isOpen) return null;

  const isFieldUnclear = (fieldKey: string): UnclearFieldNotice | undefined =>
    unclearFields.find((u) => u.field.toLowerCase().includes(fieldKey.toLowerCase()));

  const generateUniqueVersionLabel = (baseName: string): string => {
    const existingSet = new Set(existingLabels.map((l) => l.trim().toLowerCase()));
    existingSet.add('master resume');
    let candidate = baseName.trim() || 'Imported Resume';
    if (!existingSet.has(candidate.toLowerCase())) return candidate;
    let counter = 2;
    while (existingSet.has(`${candidate} (${counter})`.toLowerCase())) {
      counter++;
    }
    return `${candidate} (${counter})`;
  };

  const resetAndClose = (skipCleanup = false) => {
    if (!skipCleanup && originalFileMeta?.fileId) {
      fetch(`/api/resume-builder/original/${encodeURIComponent(originalFileMeta.fileId)}`, {
        method: 'DELETE',
      }).catch(() => {});
    }
    setStage('upload');
    setIsDragging(false);
    setUploading(false);
    setUploadProgress(0);
    setUploadPhaseLabel('Uploading file…');
    setSaving(false);
    setErrorMsg(null);
    setUsedVision(false);
    setDraft(null);
    setOriginalFileMeta(null);
    setUnclearFields([]);
    setWordingDiff(null);
    onClose();
  };

  const handleFileProcess = async (file: File) => {
    setErrorMsg(null);

    const extMatch = file.name.toLowerCase().match(/\.([a-z0-9]{1,8})$/);
    const ext = extMatch ? extMatch[1] : '';
    const isGenericName = !ext || file.name.toLowerCase() === 'blob' || file.name.toLowerCase() === 'image';
    const isAllowedExt = ALLOWED_EXT_RX.test(file.name);
    const isAllowedMime = Boolean(file.type && ALLOWED_MIMES.has(file.type.toLowerCase()));

    if (!isAllowedExt && !isAllowedMime && !isGenericName) {
      setErrorMsg('Unsupported file format. Please upload a PDF, DOCX, JPG, or PNG file.');
      return;
    }

    if (file.size <= 0) {
      setErrorMsg('This file appears empty. Please select another file.');
      return;
    }

    if (file.size > MAX_BYTES) {
      setErrorMsg(
        `File size (${(file.size / (1024 * 1024)).toFixed(1)} MB) exceeds the 5 MB limit. Please upload a smaller file.`
      );
      return;
    }

    setUploading(true);
    setUploadProgress(8);
    setUploadPhaseLabel('Uploading file…');

    try {
      const formData = new FormData();
      formData.append('file', file);

      const data = await new Promise<any>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/resume-builder/import', true);

        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable && evt.total > 0) {
            const pct = Math.min(90, Math.max(10, Math.round((evt.loaded / evt.total) * 90)));
            setUploadProgress(pct);
            setUploadPhaseLabel(pct >= 88 ? 'Extracting text and resume sections…' : `Uploading file… ${pct}%`);
          }
        };

        xhr.upload.onload = () => {
          setUploadProgress(92);
          setUploadPhaseLabel('Extracting text and resume sections…');
        };

        xhr.onload = () => {
          setUploadProgress(100);
          try {
            const parsed = JSON.parse(xhr.responseText || '{}');
            if (xhr.status >= 200 && xhr.status < 300) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error || `Upload failed with HTTP ${xhr.status}.`));
            }
          } catch {
            reject(new Error(`Server returned invalid response (HTTP ${xhr.status}).`));
          }
        };

        xhr.onerror = () => {
          reject(new Error('Network error during upload. Check your connection and try again.'));
        };

        xhr.onabort = () => {
          reject(new Error('Upload was cancelled.'));
        };

        xhr.send(formData);
      });

      const cleanBase = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      setVersionName(
        generateUniqueVersionLabel(cleanBase ? `Imported - ${cleanBase.slice(0, 36)}` : 'Imported Resume')
      );
      setDraft(data.resume);
      setOriginalFileMeta(data.originalFile || null);
      setUnclearFields(Array.isArray(data.unclearFields) ? data.unclearFields : []);
      setUsedVision(Boolean(data.usedVision));
      setWordingDiff(null);
      setStage('review');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to read uploaded resume.');
    } finally {
      setUploading(false);
    }
  };

  const handleImproveWording = async () => {
    if (!draft) return;
    setImprovingWording(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/resume-builder/improve-wording', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: draft.summary,
          experience: draft.experience.map((e) => ({
            id: e.id,
            role: e.role,
            company: e.company,
            bullets: e.bullets,
          })),
          projects: draft.projects.map((p) => ({
            id: p.id,
            name: p.name,
            bullets: p.bullets,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate wording improvements');
      setWordingDiff(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to generate wording suggestions.');
    } finally {
      setImprovingWording(false);
    }
  };

  const handleAcceptWordingChanges = () => {
    if (!draft || !wordingDiff) return;
    setDraft({
      ...draft,
      summary: wordingDiff.summaryAfter,
      experience: draft.experience.map((exp) => {
        const match = wordingDiff.experienceDiffs.find((d) => d.id === exp.id);
        return match ? { ...exp, bullets: match.afterBullets } : exp;
      }),
      projects: draft.projects.map((proj) => {
        const match = wordingDiff.projectDiffs.find((d) => d.id === proj.id);
        return match ? { ...proj, bullets: match.afterBullets } : proj;
      }),
    });
    setWordingDiff(null);
  };

  const handleConfirmSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft) return;

    if (!versionName.trim()) {
      setErrorMsg('Version Name cannot be empty. Please name your new resume version.');
      return;
    }
    if (draft.skills.length > 120) {
      setErrorMsg(`Skills has ${draft.skills.length} items, which exceeds the 120-item limit. Remove extra skills before saving.`);
      return;
    }
    if (draft.experience.length > 40) {
      setErrorMsg(`Experience has ${draft.experience.length} items, which exceeds the 40-item limit. Remove extra entries before saving.`);
      return;
    }
    if (draft.education.length > 25) {
      setErrorMsg(`Education has ${draft.education.length} items, which exceeds the 25-item limit. Remove extra entries before saving.`);
      return;
    }
    if (draft.projects.length > 60) {
      setErrorMsg(`Projects has ${draft.projects.length} items, which exceeds the 60-item limit. Remove or merge extra projects before saving.`);
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const safeLabel = generateUniqueVersionLabel(versionName);
      await onConfirmCreateVersion(draft, safeLabel, originalFileMeta || undefined);
      resetAndClose(true);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save imported resume version.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-resume-title"
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-3xl w-full max-h-[92dvh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 id="import-resume-title" className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
              <Upload className="w-5 h-5 text-indigo-600 shrink-0" />
              <span>
                {stage === 'upload' ? 'Upload Existing Resume' : 'Review & Confirm Extracted Details'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {stage === 'upload'
                ? 'Import a PDF, DOCX, or clear photo (up to 5 MB) as a brand-new version without affecting Master Resume.'
                : 'Edit any extracted details below. Highlighted fields need a quick check before saving as a new version.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => resetAndClose(false)}
            aria-label="Close upload dialog"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 font-semibold flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {stage === 'upload' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) handleFileProcess(dropped);
                }}
                className={`rounded-3xl border-2 border-dashed p-6 sm:p-10 text-center space-y-4 transition-all ${
                  isDragging
                    ? 'border-indigo-600 bg-indigo-50/70'
                    : 'border-slate-300 bg-slate-50/60 hover:border-indigo-400'
                }`}
              >
                {uploading ? (
                  <div className="py-6 space-y-3">
                    <Loader2 className="w-10 h-10 text-indigo-600 animate-spin mx-auto" />
                    <p className="text-sm font-bold text-slate-900">
                      {uploadPhaseLabel}
                    </p>
                    <div
                      role="progressbar"
                      aria-valuenow={uploadProgress}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Resume upload and extraction progress"
                      className="w-full max-w-sm mx-auto h-2.5 rounded-full bg-slate-200 overflow-hidden"
                    >
                      <div
                        className="h-full bg-indigo-600 transition-all duration-200"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                    <p className="text-[11px] font-bold text-indigo-700">{uploadProgress}%</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Extracting Contact, Summary, Experience, Education, Skills, Projects &amp; custom headings exactly as written. Your untouched original file is saved privately under your account for faithful preview and job applications.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-600 flex items-center justify-center mx-auto">
                      <FileText className="w-6 h-6" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-extrabold text-slate-900">
                        Drag and drop your resume here
                      </p>
                      <p className="text-xs text-slate-500">
                        Supports PDF (multi-page &amp; scanned), DOCX, JPG, PNG · Max 5 MB
                      </p>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".pdf,.docx,.jpg,.jpeg,.png,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/jpeg,image/png"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileProcess(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-base sm:text-xs font-bold inline-flex items-center justify-center gap-2 touch-manipulation shadow-sm"
                      >
                        <Upload className="w-4 h-4" />
                        <span>Choose File / Gallery</span>
                      </button>

                      <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                        capture="environment"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileProcess(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => cameraInputRef.current?.click()}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-base sm:text-xs font-bold inline-flex items-center justify-center gap-2 touch-manipulation"
                      >
                        <Camera className="w-4 h-4 text-indigo-600" />
                        <span>Take Photo (Camera)</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                <strong>Privacy &amp; Original Preservation:</strong> Your uploaded file is stored privately under your account without altering layout, fonts, colors, or photo. You can download or delete the original anytime.
              </div>
            </div>
          )}

          {stage === 'review' && draft && (
            <form id="confirm-imported-resume-form" onSubmit={handleConfirmSave} className="space-y-5">
              {/* Highlighted Unclear Fields Notice */}
              {unclearFields.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>Please check highlighted fields ({unclearFields.length})</span>
                  </div>
                  <ul className="list-disc list-inside text-[11px] text-amber-800 space-y-0.5">
                    {unclearFields.map((u, idx) => (
                      <li key={idx}>
                        <strong className="capitalize">{u.field}:</strong> {u.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {usedVision && (
                <div className="px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-100 text-[11px] font-semibold text-indigo-800 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span>Extracted using server-side Claude Vision. Review details below before creating version.</span>
                </div>
              )}

              {/* New Version Name + Improve Wording button */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                <div>
                  <label htmlFor="imp-version-name" className="block text-xs font-bold text-slate-700 mb-1">
                    New Version Name (never overwrites Master Resume)
                  </label>
                  <input
                    id="imp-version-name"
                    type="text"
                    required
                    value={versionName}
                    onChange={(e) => setVersionName(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                  />
                </div>
                <button
                  type="button"
                  disabled={improvingWording}
                  onClick={handleImproveWording}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-base sm:text-xs font-bold inline-flex items-center justify-center gap-2 touch-manipulation"
                >
                  {improvingWording ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Generating comparison…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Improve wording with AI</span>
                    </>
                  )}
                </button>
              </div>

              {/* Opt-in Before / After Wording Comparison Panel */}
              {wordingDiff && (
                <div className="p-4 rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
                        Before vs After Wording Preview
                      </h3>
                      <p className="text-[11px] text-slate-600">
                        Review proposed phrasing improvements. Original facts and numbers remain unchanged.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setWordingDiff(null)}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
                      >
                        Keep Original
                      </button>
                      <button
                        type="button"
                        onClick={handleAcceptWordingChanges}
                        className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Accept Changes</span>
                      </button>
                    </div>
                  </div>

                  {wordingDiff.summaryBefore !== wordingDiff.summaryAfter && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                      <div className="p-3 rounded-xl bg-white border border-slate-200">
                        <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Before (Summary)</span>
                        <p className="text-slate-600">{wordingDiff.summaryBefore || '—'}</p>
                      </div>
                      <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200">
                        <span className="text-[10px] font-bold uppercase text-emerald-700 block mb-1">After (Summary)</span>
                        <p className="text-slate-900 font-medium">{wordingDiff.summaryAfter}</p>
                      </div>
                    </div>
                  )}

                  {wordingDiff.experienceDiffs.map((diff) => (
                    <div key={diff.id} className="space-y-1.5">
                      <span className="text-[11px] font-bold text-slate-800 block">{diff.label}</span>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                        <div className="p-3 rounded-xl bg-white border border-slate-200 space-y-1">
                          <span className="text-[10px] font-bold uppercase text-slate-400 block">Before</span>
                          {diff.beforeBullets.map((b, i) => (
                            <p key={i} className="text-slate-600">• {b}</p>
                          ))}
                        </div>
                        <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1">
                          <span className="text-[10px] font-bold uppercase text-emerald-700 block">After</span>
                          {diff.afterBullets.map((b, i) => (
                            <p key={i} className="text-slate-900 font-medium">• {b}</p>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Contact Fields */}
              <div className="space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Contact Information
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      ['fullName', 'Full Name'],
                      ['headline', 'Target Role / Headline'],
                      ['email', 'Email'],
                      ['phone', 'Phone'],
                      ['location', 'Location'],
                      ['linkedin', 'LinkedIn URL'],
                      ['github', 'GitHub URL'],
                      ['website', 'Portfolio / Website'],
                    ] as [keyof ResumeBuilderData, string][]
                  ).map(([key, label]) => {
                    const unclear = isFieldUnclear(String(key));
                    return (
                      <div key={String(key)}>
                        <label className="flex items-center justify-between text-xs font-bold text-slate-700 mb-1">
                          <span>{label}</span>
                          {unclear && (
                            <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                              Needs check
                            </span>
                          )}
                        </label>
                        <input
                          type="text"
                          value={String(draft[key] || '')}
                          onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
                          placeholder="Not found (left empty)"
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl border text-base sm:text-xs outline-none ${
                            unclear
                              ? 'border-amber-400 bg-amber-50/50 focus:border-amber-600'
                              : 'border-slate-200 bg-white focus:border-indigo-500'
                          }`}
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Summary */}
              <div>
                <label className="flex items-center justify-between text-xs font-extrabold uppercase tracking-wider text-slate-700 mb-1.5">
                  <span>Summary</span>
                  {isFieldUnclear('summary') && (
                    <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded normal-case">
                      Needs check
                    </span>
                  )}
                </label>
                <textarea
                  rows={3}
                  value={draft.summary}
                  onChange={(e) => setDraft({ ...draft, summary: e.target.value })}
                  placeholder="Leave blank if none in uploaded file"
                  className="w-full p-3 rounded-xl border border-slate-200 text-base sm:text-xs outline-none focus:border-indigo-500"
                />
              </div>

              {/* Experience */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-2">
                    <span>Experience ({draft.experience.length})</span>
                    {isFieldUnclear('experience') && (
                      <span className="text-[10px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded normal-case">
                        Needs check
                      </span>
                    )}
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        experience: [
                          ...draft.experience,
                          {
                            id: `exp_edit_${Date.now()}`,
                            company: '',
                            role: '',
                            location: '',
                            startDate: '',
                            endDate: '',
                            current: false,
                            bullets: [],
                          },
                        ],
                      })
                    }
                    className="text-xs font-bold text-indigo-600 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Role
                  </button>
                </div>
                {draft.experience.map((exp, idx) => (
                  <div
                    key={exp.id}
                    className={`p-3 rounded-2xl border space-y-2 ${
                      isFieldUnclear('experience') || !exp.company
                        ? 'border-amber-300 bg-amber-50/30'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={exp.role}
                        onChange={(e) => {
                          const next = [...draft.experience];
                          next[idx] = { ...exp, role: e.target.value };
                          setDraft({ ...draft, experience: next });
                        }}
                        placeholder="Role / Title"
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                      />
                      <input
                        type="text"
                        value={exp.company}
                        onChange={(e) => {
                          const next = [...draft.experience];
                          next[idx] = { ...exp, company: e.target.value };
                          setDraft({ ...draft, experience: next });
                        }}
                        placeholder="Company"
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                      />
                      <input
                        type="text"
                        value={exp.startDate}
                        onChange={(e) => {
                          const next = [...draft.experience];
                          next[idx] = { ...exp, startDate: e.target.value };
                          setDraft({ ...draft, experience: next });
                        }}
                        placeholder="Start Date"
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                      />
                      <input
                        type="text"
                        value={exp.endDate}
                        onChange={(e) => {
                          const next = [...draft.experience];
                          next[idx] = { ...exp, endDate: e.target.value };
                          setDraft({ ...draft, experience: next });
                        }}
                        placeholder="End Date"
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                      />
                    </div>
                    <textarea
                      rows={Math.max(2, exp.bullets.length)}
                      value={exp.bullets.join('\n')}
                      onChange={(e) => {
                        const next = [...draft.experience];
                        next[idx] = {
                          ...exp,
                          bullets: e.target.value.split('\n').filter((b) => b.trim().length > 0),
                        };
                        setDraft({ ...draft, experience: next });
                      }}
                      placeholder="One bullet point per line"
                      className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                    />
                  </div>
                ))}
              </div>

              {/* Education */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Education ({draft.education.length})
                </h3>
                {draft.education.map((edu, idx) => (
                  <div key={edu.id} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/50 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={edu.degree}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, degree: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      placeholder="Degree"
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                    />
                    <input
                      type="text"
                      value={edu.institution}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, institution: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      placeholder="Institution"
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                    />
                    <input
                      type="text"
                      value={edu.year}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, year: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      placeholder="Year"
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                    />
                    <input
                      type="text"
                      value={edu.grade || ''}
                      onChange={(e) => {
                        const next = [...draft.education];
                        next[idx] = { ...edu, grade: e.target.value };
                        setDraft({ ...draft, education: next });
                      }}
                      placeholder="GPA / Grade (optional)"
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                    />
                  </div>
                ))}
              </div>

              {/* Skills */}
              <div className="space-y-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Skills ({draft.skills.length})
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {draft.skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold"
                    >
                      <span>{skill}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraft({ ...draft, skills: draft.skills.filter((s) => s !== skill) })
                        }
                        aria-label={`Remove ${skill}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newSkillInput}
                    onChange={(e) => setNewSkillInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newSkillInput.trim()) {
                        e.preventDefault();
                        if (!draft.skills.includes(newSkillInput.trim())) {
                          setDraft({ ...draft, skills: [...draft.skills, newSkillInput.trim()] });
                        }
                        setNewSkillInput('');
                      }
                    }}
                    placeholder="Add skill and press Enter"
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-base sm:text-xs outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (newSkillInput.trim() && !draft.skills.includes(newSkillInput.trim())) {
                        setDraft({ ...draft, skills: [...draft.skills, newSkillInput.trim()] });
                        setNewSkillInput('');
                      }
                    }}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-700"
                  >
                    Add
                  </button>
                </div>
              </div>

              {/* Projects */}
              {draft.projects.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Projects ({draft.projects.length})
                  </h3>
                  {draft.projects.map((proj, idx) => (
                    <div key={proj.id} className="p-3 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={proj.name}
                          onChange={(e) => {
                            const next = [...draft.projects];
                            next[idx] = { ...proj, name: e.target.value };
                            setDraft({ ...draft, projects: next });
                          }}
                          placeholder="Project Name"
                          className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              ...draft,
                              projects: draft.projects.filter((p) => p.id !== proj.id),
                            })
                          }
                          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600"
                          aria-label={`Remove ${proj.name}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={proj.techStack}
                        onChange={(e) => {
                          const next = [...draft.projects];
                          next[idx] = { ...proj, techStack: e.target.value };
                          setDraft({ ...draft, projects: next });
                        }}
                        placeholder="Tech stack"
                        className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}

              {/* Preserved Section Order & Additional Sections (e.g. Core Strength) */}
              {draft.customSections && draft.customSections.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                    Preserved Sections ({draft.customSections.length})
                  </h3>
                  {draft.customSections.map((sec, sIdx) => (
                    <div key={sec.id} className="p-3 rounded-2xl border border-indigo-200 bg-indigo-50/30 space-y-2">
                      <input
                        type="text"
                        value={sec.heading}
                        onChange={(e) => {
                          const next = [...(draft.customSections || [])];
                          next[sIdx] = { ...sec, heading: e.target.value };
                          setDraft({ ...draft, customSections: next });
                        }}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-900"
                      />
                      <textarea
                        rows={3}
                        value={sec.items.join('\n')}
                        onChange={(e) => {
                          const next = [...(draft.customSections || [])];
                          next[sIdx] = { ...sec, items: e.target.value.split('\n') };
                          setDraft({ ...draft, customSections: next });
                        }}
                        className="w-full p-2.5 rounded-xl border border-slate-200 bg-white text-base sm:text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}

              {draft.sectionOrderPreserved && draft.sectionOrderPreserved.length > 0 && (
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                  <strong className="text-slate-800 block mb-1">Original Section Order Preserved:</strong>
                  <div className="flex flex-wrap gap-1.5">
                    {draft.sectionOrderPreserved.map((h, i) => (
                      <span key={`${h}-${i}`} className="px-2 py-0.5 rounded-full bg-white border border-slate-200 font-semibold">
                        {i + 1}. {h}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (stage === 'review') {
                if (originalFileMeta?.fileId) {
                  fetch(`/api/resume-builder/original/${encodeURIComponent(originalFileMeta.fileId)}`, {
                    method: 'DELETE',
                  }).catch(() => {});
                }
                setOriginalFileMeta(null);
                setStage('upload');
                setErrorMsg(null);
              } else {
                resetAndClose(false);
              }
            }}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 touch-manipulation"
          >
            {stage === 'review' ? '← Upload Another File' : 'Cancel'}
          </button>

          {stage === 'review' && draft && (
            <button
              type="submit"
              form="confirm-imported-resume-form"
              disabled={saving}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-sm touch-manipulation"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Creating Version…</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Create New Version &amp; Preview</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

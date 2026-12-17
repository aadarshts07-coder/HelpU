'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  X,
  Send,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
  FileText,
  Loader2,
  PauseCircle,
  Ban,
} from 'lucide-react';
import { useLockBodyScroll } from '@/lib/useLockBodyScroll';
import type { OriginalUploadedResumeMeta, ResumeBuilderData } from '@/lib/userToolsStore';
import type { JobMatchResult } from '@/lib/resumeJobMatcher';
import type { UserSettings } from '@/lib/types';

export interface ReviewableJobMatch extends JobMatchResult {
  supportsDirectSubmit?: boolean;
  applyPolicyReason?: string;
  isBlacklisted?: boolean;
}

interface JobApplyReviewModalProps {
  isOpen: boolean;
  items: ReviewableJobMatch[];
  resumeVersionId?: string;
  resumeVersionLabel: string;
  resume: ResumeBuilderData;
  originalFile?: OriginalUploadedResumeMeta;
  defaultUseOriginal?: boolean;
  settings: UserSettings | null;
  dailyApplicationsCount: number;
  onClose: () => void;
  onAppliedOrUpdated: (jobId: string, newStatus: 'Applied' | 'Needs Action' | 'Failed', companyTitleKey: string) => void;
}

type ItemReviewState = {
  checked: boolean;
  phase: 'pending_review' | 'awaiting_external_confirm' | 'applied' | 'needs_action' | 'failed';
  message?: string;
};

function companyTitleKey(company: string, title: string): string {
  return `${(company || '').toLowerCase().trim()}__${(title || '').toLowerCase().trim()}`;
}

function buildCoverLetterDraft(resume: ResumeBuilderData, item?: ReviewableJobMatch): string {
  const name = resume.fullName?.trim() || 'Candidate';
  const role = resume.headline?.trim() || item?.job.title || 'the role';
  const skillsList = (
    item && item.matchedSkills.length > 0 ? item.matchedSkills : resume.skills.slice(0, 5)
  ).join(', ');
  const summaryPart = resume.summary?.trim() ? `\n\n${resume.summary.trim()}` : '';
  const targetCompany = item ? item.job.company : 'your company';
  const targetTitle = item ? item.job.title : role;

  return (
    `Dear ${targetCompany} Hiring Team,\n\n` +
    `I am applying for the ${targetTitle} role at ${targetCompany}. ` +
    `My background as a ${role}${skillsList ? ` includes hands-on work with ${skillsList}` : ''}.` +
    `${summaryPart}\n\nThank you for your consideration.\n${name}`
  );
}

export default function JobApplyReviewModal({
  isOpen,
  items,
  resumeVersionId,
  resumeVersionLabel,
  resume,
  originalFile,
  defaultUseOriginal = false,
  settings,
  dailyApplicationsCount,
  onClose,
  onAppliedOrUpdated,
}: JobApplyReviewModalProps) {
  useLockBodyScroll(isOpen);

  const [useOriginalFile, setUseOriginalFile] = useState<boolean>(
    Boolean(originalFile && defaultUseOriginal)
  );
  const [fullName, setFullName] = useState(resume.fullName || '');
  const [email, setEmail] = useState(resume.email || '');
  const [phone, setPhone] = useState(resume.phone || '');
  const [location, setLocation] = useState(resume.location || '');
  const [noticePeriod, setNoticePeriod] = useState('');
  const [expectedSalaryInr, setExpectedSalaryInr] = useState('');
  const [additionalNote, setAdditionalNote] = useState('');
  const [coverLetter, setCoverLetter] = useState('');
  const [obstacleReason, setObstacleReason] = useState('Login / verification wall required on portal');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [itemStates, setItemStates] = useState<Record<string, ItemReviewState>>({});

  useEffect(() => {
    if (!isOpen) return;
    setUseOriginalFile(Boolean(originalFile));
    setFullName(resume.fullName || '');
    setEmail(resume.email || '');
    setPhone(resume.phone || '');
    setLocation(resume.location || '');
    setNoticePeriod('');
    setExpectedSalaryInr('');
    setAdditionalNote('');
    setCoverLetter(buildCoverLetterDraft(resume, items[0]));
    setFormError(null);

    const nextStates: Record<string, ItemReviewState> = {};
    for (const entry of items) {
      const blocked = Boolean(entry.isBlacklisted);
      nextStates[entry.job.id] = {
        checked: !blocked,
        phase: 'pending_review',
        message: blocked ? `${entry.job.company} is in your blocked companies list.` : undefined,
      };
    }
    setItemStates(nextStates);
  }, [isOpen, items, resume, originalFile]);

  if (!isOpen || items.length === 0) return null;

  const isPaused = Boolean(settings?.isPaused);
  const threshold = settings?.jobMatchThreshold ?? 70;
  const dailyLimit = settings?.dailyApplicationLimit ?? 20;
  const remainingQuota = Math.max(0, dailyLimit - dailyApplicationsCount);

  const validateRequiredAnswers = (): boolean => {
    if (!fullName.trim()) {
      setFormError('Full Name is missing from your resume. Please enter it before continuing.');
      return false;
    }
    if (!email.trim()) {
      setFormError('Email address is missing from your resume. Please enter it before continuing.');
      return false;
    }
    if (!noticePeriod.trim()) {
      setFormError('Notice Period is required. Enter your real notice period (we never invent answers).');
      return false;
    }
    if (!expectedSalaryInr.trim()) {
      setFormError('Expected Salary (INR) is required. Enter your real expectation before continuing.');
      return false;
    }
    setFormError(null);
    return true;
  };

  const buildPayloadBase = (entry: ReviewableJobMatch) => ({
    approved: true,
    job: {
      id: entry.job.id,
      title: entry.job.title,
      company: entry.job.company,
      location: entry.job.location,
      workMode: entry.job.work_mode,
      jobType: entry.job.job_type || 'fulltime',
      salary: entry.job.salary_or_stipend,
      salaryCurrency: entry.job.salary_currency,
      source: entry.job.isOfficialCareersSite ? 'Official Careers Site' : 'Employer',
      url: entry.job.applyUrl || entry.job.url,
      matchScore: entry.matchScore,
    },
    resumeVersionId,
    resumeVersionLabel,
    useOriginalFile: Boolean(useOriginalFile && originalFile),
    originalFileId: useOriginalFile && originalFile ? originalFile.fileId : undefined,
    resumeSnapshot: {
      fullName: fullName.trim(),
      email: email.trim(),
      phone: phone.trim(),
      location: location.trim(),
      headline: resume.headline || '',
    },
    coverLetter: coverLetter.trim(),
    screeningAnswers: {
      noticePeriod: noticePeriod.trim(),
      expectedSalaryInr: expectedSalaryInr.trim(),
      additionalNote: additionalNote.trim(),
    },
  });

  const handleApproveAndSubmitDirectJobs = async () => {
    if (!validateRequiredAnswers()) return;
    if (isPaused) {
      setFormError('Auto-Apply is currently paused. Click the Play button in the top bar or resume in Settings before auto-submitting.');
      return;
    }

    const approvedDirectItems = items.filter(
      (entry) =>
        entry.supportsDirectSubmit &&
        itemStates[entry.job.id]?.checked &&
        itemStates[entry.job.id]?.phase === 'pending_review'
    );

    if (approvedDirectItems.length === 0) {
      setFormError('No checked direct-submit jobs ready. Other postings open the employer page via "Apply" below.');
      return;
    }

    setSubmitting(true);
    try {
      for (const entry of approvedDirectItems) {
        const res = await fetch('/api/resume-builder/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...buildPayloadBase(entry),
            action: 'check_and_submit',
            isAutoApply: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        const key = companyTitleKey(entry.job.company, entry.job.title);

        if (res.ok && data.markedApplied) {
          setItemStates((prev) => ({
            ...prev,
            [entry.job.id]: {
              checked: false,
              phase: 'applied',
              message: data.message || 'Submitted and recorded as Applied.',
            },
          }));
          onAppliedOrUpdated(entry.job.id, 'Applied', key);
        } else {
          setItemStates((prev) => ({
            ...prev,
            [entry.job.id]: {
              ...prev[entry.job.id],
              phase: 'failed',
              message: data.error || data.message || 'Submission could not be completed.',
            },
          }));
          onAppliedOrUpdated(entry.job.id, 'Failed', key);
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenExternalSite = async (entry: ReviewableJobMatch) => {
    if (!validateRequiredAnswers()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/resume-builder/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...buildPayloadBase(entry),
          action: 'save_needs_action',
          isAutoApply: false,
          obstacleReason: entry.applyPolicyReason || `Application opened for ${entry.job.company}.`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const key = companyTitleKey(entry.job.company, entry.job.title);
      if (res.status === 409) {
        setItemStates((prev) => ({
          ...prev,
          [entry.job.id]: { checked: false, phase: 'applied', message: data.error },
        }));
        onAppliedOrUpdated(entry.job.id, 'Applied', key);
        return;
      }

      if (typeof window !== 'undefined') {
        window.open(entry.job.applyUrl || entry.job.url, '_blank', 'noopener,noreferrer');
      }
      setItemStates((prev) => ({
        ...prev,
        [entry.job.id]: {
          ...prev[entry.job.id],
          phase: 'awaiting_external_confirm',
          message: `Opened ${entry.job.company} application page in a new tab. Confirm below only if you submitted.`,
        },
      }));
      onAppliedOrUpdated(entry.job.id, 'Needs Action', key);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmExternalAction = async (
    entry: ReviewableJobMatch,
    outcome: 'confirm_external_applied' | 'paused_at_verification'
  ) => {
    if (!validateRequiredAnswers()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/resume-builder/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...buildPayloadBase(entry),
          action: outcome,
          isAutoApply: false,
          obstacleReason: outcome === 'paused_at_verification' ? obstacleReason : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const key = companyTitleKey(entry.job.company, entry.job.title);

      if (!res.ok) {
        setFormError(data.error || 'Could not update application status.');
        return;
      }

      if (outcome === 'confirm_external_applied' && data.markedApplied) {
        setItemStates((prev) => ({
          ...prev,
          [entry.job.id]: {
            checked: false,
            phase: 'applied',
            message: 'Confirmed submitted and marked Applied in Application Tracker.',
          },
        }));
        onAppliedOrUpdated(entry.job.id, 'Applied', key);
      } else {
        setItemStates((prev) => ({
          ...prev,
          [entry.job.id]: {
            ...prev[entry.job.id],
            phase: 'needs_action',
            message: data.message || 'Saved as Needs Action in Application Tracker.',
          },
        }));
        onAppliedOrUpdated(entry.job.id, 'Needs Action', key);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const directReadyCount = items.filter(
    (entry) =>
      entry.supportsDirectSubmit &&
      itemStates[entry.job.id]?.checked &&
      itemStates[entry.job.id]?.phase === 'pending_review'
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="apply-review-title"
    >
      <div className="bg-white w-full h-full sm:h-auto sm:max-h-[90dvh] sm:max-w-3xl sm:rounded-3xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/70 shrink-0">
          <div className="min-w-0">
            <h2 id="apply-review-title" className="text-base sm:text-lg font-black text-slate-900 truncate">
              Review Applications Before Submitting ({items.length})
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Nothing is sent until you review the resume, verify answers, and approve each item.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close review modal"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* Auto-Apply Status Strip */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {isPaused ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-bold">
                  <PauseCircle className="w-3.5 h-3.5" />
                  Auto-Apply Paused
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Auto-Apply Active
                </span>
              )}
              <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold">
                Min Match: {threshold}%
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold">
                Daily Left: {remainingQuota}/{dailyLimit}
              </span>
            </div>
            <Link href="/settings" className="text-indigo-600 font-bold hover:underline">
              Edit Auto-Apply Settings →
            </Link>
          </div>

          {formError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Resume Attachment Selector */}
          <div className="rounded-2xl border border-slate-200 p-4 space-y-2.5 bg-white">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-indigo-600" />
              <span>Resume to Attach</span>
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {originalFile && (
                <label
                  className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 text-xs ${
                    useOriginalFile
                      ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 font-bold'
                      : 'border-slate-200 bg-slate-50 text-slate-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="review-resume-type"
                    checked={useOriginalFile}
                    onChange={() => setUseOriginalFile(true)}
                    className="mt-0.5 accent-indigo-600"
                  />
                  <span className="min-w-0">
                    <span className="block truncate">Original Uploaded File</span>
                    <span className="block text-[11px] font-medium text-slate-500 truncate">
                      {originalFile.fileName}
                    </span>
                  </span>
                </label>
              )}

              <label
                className={`p-3 rounded-xl border cursor-pointer flex items-start gap-2.5 text-xs ${
                  !useOriginalFile
                    ? 'border-indigo-500 bg-indigo-50/70 text-indigo-950 font-bold'
                    : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <input
                  type="radio"
                  name="review-resume-type"
                  checked={!useOriginalFile}
                  onChange={() => setUseOriginalFile(false)}
                  className="mt-0.5 accent-indigo-600"
                />
                <span className="min-w-0">
                  <span className="block truncate">Created / Edited Version</span>
                  <span className="block text-[11px] font-medium text-slate-500 truncate">
                    {resumeVersionLabel}
                  </span>
                </span>
              </label>
            </div>
          </div>

          {/* Candidate & Screening Answers (Never Invented) */}
          <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                Application Form Answers (Required)
              </h3>
              <span className="text-[11px] font-medium text-slate-500">
                Missing details must be entered by you — never auto-guessed
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="review-full-name">
                  Full Name *
                </label>
                <input
                  id="review-full-name"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="review-email">
                  Email *
                </label>
                <input
                  id="review-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="review-notice">
                  Notice Period *
                </label>
                <input
                  id="review-notice"
                  type="text"
                  placeholder="e.g. Immediate, 15 days, 30 days"
                  value={noticePeriod}
                  onChange={(e) => setNoticePeriod(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="review-salary">
                  Expected Salary (INR) *
                </label>
                <input
                  id="review-salary"
                  type="text"
                  placeholder="e.g. ₹14 LPA or Negotiable"
                  value={expectedSalaryInr}
                  onChange={(e) => setExpectedSalaryInr(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="review-cover-letter">
                Cover Letter
              </label>
              <textarea
                id="review-cover-letter"
                rows={3}
                value={coverLetter}
                onChange={(e) => setCoverLetter(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none resize-y"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1" htmlFor="review-note">
                Additional Note for Screening / Tracker (Optional)
              </label>
              <input
                id="review-note"
                type="text"
                placeholder="Work authorization, portfolio link, or note"
                value={additionalNote}
                onChange={(e) => setAdditionalNote(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
              />
            </div>
          </div>

          {/* Review Job Queue */}
          <div className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              Jobs in Review List ({items.length})
            </h3>

            {items.map((entry) => {
              const st = itemStates[entry.job.id] || { checked: true, phase: 'pending_review' };
              const belowThreshold = entry.matchScore < threshold;

              return (
                <div
                  key={entry.job.id}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <label className="flex items-start gap-3 min-w-0 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={st.checked}
                        disabled={Boolean(entry.isBlacklisted) || st.phase === 'applied'}
                        onChange={(e) =>
                          setItemStates((prev) => ({
                            ...prev,
                            [entry.job.id]: { ...st, checked: e.target.checked },
                          }))
                        }
                        className="mt-1 w-4 h-4 accent-indigo-600 rounded shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-extrabold text-slate-900">{entry.job.title}</div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {entry.job.company} · {entry.job.location}
                          {entry.job.isOfficialCareersSite && (
                            <>
                              {' '}· <span className="font-semibold text-emerald-700">Official Careers Site</span>
                            </>
                          )}{' '}
                          · <span className="font-bold">{entry.matchScore}% match</span>
                        </div>
                      </div>
                    </label>

                    <div className="shrink-0">
                      {entry.isBlacklisted ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                          <Ban className="w-3 h-3" />
                          Blocked Company
                        </span>
                      ) : entry.supportsDirectSubmit ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Direct Submit
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                          Apply
                        </span>
                      )}
                    </div>
                  </div>

                  {belowThreshold && !entry.isBlacklisted && (
                    <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-1.5 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Match score ({entry.matchScore}%) is below your Auto-Apply minimum ({threshold}%). Automated submission will skip or mark Failed unless threshold is adjusted.
                      </span>
                    </div>
                  )}

                  {st.message && (
                    <div
                      className={`text-xs rounded-xl px-3 py-2 border font-medium flex items-start gap-2 ${
                        st.phase === 'applied'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : st.phase === 'failed'
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-indigo-50 border-indigo-200 text-indigo-900'
                      }`}
                    >
                      {st.phase === 'applied' ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{st.message}</span>
                    </div>
                  )}

                  {/* Per-item external apply / confirmation */}
                  {!entry.supportsDirectSubmit && st.phase !== 'applied' && !entry.isBlacklisted && (
                    <div className="pt-1 flex flex-col gap-2">
                      {st.phase !== 'awaiting_external_confirm' ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl p-2.5">
                          <span className="text-[11px] text-slate-600">
                            {entry.applyPolicyReason || `${entry.job.company} requires completing submission on their careers page.`}
                          </span>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleOpenExternalSite(entry)}
                            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50 touch-manipulation"
                          >
                            <span>Apply</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-3 space-y-2.5">
                          <p className="text-xs font-bold text-slate-900">
                            Did you submit your application at {entry.job.company}?
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleConfirmExternalAction(entry, 'confirm_external_applied')}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 touch-manipulation"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Yes, I Submitted</span>
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => {
                                setObstacleReason('Login / CAPTCHA stopped external submission');
                                handleConfirmExternalAction(entry, 'paused_at_verification');
                              }}
                              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-bold touch-manipulation"
                            >
                              Stopped at Login / CAPTCHA
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shrink-0">
          <p className="text-[11px] text-slate-500">
            Every saved, external, submitted, or failed attempt is recorded automatically in Application Tracker.
          </p>
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold touch-manipulation"
            >
              Done / Close
            </button>
            {directReadyCount > 0 && (
              <button
                type="button"
                disabled={submitting || isPaused}
                onClick={handleApproveAndSubmitDirectJobs}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm touch-manipulation"
              >
                {submitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Approve & Auto-Submit ({directReadyCount})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

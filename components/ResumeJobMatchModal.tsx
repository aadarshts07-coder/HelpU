'use client';

import React, { useEffect, useState } from 'react';
import {
  Briefcase,
  Search,
  X,
  Plus,
  Loader2,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  MapPin,
  Sparkles,
  AlertCircle,
  CheckCircle2,
  Compass,
  Send,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
} from 'lucide-react';
import { OriginalUploadedResumeMeta, ResumeBuilderData } from '@/lib/userToolsStore';
import { useLockBodyScroll } from '@/lib/useLockBodyScroll';
import {
  analyzeResumeForJobMatch,
  BroaderSearchSuggestion,
  JobMatchResult,
  ResumeMatchLevel,
  ResumeSearchProfile,
  ResumeWorkMode,
} from '@/lib/resumeJobMatcher';
import type { ExternalBoardCard } from '@/lib/findJobsUrls';
import JobSalaryDisplay from './JobSalaryDisplay';

interface ResumeJobMatchModalProps {
  isOpen: boolean;
  resume: ResumeBuilderData;
  activeVersionLabel: string;
  originalFile?: OriginalUploadedResumeMeta;
  onClose: () => void;
}

interface BoardLinkItem extends ExternalBoardCard {
  liveMatchCount?: number;
}

interface EnhancedJobMatchResult extends JobMatchResult {
  supportsDirectSubmit?: boolean;
  applyPolicyReason?: string;
}

function normalizeCompanyTitleKey(company: string, title: string): string {
  return `${(company || '').toLowerCase().trim()}__${(title || '').toLowerCase().trim()}`;
}

function draftCoverLetterFromResume(resume: ResumeBuilderData, match: EnhancedJobMatchResult): string {
  const candidateName = resume.fullName.trim() || 'Candidate';
  const roleLabel = resume.headline.trim() || match.job.title;
  const topSkills = (match.matchedSkills.length > 0 ? match.matchedSkills : resume.skills.slice(0, 5)).join(', ');
  const summaryLine = resume.summary.trim() ? `\n\n${resume.summary.trim()}` : '';
  const skillsLine = topSkills ? ` My background includes ${topSkills}.` : '';

  return (
    `Dear ${match.job.company} Hiring Team,\n\n` +
    `I am applying for the ${match.job.title} position at ${match.job.company}. ` +
    `As a ${roleLabel}, I am excited to contribute to your team.${skillsLine}` +
    `${summaryLine}\n\n` +
    `Thank you for your consideration.\n${candidateName}`
  );
}

export default function ResumeJobMatchModal({
  isOpen,
  resume,
  activeVersionLabel,
  originalFile,
  onClose,
}: ResumeJobMatchModalProps) {
  const [criteria, setCriteria] = useState<ResumeSearchProfile>({
    jobTitle: '',
    skills: [],
    experienceLevel: 'all',
    location: '',
    workMode: 'all',
  });
  const [newSkill, setNewSkill] = useState('');

  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [matches, setMatches] = useState<EnhancedJobMatchResult[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [externalBoards, setExternalBoards] = useState<BoardLinkItem[]>([]);
  const [broaderSuggestions, setBroaderSuggestions] = useState<BroaderSearchSuggestion[]>([]);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  // Apply selection & Pre-Submit Approval queue state
  const [selectedJobIds, setSelectedJobIds] = useState<string[]>([]);
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());
  const [appliedKeys, setAppliedKeys] = useState<Set<string>>(new Set());

  const [reviewQueue, setReviewQueue] = useState<EnhancedJobMatchResult[]>([]);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [applicantName, setApplicantName] = useState('');
  const [applicantEmail, setApplicantEmail] = useState('');
  const [applicantPhone, setApplicantPhone] = useState('');
  const [coverLetterDraft, setCoverLetterDraft] = useState('');
  const [noticePeriod, setNoticePeriod] = useState('');
  const [expectedSalaryInr, setExpectedSalaryInr] = useState('');
  const [additionalNote, setAdditionalNote] = useState('');
  const [userApproved, setUserApproved] = useState(false);
  const [applyWithOriginal, setApplyWithOriginal] = useState(true);
  const [submittingApply, setSubmittingApply] = useState(false);
  const [awaitingExternalConfirm, setAwaitingExternalConfirm] = useState<{
    applyUrl: string;
    reason: string;
  } | null>(null);

  useLockBodyScroll(isOpen);

  const loadAppliedHistory = async () => {
    try {
      const res = await fetch('/api/resume-builder/apply', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setAppliedJobIds(new Set(Array.isArray(data.appliedJobIds) ? data.appliedJobIds : []));
        setAppliedKeys(new Set(Array.isArray(data.appliedCompanyTitles) ? data.appliedCompanyTitles : []));
      }
    } catch {
      // safe non-fatal fallback
    }
  };

  useEffect(() => {
    if (isOpen) {
      const analyzed = analyzeResumeForJobMatch(resume);
      setCriteria(analyzed);
      setNewSkill('');
      setHasSearched(false);
      setErrorMsg(null);
      setStatusNotice(null);
      setMatches([]);
      setTotalMatches(0);
      setExternalBoards([]);
      setBroaderSuggestions([]);
      setSelectedJobIds([]);
      setReviewQueue([]);
      setReviewIndex(0);
      setAwaitingExternalConfirm(null);
      loadAppliedHistory();
    }
  }, [isOpen, resume, activeVersionLabel]);

  if (!isOpen) return null;

  const isJobAlreadyApplied = (job: EnhancedJobMatchResult['job']): boolean => {
    return (
      appliedJobIds.has(job.id) ||
      appliedKeys.has(normalizeCompanyTitleKey(job.company, job.title))
    );
  };

  const prepareReviewItem = (item: EnhancedJobMatchResult) => {
    setApplicantName(resume.fullName || '');
    setApplicantEmail(resume.email || '');
    setApplicantPhone(resume.phone || '');
    setCoverLetterDraft(draftCoverLetterFromResume(resume, item));
    setApplyWithOriginal(Boolean(originalFile));
    setUserApproved(false);
    setAwaitingExternalConfirm(null);
    setErrorMsg(null);
    setStatusNotice(null);
  };

  const openApprovalQueue = (items: EnhancedJobMatchResult[]) => {
    const eligible = items.filter((item) => !isJobAlreadyApplied(item.job));
    if (eligible.length === 0) {
      setErrorMsg('All selected jobs already have a recorded Applied entry in your Application Tracker.');
      return;
    }
    // Note: noticePeriod & expectedSalaryInr start blank ("") — never invented!
    setNoticePeriod('');
    setExpectedSalaryInr('');
    setAdditionalNote('');
    setReviewQueue(eligible);
    setReviewIndex(0);
    prepareReviewItem(eligible[0]);
  };

  const advanceOrFinishQueue = (message?: string) => {
    if (reviewIndex + 1 < reviewQueue.length) {
      const nextIdx = reviewIndex + 1;
      setReviewIndex(nextIdx);
      prepareReviewItem(reviewQueue[nextIdx]);
      if (message) setStatusNotice(message);
    } else {
      setReviewQueue([]);
      setReviewIndex(0);
      setSelectedJobIds([]);
      setAwaitingExternalConfirm(null);
      if (message) setStatusNotice(message);
    }
  };

  const handleApplyAction = async (
    action: 'check_and_submit' | 'confirm_external_applied' | 'paused_at_verification',
    obstacleReason?: string
  ) => {
    const currentItem = reviewQueue[reviewIndex];
    if (!currentItem) return;

    setErrorMsg(null);
    if (!applicantName.trim()) {
      setErrorMsg('Full Name is missing from your active resume. Please enter it before continuing.');
      return;
    }
    if (!applicantEmail.trim()) {
      setErrorMsg('Email address is missing from your active resume. Please enter it before continuing.');
      return;
    }
    if (!noticePeriod.trim()) {
      setErrorMsg('Notice Period is required. Please specify your notice period (we never guess it).');
      return;
    }
    if (!expectedSalaryInr.trim()) {
      setErrorMsg('Expected Salary (INR) is required. Please specify your real expectation (we never guess it).');
      return;
    }
    if (!userApproved) {
      setErrorMsg('Please check the approval box confirming you reviewed the resume, cover letter, and answers.');
      return;
    }

    setSubmittingApply(true);
    try {
      const res = await fetch('/api/resume-builder/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          approved: userApproved,
          job: {
            id: currentItem.job.id,
            title: currentItem.job.title,
            company: currentItem.job.company,
            location: currentItem.job.location || 'Remote',
            workMode: currentItem.job.work_mode || 'remote',
            jobType: currentItem.job.job_type || 'fulltime',
            salary: currentItem.job.salary_or_stipend || undefined,
            salaryCurrency: currentItem.job.salary_currency || undefined,
            source: currentItem.job.source,
            url: currentItem.job.url,
          },
          resumeVersionLabel: activeVersionLabel,
          useOriginalFile: Boolean(originalFile && applyWithOriginal),
          originalFileId: originalFile && applyWithOriginal ? originalFile.fileId : undefined,
          resumeSnapshot: {
            fullName: applicantName.trim(),
            email: applicantEmail.trim(),
            phone: applicantPhone.trim(),
            location: resume.location || '',
            headline: resume.headline || '',
          },
          coverLetter: coverLetterDraft.trim(),
          screeningAnswers: {
            noticePeriod: noticePeriod.trim(),
            expectedSalaryInr: expectedSalaryInr.trim(),
            additionalNote: additionalNote.trim(),
          },
          obstacleReason,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not process application.');
      }

      if (data.status === 'requires_manual_submit') {
        if (typeof window !== 'undefined' && data.applyUrl) {
          window.open(data.applyUrl, '_blank', 'noopener,noreferrer');
        }
        setAwaitingExternalConfirm({
          applyUrl: data.applyUrl || currentItem.job.url,
          reason: data.reason || 'This site requires manual review and submission on the employer page.',
        });
        return;
      }

      if (data.markedApplied) {
        setAppliedJobIds((prev) => new Set(prev).add(currentItem.job.id));
        setAppliedKeys((prev) =>
          new Set(prev).add(normalizeCompanyTitleKey(currentItem.job.company, currentItem.job.title))
        );
      }

      advanceOrFinishQueue(data.message);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Application step failed.');
    } finally {
      setSubmittingApply(false);
    }
  };

  const runSearch = async (overrideCriteria?: ResumeSearchProfile) => {
    const payload = overrideCriteria || criteria;
    if (!payload.jobTitle.trim()) {
      setErrorMsg('Please enter a target job title before searching.');
      return;
    }

    setSearching(true);
    setErrorMsg(null);
    setStatusNotice(null);
    setHasSearched(true);
    setReviewQueue([]);
    setSelectedJobIds([]);

    try {
      const res = await fetch('/api/resume-builder/match-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not run job matching.');
      }

      setMatches(Array.isArray(data.matches) ? data.matches : []);
      setTotalMatches(typeof data.totalMatches === 'number' ? data.totalMatches : 0);
      setExternalBoards(Array.isArray(data.externalBoards) ? data.externalBoards : []);
      setBroaderSuggestions(Array.isArray(data.broaderSuggestions) ? data.broaderSuggestions : []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Job matching failed. Please try again.');
    } finally {
      setSearching(false);
    }
  };

  const handleSaveJob = async (item: EnhancedJobMatchResult) => {
    const job = item.job;
    setSavingId(job.id);
    try {
      const res = await fetch('/api/find-jobs/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalId: job.id,
          title: job.title,
          company: job.company,
          location: job.location || 'Remote',
          workMode: job.work_mode || 'remote',
          jobType: job.job_type || 'fulltime',
          salary: job.salary_or_stipend || undefined,
          salaryCurrency: job.salary_currency || undefined,
          sourceName: job.source || 'Resume Match',
          sourceUrl: job.url,
          requiresFollowAttribution: Boolean(job.requires_follow_attribution),
          status: 'Saved',
          notes: `Matched ${item.matchScore}% from resume "${activeVersionLabel}"`,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not save job');
      }
      setSavedIds((prev) => ({ ...prev, [job.id]: true }));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not save job to tracker.');
    } finally {
      setSavingId(null);
    }
  };

  const addSkill = () => {
    const clean = newSkill.trim();
    if (!clean) return;
    if (!criteria.skills.some((s) => s.toLowerCase() === clean.toLowerCase())) {
      setCriteria({ ...criteria, skills: [...criteria.skills, clean] });
    }
    setNewSkill('');
  };

  const boardsWithoutLive = externalBoards.filter((b) => !b.liveMatchCount || b.liveMatchCount === 0);
  const currentReviewItem = reviewQueue[reviewIndex] || null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="resume-match-modal-title"
    >
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-4xl w-full max-h-[92dvh] flex flex-col border border-slate-200 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="resume-match-modal-title"
              className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2"
            >
              <Briefcase className="w-5 h-5 text-indigo-600 shrink-0" />
              <span>
                {currentReviewItem ? 'Review & Approve Application' : 'Find Matching Jobs'}
              </span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {currentReviewItem
                ? `Job ${reviewIndex + 1} of ${reviewQueue.length}: ${currentReviewItem.job.title} at ${currentReviewItem.job.company}`
                : `Analyzed from active version: ${activeVersionLabel} · Edit details below before searching.`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job matching dialog"
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {errorMsg && (
            <div
              role="alert"
              className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {statusNotice && (
            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{statusNotice}</span>
            </div>
          )}

          {/* PRE-SUBMISSION APPROVAL QUEUE VIEW */}
          {currentReviewItem ? (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => {
                  setReviewQueue([]);
                  setReviewIndex(0);
                  setAwaitingExternalConfirm(null);
                  setErrorMsg(null);
                }}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Job Matches</span>
              </button>

              {/* Submission Policy Notice */}
              <div
                className={`p-3.5 rounded-2xl border text-xs flex items-start gap-2.5 ${
                  currentReviewItem.supportsDirectSubmit
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                {currentReviewItem.supportsDirectSubmit ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <p className="font-bold">
                    {currentReviewItem.supportsDirectSubmit
                      ? `Official Direct Submit Supported (${currentReviewItem.job.source})`
                      : `Manual Submission Required (${currentReviewItem.job.source})`}
                  </p>
                  <p className="text-[11px] leading-relaxed">
                    {currentReviewItem.applyPolicyReason}
                  </p>
                </div>
              </div>

              {/* 1. Resume Snapshot & File Choice */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  1. Choose Resume to Apply With &amp; Details ({activeVersionLabel})
                </h3>

                {originalFile && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label
                      className={`p-3 rounded-xl border-2 cursor-pointer flex items-start gap-2.5 text-xs transition-all ${
                        applyWithOriginal
                          ? 'border-indigo-600 bg-indigo-50/70'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="apply-resume-choice"
                        checked={applyWithOriginal}
                        onChange={() => setApplyWithOriginal(true)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <div>
                        <span className="font-bold text-slate-900 block">
                          Original Uploaded File (Default)
                        </span>
                        <span className="text-[11px] text-slate-600 break-all">
                          {originalFile.fileName} ({originalFile.fileType.toUpperCase()})
                        </span>
                      </div>
                    </label>

                    <label
                      className={`p-3 rounded-xl border-2 cursor-pointer flex items-start gap-2.5 text-xs transition-all ${
                        !applyWithOriginal
                          ? 'border-indigo-600 bg-indigo-50/70'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <input
                        type="radio"
                        name="apply-resume-choice"
                        checked={!applyWithOriginal}
                        onChange={() => setApplyWithOriginal(false)}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <div>
                        <span className="font-bold text-slate-900 block">
                          Edited Resume Builder Version
                        </span>
                        <span className="text-[11px] text-slate-600">
                          {activeVersionLabel} (form &amp; template edits)
                        </span>
                      </div>
                    </label>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label htmlFor="app-full-name" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      id="app-full-name"
                      type="text"
                      value={applicantName}
                      onChange={(e) => setApplicantName(e.target.value)}
                      placeholder="Required from resume"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="app-email" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Email *
                    </label>
                    <input
                      id="app-email"
                      type="email"
                      value={applicantEmail}
                      onChange={(e) => setApplicantEmail(e.target.value)}
                      placeholder="Required from resume"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="app-phone" className="block text-[11px] font-bold text-slate-700 mb-1">
                      Phone (optional)
                    </label>
                    <input
                      id="app-phone"
                      type="tel"
                      value={applicantPhone}
                      onChange={(e) => setApplicantPhone(e.target.value)}
                      placeholder="Optional"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Skills included: {resume.skills.slice(0, 12).join(', ') || 'None specified'}
                </p>
              </div>

              {/* 2. Tailored Cover Letter */}
              <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-2">
                <label htmlFor="app-cover-letter" className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  2. Cover Letter (Editable)
                </label>
                <textarea
                  id="app-cover-letter"
                  rows={5}
                  value={coverLetterDraft}
                  onChange={(e) => setCoverLetterDraft(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 text-base sm:text-xs outline-none focus:border-indigo-500"
                />
              </div>

              {/* 3. Screening Answers (Never Invented) */}
              <div className="p-4 rounded-2xl border border-indigo-200 bg-indigo-50/40 space-y-3">
                <div>
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-indigo-900">
                    3. Required Screening Answers (Never Invented)
                  </h3>
                  <p className="text-[11px] text-slate-600">
                    Your uploaded/built resume does not contain your current notice period or expected CTC. Enter them accurately below:
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="app-notice-period" className="block text-xs font-bold text-slate-800 mb-1">
                      Notice Period *
                    </label>
                    <input
                      id="app-notice-period"
                      type="text"
                      value={noticePeriod}
                      onChange={(e) => setNoticePeriod(e.target.value)}
                      placeholder="e.g. Immediate, 15 days, 30 days"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {['Immediate', '15 days', '30 days', '60 days'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setNoticePeriod(preset)}
                          className="px-2 py-0.5 rounded-lg border border-slate-300 bg-white hover:bg-indigo-50 text-[11px] font-semibold text-slate-700"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="app-expected-salary" className="block text-xs font-bold text-slate-800 mb-1">
                      Expected Salary (INR / LPA) *
                    </label>
                    <input
                      id="app-expected-salary"
                      type="text"
                      value={expectedSalaryInr}
                      onChange={(e) => setExpectedSalaryInr(e.target.value)}
                      placeholder="e.g. ₹18 LPA or Negotiable"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* 4. Explicit Approval & Action */}
              {!awaitingExternalConfirm ? (
                <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
                  <label className="flex items-start gap-2.5 text-xs font-semibold text-slate-800 cursor-pointer">
                    <input
                      id="app-approval-checkbox"
                      type="checkbox"
                      checked={userApproved}
                      onChange={(e) => setUserApproved(e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-indigo-600"
                    />
                    <span>
                      I approve using the resume details, cover letter, notice period, and expected salary above for{' '}
                      <strong>{currentReviewItem.job.title}</strong> at <strong>{currentReviewItem.job.company}</strong>.
                    </span>
                  </label>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => advanceOrFinishQueue()}
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-700"
                    >
                      Skip Job
                    </button>
                    <button
                      type="button"
                      disabled={submittingApply}
                      onClick={() => handleApplyAction('check_and_submit')}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 shadow-sm"
                    >
                      {submittingApply ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Processing…</span>
                        </>
                      ) : currentReviewItem.supportsDirectSubmit ? (
                        <>
                          <Send className="w-4 h-4" />
                          <span>Approve &amp; Submit Application</span>
                        </>
                      ) : (
                        <>
                          <ExternalLink className="w-4 h-4" />
                          <span>Approve &amp; Open Application Page ↗</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ) : (
                /* External Site Manual Submission / Login / CAPTCHA Confirmation Step */
                <div className="p-4 rounded-2xl border-2 border-indigo-200 bg-indigo-50/50 space-y-3">
                  <h4 className="text-xs font-extrabold text-indigo-900">
                    Waiting for Your Submission on {currentReviewItem.job.company}
                  </h4>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {awaitingExternalConfirm.reason} We opened{' '}
                    <a
                      href={awaitingExternalConfirm.applyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-bold text-indigo-700 underline"
                    >
                      the application page ↗
                    </a>
                    . Submit manually there, or tell us if a login, CAPTCHA, or verification check blocked you:
                  </p>
                  <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      disabled={submittingApply}
                      onClick={() => handleApplyAction('confirm_external_applied')}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Confirm: I Submitted on Site ✓ (Mark Applied)</span>
                    </button>
                    <button
                      type="button"
                      disabled={submittingApply}
                      onClick={() =>
                        handleApplyAction('paused_at_verification', 'Login / CAPTCHA / verification gate')
                      }
                      className="min-h-[44px] px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold"
                    >
                      Paused at Login / CAPTCHA / Verification
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Editable Criteria Panel */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3.5">
                <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-indigo-700">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Extracted Resume Profile (Editable)</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label htmlFor="rm-job-title" className="block text-xs font-bold text-slate-700 mb-1">
                      Target Job Title
                    </label>
                    <input
                      id="rm-job-title"
                      type="text"
                      value={criteria.jobTitle}
                      onChange={(e) => setCriteria({ ...criteria, jobTitle: e.target.value })}
                      placeholder="e.g. Full Stack Engineer"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div>
                    <label htmlFor="rm-exp-level" className="block text-xs font-bold text-slate-700 mb-1">
                      Experience Level
                    </label>
                    <select
                      id="rm-exp-level"
                      value={criteria.experienceLevel}
                      onChange={(e) =>
                        setCriteria({ ...criteria, experienceLevel: e.target.value as ResumeMatchLevel })
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    >
                      <option value="all">All Levels</option>
                      <option value="intern">Intern / Student</option>
                      <option value="entry">Entry / Junior</option>
                      <option value="mid">Mid-Level</option>
                      <option value="senior">Senior / Lead</option>
                    </select>
                  </div>

                  <div>
                    <label htmlFor="rm-work-mode" className="block text-xs font-bold text-slate-700 mb-1">
                      Work Mode
                    </label>
                    <select
                      id="rm-work-mode"
                      value={criteria.workMode}
                      onChange={(e) =>
                        setCriteria({ ...criteria, workMode: e.target.value as ResumeWorkMode })
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs font-semibold outline-none focus:border-indigo-500"
                    >
                      <option value="all">Any Mode</option>
                      <option value="remote">Remote</option>
                      <option value="hybrid">Hybrid</option>
                      <option value="onsite">On-site</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label htmlFor="rm-location" className="block text-xs font-bold text-slate-700 mb-1">
                      Preferred Location (optional)
                    </label>
                    <input
                      id="rm-location"
                      type="text"
                      value={criteria.location}
                      onChange={(e) => setCriteria({ ...criteria, location: e.target.value })}
                      placeholder="e.g. Bengaluru, India or leave blank"
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs outline-none focus:border-indigo-500"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label htmlFor="rm-add-skill" className="block text-xs font-bold text-slate-700 mb-1">
                      Add / Edit Skills ({criteria.skills.length})
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="rm-add-skill"
                        type="text"
                        value={newSkill}
                        onChange={(e) => setNewSkill(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            addSkill();
                          }
                        }}
                        placeholder="Add skill (e.g. Kubernetes, GraphQL)"
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-base sm:text-xs outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={addSkill}
                        className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add</span>
                      </button>
                    </div>
                  </div>
                </div>

                {criteria.skills.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {criteria.skills.map((sk) => (
                      <span
                        key={sk}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-800"
                      >
                        <span>{sk}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCriteria({
                              ...criteria,
                              skills: criteria.skills.filter((s) => s !== sk),
                            })
                          }
                          aria-label={`Remove skill ${sk}`}
                          className="text-indigo-500 hover:text-rose-600"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-slate-500">
                    Select jobs below and review every resume, cover letter, and answer before applying.
                  </p>
                  <button
                    type="button"
                    disabled={searching}
                    onClick={() => runSearch()}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-sm sm:text-xs font-bold inline-flex items-center justify-center gap-2 shadow-sm touch-manipulation shrink-0"
                  >
                    {searching ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Searching &amp; Ranking Jobs…</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4" />
                        <span>Search Matching Jobs</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Results Area */}
              {hasSearched && !searching && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-black text-slate-900">
                      {matches.length > 0
                        ? `Top ${matches.length} Live Matches${totalMatches > matches.length ? ` (out of ${totalMatches})` : ''} Ranked by Fit`
                        : 'No Exact Live Matches Found'}
                    </h3>

                    {selectedJobIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          openApprovalQueue(matches.filter((m) => selectedJobIds.includes(m.job.id)))
                        }
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Review &amp; Apply Selected ({selectedJobIds.length})</span>
                      </button>
                    )}
                  </div>

                  {matches.length > 0 ? (
                    <div className="space-y-3">
                      {matches.map((item) => {
                        const { job, matchScore, matchedSkills, missingSkills } = item;
                        const isSaved = Boolean(savedIds[job.id]);
                        const isSaving = savingId === job.id;
                        const alreadyApplied = isJobAlreadyApplied(job);
                        const isChecked = selectedJobIds.includes(job.id);
                        const badgeTone =
                          matchScore >= 75
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : matchScore >= 50
                            ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200';

                        return (
                          <div
                            key={job.id}
                            className={`p-4 rounded-2xl border transition-colors space-y-3 ${
                              isChecked
                                ? 'border-indigo-500 bg-indigo-50/20'
                                : 'border-slate-200 bg-white hover:border-indigo-300'
                            }`}
                          >
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="flex items-start gap-3 min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  disabled={alreadyApplied}
                                  checked={isChecked}
                                  onChange={(e) => {
                                    if (e.target.checked) {
                                      setSelectedJobIds((prev) => [...prev, job.id]);
                                    } else {
                                      setSelectedJobIds((prev) => prev.filter((id) => id !== job.id));
                                    }
                                  }}
                                  aria-label={`Select ${job.title} at ${job.company}`}
                                  className="w-5 h-5 mt-0.5 accent-indigo-600 shrink-0 cursor-pointer disabled:opacity-40"
                                />

                                <div className="min-w-0 space-y-1 flex-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span className={`px-2.5 py-0.5 rounded-full border text-xs font-extrabold ${badgeTone}`}>
                                      {matchScore}% Match
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[11px] font-bold">
                                      {job.source}
                                    </span>
                                    {item.supportsDirectSubmit && (
                                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-bold">
                                        Official Direct Submit
                                      </span>
                                    )}
                                    {alreadyApplied && (
                                      <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[10px] font-extrabold">
                                        Applied ✓
                                      </span>
                                    )}
                                  </div>

                                  <h4 className="text-sm sm:text-base font-black text-slate-900 leading-snug">
                                    {job.title}
                                  </h4>

                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                                    <span className="font-bold text-slate-800">{job.company}</span>
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                                      {job.location || 'Remote'}
                                    </span>
                                  </div>

                                  <div className="pt-1">
                                    <JobSalaryDisplay
                                      salaryInr={job.salary_inr}
                                      rawSalary={job.salary_or_stipend}
                                      variant="card"
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Apply (with Pre-Submit Approval) + Save */}
                              <div className="flex sm:flex-col items-stretch gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={alreadyApplied}
                                  onClick={() => openApprovalQueue([item])}
                                  className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-200 disabled:text-slate-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs touch-manipulation"
                                >
                                  {alreadyApplied ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Applied ✓</span>
                                    </>
                                  ) : (
                                    <>
                                      <Send className="w-3.5 h-3.5" />
                                      <span>Apply</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  disabled={isSaving || isSaved}
                                  onClick={() => handleSaveJob(item)}
                                  className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation ${
                                    isSaved
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                      : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  {isSaved ? (
                                    <>
                                      <BookmarkCheck className="w-3.5 h-3.5" />
                                      <span>Saved ✓</span>
                                    </>
                                  ) : (
                                    <>
                                      <Bookmark className="w-3.5 h-3.5" />
                                      <span>{isSaving ? 'Saving…' : 'Save'}</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            {/* Matched & Missing Skills */}
                            {(matchedSkills.length > 0 || missingSkills.length > 0) && (
                              <div className="pt-2 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                                <div>
                                  <span className="text-[11px] font-bold text-emerald-700 block mb-1">
                                    Matched Skills ({matchedSkills.length})
                                  </span>
                                  {matchedSkills.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {matchedSkills.map((sk) => (
                                        <span
                                          key={sk}
                                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold"
                                        >
                                          <CheckCircle2 className="w-3 h-3" />
                                          {sk}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">Matched by role title</span>
                                  )}
                                </div>

                                <div>
                                  <span className="text-[11px] font-bold text-amber-800 block mb-1">
                                    Missing / Desired Skills ({missingSkills.length})
                                  </span>
                                  {missingSkills.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {missingSkills.map((sk) => (
                                        <span
                                          key={sk}
                                          className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold"
                                        >
                                          {sk}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-slate-400">No additional gaps flagged</span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-5 rounded-2xl border border-amber-200 bg-amber-50/60 space-y-3">
                      <div className="flex items-start gap-2.5">
                        <Compass className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            No live openings matched &ldquo;{criteria.jobTitle}&rdquo;
                            {criteria.location ? ` in "${criteria.location}"` : ''}.
                          </p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Try one of these broader search terms or use the prefilled external boards below:
                          </p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {broaderSuggestions.map((sug, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => {
                              const next: ResumeSearchProfile = {
                                jobTitle: sug.jobTitle,
                                skills: sug.skills,
                                location: sug.location,
                                workMode: sug.workMode,
                                experienceLevel: sug.experienceLevel,
                              };
                              setCriteria(next);
                              runSearch(next);
                            }}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-amber-300 hover:bg-amber-100 text-xs font-bold text-amber-900"
                          >
                            {sug.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {boardsWithoutLive.length > 0 && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                      <div>
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
                          Prefilled Search Links (Other Major Job Boards)
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          These platforms do not return public live results for this query without a direct board visit. Open with your target role &amp; location prefilled:
                        </p>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                        {boardsWithoutLive.map((board) => (
                          <a
                            key={board.id}
                            href={board.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 flex items-center justify-between gap-2 text-xs font-bold text-slate-800 touch-manipulation"
                          >
                            <span className="truncate">{board.name}</span>
                            <ExternalLink className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Briefcase,
  ExternalLink,
  Trash2,
  Plus,
  Layers,
  ShieldCheck,
  X,
} from 'lucide-react';
import { buildExternalBoardCards } from '@/lib/findJobsUrls';
import { SavedTrackedJob, TrackedJobStatus } from '@/lib/userToolsStore';
import JobSalaryDisplay from '@/components/JobSalaryDisplay';

const STATUS_OPTIONS: TrackedJobStatus[] = [
  'Saved',
  'Needs Action',
  'Applied',
  'Failed',
  'Interview',
  'Accepted',
  'Offer',
  'Rejected',
];

function getStatusBadgeClass(status: TrackedJobStatus): string {
  switch (status) {
    case 'Applied':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Accepted':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'Needs Action':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Failed':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Interview':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'Offer':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'Rejected':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    default:
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  }
}

interface SavedJobsTrackerSectionProps {
  onCountChange?: (count: number) => void;
  externalAddTrigger?: number;
}

export default function SavedJobsTrackerSection({
  onCountChange,
  externalAddTrigger = 0,
}: SavedJobsTrackerSectionProps) {
  const [savedJobs, setSavedJobs] = useState<SavedTrackedJob[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [trackerFilter, setTrackerFilter] = useState<'All' | TrackedJobStatus>('All');

  // Track External Job Modal
  const [showAddExternal, setShowAddExternal] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualCompany, setManualCompany] = useState('');
  const [manualLocation, setManualLocation] = useState('');
  const [manualSalary, setManualSalary] = useState('');
  const [manualBoard, setManualBoard] = useState('LinkedIn');
  const [manualUrl, setManualUrl] = useState('');
  const [manualStatus, setManualStatus] = useState<TrackedJobStatus>('Applied');
  const [submitting, setSubmitting] = useState(false);
  const [exchangeRateMeta, setExchangeRateMeta] = useState<{ rateDate?: string | null } | null>(null);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const notify = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const boardOptions = useMemo(
    () =>
      buildExternalBoardCards({
        jobTitle: '',
        location: '',
        workMode: 'all',
        experienceLevel: 'all',
        jobType: 'all',
      }),
    []
  );

  const fetchSavedJobs = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const res = await fetch('/api/find-jobs/saved', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data.jobs) ? data.jobs : [];
        setSavedJobs(list);
        if (data.exchangeRateMeta) setExchangeRateMeta(data.exchangeRateMeta);
        onCountChange?.(list.length);
      }
    } catch {
      // silent
    } finally {
      setLoadingSaved(false);
    }
  }, [onCountChange]);

  useEffect(() => {
    fetchSavedJobs();
  }, [fetchSavedJobs]);

  useEffect(() => {
    if (externalAddTrigger > 0) {
      setShowAddExternal(true);
    }
  }, [externalAddTrigger]);

  const handleStatusChange = async (id: string, status: TrackedJobStatus) => {
    try {
      const res = await fetch('/api/find-jobs/saved', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed');
      setSavedJobs((prev) => prev.map((j) => (j.id === id ? data.job : j)));
      window.dispatchEvent(new CustomEvent('helpu:notifications-updated'));
      notify('success', `Status updated to ${status}.`);
    } catch (err: any) {
      notify('error', err.message || 'Failed to update status');
    }
  };

  const handleNotesBlur = async (id: string, notes: string) => {
    try {
      await fetch('/api/find-jobs/saved', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, notes }),
      });
    } catch {
      // ignore background note error
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      const res = await fetch(`/api/find-jobs/saved?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSavedJobs((prev) => {
          const next = prev.filter((j) => j.id !== id);
          onCountChange?.(next.length);
          return next;
        });
        notify('success', 'Removed job from saved tracker.');
      }
    } catch {
      notify('error', 'Failed to remove job');
    }
  };

  const handleClearAllSaved = async () => {
    if (!window.confirm('Delete all your saved and tracked jobs?')) return;
    try {
      const res = await fetch('/api/find-jobs/saved?all=true', { method: 'DELETE' });
      if (res.ok) {
        setSavedJobs([]);
        onCountChange?.(0);
        notify('success', 'All saved tracker data deleted.');
      }
    } catch {
      notify('error', 'Could not delete saved jobs');
    }
  };

  const handleManualAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualCompany.trim()) return;

    setSubmitting(true);
    try {
      const safeUrl =
        manualUrl.trim() && /^https?:\/\//i.test(manualUrl.trim())
          ? manualUrl.trim()
          : boardOptions.find((b) => b.name === manualBoard)?.url || 'https://www.linkedin.com/jobs/';

      const res = await fetch('/api/find-jobs/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: manualTitle.trim(),
          company: manualCompany.trim(),
          location: manualLocation.trim() || 'Remote',
          workMode: /remote/i.test(manualLocation) ? 'remote' : 'onsite',
          jobType: 'fulltime',
          salary: manualSalary.trim() || undefined,
          sourceName: manualBoard,
          sourceUrl: safeUrl,
          requiresFollowAttribution: manualBoard === 'Remote OK',
          status: manualStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not add job');

      await fetchSavedJobs();
      setShowAddExternal(false);
      setManualTitle('');
      setManualCompany('');
      setManualLocation('');
      setManualSalary('');
      setManualUrl('');
      notify('success', `Added "${data.job.title}" to Saved & Tracked.`);
    } catch (err: any) {
      notify('error', err.message || 'Failed to save job');
    } finally {
      setSubmitting(false);
    }
  };

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: savedJobs.length };
    for (const s of STATUS_OPTIONS) counts[s] = 0;
    for (const j of savedJobs) {
      counts[j.status] = (counts[j.status] || 0) + 1;
    }
    return counts;
  }, [savedJobs]);

  const filteredSaved = useMemo(() => {
    if (trackerFilter === 'All') return savedJobs;
    return savedJobs.filter((j) => j.status === trackerFilter);
  }, [savedJobs, trackerFilter]);

  return (
    <section className="space-y-4" aria-labelledby="saved-tracked-heading">
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`p-3 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${toast.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
        >
          <span>{toast.text}</span>
          <button type="button" onClick={() => setToast(null)} className="p-1" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filter Bar + Track External Job Button */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['All', ...STATUS_OPTIONS] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setTrackerFilter(status)}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-all touch-manipulation ${trackerFilter === status
                  ? 'bg-indigo-600 text-white border-indigo-600'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
            >
              {status} ({statusCounts[status] || 0})
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddExternal(true)}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm touch-manipulation"
          >
            <Plus className="w-4 h-4" />
            <span>Track External Job</span>
          </button>

          {savedJobs.length > 0 && (
            <button
              type="button"
              onClick={handleClearAllSaved}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete All</span>
            </button>
          )}
        </div>
      </div>

      {/* Saved Jobs List */}
      {loadingSaved ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
          Loading your saved &amp; tracked jobs…
        </div>
      ) : filteredSaved.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-slate-800">No jobs in this column yet.</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Save roles from Global Search or click &ldquo;Track External Job&rdquo; to log applications from LinkedIn, Indeed, Glassdoor, Wellfound, Y Combinator, Remote OK, or Jobcase.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3.5">
          {filteredSaved.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={item.id} className="text-base font-extrabold text-slate-900">
                      {item.title}
                    </h3>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${getStatusBadgeClass(
                        item.status
                      )}`}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 font-medium">
                    <strong className="text-slate-900">{item.company}</strong> • {item.location} •{' '}
                    <span>Source: {item.sourceName}</span>
                  </p>
                  <div className="pt-0.5">
                    <JobSalaryDisplay
                      salaryInr={item.salaryInr}
                      rawSalary={item.salary}
                      variant="card"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label={`Application status for ${item.title}`}
                    value={item.status}
                    onChange={(e) =>
                      handleStatusChange(item.id, e.target.value as TrackedJobStatus)
                    }
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-base sm:text-xs font-bold text-slate-800 outline-none focus:border-indigo-500"
                  >
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>

                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel={item.requiresFollowAttribution ? 'noopener' : 'noopener noreferrer'}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <span>Open</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <button
                    type="button"
                    onClick={() => handleDeleteSaved(item.id)}
                    aria-label={`Remove ${item.title}`}
                    className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div>
                <input
                  type="text"
                  defaultValue={item.notes || ''}
                  onBlur={(e) => handleNotesBlur(item.id, e.target.value)}
                  placeholder="Add personal notes (recruiter name, interview date, salary notes)…"
                  aria-label={`Notes for ${item.title}`}
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none"
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Salary Disclaimer + Privacy Notice */}
      <p className="text-[11px] text-slate-500">
        Approximate gross pay, converted at the rate on {exchangeRateMeta?.rateDate || 'latest available date'}. Taxes and living costs differ by country.
      </p>

      <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 text-xs text-slate-700 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <p>
          <strong>Data &amp; Privacy:</strong> Saved jobs and tracking notes are private to your account. You can delete individual items or clear all saved records anytime.
        </p>
      </div>

      {/* Add External Job Modal */}
      {showAddExternal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tracker-add-external-title"
        >
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-6 border border-slate-200 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 id="tracker-add-external-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-indigo-600" />
                <span>Track External Job</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAddExternal(false)}
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleManualAddSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Job Title *</label>
                <input
                  type="text"
                  required
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="e.g. Senior React Engineer"
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Company *</label>
                <input
                  type="text"
                  required
                  value={manualCompany}
                  onChange={(e) => setManualCompany(e.target.value)}
                  placeholder="e.g. Stripe"
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Job Board</label>
                  <select
                    value={manualBoard}
                    onChange={(e) => setManualBoard(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500"
                  >
                    {boardOptions.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
                    <option value="Direct Company Site">Direct Company Site</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Status</label>
                  <select
                    value={manualStatus}
                    onChange={(e) => setManualStatus(e.target.value as TrackedJobStatus)}
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-white outline-none focus:border-indigo-500"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Location</label>
                <input
                  type="text"
                  value={manualLocation}
                  onChange={(e) => setManualLocation(e.target.value)}
                  placeholder="e.g. Remote / San Francisco"
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Salary (optional, include currency)</label>
                <input
                  type="text"
                  value={manualSalary}
                  onChange={(e) => setManualSalary(e.target.value)}
                  placeholder="e.g. USD 120,000 per year or ₹28 LPA"
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Posting URL</label>
                <input
                  type="url"
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddExternal(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
                >
                  {submitting ? 'Saving…' : 'Save to Tracker'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import Sidebar from '@/components/Sidebar';
import PageSlotReveal from '@/components/PageSlotReveal';
import SpeedometerGauge from '@/components/SpeedometerGauge';
import SavedJobsTrackerSection from '@/components/SavedJobsTrackerSection';
import JobSalaryDisplay from '@/components/JobSalaryDisplay';
import {
  CheckSquare,
  Search,
  ExternalLink,
  Camera,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Eye,
  Building2,
  Calendar,
  Mail,
  BookOpen,
  ShieldCheck,
  Bookmark,
  Plus,
  FileText,
  RotateCcw,
  Pencil,
} from 'lucide-react';
import { ApplicationRecord } from '@/lib/types';

const ScreenshotModal = dynamic(() => import('@/components/ScreenshotModal'), { ssr: false });
const ApplicationReviewModal = dynamic(() => import('@/components/ApplicationReviewModal'), { ssr: false });
const RecruiterOutreachModal = dynamic(() => import('@/components/RecruiterOutreachModal'), { ssr: false });

type TrackerRow = ApplicationRecord & {
  savedJobId?: string;
  canonicalStatus?: 'Saved' | 'Needs Action' | 'Applied' | 'Failed' | 'Interview' | 'Accepted' | 'Offer' | 'Rejected';
};

const TRACKER_STATUS_OPTIONS = [
  'Saved',
  'Needs Action',
  'Applied',
  'Failed',
  'Interview',
  'Accepted',
  'Offer',
  'Rejected',
] as const;

function statusBadgeClasses(st: string): string {
  switch (st) {
    case 'Applied':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Accepted':
      return 'bg-emerald-100 text-emerald-800 border-emerald-300';
    case 'Needs Action':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Failed':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'Interview':
      return 'bg-purple-50 text-purple-700 border-purple-200';
    case 'Offer':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'Rejected':
      return 'bg-slate-100 text-slate-700 border-slate-300';
    case 'Saved':
    default:
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
  }
}

function formatTrackerDate(row: TrackerRow): string {
  const raw = row.appliedAt || row.createdAt || row.updatedAt;
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export default function TrackerPage() {
  const [applications, setApplications] = useState<TrackerRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [portalFilter, setPortalFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedApp, setSelectedApp] = useState<TrackerRow | null>(null);
  const [reviewingApp, setReviewingApp] = useState<TrackerRow | null>(null);
  const [outreachApp, setOutreachApp] = useState<TrackerRow | null>(null);
  const [activeTab, setActiveTab] = useState<'automated' | 'saved'>('automated');
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [externalAddTrigger, setExternalAddTrigger] = useState(0);
  const [exchangeRateMeta, setExchangeRateMeta] = useState<{ rateDate?: string | null } | null>(null);

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [busyRowId, setBusyRowId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showBanner = (type: 'success' | 'error', message: string) => {
    setBanner({ type, message });
    setTimeout(() => setBanner(null), 5000);
  };

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('tab') === 'saved') {
        setActiveTab('saved');
      }
    } catch {
      // safe SSR fallback
    }
  }, []);

  const fetchApplications = async () => {
    try {
      const res = await fetch('/api/apply/status', { cache: 'no-store' });
      const data = await res.json();
      if (data.applications) setApplications(data.applications);
      if (data.exchangeRateMeta) setExchangeRateMeta(data.exchangeRateMeta);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
    const interval = setInterval(fetchApplications, 8000);
    return () => clearInterval(interval);
  }, []);

  const handleApprove = async (id: string) => {
    try {
      await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId: id, action: 'approve' }),
      });
      fetchApplications();
    } catch (err) {
      console.error(err);
    }
  };

  const handleSkip = async (id: string) => {
    try {
      await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId: id, action: 'skip', notes: 'Skipped by user in review mode.' }),
      });
      fetchApplications();
    } catch (err) {
      console.error(err);
    }
  };

  const handleUpdateStatus = async (row: TrackerRow, newStatus: string) => {
    setBusyRowId(row.id);
    try {
      const res = await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: row.id,
          savedJobId: row.savedJobId,
          action: 'update_status',
          status: newStatus,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner('error', data.error || 'Could not update status.');
      } else {
        showBanner('success', `Updated "${row.jobTitle}" status to ${newStatus}.`);
        window.dispatchEvent(new CustomEvent('helpu:notifications-updated'));
      }
      await fetchApplications();
    } catch (err: any) {
      showBanner('error', err?.message || 'Status update failed.');
    } finally {
      setBusyRowId(null);
    }
  };

  const handleSaveNotes = async (row: TrackerRow) => {
    setBusyRowId(row.id);
    try {
      const res = await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: row.id,
          savedJobId: row.savedJobId,
          action: 'update_notes',
          notes: noteDraft,
        }),
      });
      if (!res.ok) {
        showBanner('error', 'Failed to save note.');
      } else {
        setEditingNoteId(null);
        showBanner('success', `Saved note for "${row.jobTitle}".`);
        await fetchApplications();
      }
    } finally {
      setBusyRowId(null);
    }
  };

  const handleConfirmExternalApplied = async (row: TrackerRow) => {
    setBusyRowId(row.id);
    try {
      const res = await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: row.id,
          savedJobId: row.savedJobId,
          action: 'confirm_applied',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner('error', data.error || 'Could not confirm submission.');
      } else {
        showBanner('success', `"${row.jobTitle}" at ${row.company} marked Applied.`);
        window.dispatchEvent(new CustomEvent('helpu:notifications-updated'));
        await fetchApplications();
      }
    } finally {
      setBusyRowId(null);
    }
  };

  const handleRetryFailed = async (row: TrackerRow) => {
    setBusyRowId(row.id);
    try {
      const res = await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          applicationId: row.id,
          savedJobId: row.savedJobId,
          action: 'retry',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showBanner('error', data.error || 'Retry could not run.');
      } else {
        if (data.requiresExternalConfirm && data.applyUrl && typeof window !== 'undefined') {
          window.open(data.applyUrl, '_blank', 'noopener,noreferrer');
        }
        showBanner('success', data.message || 'Retry processed.');
        window.dispatchEvent(new CustomEvent('helpu:notifications-updated'));
        await fetchApplications();
      }
    } finally {
      setBusyRowId(null);
    }
  };

  const availableCompanies = useMemo(() => {
    const set = new Set<string>();
    for (const a of applications) {
      if (a.company) set.add(a.company);
    }
    return ['ALL', ...Array.from(set).sort((a, b) => a.localeCompare(b))];
  }, [applications]);

  const filteredApps = applications.filter((app) => {
    const st = app.canonicalStatus || app.status;
    if (statusFilter !== 'ALL' && st !== statusFilter) return false;
    if (portalFilter !== 'ALL' && (app.company || '').toLowerCase() !== portalFilter.toLowerCase()) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        app.jobTitle.toLowerCase().includes(q) ||
        app.company.toLowerCase().includes(q) ||
        app.location.toLowerCase().includes(q) ||
        (app.notes || '').toLowerCase().includes(q) ||
        (app.tailoredResumeVersion || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] lg:min-h-[calc(100dvh-4rem)]">
      <Sidebar />

      <PageSlotReveal pageTitle="Application Tracker">
        <main className="flex-1 w-full min-w-0 p-4 sm:p-6 lg:p-10 max-w-7xl mx-auto space-y-5 sm:space-y-6 pb-24 sm:pb-12">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                <CheckSquare className="w-6 h-6 text-indigo-600 shrink-0" />
                <span>Application Tracker & Verification Center</span>
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                Every saved, pending, external, submitted, and failed job application scoped cleanly to your account.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('saved');
                  setExternalAddTrigger((prev) => prev + 1);
                }}
                className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-bold transition-all shadow-sm touch-manipulation"
              >
                <Plus className="w-4 h-4" />
                <span>Track External Job</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setLoading(true);
                  fetchApplications();
                }}
                className="flex-1 sm:flex-none min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-700 text-xs font-bold transition-all shadow-sm touch-manipulation"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : ''}`} />
                <span>Refresh Status</span>
              </button>
            </div>
          </div>

          {banner && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-center gap-2 ${banner.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
            >
              {banner.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{banner.message}</span>
            </div>
          )}

          {/* Section Tabs */}
          <div className="inline-flex flex-wrap p-1 rounded-2xl bg-slate-100 border border-slate-200 gap-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('automated');
                fetchApplications();
              }}
              className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold transition-all touch-manipulation ${activeTab === 'automated'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              All Tracked Applications ({applications.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('saved')}
              className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-all touch-manipulation ${activeTab === 'saved'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Quick Saved &amp; Add External ({savedCount ?? '…'})</span>
            </button>
          </div>

          <div className={activeTab === 'saved' ? 'block' : 'hidden'}>
            <SavedJobsTrackerSection
              onCountChange={setSavedCount}
              externalAddTrigger={externalAddTrigger}
            />
          </div>

          {activeTab === 'automated' && (
            <>
              {/* Filter Controls */}
              <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                <div className="relative w-full md:w-80">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search role, company, resume, or notes..."
                    aria-label="Search applications"
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 outline-none focus:border-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:flex md:flex-wrap items-center gap-3 w-full md:w-auto">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 text-xs font-semibold text-slate-600">
                    <label htmlFor="tracker-status-filter">Status:</label>
                    <select
                      id="tracker-status-filter"
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 text-base sm:text-xs bg-white font-medium outline-none"
                    >
                      <option value="ALL">All Statuses</option>
                      {TRACKER_STATUS_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-1.5 sm:gap-2 text-xs font-semibold text-slate-600">
                    <label htmlFor="tracker-portal-filter">Company:</label>
                    <select
                      id="tracker-portal-filter"
                      value={portalFilter}
                      onChange={(e) => setPortalFilter(e.target.value)}
                      className="w-full sm:w-auto min-h-[44px] sm:min-h-[36px] px-3 py-2 sm:py-1.5 rounded-xl border border-slate-200 text-base sm:text-xs bg-white font-medium outline-none"
                    >
                      {availableCompanies.map((c) => (
                        <option key={c} value={c}>
                          {c === 'ALL' ? 'All Companies' : c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <span className="text-xs text-slate-500 font-medium sm:col-span-2 md:ml-0">
                    Showing {filteredApps.length} applications
                  </span>
                </div>
              </div>

              {/* Mobile Stacked Cards (< 1024px) */}
              <div className="lg:hidden space-y-3">
                {filteredApps.length === 0 ? (
                  <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-slate-500 text-sm font-medium space-y-3">
                    <p>No tracked applications matched these filters.</p>
                    <Link
                      href="/jobs"
                      className="inline-flex min-h-[44px] items-center px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                    >
                      Browse Matching Jobs →
                    </Link>
                  </div>
                ) : (
                  filteredApps.map((app) => {
                    const st = app.canonicalStatus || app.status;
                    const isBusy = busyRowId === app.id;
                    const isEditingNote = editingNoteId === app.id;

                    return (
                      <div
                        key={`mobile-${app.id}`}
                        className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="font-extrabold text-slate-900 text-base leading-snug break-words">
                              {app.jobTitle}
                            </h3>
                            <div className="text-xs text-slate-600 flex items-center flex-wrap gap-1.5 mt-1">
                              <Building2 className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                              <span className="font-semibold">{app.company}</span>
                              <span>•</span>
                              <span>{app.location}</span>
                            </div>
                            <div className="mt-1.5">
                              <JobSalaryDisplay
                                salaryInr={app.salaryInr}
                                rawSalary={app.salary}
                                variant="card"
                              />
                            </div>
                          </div>
                          {app.matchScore > 0 && <SpeedometerGauge value={app.matchScore} size="sm" />}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {(app as any).sourceBadge === 'Official Careers Site' && (
                            <span className="px-2.5 py-1 rounded-full font-semibold bg-emerald-50 border border-emerald-200 text-emerald-700">
                              Official Careers Site
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-600">
                            <Calendar className="w-3 h-3" />
                            {formatTrackerDate(app)}
                          </span>
                          {app.tailoredResumeVersion && (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 font-semibold max-w-full truncate">
                              <FileText className="w-3 h-3 shrink-0" />
                              <span className="truncate">{app.tailoredResumeVersion}</span>
                            </span>
                          )}
                        </div>

                        {/* Inline Status Selector */}
                        <div className="flex items-center justify-between gap-2 pt-1">
                          <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${statusBadgeClasses(st)}`}>
                            {st}
                          </span>
                          <select
                            aria-label={`Change status for ${app.jobTitle}`}
                            disabled={isBusy}
                            value={st}
                            onChange={(e) => handleUpdateStatus(app, e.target.value)}
                            className="min-h-[40px] px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none"
                          >
                            {TRACKER_STATUS_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                Set: {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Failure or Action Reason */}
                        {(app.failureReason || app.statusReason) && (
                          <p
                            className={`text-xs rounded-xl px-3 py-2 border ${st === 'Failed'
                                ? 'bg-rose-50 border-rose-200 text-rose-800'
                                : 'bg-slate-50 border-slate-100 text-slate-600'
                              }`}
                          >
                            {app.failureReason || app.statusReason}
                          </p>
                        )}

                        {/* Notes inline editor */}
                        <div className="space-y-1.5">
                          {isEditingNote ? (
                            <div className="flex flex-col gap-2">
                              <input
                                type="text"
                                aria-label="Edit application note"
                                value={noteDraft}
                                onChange={(e) => setNoteDraft(e.target.value)}
                                placeholder="Add follow-up, interviewer, or status notes..."
                                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-indigo-300 text-base sm:text-xs outline-none"
                              />
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSaveNotes(app)}
                                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-indigo-600 text-white text-xs font-bold"
                                >
                                  Save Note
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingNoteId(null)}
                                  className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2 text-xs text-slate-600 bg-slate-50/70 rounded-xl px-3 py-2 border border-slate-200">
                              <span className="break-words">{app.notes || 'No personal notes yet.'}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNoteId(app.id);
                                  setNoteDraft(app.notes || '');
                                }}
                                className="text-indigo-600 font-bold inline-flex items-center gap-1 shrink-0"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Note</span>
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Contextual Actions */}
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          {st === 'Needs Action' && (
                            <>
                              <a
                                href={app.applyUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="min-h-[44px] px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                              >
                                <span>Apply</span>
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleConfirmExternalApplied(app)}
                                className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>I Submitted</span>
                              </button>
                            </>
                          )}

                          {st === 'Failed' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRetryFailed(app)}
                              className="col-span-2 min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Retry Application</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => setSelectedApp(app)}
                            className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                          >
                            <Camera className="w-4 h-4" />
                            <span>Logs</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setOutreachApp(app)}
                            className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-slate-700 font-semibold text-xs inline-flex items-center justify-center gap-1.5"
                          >
                            <Mail className="w-4 h-4" />
                            <span>Outreach</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Desktop Table (>= 1024px) */}
              <div className="hidden lg:block bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-bold uppercase tracking-wider text-[11px]">
                        <th className="py-3.5 px-4 sm:px-6">Role, Company & Date</th>
                        <th className="py-3.5 px-4">Salary (INR)</th>
                        <th className="py-3.5 px-4">Resume &amp; Channel</th>
                        <th className="py-3.5 px-4">Status</th>
                        <th className="py-3.5 px-4">Notes / Failure Reason</th>
                        <th className="py-3.5 px-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredApps.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-12 text-center text-slate-500 font-medium">
                            No applications matched your filters.
                          </td>
                        </tr>
                      ) : (
                        filteredApps.map((app) => {
                          const st = app.canonicalStatus || app.status;
                          const isBusy = busyRowId === app.id;
                          const isEditingNote = editingNoteId === app.id;

                          return (
                            <tr key={app.id} className="hover:bg-slate-50/60 transition-colors align-top">
                              <td className="py-4 px-4 sm:px-6">
                                <div className="font-extrabold text-slate-900 text-sm">{app.jobTitle}</div>
                                <div className="text-slate-600 flex items-center gap-1.5 mt-0.5">
                                  <Building2 className="w-3.5 h-3.5 text-slate-400" />
                                  <span className="font-semibold">{app.company}</span>
                                  <span>•</span>
                                  <span>{app.location}</span>
                                </div>
                                <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-1">
                                  <span className="inline-flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    {formatTrackerDate(app)}
                                  </span>
                                  {app.matchScore > 0 && (
                                    <span className="font-bold text-indigo-700">{app.matchScore}% match</span>
                                  )}
                                </div>
                              </td>

                              <td className="py-4 px-4">
                                <JobSalaryDisplay
                                  salaryInr={app.salaryInr}
                                  rawSalary={app.salary}
                                  variant="table"
                                />
                              </td>

                              <td className="py-4 px-4 space-y-1.5">
                                {(app as any).sourceBadge === 'Official Careers Site' && (
                                  <div>
                                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 border border-emerald-200 text-emerald-700">
                                      Official Careers Site
                                    </span>
                                  </div>
                                )}
                                {app.tailoredResumeVersion ? (
                                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 max-w-[190px] truncate">
                                    <FileText className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{app.tailoredResumeVersion}</span>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400">Default Profile</span>
                                )}
                              </td>

                              <td className="py-4 px-4 space-y-1.5">
                                <span
                                  className={`inline-block text-xs font-bold px-2.5 py-0.5 rounded-full border ${statusBadgeClasses(st)}`}
                                >
                                  {st}
                                </span>
                                <div>
                                  <select
                                    aria-label={`Status for ${app.jobTitle}`}
                                    disabled={isBusy}
                                    value={st}
                                    onChange={(e) => handleUpdateStatus(app, e.target.value)}
                                    className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 outline-none"
                                  >
                                    {TRACKER_STATUS_OPTIONS.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              </td>

                              <td className="py-4 px-4 max-w-xs space-y-1.5">
                                {(app.failureReason || (st !== 'Applied' && app.statusReason)) && (
                                  <p
                                    className={`text-[11px] rounded-lg px-2 py-1 border ${st === 'Failed'
                                        ? 'bg-rose-50 border-rose-200 text-rose-800 font-medium'
                                        : 'bg-slate-50 border-slate-200 text-slate-600'
                                      }`}
                                  >
                                    {app.failureReason || app.statusReason}
                                  </p>
                                )}

                                {isEditingNote ? (
                                  <div className="space-y-1.5">
                                    <input
                                      type="text"
                                      aria-label="Edit note"
                                      value={noteDraft}
                                      onChange={(e) => setNoteDraft(e.target.value)}
                                      className="w-full px-2.5 py-1.5 rounded-lg border border-indigo-300 text-xs outline-none"
                                      placeholder="Add note..."
                                    />
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleSaveNotes(app)}
                                        className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-bold"
                                      >
                                        Save
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingNoteId(null)}
                                        className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] font-semibold"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex items-start justify-between gap-2 text-[11px] text-slate-600">
                                    <span className="line-clamp-2">{app.notes || '—'}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingNoteId(app.id);
                                        setNoteDraft(app.notes || '');
                                      }}
                                      className="text-indigo-600 font-bold hover:underline shrink-0"
                                    >
                                      Edit Note
                                    </button>
                                  </div>
                                )}
                              </td>

                              <td className="py-4 px-4 text-right">
                                <div className="flex items-center justify-end gap-1.5 flex-wrap">
                                  {st === 'Needs Action' && (
                                    <>
                                      <a
                                        href={app.applyUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                                      >
                                        <span>Apply</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => handleConfirmExternalApplied(app)}
                                        className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                                      >
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>Confirm Submitted</span>
                                      </button>
                                    </>
                                  )}

                                  {st === 'Failed' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleRetryFailed(app)}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                      <span>Retry</span>
                                    </button>
                                  )}

                                  {(app.status === 'Pending review' || app.status === 'Awaiting Review') && (
                                    <button
                                      type="button"
                                      onClick={() => setReviewingApp(app)}
                                      className="px-2.5 py-1.5 bg-indigo-600 text-white font-bold rounded-lg text-[11px] inline-flex items-center gap-1"
                                    >
                                      <ShieldCheck className="w-3 h-3" />
                                      <span>Review</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => setOutreachApp(app)}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50"
                                    title="Draft Recruiter Note"
                                  >
                                    <Mail className="w-4 h-4" />
                                  </button>

                                  <Link
                                    href={`/interview-prep?role=${encodeURIComponent(app.jobTitle)}&company=${encodeURIComponent(app.company)}`}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 inline-block"
                                    title="Interview Prep"
                                  >
                                    <BookOpen className="w-4 h-4" />
                                  </Link>

                                  <button
                                    type="button"
                                    onClick={() => setSelectedApp(app)}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                                    title="View Logs & Screenshots"
                                  >
                                    <Eye className="w-4 h-4" />
                                  </button>

                                  <a
                                    href={app.applyUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-indigo-600 hover:bg-slate-100 inline-block"
                                    title="Open original job posting"
                                  >
                                    <ExternalLink className="w-4 h-4" />
                                  </a>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <p className="text-[11px] text-slate-500">
                Approximate gross pay, converted at the rate on {exchangeRateMeta?.rateDate || 'latest available date'}. Taxes and living costs differ by country.
              </p>
            </>
          )}
        </main>
      </PageSlotReveal>

      <ScreenshotModal
        isOpen={Boolean(selectedApp)}
        application={selectedApp}
        onClose={() => setSelectedApp(null)}
        onApprove={handleApprove}
        onSkip={handleSkip}
      />

      <ApplicationReviewModal
        isOpen={Boolean(reviewingApp)}
        application={reviewingApp}
        onClose={() => setReviewingApp(null)}
        onApprove={handleApprove}
        onSkip={handleSkip}
      />

      <RecruiterOutreachModal
        isOpen={Boolean(outreachApp)}
        onClose={() => setOutreachApp(null)}
        jobTitle={outreachApp?.jobTitle || ''}
        company={outreachApp?.company || ''}
        matchScore={outreachApp?.matchScore || 85}
      />
    </div>
  );
}

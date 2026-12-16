'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Search,
  MapPin,
  Briefcase,
  ExternalLink,
  Bookmark,
  BookmarkCheck,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Plus,
  Globe,
  Layers,
  ShieldCheck,
  AlertCircle,
  X,
} from 'lucide-react';
import {
  FindJobsQuery,
  LiveFeedJob,
  buildExternalBoardCards,
} from '@/lib/findJobsUrls';
import { SavedTrackedJob, TrackedJobStatus } from '@/lib/userToolsStore';

const STATUS_OPTIONS: TrackedJobStatus[] = [
  'Saved',
  'Applied',
  'Interview',
  'Offer',
  'Rejected',
];

function getStatusBadgeClass(status: TrackedJobStatus): string {
  switch (status) {
    case 'Applied':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'Interview':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    case 'Offer':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'Rejected':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export default function FindJobsClient() {
  const [query, setQuery] = useState<FindJobsQuery>({
    jobTitle: 'Software Engineer',
    location: '',
    workMode: 'all',
    experienceLevel: 'all',
    jobType: 'all',
  });

  const [activeTab, setActiveTab] = useState<'discover' | 'tracker'>('discover');
  const [liveSourceFilter, setLiveSourceFilter] = useState<string>('all');
  const [liveJobs, setLiveJobs] = useState<LiveFeedJob[]>([]);
  const [loadingLive, setLoadingLive] = useState(true);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [savedJobs, setSavedJobs] = useState<SavedTrackedJob[]>([]);
  const [loadingSaved, setLoadingSaved] = useState(true);
  const [trackerFilter, setTrackerFilter] = useState<'All' | TrackedJobStatus>('All');
  const [savingId, setSavingId] = useState<string | null>(null);

  // Manual quick-add modal state for tracking roles found on external boards
  const [showAddExternal, setShowAddExternal] = useState(false);
  const [manualTitle, setManualTitle] = useState('');
  const [manualCompany, setManualCompany] = useState('');
  const [manualLocation, setManualLocation] = useState('');
  const [manualBoard, setManualBoard] = useState('LinkedIn Jobs');
  const [manualUrl, setManualUrl] = useState('');
  const [manualStatus, setManualStatus] = useState<TrackedJobStatus>('Applied');

  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const notify = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const boardCards = useMemo(() => buildExternalBoardCards(query), [query]);

  const fetchLiveFeed = useCallback(async (qState: FindJobsQuery) => {
    setLoadingLive(true);
    setLiveError(null);
    try {
      const params = new URLSearchParams();
      if (qState.jobTitle.trim()) params.set('q', qState.jobTitle.trim());
      if (qState.location.trim()) params.set('location', qState.location.trim());
      params.set('workMode', qState.workMode);
      params.set('experience', qState.experienceLevel);
      params.set('jobType', qState.jobType);
      if (liveSourceFilter !== 'all') params.set('source', liveSourceFilter);

      const res = await fetch(`/api/find-jobs/live?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load live listings');
      setLiveJobs(data.jobs || []);
    } catch (err: any) {
      setLiveError(err.message || 'Unable to load official job feeds');
    } finally {
      setLoadingLive(false);
    }
  }, []);

  const fetchSavedJobs = useCallback(async () => {
    setLoadingSaved(true);
    try {
      const res = await fetch('/api/find-jobs/saved', { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setSavedJobs(data.jobs || []);
      }
    } catch {
      // silent
    } finally {
      setLoadingSaved(false);
    }
  }, []);

  useEffect(() => {
    fetchSavedJobs();
    fetchLiveFeed(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchLiveFeed(query);
  };

  const savedExternalIds = useMemo(
    () => new Set(savedJobs.map((j) => j.externalId).filter(Boolean)),
    [savedJobs]
  );

  const displayedLiveJobs = useMemo(() => {
    if (liveSourceFilter === 'all') return liveJobs;
    return liveJobs.filter((j) => j.sourceName === liveSourceFilter);
  }, [liveJobs, liveSourceFilter]);

  const handleSaveLiveJob = async (job: LiveFeedJob, initialStatus: TrackedJobStatus = 'Saved') => {
    setSavingId(job.id);
    try {
      const res = await fetch('/api/find-jobs/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalId: job.id,
          title: job.title,
          company: job.company,
          location: job.location,
          workMode: job.workMode,
          jobType: job.jobType,
          salary: job.salary || undefined,
          sourceName: job.sourceName,
          sourceUrl: job.sourceUrl,
          requiresFollowAttribution: job.requiresFollowAttribution,
          status: initialStatus,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save job');
      await fetchSavedJobs();
      notify('success', `"${job.title}" tracked as ${initialStatus}.`);
    } catch (err: any) {
      notify('error', err.message || 'Could not save job');
    } finally {
      setSavingId(null);
    }
  };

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
      // ignore background note save error
    }
  };

  const handleDeleteSaved = async (id: string) => {
    try {
      const res = await fetch(`/api/find-jobs/saved?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setSavedJobs((prev) => prev.filter((j) => j.id !== id));
        notify('success', 'Removed job from tracker.');
      }
    } catch {
      notify('error', 'Failed to remove job');
    }
  };

  const handleClearAllSaved = async () => {
    if (!window.confirm('Delete all your saved and tracked jobs from Find Jobs?')) return;
    try {
      const res = await fetch('/api/find-jobs/saved?all=true', { method: 'DELETE' });
      if (res.ok) {
        setSavedJobs([]);
        notify('success', 'All Find Jobs tracker data deleted.');
      }
    } catch {
      notify('error', 'Could not delete saved jobs');
    }
  };

  const handleManualAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualCompany.trim()) return;

    try {
      const safeUrl =
        manualUrl.trim() && /^https?:\/\//i.test(manualUrl.trim())
          ? manualUrl.trim()
          : boardCards.find((b) => b.name === manualBoard)?.url || 'https://www.linkedin.com/jobs/';

      const res = await fetch('/api/find-jobs/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: manualTitle.trim(),
          company: manualCompany.trim(),
          location: manualLocation.trim() || query.location || 'Remote',
          workMode: query.workMode === 'all' ? 'remote' : query.workMode,
          jobType: query.jobType === 'all' ? 'fulltime' : query.jobType,
          sourceName: manualBoard,
          sourceUrl: safeUrl,
          status: manualStatus,
        }),
      });
      if (!res.ok) throw new Error('Could not save job entry');
      await fetchSavedJobs();
      setShowAddExternal(false);
      setManualTitle('');
      setManualCompany('');
      setManualLocation('');
      setManualUrl('');
      notify('success', 'External job added to your tracker.');
      setActiveTab('tracker');
    } catch (err: any) {
      notify('error', err.message || 'Failed to add job');
    }
  };

  const filteredSaved = useMemo(() => {
    if (trackerFilter === 'All') return savedJobs;
    return savedJobs.filter((j) => j.status === trackerFilter);
  }, [savedJobs, trackerFilter]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { All: savedJobs.length };
    for (const s of STATUS_OPTIONS) counts[s] = 0;
    for (const j of savedJobs) counts[j.status] = (counts[j.status] || 0) + 1;
    return counts;
  }, [savedJobs]);

  return (
    <div className="space-y-6">
      {/* Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 lg:left-auto lg:translate-x-0 lg:bottom-6 lg:right-6 z-50 flex items-center justify-between gap-2.5 px-4 py-3 rounded-2xl shadow-xl text-xs font-bold border ${toast.type === 'success'
            ? 'bg-emerald-600 text-white border-emerald-500'
            : 'bg-rose-600 text-white border-rose-500'
            }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-white/15"
            aria-label="Dismiss message"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <Globe className="w-6 h-6 text-indigo-600 shrink-0" />
            <span>Find Jobs</span>
          </h1>
          <p className="text-sm text-slate-500 mt-1 max-w-3xl">
            Launch prefilled searches across 7 major job boards, browse compliant public remote feeds, and track your pipeline.
          </p>
        </div>

        {/* View Switcher */}
        <div className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:flex items-center p-1 bg-slate-100 rounded-xl border border-slate-200 w-full sm:w-auto">
          <button
            type="button"
            onClick={() => setActiveTab('discover')}
            className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-bold rounded-lg transition-all touch-manipulation ${activeTab === 'discover'
              ? 'bg-white text-indigo-600 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            Boards &amp; Live Feed
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('tracker')}
            className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 text-xs font-bold rounded-lg transition-all touch-manipulation ${activeTab === 'tracker'
              ? 'bg-white text-indigo-600 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
              }`}
          >
            Saved &amp; Tracked ({savedJobs.length})
          </button>
        </div>
      </div>

      {/* Search Criteria Card */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div>
            <label htmlFor="fj-title" className="block text-xs font-bold text-slate-700 mb-1">
              Job Title or Keywords
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
              <input
                id="fj-title"
                type="text"
                value={query.jobTitle}
                onChange={(e) => setQuery({ ...query, jobTitle: e.target.value })}
                placeholder="e.g. Full Stack Engineer"
                className="w-full min-h-[44px] pl-9 pr-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fj-location" className="block text-xs font-bold text-slate-700 mb-1">
              Location
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-3.5 pointer-events-none" />
              <input
                id="fj-location"
                type="text"
                value={query.location}
                onChange={(e) => setQuery({ ...query, location: e.target.value })}
                placeholder="City, state, country, or blank"
                className="w-full min-h-[44px] pl-9 pr-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="fj-workmode" className="block text-xs font-bold text-slate-700 mb-1">
              Remote / On-site
            </label>
            <select
              id="fj-workmode"
              value={query.workMode}
              onChange={(e) =>
                setQuery({ ...query, workMode: e.target.value as FindJobsQuery['workMode'] })
              }
              className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none font-medium"
            >
              <option value="all">Any Work Mode</option>
              <option value="remote">Remote</option>
              <option value="hybrid">Hybrid</option>
              <option value="onsite">On-site</option>
            </select>
          </div>

          <div>
            <label htmlFor="fj-exp" className="block text-xs font-bold text-slate-700 mb-1">
              Experience Level
            </label>
            <select
              id="fj-exp"
              value={query.experienceLevel}
              onChange={(e) =>
                setQuery({
                  ...query,
                  experienceLevel: e.target.value as FindJobsQuery['experienceLevel'],
                })
              }
              className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none font-medium"
            >
              <option value="all">Any Experience</option>
              <option value="internship">Internship</option>
              <option value="entry">Entry Level</option>
              <option value="mid">Mid Level</option>
              <option value="senior">Senior / Lead</option>
            </select>
          </div>

          <div>
            <label htmlFor="fj-type" className="block text-xs font-bold text-slate-700 mb-1">
              Job Type
            </label>
            <select
              id="fj-type"
              value={query.jobType}
              onChange={(e) =>
                setQuery({ ...query, jobType: e.target.value as FindJobsQuery['jobType'] })
              }
              className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 outline-none font-medium"
            >
              <option value="all">Any Job Type</option>
              <option value="fulltime">Full-time</option>
              <option value="parttime">Part-time</option>
              <option value="contract">Contract</option>
              <option value="internship">Internship</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            All 7 external board cards below update live as you edit your search filters.
          </p>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <button
              type="button"
              onClick={() => setShowAddExternal(true)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation"
            >
              <Plus className="w-4 h-4 text-indigo-600" />
              <span>Track External Job</span>
            </button>
            <button
              type="submit"
              disabled={loadingLive}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 touch-manipulation"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingLive ? 'animate-spin' : ''}`} />
              <span>Refresh Live Feeds</span>
            </button>
          </div>
        </div>
      </form>

      {activeTab === 'discover' ? (
        <>
          {/* 7 External Job Board Launch Cards */}
          <section className="space-y-3" aria-labelledby="fj-boards-heading">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 id="fj-boards-heading" className="text-lg font-bold text-slate-900">
                  Search Directly on Job Boards
                </h2>
                <p className="text-xs text-slate-500">
                  Opens each independent platform in a new tab with your filters prefilled. No scraping or affiliation implied.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {boardCards.map((board) => (
                <div
                  key={board.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs hover:border-indigo-200 hover:shadow-md transition-all flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`w-9 h-9 rounded-xl border font-black text-xs flex items-center justify-center shrink-0 ${board.badgeBg}`}
                        >
                          {board.shortCode}
                        </span>
                        <div>
                          <h3 className="text-sm font-bold text-slate-900">{board.name}</h3>
                          <span className="text-[11px] font-medium text-slate-500 block">
                            {board.supportsPrefillNote}
                          </span>
                          <span
                            className={`inline-block mt-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${board.id === 'remoteok'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                              }`}
                          >
                            {board.id === 'remoteok'
                              ? 'Live In-App API Feed + Direct Search'
                              : 'Direct Search Launch (API Restricted)'}
                          </span>
                        </div>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{board.description}</p>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <a
                      href={board.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all touch-manipulation"
                    >
                      <span>Open Search</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setManualBoard(board.name);
                        setManualUrl(board.url);
                        setManualTitle(query.jobTitle);
                        setManualLocation(query.location);
                        setShowAddExternal(true);
                      }}
                      className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs font-bold touch-manipulation"
                    >
                      + Log
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Official Public API Live Listings */}
          <section className="space-y-3" aria-labelledby="fj-live-heading">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 id="fj-live-heading" className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <span>Live Public API Listings</span>
                  <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {displayedLiveJobs.length} matches
                  </span>
                </h2>
                <p className="text-xs text-slate-500 max-w-3xl">
                  Official APIs that permit in-app job listings (no scraping):{' '}
                  <a
                    href="https://remoteok.com/"
                    target="_blank"
                    rel="noopener"
                    className="inline-flex items-center min-h-[44px] sm:min-h-0 font-semibold text-indigo-600 underline"
                  >
                    Remote OK
                  </a>
                  , Remotive, Greenhouse Public ATS, Arbeitnow &amp; The Muse. LinkedIn, Indeed, Wellfound, YC Work at a Startup, Glassdoor &amp; Jobcase open directly via the 7 cards above because their public APIs are restricted.
                </p>
              </div>
            </div>

            {/* Source Filter Chips */}
            <div className="flex flex-wrap items-center gap-2">
              {['all', 'Remote OK', 'Remotive', 'Greenhouse ATS', 'Arbeitnow', 'The Muse'].map(
                (src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setLiveSourceFilter(src)}
                    className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-all touch-manipulation ${liveSourceFilter === src
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                  >
                    {src === 'all' ? 'All Live Feeds' : src}
                  </button>
                )
              )}
            </div>

            {liveError ? (
              <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 text-xs text-rose-800 flex items-center justify-between gap-3">
                <span>{liveError}</span>
                <button
                  type="button"
                  onClick={() => fetchLiveFeed(query)}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white border border-rose-200 font-bold text-rose-700"
                >
                  Retry
                </button>
              </div>
            ) : loadingLive ? (
              <div className="grid grid-cols-1 gap-3">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-32 bg-white rounded-2xl border border-slate-200 p-5 animate-pulse"
                  />
                ))}
              </div>
            ) : displayedLiveJobs.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
                <p className="text-sm font-bold text-slate-800">
                  No official public listings matched those filters.
                </p>
                <p className="text-xs text-slate-500">
                  Try selecting &quot;All Live Feeds&quot;, clearing narrow filters, or launching the 7 board searches above.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3.5">
                {displayedLiveJobs.map((job) => {
                  const isSaved = savedExternalIds.has(job.id);
                  return (
                    <article
                      key={job.id}
                      className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-xs hover:border-indigo-200 transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900">{job.title}</h3>
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                            Source: {job.sourceName}
                          </span>
                          {job.salary && (
                            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                              {job.salary}
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-600 font-medium">
                          <strong className="text-slate-900">{job.company}</strong> • {job.location} •{' '}
                          <span className="capitalize">{job.jobType}</span>
                        </p>

                        {job.descriptionSnippet && (
                          <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                            {job.descriptionSnippet}
                          </p>
                        )}

                        {job.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {job.tags.map((tag) => (
                              <span
                                key={tag}
                                className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-100"
                              >
                                {tag}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={savingId === job.id}
                          onClick={() => handleSaveLiveJob(job, 'Saved')}
                          className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation ${isSaved
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                            }`}
                        >
                          {isSaved ? (
                            <>
                              <BookmarkCheck className="w-4 h-4" />
                              <span>Saved</span>
                            </>
                          ) : (
                            <>
                              <Bookmark className="w-4 h-4" />
                              <span>Save</span>
                            </>
                          )}
                        </button>

                        {/* Standard follow link (no rel="nofollow") to satisfy Remote OK attribution terms */}
                        <a
                          href={job.sourceUrl}
                          target="_blank"
                          rel={job.requiresFollowAttribution ? 'noopener' : 'noopener noreferrer'}
                          onClick={() => {
                            if (!isSaved) handleSaveLiveJob(job, 'Applied');
                          }}
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation"
                        >
                          <span>View on {job.sourceName}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : (
        /* Saved & Tracked Pipeline Section */
        <section className="space-y-4" aria-labelledby="fj-tracker-heading">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['All', ...STATUS_OPTIONS] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setTrackerFilter(status)}
                  className={`min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-all touch-manipulation ${trackerFilter === status
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                >
                  {status} ({statusCounts[status] || 0})
                </button>
              ))}
            </div>

            {savedJobs.length > 0 && (
              <button
                type="button"
                onClick={handleClearAllSaved}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 touch-manipulation"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete All My Saved Jobs</span>
              </button>
            )}
          </div>

          {loadingSaved ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-xs text-slate-500">
              Loading your saved jobs…
            </div>
          ) : filteredSaved.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
              <Layers className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-bold text-slate-800">No jobs in this column yet.</p>
              <p className="text-xs text-slate-500">
                Save jobs from the Live Feed or log roles you applied to across LinkedIn, Indeed, Wellfound, YC, Remote OK, Glassdoor, or Jobcase.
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
                        <h3 className="text-base font-extrabold text-slate-900">{item.title}</h3>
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
        </section>
      )}

      {/* Privacy Notice */}
      <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-100 text-xs text-slate-700 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
        <p>
          <strong>Data &amp; Privacy:</strong> Saved jobs and tracking notes are private to your account. You can delete individual items, clear all Find Jobs records above, or purge your entire workspace anytime in Settings &amp; Privacy.
        </p>
      </div>

      {/* Add External Job Modal */}
      {showAddExternal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fj-add-modal-title"
        >
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] overflow-y-auto p-6 border border-slate-200 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 id="fj-add-modal-title" className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-indigo-600" />
                <span>Track External Application</span>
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
                    {boardCards.map((b) => (
                      <option key={b.id} value={b.name}>
                        {b.name}
                      </option>
                    ))}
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
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold"
                >
                  Save to Tracker
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

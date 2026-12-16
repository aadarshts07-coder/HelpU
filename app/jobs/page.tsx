'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import Sidebar from '@/components/Sidebar';
import PageSlotReveal from '@/components/PageSlotReveal';
import JobSalaryDisplay from '@/components/JobSalaryDisplay';
import JobApplyReviewModal, { ReviewableJobMatch } from '@/components/JobApplyReviewModal';
import {
  Search,
  Sparkles,
  Filter,
  MapPin,
  Building2,
  Send,
  CheckCircle,
  CheckCircle2,
  RefreshCw,
  ExternalLink,
  AlertCircle,
  Zap,
  Bookmark,
  BookmarkCheck,
  FileText,
  Play,
  Pause,
  Mail,
  SlidersHorizontal,
  Ban,
  ShieldCheck,
} from 'lucide-react';
import { UserSettings } from '@/lib/types';
import { ResumeBuilderVersionRecord, ResumeBuilderData } from '@/lib/userToolsStore';
import { analyzeResumeForJobMatch, BroaderSearchSuggestion, ResumeSearchProfile } from '@/lib/resumeJobMatcher';

const RecruiterOutreachModal = dynamic(() => import('@/components/RecruiterOutreachModal'), { ssr: false });

function normalizeCompanyTitle(company: string, title: string): string {
  return `${(company || '').toLowerCase().trim()}__${(title || '').toLowerCase().trim()}`;
}

export default function JobsPage() {
  const [versions, setVersions] = useState<ResumeBuilderVersionRecord[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState<string>('');
  const [preferOriginal, setPreferOriginal] = useState<boolean>(false);

  const [criteria, setCriteria] = useState<ResumeSearchProfile>({
    jobTitle: 'Software Engineer',
    skills: [],
    experienceLevel: 'all',
    location: '',
    workMode: 'all',
  });

  const [matches, setMatches] = useState<ReviewableJobMatch[]>([]);
  const [broaderSuggestions, setBroaderSuggestions] = useState<BroaderSearchSuggestion[]>([]);
  const [exchangeRateMeta, setExchangeRateMeta] = useState<{ rateDate?: string | null; isFallback?: boolean } | null>(null);
  const [sourceWarnings, setSourceWarnings] = useState<string[]>([]);

  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [dailyApplicationsCount, setDailyApplicationsCount] = useState(0);

  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());
  const [appliedKeys, setAppliedKeys] = useState<Set<string>>(new Set());
  const [needsActionKeys, setNeedsActionKeys] = useState<Set<string>>(new Set());
  const [selectedJobIds, setSelectedJobIds] = useState<Set<string>>(new Set());

  const [loadingInitial, setLoadingInitial] = useState(true);
  const [searching, setSearching] = useState(false);
  const [togglingPause, setTogglingPause] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [filterSource, setFilterSource] = useState('ALL');
  const [filterWorkMode, setFilterWorkMode] = useState('all');
  const [filterMinScore, setFilterMinScore] = useState(0);
  const [hideBlocked, setHideBlocked] = useState(false);
  const [hideApplied, setHideApplied] = useState(false);

  const [banner, setBanner] = useState<{ message: string; type: 'success' | 'error' } | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewableJobMatch[]>([]);
  const [outreachJob, setOutreachJob] = useState<any | null>(null);

  const showBanner = (message: string, type: 'success' | 'error') => {
    setBanner({ message, type });
    setTimeout(() => setBanner(null), 5000);
  };

  const selectedVersion = useMemo(
    () => versions.find((v) => v.id === selectedResumeId) || versions[0] || null,
    [versions, selectedResumeId]
  );

  const runLiveJobMatchSearch = useCallback(async (searchProfile: ResumeSearchProfile) => {
    if (!searchProfile.jobTitle.trim()) return;
    setSearching(true);
    try {
      const res = await fetch('/api/resume-builder/match-jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(searchProfile),
      });
      const data = await res.json();
      if (!res.ok) {
        showBanner(data.error || 'Failed to load live matching jobs.', 'error');
        return;
      }
      setMatches(Array.isArray(data.matches) ? data.matches : []);
      setBroaderSuggestions(Array.isArray(data.broaderSuggestions) ? data.broaderSuggestions : []);
      if (data.exchangeRateMeta) setExchangeRateMeta(data.exchangeRateMeta);
      setSourceWarnings(Array.isArray(data.sourceWarnings) ? data.sourceWarnings : []);
      setSelectedJobIds(new Set());
    } catch (e: any) {
      showBanner(e?.message || 'Network error searching live job sources.', 'error');
    } finally {
      setSearching(false);
    }
  }, []);

  const fetchTrackerAndSettings = useCallback(async () => {
    try {
      const [setRes, statusRes, savedRes, appliedRes] = await Promise.all([
        fetch('/api/settings', { cache: 'no-store' }),
        fetch('/api/apply/status', { cache: 'no-store' }),
        fetch('/api/find-jobs/saved', { cache: 'no-store' }),
        fetch('/api/resume-builder/apply', { cache: 'no-store' }),
      ]);

      if (setRes.ok) {
        const sData = await setRes.json();
        if (sData.settings) setSettings(sData.settings);
      }

      if (statusRes.ok) {
        const stData = await statusRes.json();
        if (typeof stData.metrics?.dailyApplicationsCount === 'number') {
          setDailyApplicationsCount(stData.metrics.dailyApplicationsCount);
        }
        const nextApplied = new Set<string>();
        const nextNeeds = new Set<string>();
        const nextSaved = new Set<string>();
        for (const app of stData.applications || []) {
          const ctKey = normalizeCompanyTitle(app.company, app.jobTitle);
          const idKey = app.jobId || '';
          const st = app.canonicalStatus || app.status;
          if (st === 'Applied' || st === 'Interview' || st === 'Offer') {
            nextApplied.add(ctKey);
            if (idKey) nextApplied.add(idKey);
          } else if (st === 'Needs Action') {
            nextNeeds.add(ctKey);
            if (idKey) nextNeeds.add(idKey);
          } else if (st === 'Saved') {
            nextSaved.add(ctKey);
            if (idKey) nextSaved.add(idKey);
          }
        }
        if (savedRes.ok) {
          const svData = await savedRes.json();
          for (const j of svData.jobs || []) {
            nextSaved.add(normalizeCompanyTitle(j.company, j.title));
            if (j.externalId) nextSaved.add(j.externalId);
          }
        }
        if (appliedRes.ok) {
          const apData = await appliedRes.json();
          for (const id of apData.appliedJobIds || []) nextApplied.add(id);
          for (const ct of apData.appliedCompanyTitles || []) nextApplied.add(ct);
        }
        setAppliedKeys(nextApplied);
        setNeedsActionKeys(nextNeeds);
        setSavedKeys(nextSaved);
      }
    } catch (e) {
      console.error(e);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        let initialResumeId = '';
        let useOrig = false;
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          initialResumeId = params.get('resumeId') || '';
          useOrig = params.get('useOriginal') === '1';
        }
        if (active) setPreferOriginal(useOrig);

        const [verRes] = await Promise.all([
          fetch('/api/resume-builder/versions', { cache: 'no-store' }),
          fetchTrackerAndSettings(),
        ]);

        let loadedVersions: ResumeBuilderVersionRecord[] = [];
        if (verRes.ok) {
          const vData = await verRes.json();
          loadedVersions = Array.isArray(vData.versions) ? vData.versions : [];
        }

        if (!active) return;
        setVersions(loadedVersions);

        const chosen =
          (initialResumeId && loadedVersions.find((v) => v.id === initialResumeId)) ||
          loadedVersions[0] ||
          null;

        if (chosen) {
          setSelectedResumeId(chosen.id);
          const derived = analyzeResumeForJobMatch(chosen.resume);
          setCriteria(derived);
          setLoadingInitial(false);
          await runLiveJobMatchSearch(derived);
        } else {
          const profRes = await fetch('/api/profile', { cache: 'no-store' });
          const profData = await profRes.json().catch(() => ({}));
          const fallbackCriteria: ResumeSearchProfile = {
            jobTitle: profData?.profile?.targetJobTitles?.[0] || 'Software Engineer',
            skills: (profData?.profile?.skills || []).map((s: any) => s.name).slice(0, 15),
            experienceLevel: 'all',
            location: profData?.profile?.location || '',
            workMode: 'all',
          };
          setCriteria(fallbackCriteria);
          setLoadingInitial(false);
          await runLiveJobMatchSearch(fallbackCriteria);
        }
      } catch (e) {
        console.error(e);
        if (active) setLoadingInitial(false);
      }
    };

    init();

    const onSettingsUpdated = (evt: Event) => {
      const custom = evt as CustomEvent<UserSettings>;
      if (custom.detail) {
        setSettings(custom.detail);
      } else {
        fetch('/api/settings', { cache: 'no-store' })
          .then((r) => r.json())
          .then((d) => {
            if (d.settings) setSettings(d.settings);
          })
          .catch(() => { });
      }
    };

    window.addEventListener('helpu:settings-updated', onSettingsUpdated);
    return () => {
      active = false;
      window.removeEventListener('helpu:settings-updated', onSettingsUpdated);
    };
  }, [fetchTrackerAndSettings, runLiveJobMatchSearch]);

  const handleResumeDropdownChange = async (newId: string) => {
    setSelectedResumeId(newId);
    const ver = versions.find((v) => v.id === newId);
    if (!ver) return;

    fetch('/api/resume-builder/versions', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: ver.id }),
    }).catch(() => { });

    const nextCriteria = analyzeResumeForJobMatch(ver.resume);
    setCriteria(nextCriteria);
    setPreferOriginal(Boolean(ver.originalFile));
    await runLiveJobMatchSearch(nextCriteria);
  };

  const handleTogglePauseInline = async () => {
    if (!settings) return;
    setTogglingPause(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaused: !settings.isPaused }),
      });
      const data = await res.json();
      if (data.settings) {
        setSettings(data.settings);
        window.dispatchEvent(new CustomEvent('helpu:settings-updated', { detail: data.settings }));
        showBanner(
          data.settings.isPaused
            ? 'Auto-Apply paused cleanly.'
            : 'Auto-Apply is active and ready for approved submissions.',
          'success'
        );
      }
    } catch {
      showBanner('Could not toggle Auto-Apply state.', 'error');
    } finally {
      setTogglingPause(false);
    }
  };

  const handleSaveJob = async (entry: ReviewableJobMatch) => {
    const key = normalizeCompanyTitle(entry.job.company, entry.job.title);
    try {
      const res = await fetch('/api/find-jobs/saved', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          externalId: entry.job.id,
          title: entry.job.title,
          company: entry.job.company,
          location: entry.job.location,
          workMode: entry.job.work_mode,
          jobType: entry.job.job_type || 'fulltime',
          salary: entry.job.salary_or_stipend,
          salaryCurrency: entry.job.salary_currency,
          sourceName: entry.job.source,
          sourceUrl: entry.job.url,
          requiresFollowAttribution: entry.job.requires_follow_attribution,
          status: 'Saved',
          notes: `Saved using resume "${selectedVersion?.label || 'Active Profile'}" (${entry.matchScore}% match)`,
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Could not save job');
      }
      setSavedKeys((prev) => new Set([...Array.from(prev), key, entry.job.id]));
      showBanner(`Saved "${entry.job.title}" at ${entry.job.company} to Application Tracker.`, 'success');
    } catch (err: any) {
      showBanner(err?.message || 'Failed to save job.', 'error');
    }
  };

  const handleSaveSelected = async () => {
    const picked = filteredMatches.filter((m) => selectedJobIds.has(m.job.id));
    if (picked.length === 0) return;
    let count = 0;
    for (const item of picked) {
      await handleSaveJob(item);
      count += 1;
    }
    showBanner(`Saved ${count} selected job(s) to Application Tracker.`, 'success');
  };

  const availableSources = useMemo(() => {
    const set = new Set<string>();
    for (const m of matches) {
      if (m.job.source) set.add(m.job.source);
    }
    return ['ALL', ...Array.from(set)];
  }, [matches]);

  const filteredMatches = useMemo(() => {
    return matches.filter((entry) => {
      const ctKey = normalizeCompanyTitle(entry.job.company, entry.job.title);
      const isApplied = appliedKeys.has(entry.job.id) || appliedKeys.has(ctKey);

      if (filterSource !== 'ALL' && entry.job.source !== filterSource) return false;
      if (filterWorkMode !== 'all' && entry.job.work_mode !== filterWorkMode) return false;
      if (entry.matchScore < filterMinScore) return false;
      if (hideBlocked && entry.isBlacklisted) return false;
      if (hideApplied && isApplied) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const hay = `${entry.job.title} ${entry.job.company} ${entry.job.location} ${entry.matchedSkills.join(' ')} ${entry.missingSkills.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [matches, filterSource, filterWorkMode, filterMinScore, hideBlocked, hideApplied, searchQuery, appliedKeys]);

  const toggleSelectJob = (jobId: string) => {
    setSelectedJobIds((prev) => {
      const next = new Set(prev);
      if (next.has(jobId)) next.delete(jobId);
      else next.add(jobId);
      return next;
    });
  };

  const fallbackEmptyResume: ResumeBuilderData = {
    fullName: '',
    headline: criteria.jobTitle,
    email: '',
    phone: '',
    location: criteria.location,
    summary: '',
    skills: criteria.skills,
    experience: [],
    education: [],
    projects: [],
    certifications: [],
  };

  const activeResumeForApply: ResumeBuilderData = selectedVersion?.resume || fallbackEmptyResume;

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] lg:min-h-[calc(100dvh-4rem)]">
      <Sidebar />

      <PageSlotReveal pageTitle="Job Discovery & Smart Auto-Apply">
        <main className="flex-1 w-full min-w-0 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-5 pb-28 sm:pb-12">
          {/* Header & Primary Action */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight flex items-center gap-2">
                <Sparkles className="w-6 h-6 text-indigo-600 shrink-0" />
                <span>Jobs Matched to Your Resume</span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Live jobs from permitted boards & direct employers — scored against your chosen resume with pre-submission review.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link
                href="/resume-builder"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs touch-manipulation"
              >
                <FileText className="w-4 h-4 text-indigo-600" />
                <span>Resume Builder</span>
              </Link>
              <button
                type="button"
                disabled={searching}
                onClick={() => runLiveJobMatchSearch(criteria)}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-sm disabled:opacity-50 touch-manipulation"
              >
                <RefreshCw className={`w-4 h-4 ${searching ? 'animate-spin' : ''}`} />
                <span>{searching ? 'Searching Sources…' : 'Refresh Live Matches'}</span>
              </button>
            </div>
          </div>

          {/* Resume Dropdown + Auto-Apply Status Strip */}
          <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-end">
              {/* Resume Selector */}
              <div className="lg:col-span-5 space-y-1.5">
                <label htmlFor="jobs-resume-select" className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Match & Apply Using Resume
                </label>
                {versions.length > 0 ? (
                  <select
                    id="jobs-resume-select"
                    aria-label="Choose uploaded or created resume"
                    value={selectedResumeId}
                    onChange={(e) => handleResumeDropdownChange(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs font-bold text-slate-900 outline-none"
                  >
                    {versions.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.originalFile
                          ? `[Uploaded: ${v.originalFile.fileName}] ${v.label}`
                          : `[Created] ${v.label}`}{' '}
                        {v.resume.headline ? `— ${v.resume.headline}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="min-h-[44px] px-3.5 py-2 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-center justify-between gap-2">
                    <span>No saved resumes yet. Using fallback profile role.</span>
                    <Link href="/resume-builder" className="font-bold text-indigo-700 hover:underline shrink-0">
                      Upload / Create →
                    </Link>
                  </div>
                )}
              </div>

              {/* Editable Role & Location Criteria */}
              <div className="lg:col-span-4 space-y-1.5">
                <label htmlFor="jobs-role-input" className="block text-xs font-extrabold uppercase tracking-wider text-slate-700">
                  Target Role from Resume
                </label>
                <div className="flex gap-2">
                  <input
                    id="jobs-role-input"
                    type="text"
                    value={criteria.jobTitle}
                    onChange={(e) => setCriteria({ ...criteria, jobTitle: e.target.value })}
                    placeholder="Role title"
                    className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
                  />
                  <input
                    id="jobs-location-input"
                    type="text"
                    aria-label="Target location"
                    value={criteria.location}
                    onChange={(e) => setCriteria({ ...criteria, location: e.target.value })}
                    placeholder="Location / Remote"
                    className="w-32 sm:w-36 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-indigo-500 text-base sm:text-xs outline-none"
                  />
                </div>
              </div>

              {/* Search Trigger & Level */}
              <div className="lg:col-span-3 flex gap-2">
                <select
                  aria-label="Experience level criteria"
                  value={criteria.experienceLevel}
                  onChange={(e) => setCriteria({ ...criteria, experienceLevel: e.target.value as any })}
                  className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-base sm:text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value="all">Any Level</option>
                  <option value="intern">Intern</option>
                  <option value="entry">Entry</option>
                  <option value="mid">Mid-Level</option>
                  <option value="senior">Senior</option>
                </select>
                <button
                  type="button"
                  disabled={searching}
                  onClick={() => runLiveJobMatchSearch(criteria)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 touch-manipulation"
                >
                  Match
                </button>
              </div>
            </div>

            {/* Auto-Apply Settings & Play/Pause Live Sync Bar */}
            {settings && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={togglingPause}
                    onClick={handleTogglePauseInline}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition-all touch-manipulation ${settings.isPaused
                      ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                      }`}
                  >
                    {settings.isPaused ? (
                      <>
                        <Pause className="w-3.5 h-3.5 fill-current" />
                        <span>Auto-Apply Paused (Click to Resume)</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Auto-Apply On (Click to Pause)</span>
                      </>
                    )}
                  </button>

                  <span className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-semibold">
                    Min Match: {settings.jobMatchThreshold}%
                  </span>
                  <span className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-semibold">
                    Daily Limit: {dailyApplicationsCount}/{settings.dailyApplicationLimit}
                  </span>
                  <span className="px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-700 font-semibold">
                    Blocked Companies: {settings.blacklistedCompanies?.length || 0}
                  </span>
                </div>

                <Link
                  href="/settings"
                  className="inline-flex items-center gap-1 text-indigo-600 font-bold hover:underline"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>Auto-Apply Rules</span>
                </Link>
              </div>
            )}
          </div>

          {banner && (
            <div
              className={`p-4 rounded-2xl border text-xs sm:text-sm font-medium flex items-center justify-between gap-2 ${banner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
            >
              <div className="flex items-center gap-2">
                {banner.type === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
                <span>{banner.message}</span>
              </div>
              <Link href="/tracker" className="text-xs font-bold underline shrink-0">
                View Tracker →
              </Link>
            </div>
          )}

          {/* Filter & Bulk Action Toolbar */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Filter by title, company, or skill..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full min-h-[44px] pl-9 pr-4 py-2 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <select
                  aria-label="Filter by source"
                  value={filterSource}
                  onChange={(e) => setFilterSource(e.target.value)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none"
                >
                  {availableSources.map((src) => (
                    <option key={src} value={src}>
                      {src === 'ALL' ? 'All Live Sources' : src}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Filter by work mode"
                  value={filterWorkMode}
                  onChange={(e) => setFilterWorkMode(e.target.value)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value="all">All Work Modes</option>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">On-site</option>
                </select>

                <select
                  aria-label="Filter by minimum match score"
                  value={filterMinScore}
                  onChange={(e) => setFilterMinScore(Number(e.target.value))}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 outline-none"
                >
                  <option value={0}>Any Match %</option>
                  <option value={50}>50%+ Match</option>
                  <option value={70}>70%+ Match</option>
                  <option value={80}>80%+ Match</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideBlocked}
                    onChange={(e) => setHideBlocked(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span>Hide blocked companies</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideApplied}
                    onChange={(e) => setHideApplied(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span>Hide already applied</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-500 font-semibold">
                  Showing {filteredMatches.length} live job(s)
                </span>
                {filteredMatches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedJobIds.size === filteredMatches.length) {
                        setSelectedJobIds(new Set());
                      } else {
                        setSelectedJobIds(new Set(filteredMatches.map((m) => m.job.id)));
                      }
                    }}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-bold text-slate-700"
                  >
                    {selectedJobIds.size === filteredMatches.length ? 'Clear All' : 'Select All Shown'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {sourceWarnings.length > 0 && (
            <p className="text-[11px] text-slate-500">
              Note: Some optional feeds timed out or were unconfigured ({sourceWarnings.join(', ')}). Showing available verified sources.
            </p>
          )}

          {/* Job List */}
          {loadingInitial || searching ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-slate-500">
              <div className="animate-spin rounded-full h-9 w-9 border-b-2 border-indigo-600"></div>
              <p className="text-xs font-semibold">Searching permitted sources & scoring against your resume…</p>
            </div>
          ) : filteredMatches.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-8 sm:p-12 text-center space-y-4">
              <Sparkles className="w-10 h-10 text-indigo-400 mx-auto" />
              <div>
                <h2 className="text-base font-bold text-slate-900">No live jobs matched these exact filters</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Try clearing filters or broadening your role/location using a real search suggestion below.
                </p>
              </div>
              {broaderSuggestions.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2 pt-2">
                  {broaderSuggestions.map((sug, idx) => (
                    <button
                      key={idx}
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
                        runLiveJobMatchSearch(next);
                      }}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold"
                    >
                      {sug.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredMatches.map((entry) => {
                const ctKey = normalizeCompanyTitle(entry.job.company, entry.job.title);
                const isApplied = appliedKeys.has(entry.job.id) || appliedKeys.has(ctKey);
                const isNeedsAction = needsActionKeys.has(entry.job.id) || needsActionKeys.has(ctKey);
                const isSaved = savedKeys.has(entry.job.id) || savedKeys.has(ctKey);
                const isChecked = selectedJobIds.has(entry.job.id);

                return (
                  <div
                    key={entry.job.id}
                    className={`bg-white p-5 rounded-3xl border transition-all flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs ${isChecked
                      ? 'border-indigo-500 ring-2 ring-indigo-100'
                      : entry.isBlacklisted
                        ? 'border-rose-200 bg-rose-50/20'
                        : 'border-slate-200 hover:border-indigo-200'
                      }`}
                  >
                    <div className="flex items-start gap-3.5 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        aria-label={`Select ${entry.job.title} at ${entry.job.company}`}
                        checked={isChecked}
                        onChange={() => toggleSelectJob(entry.job.id)}
                        className="mt-1.5 w-5 h-5 accent-indigo-600 rounded shrink-0 cursor-pointer"
                      />

                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-extrabold text-slate-900">{entry.job.title}</h3>

                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${entry.matchScore >= 80
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : entry.matchScore >= 60
                                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                          >
                            {entry.matchScore}% Match
                          </span>

                          <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            {entry.job.source}
                          </span>

                          {entry.supportsDirectSubmit ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <ShieldCheck className="w-3 h-3" />
                              Official Auto-Submit
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                              Apply on Site
                            </span>
                          )}

                          {entry.isBlacklisted && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                              <Ban className="w-3 h-3" />
                              Blocked Company
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 font-medium">
                          <span className="inline-flex items-center gap-1 font-bold text-slate-800">
                            <Building2 className="w-3.5 h-3.5 text-slate-400" />
                            {entry.job.company}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            {entry.job.location} ({entry.job.work_mode})
                          </span>
                          <JobSalaryDisplay
                            salaryInr={entry.job.salary_inr}
                            rawSalary={entry.job.salary_or_stipend}
                            compact
                          />
                        </div>

                        {/* Matched & Missing Skills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {entry.matchedSkills.slice(0, 6).map((sk) => (
                            <span
                              key={`m-${sk}`}
                              className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200"
                            >
                              ✓ {sk}
                            </span>
                          ))}
                          {entry.missingSkills.slice(0, 4).map((sk) => (
                            <span
                              key={`x-${sk}`}
                              className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200"
                            >
                              Missing: {sk}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Row Action Buttons */}
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0 pl-8 lg:pl-0">
                      <button
                        type="button"
                        onClick={() => handleSaveJob(entry)}
                        disabled={isSaved || isApplied}
                        className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-all touch-manipulation ${isSaved || isApplied
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-200'
                          }`}
                      >
                        {isSaved || isApplied ? (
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

                      <button
                        type="button"
                        onClick={() => setOutreachJob(entry.job)}
                        title="Generate cold outreach message"
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 touch-manipulation"
                      >
                        <Mail className="w-3.5 h-3.5 text-indigo-600" />
                        <span className="hidden sm:inline">Outreach</span>
                      </button>

                      <button
                        type="button"
                        disabled={isApplied || Boolean(entry.isBlacklisted)}
                        onClick={() => setReviewItems([entry])}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-xs transition-all touch-manipulation ${isApplied
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default'
                          : entry.isBlacklisted
                            ? 'bg-rose-50 text-rose-500 border border-rose-200 cursor-not-allowed'
                            : isNeedsAction
                              ? 'bg-amber-500 hover:bg-amber-600 text-white'
                              : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                          }`}
                      >
                        {isApplied ? (
                          <>
                            <CheckCircle className="w-4 h-4" />
                            <span>Applied</span>
                          </>
                        ) : isNeedsAction ? (
                          <>
                            <ExternalLink className="w-4 h-4" />
                            <span>Confirm / Apply</span>
                          </>
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>Apply</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Exchange rate footer */}
          {exchangeRateMeta?.rateDate && (
            <p className="text-[11px] text-slate-500 text-center">
              Approximate gross pay in INR, converted at the rate on {exchangeRateMeta.rateDate}. Taxes and living costs differ by country.
            </p>
          )}
        </main>
      </PageSlotReveal>

      {/* Floating Multi-Select Bar */}
      {selectedJobIds.size > 0 && (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-2xl bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl border border-slate-700 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs font-bold">
            {selectedJobIds.size} job(s) selected
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSaveSelected}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-slate-600 touch-manipulation"
            >
              Save Selected
            </button>
            <button
              type="button"
              onClick={() =>
                setReviewItems(filteredMatches.filter((m) => selectedJobIds.has(m.job.id)))
              }
              className="min-h-[40px] px-4 py-1.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5 touch-manipulation"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Review & Apply ({selectedJobIds.size})</span>
            </button>
          </div>
        </div>
      )}

      {/* Pre-Submission Review & Approval Modal */}
      <JobApplyReviewModal
        isOpen={reviewItems.length > 0}
        items={reviewItems}
        resumeVersionId={selectedVersion?.id}
        resumeVersionLabel={selectedVersion?.label || 'Active Resume'}
        resume={activeResumeForApply}
        originalFile={selectedVersion?.originalFile}
        defaultUseOriginal={preferOriginal || Boolean(selectedVersion?.originalFile)}
        settings={settings}
        dailyApplicationsCount={dailyApplicationsCount}
        onClose={() => setReviewItems([])}
        onAppliedOrUpdated={(jobId, newStatus, ctKey) => {
          if (newStatus === 'Applied') {
            setAppliedKeys((prev) => new Set([...Array.from(prev), jobId, ctKey]));
            setDailyApplicationsCount((c) => c + 1);
          } else if (newStatus === 'Needs Action') {
            setNeedsActionKeys((prev) => new Set([...Array.from(prev), jobId, ctKey]));
          }
          fetchTrackerAndSettings();
        }}
      />

      {outreachJob && (
        <RecruiterOutreachModal
          isOpen={!!outreachJob}
          onClose={() => setOutreachJob(null)}
          job={outreachJob}
        />
      )}
    </div>
  );
}

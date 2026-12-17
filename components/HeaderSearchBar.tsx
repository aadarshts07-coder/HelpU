'use client';

import React, { useState, useEffect, useRef, useTransition, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  Search,
  X,
  Clock,
  TrendingUp,
  Sparkles,
  ArrowRight,
  Briefcase,
  GraduationCap,
  ExternalLink,
  Zap,
  Building2,
  MapPin,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { BRAND } from '@/lib/config/brand';
import { FindJobsQuery } from '@/lib/findJobsUrls';
import { NormalizedSalaryInfo } from '@/lib/currency';

interface RecentSearchItem {
  query: string;
  type?: string;
  timestamp: number;
}

interface FreeHireSuggestion {
  text: string;
  kind?: string;
  jobs?: number;
}

interface LiveJobPreview {
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  source?: string;
  salary?: string;
  salaryInr?: NormalizedSalaryInfo;
  requiresFollowAttribution?: boolean;
  url: string;
  type: 'job' | 'internship';
}

const POPULAR_SUGGESTIONS = [
  { label: 'Software Engineering', category: 'job', icon: Briefcase },
  { label: 'Software Engineer Intern', category: 'internship', icon: GraduationCap },
  { label: 'Data Engineering', category: 'job', icon: Briefcase },
  { label: 'Security Engineer', category: 'job', icon: Sparkles },
  { label: 'QA Engineer', category: 'job', icon: Briefcase },
  { label: 'Data Analytics', category: 'job', icon: Briefcase },
];

const POPULAR_SKILLS = [
  'TypeScript', 'React', 'Next.js', 'Python', 'Node.js',
  'AWS', 'Docker', 'GraphQL', 'PostgreSQL', 'Tailwind CSS',
];

const LOCAL_STORAGE_KEY = 'helpu_recent_searches_v1';
const MAX_RECENT_SEARCHES = 8;

export default function HeaderSearchBar() {
  const router = useRouter();
  const [, startTransition] = useTransition();

  const [mounted, setMounted] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [workMode, setWorkMode] = useState<FindJobsQuery['workMode']>('all');
  const [experienceLevel, setExperienceLevel] = useState<FindJobsQuery['experienceLevel']>('all');
  const [jobType, setJobType] = useState<FindJobsQuery['jobType']>('all');
  const [showFilters, setShowFilters] = useState(false);

  const [isOpen, setIsOpen] = useState(false);
  const [isMobileExpanded, setIsMobileExpanded] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RecentSearchItem[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number>(-1);

  const [freehireSuggestions, setFreehireSuggestions] = useState<FreeHireSuggestion[]>([]);
  const [liveJobPreviews, setLiveJobPreviews] = useState<LiveJobPreview[]>([]);
  const [isLoadingLive, setIsLoadingLive] = useState(false);

  // Portal dropdown geometry (560px wide independent of input, clamped inside screen)
  const [dropdownPos, setDropdownPos] = useState<{ top: number; left: number; width: number }>({
    top: 68,
    left: 16,
    width: 560,
  });

  const containerRef = useRef<HTMLDivElement>(null);
  const inputWrapperRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) {
          setRecentSearches(parsed.slice(0, MAX_RECENT_SEARCHES));
        }
      }
    } catch {
      // safe ignore
    }
  }, []);

  useEffect(() => {
    const syncFromUrl = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const q = params.get('q');
        const loc = params.get('location');
        const mode = params.get('work_mode') || params.get('mode');
        const lvl = params.get('seniority') || params.get('level');
        const jt = params.get('job_type');
        if (q !== null) setQuery(q);
        if (loc !== null) setLocationFilter(loc);
        if (mode === 'remote' || mode === 'hybrid' || mode === 'onsite' || mode === 'all') {
          setWorkMode(mode);
        }
        if (lvl === 'internship' || lvl === 'entry' || lvl === 'mid' || lvl === 'senior' || lvl === 'all') {
          setExperienceLevel(lvl);
        }
        if (jt === 'fulltime' || jt === 'parttime' || jt === 'contract' || jt === 'internship' || jt === 'all') {
          setJobType(jt);
        }
      } catch {
        // SSR safe
      }
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  const updateDropdownPosition = useCallback(() => {
    if (typeof window === 'undefined' || !inputWrapperRef.current) return;
    const rect = inputWrapperRef.current.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const width = Math.min(560, Math.max(296, viewportW - 24));
    const centeredLeft = rect.left + rect.width / 2 - width / 2;
    const clampedLeft = Math.max(12, Math.min(centeredLeft, viewportW - width - 12));
    const top = Math.max(8, rect.bottom + 8);
    setDropdownPos({
      top: Math.round(top),
      left: Math.round(clampedLeft),
      width: Math.round(width),
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    updateDropdownPosition();
    const handleReposition = () => updateDropdownPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updateDropdownPosition]);

  const saveRecentSearch = (searchTerm: string) => {
    const trimmed = searchTerm.trim();
    if (!trimmed) return;
    setRecentSearches((prev) => {
      const filtered = prev.filter((item) => item.query.toLowerCase() !== trimmed.toLowerCase());
      const updated = [{ query: trimmed, timestamp: Date.now() }, ...filtered].slice(
        0,
        MAX_RECENT_SEARCHES
      );
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const clearAllRecent = (e: React.MouseEvent) => {
    e.stopPropagation();
    setRecentSearches([]);
    try {
      localStorage.removeItem(LOCAL_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const removeRecentItem = (e: React.MouseEvent, targetQuery: string) => {
    e.stopPropagation();
    setRecentSearches((prev) => {
      const updated = prev.filter((item) => item.query !== targetQuery);
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  // Automatically fetch live jobs whenever search bar opens or query/filters change
  useEffect(() => {
    const trimmed = debouncedQuery.trim();
    if (!isOpen && !isMobileExpanded && trimmed.length < 2) {
      return;
    }

    let isMounted = true;
    setIsLoadingLive(true);

    const suggestParams = new URLSearchParams();
    if (trimmed) suggestParams.set('q', trimmed);
    if (locationFilter.trim()) suggestParams.set('location', locationFilter.trim());
    if (workMode !== 'all') suggestParams.set('workMode', workMode);

    fetch(`/api/search/suggest?${suggestParams.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!isMounted) return;
        setFreehireSuggestions(data.suggestions || []);
        setLiveJobPreviews(data.liveJobs || []);
        setIsLoadingLive(false);
      })
      .catch(() => {
        if (!isMounted) return;
        setIsLoadingLive(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, isMobileExpanded, debouncedQuery, locationFilter, workMode]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isInputFocused =
        document.activeElement?.tagName === 'INPUT' ||
        document.activeElement?.tagName === 'TEXTAREA' ||
        document.activeElement?.tagName === 'SELECT' ||
        document.activeElement?.getAttribute('contenteditable') === 'true';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setIsMobileExpanded(true);
          setTimeout(() => mobileInputRef.current?.focus(), 60);
        } else {
          inputRef.current?.focus();
          setIsOpen(true);
          updateDropdownPosition();
        }
        return;
      }

      if (e.key === '/' && !isInputFocused) {
        e.preventDefault();
        if (window.innerWidth < 768) {
          setIsMobileExpanded(true);
          setTimeout(() => mobileInputRef.current?.focus(), 60);
        } else {
          inputRef.current?.focus();
          setIsOpen(true);
          updateDropdownPosition();
        }
        return;
      }

      if (e.key === 'Escape') {
        setIsOpen(false);
        setIsMobileExpanded(false);
        inputRef.current?.blur();
        mobileInputRef.current?.blur();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [updateDropdownPosition]);

  // Close dropdown when clicking outside BOTH the search container AND the portal dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const inContainer = containerRef.current?.contains(target);
      const inDropdown = dropdownRef.current?.contains(target);
      if (!inContainer && !inDropdown) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const filteredSuggestions = POPULAR_SUGGESTIONS.filter((s) =>
    s.label.toLowerCase().includes(debouncedQuery.toLowerCase())
  );

  const filteredSkills = POPULAR_SKILLS.filter((s) =>
    s.toLowerCase().includes(debouncedQuery.toLowerCase())
  );

  const activeItems: string[] = [];
  if (debouncedQuery.trim().length === 0) {
    recentSearches.forEach((r) => activeItems.push(r.query));
    POPULAR_SUGGESTIONS.slice(0, 5).forEach((s) => activeItems.push(s.label));
  } else {
    freehireSuggestions.forEach((s) => activeItems.push(s.text));
    filteredSuggestions.forEach((s) => activeItems.push(s.label));
    filteredSkills.forEach((s) => activeItems.push(s));
  }

  const hasActiveFilters =
    Boolean(locationFilter.trim()) ||
    workMode !== 'all' ||
    experienceLevel !== 'all' ||
    jobType !== 'all';

  const handleExecuteSearch = (
    searchQuery: string,
    typeParam: string = 'all'
  ) => {
    const target = searchQuery.trim();
    if (target) saveRecentSearch(target);
    setIsOpen(false);
    setIsMobileExpanded(false);

    const nextParams = new URLSearchParams();
    if (target) nextParams.set('q', target);
    if (typeParam !== 'all') nextParams.set('type', typeParam);
    else if (jobType === 'internship') nextParams.set('type', 'internship');
    if (locationFilter.trim()) nextParams.set('location', locationFilter.trim());
    if (workMode !== 'all') nextParams.set('work_mode', workMode);
    if (experienceLevel !== 'all') {
      nextParams.set('seniority', experienceLevel === 'internship' ? 'intern' : experienceLevel);
    }
    if (jobType !== 'all') nextParams.set('job_type', jobType);

    startTransition(() => {
      router.push(`/search?${nextParams.toString()}`);
    });
  };

  const handleKeyDownInput = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIsOpen(true);
      setSelectedIndex((prev) => (prev < activeItems.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : activeItems.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (selectedIndex >= 0 && selectedIndex < activeItems.length) {
        const selected = activeItems[selectedIndex];
        setQuery(selected);
        handleExecuteSearch(selected);
      } else {
        handleExecuteSearch(query);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setSelectedIndex(-1);
    }
  };

  const renderQuickFiltersPanel = (isMobile: boolean) => (
    <div className="p-3 bg-slate-50 border-b border-slate-200 space-y-2.5 shrink-0">
      <div className={`grid gap-2 ${isMobile ? 'grid-cols-1' : 'grid-cols-2'}`}>
        <div className="relative">
          <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleExecuteSearch(query);
              }
            }}
            placeholder="Location (city/country)"
            aria-label="Filter by location"
            className={`w-full pl-9 pr-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-indigo-500 ${isMobile ? 'min-h-[44px] text-base' : 'min-h-[38px] text-xs'
              }`}
          />
        </div>

        <select
          aria-label="Filter by work mode"
          value={workMode}
          onChange={(e) => setWorkMode(e.target.value as FindJobsQuery['workMode'])}
          className={`w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium outline-none focus:border-indigo-500 ${isMobile ? 'min-h-[44px] text-base' : 'min-h-[38px] text-xs'
            }`}
        >
          <option value="all">Work Mode: All</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>

        <select
          aria-label="Filter by experience level"
          value={experienceLevel}
          onChange={(e) => setExperienceLevel(e.target.value as FindJobsQuery['experienceLevel'])}
          className={`w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium outline-none focus:border-indigo-500 ${isMobile ? 'min-h-[44px] text-base' : 'min-h-[38px] text-xs'
            }`}
        >
          <option value="all">Experience: All</option>
          <option value="internship">Internship</option>
          <option value="entry">Entry Level</option>
          <option value="mid">Mid Level</option>
          <option value="senior">Senior</option>
        </select>

        <select
          aria-label="Filter by job type"
          value={jobType}
          onChange={(e) => setJobType(e.target.value as FindJobsQuery['jobType'])}
          className={`w-full px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-700 font-medium outline-none focus:border-indigo-500 ${isMobile ? 'min-h-[44px] text-base' : 'min-h-[38px] text-xs'
            }`}
        >
          <option value="all">Job Type: All</option>
          <option value="fulltime">Full-time</option>
          <option value="parttime">Part-time</option>
          <option value="contract">Contract</option>
          <option value="internship">Internship</option>
        </select>
      </div>
    </div>
  );

  const renderLiveJobsSection = (isMobile: boolean) => (
    <div className="space-y-2">
      <div className="flex items-center justify-between px-1 gap-2">
        <span
          className={`font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 ${isMobile ? 'text-xs' : 'text-[11px]'
            }`}
        >
          <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
          <span>
            {debouncedQuery.trim()
              ? `Live Jobs Matching "${debouncedQuery.trim()}"`
              : 'Live Jobs Fetched for You'}
          </span>
        </span>
        <button
          type="button"
          onClick={() => handleExecuteSearch(query)}
          className={`font-bold text-indigo-600 hover:underline whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-0 inline-flex items-center ${isMobile ? 'text-base' : 'text-[11px]'
            }`}
        >
          View all in search →
        </button>
      </div>

      {isLoadingLive && liveJobPreviews.length === 0 ? (
        <div className="space-y-2">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-16 rounded-xl bg-slate-100 animate-pulse border border-slate-200"
            />
          ))}
        </div>
      ) : liveJobPreviews.length === 0 ? (
        <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 flex items-center justify-between gap-2">
          <span>Press Enter to search across all connected job feeds.</span>
          <button
            type="button"
            onClick={() => handleExecuteSearch(query)}
            className="px-3 py-1.5 rounded-lg bg-indigo-600 text-white font-bold text-xs shrink-0"
          >
            Search
          </button>
        </div>
      ) : (
        <div className="space-y-1.5">
          {liveJobPreviews.slice(0, 6).map((job) => (
            <a
              key={job.id}
              href={job.url}
              target="_blank"
              rel={job.requiresFollowAttribution ? 'noopener' : 'noopener noreferrer'}
              onClick={() => {
                if (query.trim()) saveRecentSearch(query.trim());
                setIsOpen(false);
                setIsMobileExpanded(false);
              }}
              className="group block p-2.5 min-h-[44px] rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-indigo-50/40 hover:border-indigo-200 transition-all"
            >
              <div className="flex items-start justify-between gap-2">
                <span
                  className={`font-bold text-slate-900 group-hover:text-indigo-600 truncate ${isMobile ? 'text-base' : 'text-xs'
                    }`}
                >
                  {job.title}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {(job as any).isOfficialCareersSite && (
                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700">
                      Official Careers Site
                    </span>
                  )}
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600" />
                </div>
              </div>
              <div
                className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-slate-500 ${isMobile ? 'text-base' : 'text-[11px]'
                  }`}
              >
                <span className="flex items-center gap-1 truncate font-medium text-slate-700">
                  <Building2 className="w-3 h-3 text-slate-400 shrink-0" />
                  {job.company}
                </span>
                <span className="flex items-center gap-1 truncate">
                  <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                  {job.location}
                </span>
                {job.salaryInr && job.salaryInr.status !== 'undisclosed' && (
                  <span className="font-bold text-emerald-700">
                    {job.salaryInr.inrHeadline}
                  </span>
                )}
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );

  const renderRecentSearchesSection = (isMobile: boolean) => {
    if (recentSearches.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-1">
          <span
            className={`font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 whitespace-nowrap ${isMobile ? 'text-xs' : 'text-[11px]'
              }`}
          >
            <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span>Recent Searches</span>
          </span>
          <button
            type="button"
            onClick={clearAllRecent}
            className={`font-semibold text-indigo-600 hover:text-indigo-800 transition-colors whitespace-nowrap shrink-0 min-h-[44px] sm:min-h-0 inline-flex items-center ${isMobile ? 'text-base px-2' : 'text-[11px]'
              }`}
          >
            Clear all
          </button>
        </div>

        <div className="space-y-1">
          {recentSearches.map((item, idx) => {
            const isSelected = selectedIndex === idx;
            return (
              <div
                key={item.query + item.timestamp}
                onClick={() => {
                  setQuery(item.query);
                  handleExecuteSearch(item.query);
                }}
                className={`group flex items-center justify-between px-3 py-2 min-h-[44px] rounded-xl font-medium cursor-pointer transition-colors ${isSelected ? 'bg-indigo-50 text-indigo-700' : 'text-slate-700 hover:bg-slate-50'
                  } ${isMobile ? 'text-base' : 'text-xs'}`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <Clock className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0" />
                  <span className="truncate">{item.query}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => removeRecentItem(e, item.query)}
                  className="min-w-[44px] min-h-[44px] md:min-w-[36px] md:min-h-[36px] flex items-center justify-center text-slate-400 hover:text-red-500 rounded-lg transition-all shrink-0"
                  aria-label={`Remove ${item.query} from history`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const desktopDropdownPortal =
    mounted && isOpen
      ? createPortal(
        <div
          ref={dropdownRef}
          role="region"
          aria-label="Job search results and suggestions"
          style={{
            position: 'fixed',
            top: `${dropdownPos.top}px`,
            left: `${dropdownPos.left}px`,
            width: `${dropdownPos.width}px`,
          }}
          className="z-[9999] max-h-[70dvh] flex flex-col bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-top-1"
        >
          {/* Top row: Press Enter on left, Filters on right — each single line */}
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <span className="text-xs text-slate-600 font-medium whitespace-nowrap truncate">
              Press Enter to search all sources
            </span>
            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${showFilters || hasActiveFilters
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Filters</span>
            </button>
          </div>

          {(showFilters || hasActiveFilters) && renderQuickFiltersPanel(false)}

          {/* Vertical scrolling body ONLY (no horizontal overflow) */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden divide-y divide-slate-100 p-3 space-y-3">
            {(query.trim().length > 0 || hasActiveFilters) && (
              <button
                type="button"
                onClick={() => handleExecuteSearch(query)}
                className="w-full flex items-center justify-between px-3.5 py-2.5 min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Search className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    Show all matching jobs in HELP U{query.trim() ? ` for "${query.trim()}"` : ''}
                  </span>
                </span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            )}

            {/* Automatically fetched live jobs displayed directly inside the website */}
            <div className="pt-1">{renderLiveJobsSection(false)}</div>

            {/* Suggestions when typing OR Recent Searches + Popular Roles */}
            {debouncedQuery.trim().length > 0 ? (
              <div className="pt-2 space-y-2.5">
                {freehireSuggestions.length > 0 && (
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 px-1 pb-1">
                      <Zap className="w-3.5 h-3.5 text-amber-500" />
                      {BRAND.liveSuggestionsLabel}
                    </span>
                    <div className="space-y-0.5">
                      {freehireSuggestions.map((item, idx) => (
                        <div
                          key={item.text + idx}
                          onClick={() => {
                            setQuery(item.text);
                            handleExecuteSearch(item.text);
                          }}
                          className="flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <span className="truncate">{item.text}</span>
                          {item.jobs && item.jobs > 0 ? (
                            <span className="text-[10px] font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full shrink-0">
                              {item.jobs.toLocaleString()} jobs
                            </span>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {filteredSkills.length > 0 && (
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 px-1 pb-1.5 block">
                      Skills
                    </span>
                    <div className="flex flex-wrap gap-1.5 px-1">
                      {filteredSkills.slice(0, 6).map((skill) => (
                        <button
                          key={skill}
                          type="button"
                          onClick={() => {
                            setQuery(skill);
                            handleExecuteSearch(skill);
                          }}
                          className="text-xs px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 hover:text-indigo-600 text-slate-700 font-medium rounded-lg border border-slate-200 transition-colors"
                        >
                          + {skill}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {renderRecentSearchesSection(false)}
              </div>
            ) : (
              <div className="pt-2 space-y-3">
                {renderRecentSearchesSection(false)}

                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5 px-1 pb-1">
                    <TrendingUp className="w-3 h-3 text-indigo-500" />
                    Popular Roles
                  </span>
                  <div className="space-y-0.5">
                    {POPULAR_SUGGESTIONS.slice(0, 4).map((item) => {
                      const Icon = item.icon;
                      return (
                        <div
                          key={item.label}
                          onClick={() => {
                            setQuery(item.label);
                            handleExecuteSearch(item.label, item.category);
                          }}
                          className="group flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium cursor-pointer text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </div>
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200/50 shrink-0">
                            {item.category === 'internship' ? 'Internship' : 'Job'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )
      : null;

  const mobileSearchPortal =
    mounted && isMobileExpanded
      ? createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Search jobs panel"
          className="fixed inset-0 z-[9999] bg-white flex flex-col md:hidden pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
        >
          {/* Mobile Top Input Bar with >= 44px touch targets & >= 16px text */}
          <div className="flex items-center gap-2 p-3 border-b border-slate-200 shrink-0">
            <div className="flex-1 flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-slate-50 border border-slate-200 focus-within:bg-white focus-within:border-indigo-500">
              {isLoadingLive ? (
                <Loader2 className="w-5 h-5 text-indigo-500 animate-spin shrink-0" />
              ) : (
                <Search className="w-5 h-5 text-slate-400 shrink-0" />
              )}
              <input
                ref={mobileInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleExecuteSearch(query);
                  } else if (e.key === 'Escape') {
                    setIsMobileExpanded(false);
                  }
                }}
                placeholder="Search jobs"
                aria-label="Search jobs mobile input"
                className="flex-1 min-w-0 min-h-[44px] bg-transparent text-base text-slate-800 placeholder:text-slate-400 outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-600 shrink-0"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsMobileExpanded(false)}
              className="min-w-[44px] min-h-[44px] px-3 inline-flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-base font-semibold shrink-0"
              aria-label="Close search panel"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Mobile Controls Row (>= 44px height, 16px text) */}
          <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowFilters((prev) => !prev)}
              className={`min-h-[44px] px-3.5 rounded-xl border text-base font-bold inline-flex items-center gap-2 shrink-0 ${showFilters || hasActiveFilters
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                  : 'bg-white text-slate-700 border-slate-200'
                }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Filters</span>
            </button>

            <button
              type="button"
              onClick={() => handleExecuteSearch(query)}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-base font-bold inline-flex items-center justify-center gap-2"
            >
              <span>Search All Sources</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>

          {(showFilters || hasActiveFilters) && renderQuickFiltersPanel(true)}

          {/* Mobile Scrollable Body */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-4">
            {renderLiveJobsSection(true)}

            {renderRecentSearchesSection(true)}
          </div>
        </div>,
        document.body
      )
      : null;

  return (
    <div ref={containerRef} className="flex items-center md:flex-1 md:min-w-[320px] md:max-w-[560px]">
      {/* ================= DESKTOP / TABLET SEARCH BOX (768px+) ================= */}
      <div className="relative w-full hidden md:block">
        <div
          ref={inputWrapperRef}
          className="flex items-center gap-2 min-h-[40px] w-full px-3 py-1 bg-slate-50 hover:bg-slate-100/80 focus-within:bg-white rounded-xl border border-slate-200 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100 transition-all"
        >
          <div className="text-slate-400 shrink-0 flex items-center" aria-hidden="true">
            {isLoadingLive ? (
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
            ) : (
              <Search className="w-4 h-4" />
            )}
          </div>

          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setIsOpen(true);
              setSelectedIndex(-1);
            }}
            onFocus={() => {
              setIsOpen(true);
              updateDropdownPosition();
            }}
            onKeyDown={handleKeyDownInput}
            placeholder="Search jobs"
            aria-label="Search jobs"
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-800 placeholder:text-slate-400 outline-none"
          />

          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedIndex(-1);
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-600 rounded-md transition-colors shrink-0"
              title="Clear input"
              aria-label="Clear search query"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsOpen(true);
              setShowFilters((prev) => !prev);
              updateDropdownPosition();
            }}
            aria-label="Toggle search filters"
            aria-expanded={showFilters}
            title="Filters"
            className={`p-1.5 rounded-lg border text-xs transition-colors shrink-0 ${showFilters || hasActiveFilters
                ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
                : 'bg-white text-slate-500 border-slate-200 hover:text-indigo-600'
              }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>

          <kbd className="hidden xl:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-white border border-slate-200 rounded shadow-xs pointer-events-none shrink-0">
            ⌘K
          </kbd>
        </div>
      </div>

      {/* ================= MOBILE SEARCH ICON (< 768px) ================= */}
      <div className="md:hidden flex items-center">
        <button
          type="button"
          onClick={() => {
            setIsMobileExpanded(true);
            setTimeout(() => mobileInputRef.current?.focus(), 60);
          }}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 active:scale-95 transition-all"
          aria-label="Open search bar"
        >
          <Search className="w-5 h-5" />
        </button>
      </div>

      {desktopDropdownPortal}
      {mobileSearchPortal}
    </div>
  );
}

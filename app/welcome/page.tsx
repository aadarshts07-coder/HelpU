'use client';

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bot,
  FileText,
  Target,
  SlidersHorizontal,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Upload,
  LogOut,
  Plus,
  X,
} from 'lucide-react';
import { BRAND } from '@/lib/config/brand';

const ROLE_PRESETS = [
  'Senior Full Stack Engineer',
  'Frontend Engineer',
  'Backend Engineer',
  'Software Engineer',
  'DevOps / Platform Engineer',
  'Data Engineer',
];

export default function WelcomePage() {
  const router = useRouter();
  const [loadingUser, setLoadingUser] = useState(true);
  const [userName, setUserName] = useState('');
  const [resumeFileName, setResumeFileName] = useState<string | null>(null);
  const [resumeSummary, setResumeSummary] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['Software Engineer']);
  const [customRole, setCustomRole] = useState('');
  const [workPreference, setWorkPreference] = useState<'remote' | 'hybrid' | 'onsite' | 'any'>('remote');
  const [locationsInput, setLocationsInput] = useState('Remote');

  const [saving, setSaving] = useState(false);
  const [skipping, setSkipping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function loadMe() {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        const data = await res.json();
        if (!active) return;

        if (data.user?.onboardingCompleted) {
          router.replace('/dashboard');
          return;
        }

        setUserName(data.user?.name || '');
      } catch {
        if (active) router.replace('/login');
      } finally {
        if (active) setLoadingUser(false);
      }
    }
    loadMe();
    return () => {
      active = false;
    };
  }, [router]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResumeFileName(file.name);
    if (file.type === 'text/plain' || file.name.endsWith('.txt') || file.name.endsWith('.md')) {
      const text = await file.text().catch(() => '');
      if (text) setResumeSummary(text.slice(0, 3500));
    } else if (!resumeSummary) {
      setResumeSummary(`Uploaded resume: ${file.name}`);
    }
  };

  const toggleRole = (role: string) => {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]
    );
  };

  const addCustomRole = () => {
    const clean = customRole.trim();
    if (!clean) return;
    if (!selectedRoles.includes(clean)) {
      setSelectedRoles((prev) => [...prev, clean]);
    }
    setCustomRole('');
  };

  const handleComplete = async (skip = false) => {
    setError(null);
    if (skip) setSkipping(true);
    else setSaving(true);

    try {
      const preferredLocations = locationsInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const res = await fetch('/api/auth/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skip,
          resumeSummary: resumeSummary.trim() || undefined,
          targetRoles: selectedRoles,
          preferredLocations: preferredLocations.length > 0 ? preferredLocations : ['Remote'],
          workPreference,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not complete onboarding.');

      window.location.href = data.redirect || '/dashboard';
    } catch (err: any) {
      setError(err.message || 'Failed to save onboarding settings.');
      setSaving(false);
      setSkipping(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    window.location.href = '/login?loggedOut=1';
  };

  if (loadingUser) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-slate-50 text-sm font-semibold text-slate-500">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-600 mr-2" />
        Preparing your workspace...
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#f7f8fc] py-8 px-4 sm:px-6 lg:px-8 pb-24 sm:pb-10">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Bar */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-100">
              <Bot className="w-6 h-6" />
            </div>
            <div>
              <span className="text-lg font-black text-slate-900 tracking-tight block">
                {BRAND.displayName}
              </span>
              <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest block -mt-1">
                New Account Setup
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 px-3 py-1.5 rounded-lg hover:bg-rose-50 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>

        {/* Hero Greeting Card */}
        <div className="bg-white rounded-3xl p-7 sm:p-9 border border-slate-200 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-[11px] font-bold mb-3">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Account Created
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                Welcome, {userName || 'there'}!
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                Complete these 3 quick steps so HELP U can tailor resumes and match jobs for you—or skip straight to your dashboard.
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleComplete(true)}
              disabled={saving || skipping}
              className="self-start sm:self-center shrink-0 px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 transition-colors disabled:opacity-50"
            >
              {skipping ? 'Skipping...' : 'Skip for now →'}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
            >
              {error}
            </div>
          )}
        </div>

        {/* 3 Onboarding Steps */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {/* Step 1: Upload Resume */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center border border-indigo-100">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-600">
                  Step 1
                </span>
                <h2 className="text-base font-bold text-slate-900">Upload Resume</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Upload a resume file or paste a quick summary of your experience.
                </p>
              </div>

              <label className="flex flex-col items-center justify-center gap-1.5 p-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 hover:bg-indigo-50/40 hover:border-indigo-300 cursor-pointer transition-colors text-center">
                <Upload className="w-4 h-4 text-indigo-600" />
                <span className="text-xs font-semibold text-slate-700">
                  {resumeFileName || 'Choose PDF, DOCX, or TXT'}
                </span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx,.txt,.md"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </label>

              <textarea
                rows={3}
                value={resumeSummary}
                onChange={(e) => setResumeSummary(e.target.value)}
                placeholder="Or paste your bio / key skills (e.g. 4 yrs React, Node.js, AWS)..."
                className="w-full p-2.5 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none resize-none"
              />
            </div>
          </div>

          {/* Step 2: Set Target Roles */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-violet-50 text-violet-600 flex items-center justify-center border border-violet-100">
                <Target className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-violet-600">
                  Step 2
                </span>
                <h2 className="text-base font-bold text-slate-900">Set Target Roles</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Pick roles you want HELP U to prioritize and match.
                </p>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {ROLE_PRESETS.map((role) => {
                  const active = selectedRoles.includes(role);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => toggleRole(role)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-all ${
                        active
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {role}
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-1.5 pt-1">
                <input
                  type="text"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomRole();
                    }
                  }}
                  placeholder="Add custom role..."
                  className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomRole}
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700"
                  aria-label="Add role"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {selectedRoles.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {selectedRoles.map((r) => (
                    <span
                      key={r}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold"
                    >
                      {r}
                      <button
                        type="button"
                        onClick={() => toggleRole(r)}
                        aria-label={`Remove ${r}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Step 3: Connect Job Preferences */}
          <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                <SlidersHorizontal className="w-5 h-5" />
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600">
                  Step 3
                </span>
                <h2 className="text-base font-bold text-slate-900">Job Preferences</h2>
                <p className="text-xs text-slate-500 mt-1">
                  Choose your work arrangement and preferred job locations.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Work Mode
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(['remote', 'hybrid', 'onsite', 'any'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setWorkPreference(mode)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold capitalize border transition-all ${
                        workPreference === mode
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="welcome-locations"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
                >
                  Preferred Locations
                </label>
                <input
                  id="welcome-locations"
                  type="text"
                  value={locationsInput}
                  onChange={(e) => setLocationsInput(e.target.value)}
                  placeholder="Remote, Bengaluru, New York"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer CTAs */}
        <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => handleComplete(true)}
            disabled={saving || skipping}
            className="w-full sm:w-auto px-5 py-3 rounded-xl text-xs font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 transition-colors"
          >
            Skip for now
          </button>
          <button
            type="button"
            onClick={() => handleComplete(false)}
            disabled={saving || skipping}
            className="w-full sm:w-auto px-7 py-3 rounded-xl text-xs font-extrabold text-white bg-indigo-600 hover:bg-indigo-700 shadow-md shadow-indigo-100 transition-all flex items-center justify-center gap-2 disabled:opacity-60"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving preferences...</span>
              </>
            ) : (
              <>
                <span>Save &amp; Go to Dashboard</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

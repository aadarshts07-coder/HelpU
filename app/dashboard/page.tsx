'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import Sidebar from '@/components/Sidebar';
import PageSlotReveal from '@/components/PageSlotReveal';
import StatsCard from '@/components/StatsCard';
import GaugeMeter from '@/components/GaugeMeter';
import SpeedometerGauge from '@/components/SpeedometerGauge';

const ScreenshotModal = dynamic(() => import('@/components/ScreenshotModal'), { ssr: false });
const ConsentModal = dynamic(() => import('@/components/ConsentModal'), { ssr: false });
import { 
  Send, 
  CheckCircle, 
  Clock, 
  AlertTriangle, 
  Users, 
  Sparkles, 
  Search, 
  FileText, 
  ExternalLink, 
  Play, 
  Pause,
  ArrowUpRight,
  TrendingUp,
  Eye
} from 'lucide-react';
import { DashboardMetrics, ApplicationRecord, UserSettings, UserProfile } from '@/lib/types';

export default function DashboardPage() {
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accountName, setAccountName] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [selectedApp, setSelectedApp] = useState<ApplicationRecord | null>(null);
  const [showConsentModal, setShowConsentModal] = useState(false);

  const loadData = async () => {
    try {
      const [appRes, setRes, profRes, meRes] = await Promise.all([
        fetch('/api/apply/status', { cache: 'no-store' }),
        fetch('/api/settings', { cache: 'no-store' }),
        fetch('/api/profile', { cache: 'no-store' }),
        fetch('/api/auth/me', { cache: 'no-store' }),
      ]);

      const appData = await appRes.json().catch(() => ({}));
      const setData = await setRes.json().catch(() => ({}));
      const profData = await profRes.json().catch(() => ({}));
      const meData = meRes.ok ? await meRes.json().catch(() => ({})) : {};

      if (appData.metrics) setMetrics(appData.metrics);
      if (appData.applications) setApplications(appData.applications);
      if (setData.settings) {
        setSettings(setData.settings);
        if (!setData.settings.consentGiven) {
          setShowConsentModal(true);
        }
      }
      if (profData.profile) setProfile(profData.profile);
      if (meData.user?.name) setAccountName(meData.user.name);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const onSettingsUpdate = () => loadData();
    window.addEventListener('helpu:settings-updated', onSettingsUpdate);
    return () => window.removeEventListener('helpu:settings-updated', onSettingsUpdate);
  }, []);

  const handleConsent = async () => {
    try {
      await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ consentGiven: true, consentTimestamp: new Date().toISOString() }),
      });
      setShowConsentModal(false);
      loadData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleApprove = async (id: string) => {
    try {
      await fetch('/api/apply/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId: id }),
      });
      loadData();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="flex min-h-[calc(100dvh-3.5rem)] lg:min-h-[calc(100dvh-4rem)]">
      <Sidebar />

      <PageSlotReveal pageTitle="Dashboard">
        <main className="flex-1 w-full min-w-0 p-4 sm:p-6 lg:p-10 space-y-6 sm:space-y-8 max-w-7xl mx-auto">
        
        {/* Welcome & Status Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
              <span>Welcome back, {(accountName || profile?.name || 'there').trim()}</span>
              <span className="text-xl">👋</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">
              {settings?.isPaused
                ? 'HELP U auto-apply is paused. Resume anytime with the top-bar Play button.'
                : 'HELP U autonomous application agent is active. Monitoring job boards and queuing matching roles.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:flex sm:items-center gap-3 w-full sm:w-auto">
            <Link
              href="/jobs"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] rounded-xl shadow-md shadow-indigo-100 transition-all touch-manipulation"
            >
              <Search className="w-4 h-4" />
              <span>Search & Auto-Apply</span>
            </Link>

            <Link
              href="/resume-builder"
              className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-slate-700 bg-white hover:bg-slate-50 active:scale-[0.98] border border-slate-200 rounded-xl transition-all shadow-sm touch-manipulation"
            >
              <FileText className="w-4 h-4 text-indigo-600" />
              <span>Resume Builder</span>
            </Link>
          </div>
        </div>

        {/* Top Metrics Cards with Skeleton Shimmer Support & Readable Unclipped Labels */}
        {loading && !metrics ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {[0, 1, 2, 3, 4].map((i) => (
              <StatsCard key={i} title="" icon={Send} loading={true} index={i} />
            ))}
          </div>
        ) : metrics ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
            {/* Card 1: Applications Sent with Daily Progress Bar */}
            <StatsCard
              title="Applications Sent"
              value={metrics.applicationsSent}
              icon={Send}
              badge={metrics.applicationsSent > 0 ? 'Submitted' : 'Ready'}
              badgeColor="indigo"
              subtitle={`Today: ${metrics.dailyApplicationsCount} / ${metrics.dailyLimit}`}
              progressBarPercent={(metrics.dailyApplicationsCount / Math.max(1, metrics.dailyLimit)) * 100}
              index={0}
            />

            {/* Card 2: Success Rate Computed from Real Tracker Outcomes */}
            <StatsCard
              title="Success Rate"
              icon={TrendingUp}
              subtitle={`${metrics.applicationsSent} of ${metrics.applicationsSent + (metrics.failedCount ?? 0)} resolved`}
              trend={
                metrics.applicationsSent > 0
                  ? metrics.successRate >= 70
                    ? `${metrics.successRate}% pass`
                    : `${metrics.successRate}% live`
                  : undefined
              }
              index={1}
            >
              <GaugeMeter
                value={metrics.successRate}
                sampleSize={`${metrics.applicationsSent} of ${metrics.applicationsSent + (metrics.failedCount ?? 0)} resolved`}
                label="success"
                statusBadge={metrics.applicationsSent > 0 ? 'Live' : 'No data'}
                size={116}
                tooltipBreakdown={{
                  submitted: metrics.applicationsSent,
                  failed: metrics.failedCount ?? 0,
                  pending: metrics.pendingReview,
                  manualAction: metrics.needsManualAction,
                }}
              />
            </StatsCard>

            {/* Card 3: Pending / Saved */}
            <StatsCard
              title="Pending / Saved"
              value={metrics.pendingReview}
              icon={Clock}
              badge={metrics.pendingReview > 0 ? 'Saved / Queued' : 'Clear'}
              badgeColor="amber"
              subtitle="Ready to review"
              index={2}
            />

            {/* Card 4: Manual Action */}
            <StatsCard
              title="Manual Action"
              value={metrics.needsManualAction}
              icon={AlertTriangle}
              badge="Needs Action"
              badgeColor="rose"
              subtitle="Apply / verify"
              index={3}
            />

            {/* Card 5: Interviews */}
            <StatsCard
              title="Interviews"
              value={metrics.interviewsReceived}
              icon={Users}
              badge={
                (metrics.acceptedCount ?? 0) > 0
                  ? `${metrics.acceptedCount} Accepted`
                  : 'Pipeline'
              }
              badgeColor="emerald"
              trend={metrics.interviewsReceived > 0 ? `${metrics.interviewsReceived} active` : undefined}
              sparkle={metrics.interviewsReceived > 0}
              index={4}
            />
          </div>
        ) : null}

        {/* Automation Status Banner */}
        {settings && (
          <div className="bg-gradient-to-br from-indigo-50/90 via-purple-50/60 to-indigo-50/40 border border-indigo-100/90 rounded-3xl p-6 sm:p-8 shadow-light-md flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-100/80 text-indigo-800 text-xs font-bold border border-indigo-200/60">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                <span>Stealth Background Worker Configuration</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">
                {settings.isPaused ? 'Automation is Paused' : 'Automation is Actively Running'}
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Applying to jobs with match score &gt;= <strong className="text-slate-900">{settings.jobMatchThreshold}%</strong>. Daily limit: <strong className="text-slate-900">{settings.dailyApplicationLimit} applications/day</strong>. Review Mode: <strong className="text-slate-900">{settings.reviewMode === 'ask_before_submitting' ? 'Ask me before submitting' : 'Auto-submit enabled'}</strong>.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 w-full md:w-auto">
              <Link
                href="/settings"
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 active:scale-[0.98] text-slate-700 text-xs font-bold transition-all border border-slate-200 shadow-xs inline-flex items-center justify-center touch-manipulation"
              >
                Modify Limits & Blacklist
              </Link>
              <Link
                href="/tracker"
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 via-violet-600 to-pink-600 hover:from-indigo-500 hover:via-violet-500 active:scale-[0.98] text-white text-xs font-extrabold shadow-md shadow-indigo-500/20 transition-all inline-flex items-center justify-center gap-2 touch-manipulation"
              >
                <span>Open Full Tracker</span>
                <ArrowUpRight className="w-4 h-4" />
              </Link>
            </div>
          </div>
        )}

        {/* Recent Applications Activity Stream */}
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900">Recent Applications & Verification Logs</h2>
            <Link href="/tracker" className="text-xs font-bold text-indigo-600 hover:underline">
              View All ({applications.length}) →
            </Link>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            {applications.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-bold text-slate-800">0 applications yet</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Upload or create your resume in Resume Builder, then browse matching roles on the Job page to start tracking and applying.
                </p>
                <div className="flex flex-wrap justify-center gap-2 pt-1">
                  <Link
                    href="/resume-builder"
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center"
                  >
                    Open Resume Builder
                  </Link>
                  <Link
                    href="/jobs"
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-bold text-white inline-flex items-center"
                  >
                    Browse Matching Jobs →
                  </Link>
                </div>
              </div>
            ) : (
            <div className="divide-y divide-slate-100">
              {applications.slice(0, 5).map((app, idx) => (
                <div
                  key={app.id}
                  style={{ animationDelay: `${idx * 65}ms` }}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/60 transition-colors animate-row-cascade"
                >
                  
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center font-bold text-xs text-slate-700 shrink-0">
                      {app.company.slice(0, 2).toUpperCase()}
                    </div>

                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-sm text-slate-900">{app.jobTitle}</span>
                        {(app as any).sourceBadge === 'Official Careers Site' && (
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700">
                            Official Careers Site
                          </span>
                        )}
                        <SpeedometerGauge
                          value={app.matchScore}
                          size="sm"
                        />
                      </div>

                      <p className="text-xs text-slate-500 mt-1">
                        {app.company} • {app.location} • {new Date(app.updatedAt).toLocaleDateString()}
                      </p>

                      {app.statusReason && (
                        <p className="text-[11px] text-slate-600 mt-1 line-clamp-1 italic">
                          ↳ {app.statusReason}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    {/* Status Badge */}
                    <span
                      className={`text-xs font-bold px-3 py-1 rounded-full border ${
                        app.status === 'Applied' || app.status === 'Accepted' || app.status === 'Offer'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : app.status === 'Pending review' || app.status === 'Saved'
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : app.status === 'Needs manual action' || app.status === 'Needs Action'
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : app.status === 'Interview'
                          ? 'bg-purple-50 text-purple-700 border-purple-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      }`}
                    >
                      {app.status}
                    </span>

                    {/* View Details / Screenshot Modal Button */}
                    <button
                      onClick={() => setSelectedApp(app)}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center p-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 active:scale-[0.98] transition-colors touch-manipulation"
                      title="Inspect screenshots & logs"
                      aria-label="Inspect screenshots and logs"
                    >
                      <Eye className="w-4 h-4 text-slate-600" />
                    </button>

                    {/* Approve button for pending review */}
                    {app.status === 'Pending review' && (
                      <button
                        onClick={() => handleApprove(app.id)}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white font-bold text-xs shadow-sm transition-all touch-manipulation"
                      >
                        Approve
                      </button>
                    )}
                  </div>

                </div>
              ))}
            </div>
            )}
          </div>
        </div>

      </main>
      </PageSlotReveal>

      {/* Screenshot & Logs Modal */}
      <ScreenshotModal
        isOpen={Boolean(selectedApp)}
        application={selectedApp}
        onClose={() => setSelectedApp(null)}
        onApprove={handleApprove}
      />

      {/* Security Consent Modal */}
      <ConsentModal
        isOpen={showConsentModal}
        onConsent={handleConsent}
        onCancel={() => setShowConsentModal(false)}
      />
    </div>
  );
}

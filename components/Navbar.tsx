'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import {
  Bot,
  Bell,
  ShieldCheck,
  Play,
  Pause,
  CheckCircle2,
  AlertTriangle,
  LogOut,
  Menu,
  X,
  Target,
  Sparkles,
  Settings,
  Search,
  Layers,
  Eye
} from 'lucide-react';
import { InAppNotification, UserSettings } from '@/lib/types';
import HeaderSearchBar from './HeaderSearchBar';

export default function Navbar() {
  const pathname = usePathname();
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifPopover, setShowNotifPopover] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [userName, setUserName] = useState('My Profile');
  const [userInitials, setUserInitials] = useState('U');
  const [userAvatarUrl, setUserAvatarUrl] = useState<string | null>(null);

  const isAuthPage =
    pathname === '/' ||
    pathname === '/login' ||
    pathname === '/verify-email' ||
    pathname === '/signup' ||
    pathname === '/welcome' ||
    pathname === '/forgot-password' ||
    pathname === '/reset-password';

  const fetchProfile = async () => {
    if (isAuthPage || (typeof window !== 'undefined' && (window as any).__HELPU_LOGGING_OUT__)) return;
    try {
      const [meRes, profRes] = await Promise.all([
        fetch('/api/auth/me', { cache: 'no-store' }),
        fetch('/api/profile', { cache: 'no-store' }),
      ]);
      const meData = meRes.ok ? await meRes.json().catch(() => ({})) : {};
      const data = profRes.ok ? await profRes.json().catch(() => ({})) : {};

      const displayAvatar = meData.user?.avatarUrl || data.profile?.avatarUrl || null;
      const displayName = meData.user?.name || data.profile?.name || '';

      if (displayAvatar) {
        setUserAvatarUrl(displayAvatar);
      }
      if (displayName) {
        setUserName(displayName);
        const parts = displayName.trim().split(/\s+/);
        if (parts.length >= 2) {
          setUserInitials((parts[0][0] + parts[parts.length - 1][0]).toUpperCase());
        } else if (parts.length === 1 && parts[0].length > 0) {
          setUserInitials(parts[0].slice(0, 2).toUpperCase());
        }
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchNotifs = async () => {
    if (isAuthPage || (typeof window !== 'undefined' && (window as any).__HELPU_LOGGING_OUT__)) return;
    try {
      const res = await fetch('/api/notifications');
      if (res.status === 401) return;
      const data = await res.json();
      if (data.notifications) {
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount || 0);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchSettings = async () => {
    if (isAuthPage || (typeof window !== 'undefined' && (window as any).__HELPU_LOGGING_OUT__)) return;
    try {
      const res = await fetch('/api/settings');
      if (res.status === 401) return;
      const data = await res.json();
      if (data.settings) {
        setSettings(data.settings);
        window.dispatchEvent(new CustomEvent('helpu:settings-updated', { detail: data.settings }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    try {
      localStorage.removeItem('help_u_profile_draft_v1');
    } catch {
      // safe cleanup fallback
    }
    if (isAuthPage) return;

    fetchProfile();
    fetchNotifs();
    fetchSettings();
    const interval = setInterval(() => {
      fetchNotifs();
      fetchProfile();
    }, 10000);

    // Silent refresh of short-lived JWT before 15m expiration while active
    const refreshInterval = setInterval(() => {
      fetch('/api/auth/refresh', { method: 'POST' }).catch(() => {});
    }, 10 * 60 * 1000);

    const handleProfileUpdated = () => {
      fetchProfile();
      fetchSettings();
      fetchNotifs();
    };
    const handleNotifsUpdated = () => {
      fetchNotifs();
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowMobileMenu(false);
        setShowNotifPopover(false);
      }
    };
    window.addEventListener('profileUpdated', handleProfileUpdated);
    window.addEventListener('helpu:settings-updated', handleProfileUpdated);
    window.addEventListener('helpu:notifications-updated', handleNotifsUpdated);
    window.addEventListener('focus', handleProfileUpdated);
    window.addEventListener('keydown', handleEsc);

    return () => {
      clearInterval(interval);
      clearInterval(refreshInterval);
      window.removeEventListener('profileUpdated', handleProfileUpdated);
      window.removeEventListener('helpu:settings-updated', handleProfileUpdated);
      window.removeEventListener('helpu:notifications-updated', handleNotifsUpdated);
      window.removeEventListener('focus', handleProfileUpdated);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isAuthPage]);

  if (isAuthPage) {
    return null;
  }

  const handleTogglePause = async () => {
    if (!settings) return;
    const newPaused = !settings.isPaused;
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isPaused: newPaused }),
      });
      const data = await res.json();
      if (data.settings) {
        setSettings(data.settings);
        window.dispatchEvent(new CustomEvent('helpu:settings-updated', { detail: data.settings }));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const markAllRead = async () => {
    try {
      await fetch('/api/notifications', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'mark_all_read' }),
      });
      setUnreadCount(0);
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-slate-200 bg-white/95 backdrop-blur pt-[env(safe-area-inset-top)]">
      <div className="flex h-14 sm:h-16 items-center justify-between px-3 sm:px-5 lg:px-6 gap-2 sm:gap-3">

        {/* Logo & Brand */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <Link href="/dashboard" className="flex items-center space-x-2 group min-h-[44px]">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center text-white shadow-md shadow-indigo-100 group-hover:scale-105 transition-transform shrink-0">
              <Bot className="w-5 h-5" />
            </div>
            <div className="whitespace-nowrap">
              <span className="text-base sm:text-xl font-black tracking-tight text-slate-900 flex items-center gap-1">
                HELP <span className="text-indigo-600">U</span>
              </span>
              <span className="block text-[9px] sm:text-[10px] uppercase font-bold tracking-widest text-slate-400 -mt-1">
                AI Auto Apply
              </span>
            </div>
          </Link>

          <span
            title="Claude AI + Playwright"
            aria-label="Claude AI + Playwright"
            className="hidden lg:inline-flex items-center px-2 py-1 2xl:px-2.5 2xl:py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/60 shrink-0 whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5 2xl:mr-1 shrink-0" />
            <span className="hidden 2xl:inline">Claude AI + Playwright</span>
          </span>
        </div>

        {/* General Job & Internship Search Bar */}
        <HeaderSearchBar />

        {/* Global Controls & Status */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {/* Pause / Resume Automation Quick Pill (visible on both phone & desktop; compacts to touch icon on mobile/tablet) */}
          {settings && (
            <button
              type="button"
              onClick={handleTogglePause}
              aria-label={settings.isPaused ? 'Auto-Apply Paused — click to resume' : 'Auto-Apply Active — click to pause'}
              title={settings.isPaused ? 'Auto-Apply Paused (click to resume)' : 'Auto-Apply Active (click to pause)'}
              className={`inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] px-2 xl:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all border shrink-0 whitespace-nowrap touch-manipulation ${settings.isPaused
                ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                }`}
            >
              {settings.isPaused ? (
                <>
                  <Pause className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current shrink-0" />
                  <span className="hidden xl:inline">Auto-Apply Paused</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 sm:w-3.5 sm:h-3.5 fill-current animate-pulse text-emerald-500 shrink-0" />
                  <span className="hidden xl:inline">Auto-Apply Active</span>
                </>
              )}
            </button>
          )}

          {/* Review Mode Badge (shortens to icon below 2xl so search bar keeps full width) */}
          {settings && (
            <div
              title={settings.reviewMode === 'ask_before_submitting' ? 'Review Mode (Ask me)' : 'Auto-Submit Mode'}
              aria-label={settings.reviewMode === 'ask_before_submitting' ? 'Review Mode (Ask me)' : 'Auto-Submit Mode'}
              className="hidden lg:inline-flex items-center justify-center gap-1.5 min-w-[36px] min-h-[36px] px-2 2xl:px-2.5 py-1.5 text-xs text-slate-600 font-medium bg-slate-100 rounded-lg border border-slate-200 shrink-0 whitespace-nowrap"
            >
              <Eye className="w-3.5 h-3.5 text-indigo-600 2xl:hidden shrink-0" />
              <span className="hidden 2xl:inline-block w-2 h-2 rounded-full bg-indigo-500 shrink-0"></span>
              <span className="hidden 2xl:inline">
                {settings.reviewMode === 'ask_before_submitting' ? 'Review Mode (Ask me)' : 'Auto-Submit Mode'}
              </span>
            </div>
          )}

          {/* Notifications Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowMobileMenu(false);
                setShowNotifPopover(!showNotifPopover);
              }}
              className="relative min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 active:scale-95 transition-all"
              aria-label="Notifications"
              aria-expanded={showNotifPopover}
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute top-1.5 right-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white ring-2 ring-white">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            {/* Notification Popover (centered/full-width safe on mobile) */}
            {showNotifPopover && (
              <div className="fixed sm:absolute left-3 right-3 top-16 sm:top-auto sm:left-auto sm:right-0 sm:mt-2 sm:w-96 rounded-2xl bg-white shadow-2xl border border-slate-200 p-4 z-50 animate-in fade-in slide-in-from-top-2">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-800">In-App Notifications</span>
                    {unreadCount > 0 && (
                      <span className="text-[11px] bg-indigo-100 text-indigo-700 font-semibold px-2 py-0.5 rounded-full">
                        {unreadCount} new
                      </span>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      onClick={markAllRead}
                      className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      Mark all as read
                    </button>
                  )}
                </div>

                <div className="mt-2 divide-y divide-slate-100 max-h-80 overflow-y-auto">
                  {notifications.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400">
                      No notifications yet.
                    </div>
                  ) : (
                    notifications.slice(0, 6).map((n) => (
                      <div
                        key={n.id}
                        className={`py-3 transition-colors ${!n.read ? 'bg-indigo-50/50 -mx-2 px-2 rounded-lg' : ''}`}
                      >
                        <div className="flex items-start gap-2.5">
                          {n.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />}
                          {n.type === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />}
                          {n.type === 'error' && <AlertTriangle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />}
                          {n.type === 'info' && <Bot className="w-4 h-4 text-indigo-500 mt-0.5 shrink-0" />}
                          <div className="flex-1">
                            <p className="text-xs font-bold text-slate-800">{n.title}</p>
                            <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                            <span className="text-[10px] text-slate-400 mt-1 block">
                              {new Date(n.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="pt-3 mt-1 border-t border-slate-100 text-center">
                  <Link
                    href="/notifications"
                    onClick={() => setShowNotifPopover(false)}
                    className="min-h-[44px] inline-flex items-center justify-center px-3 text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    View All Notifications →
                  </Link>
                </div>
              </div>
            )}
          </div>

          {/* Dynamic User Avatar & Name (links to Resume Builder) */}
          <Link
            href="/resume-builder"
            className="hidden sm:flex items-center gap-2 p-1.5 rounded-xl hover:bg-slate-100 transition-colors min-h-[44px]"
          >
            {userAvatarUrl ? (
              <Image
                src={userAvatarUrl}
                alt={userName}
                width={32}
                height={32}
                className="w-8 h-8 rounded-full border border-indigo-200 object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-indigo-100 border border-indigo-200 flex items-center justify-center text-indigo-700 font-bold text-xs">
                {userInitials}
              </div>
            )}
            <span className="hidden xl:inline max-w-[100px] truncate text-xs font-semibold text-slate-700">{userName}</span>
          </Link>

          {/* Complete Logout Button (Desktop) */}
          <button
            type="button"
            onClick={async () => {
              if (typeof window !== 'undefined') (window as any).__HELPU_LOGGING_OUT__ = true;
              try {
                await fetch('/api/auth/logout', { method: 'POST' });
              } catch {
                // ignore
              }
              window.location.href = '/login?loggedOut=1';
            }}
            title="Log Out"
            className="hidden lg:inline-flex items-center justify-center gap-1.5 px-2.5 xl:px-3 py-2 min-w-[40px] min-h-[40px] text-xs font-semibold text-slate-500 hover:text-red-600 hover:bg-red-50 rounded-xl transition-colors shrink-0 whitespace-nowrap"
            aria-label="Log out"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Logout</span>
          </button>

          {/* Mobile "More" Drawer Button (Goal to Achieve, Interview Copilot, Search, Settings, Logout) */}
          <button
            type="button"
            onClick={() => {
              setShowNotifPopover(false);
              setShowMobileMenu(!showMobileMenu);
            }}
            aria-label={showMobileMenu ? 'Close menu' : 'Open more menu'}
            aria-expanded={showMobileMenu}
            className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 active:scale-95 transition-all"
          >
            {showMobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Secondary Navigation Drawer */}
      {showMobileMenu && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1.5 shadow-lg">
          <Link
            href="/goal-to-achieve"
            onClick={() => setShowMobileMenu(false)}
            className="flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <span className="flex items-center gap-3">
              <Target className="w-4 h-4 text-indigo-600" />
              Goal to Achieve
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              New
            </span>
          </Link>
          <Link
            href="/interview-prep"
            onClick={() => setShowMobileMenu(false)}
            className="flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <span className="flex items-center gap-3">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Interview Copilot
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
              AI
            </span>
          </Link>
          <Link
            href="/resume-builder"
            onClick={() => setShowMobileMenu(false)}
            className="flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <span className="flex items-center gap-3">
              <Layers className="w-4 h-4 text-indigo-600" />
              Resume Builder
            </span>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              New
            </span>
          </Link>
          <Link
            href="/search"
            onClick={() => setShowMobileMenu(false)}
            className="flex items-center gap-3 min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <Search className="w-4 h-4 text-indigo-600" />
            Global Job Search
          </Link>
          <Link
            href="/notifications"
            onClick={() => setShowMobileMenu(false)}
            className="flex items-center justify-between min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <span className="flex items-center gap-3">
              <Bell className="w-4 h-4 text-indigo-600" />
              Notifications
            </span>
            {unreadCount > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                {unreadCount}
              </span>
            )}
          </Link>
          <Link
            href="/settings"
            onClick={() => setShowMobileMenu(false)}
            className="flex items-center gap-3 min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
          >
            <Settings className="w-4 h-4 text-indigo-600" />
            Settings &amp; Privacy
          </Link>
          <button
            type="button"
            onClick={async () => {
              if (typeof window !== 'undefined') (window as any).__HELPU_LOGGING_OUT__ = true;
              try {
                await fetch('/api/auth/logout', { method: 'POST' });
              } catch {
                // ignore
              }
              window.location.href = '/login?loggedOut=1';
            }}
            className="w-full flex items-center gap-3 min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold text-rose-600 hover:bg-rose-50"
          >
            <LogOut className="w-4 h-4" />
            Logout ({userName})
          </button>
        </div>
      )}
    </header>
  );
}

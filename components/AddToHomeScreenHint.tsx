'use client';

import React, { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { Smartphone, X, Download } from 'lucide-react';

const DISMISS_KEY = 'helpu_a2hs_dismissed_v1';
const AUTH_ROUTES = new Set(['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/welcome']);

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function AddToHomeScreenHint() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const isAuthPage = AUTH_ROUTES.has(pathname || '/');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.innerWidth >= 1024) return;

    // Already installed in standalone mode
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as any).standalone === true;
    if (isStandalone) return;

    try {
      if (localStorage.getItem(DISMISS_KEY)) return;
    } catch {
      // ignore storage errors
    }

    const ua = window.navigator.userAgent.toLowerCase();
    const iosDevice = /iphone|ipad|ipod/.test(ua);
    setIsIos(iosDevice);

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    // Show subtle hint on mobile browsers after delay
    const timer = setTimeout(() => {
      setVisible(true);
    }, 3500);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
    };
  }, []);

  const dismiss = () => {
    setVisible(false);
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // ignore
    }
  };

  const handleInstallClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        dismiss();
      }
      setDeferredPrompt(null);
    }
  };

  if (!visible || isAuthPage) return null;

  return (
    <aside
      aria-label="Add HELP U to Home Screen"
      className="lg:hidden fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-3 right-3 z-30 max-w-md mx-auto bg-white border border-indigo-200 rounded-2xl shadow-lg p-3 flex items-center gap-3"
    >
      <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
        <Smartphone className="w-5 h-5" />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-xs font-bold text-slate-900">Install HELP U App</p>
        <p className="text-[11px] text-slate-600 leading-snug">
          {isIos
            ? 'Tap Share → "Add to Home Screen" for quick full-screen access.'
            : 'Add HELP U to your Home Screen for quick mobile access.'}
        </p>
      </div>
      {deferredPrompt && (
        <button
          type="button"
          onClick={handleInstallClick}
          className="min-h-[44px] px-3 rounded-xl bg-indigo-600 text-white text-xs font-bold inline-flex items-center gap-1 shrink-0 active:scale-95"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      )}
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss install hint"
        className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    </aside>
  );
}

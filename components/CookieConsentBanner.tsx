'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ShieldCheck, Check, X } from 'lucide-react';
import { BRAND } from '@/lib/config/brand';

const AUTH_ROUTES = new Set(['/', '/login', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/welcome']);

export default function CookieConsentBanner() {
  const pathname = usePathname();
  const [visible, setVisible] = useState(false);
  const isAuthPage = AUTH_ROUTES.has(pathname || '/');

  useEffect(() => {
    try {
      const consent = localStorage.getItem('helpu_cookie_consent');
      if (!consent) {
        // Show smoothly after initial interaction window
        const timer = setTimeout(() => setVisible(true), 2200);
        return () => clearTimeout(timer);
      }
    } catch (e) {
      // LocalStorage access restricted
    }
  }, []);

  const handleAccept = () => {
    try {
      localStorage.setItem('helpu_cookie_consent', JSON.stringify({ accepted: true, timestamp: new Date().toISOString() }));
    } catch (e) {}
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <aside 
      aria-label="Cookie consent banner"
      className={`fixed ${
        isAuthPage ? 'bottom-3' : 'bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-4'
      } left-3 right-3 md:left-auto md:right-6 md:max-w-md z-30 bg-white rounded-2xl p-4 sm:p-5 shadow-xl border border-slate-200 animate-slideUp text-xs`}
    >
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 shrink-0 mt-0.5">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="space-y-1.5 flex-1">
          <h2 className="font-bold text-slate-900 flex items-center justify-between">
            <span>Privacy &amp; Essential Cookies</span>
            <button
              onClick={handleAccept}
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-2 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-700"
              aria-label="Dismiss cookie notice"
            >
              <X className="w-4 h-4" />
            </button>
          </h2>
          <p className="text-slate-600 leading-relaxed text-xs">
            {BRAND.displayName} uses strictly essential, HTTP-only encrypted cookies for session authentication and CSRF defense. We never sell your personal data or use third-party ad trackers.
          </p>
          <div className="pt-2 flex items-center justify-between gap-3">
            <Link
              href="/settings"
              className="min-h-[44px] inline-flex items-center text-xs font-semibold text-slate-500 hover:text-indigo-600 transition-colors"
            >
              Privacy Policy
            </Link>
            <button
              onClick={handleAccept}
              className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white font-bold text-xs transition-all shadow-xs"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Accept &amp; Continue</span>
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

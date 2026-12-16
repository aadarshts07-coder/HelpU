'use client';

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useRouter } from 'next/navigation';
import {
  Mail,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  ArrowLeft,
  Clock,
} from 'lucide-react';
import { BRAND } from '@/lib/config/brand';

interface VerifyStatusData {
  pending: boolean;
  maskedEmail: string;
  name: string;
  expiresAt: string | null;
  attemptsUsed: number;
  maxAttempts: number;
  cooldownRemainingSeconds: number;
  resendsRemainingThisHour: number;
  locked: boolean;
  lockRemainingSeconds: number;
}

function VerifyEmailContent() {
  const router = useRouter();
  const [digits, setDigits] = useState(['', '', '', '', '', '']);
  const [csrfToken, setCsrfToken] = useState('');
  const [statusData, setStatusData] = useState<VerifyStatusData | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendCountdown, setResendCountdown] = useState(0);
  const [lockCountdown, setLockCountdown] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifiedSuccess, setVerifiedSuccess] = useState(false);

  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const [csrfRes, statusRes] = await Promise.all([
          fetch('/api/auth/csrf', { cache: 'no-store' }),
          fetch('/api/auth/verify-status', { cache: 'no-store' }),
        ]);

        if (csrfRes.ok) {
          const csrfJson = await csrfRes.json();
          if (active) setCsrfToken(csrfJson.csrfToken || '');
        }

        if (!statusRes.ok) {
          router.replace('/');
          return;
        }

        const data = (await statusRes.json()) as VerifyStatusData;
        if (!active) return;

        if (!data.pending) {
          router.replace('/');
          return;
        }

        setStatusData(data);
        setResendCountdown(data.cooldownRemainingSeconds || 0);
        setLockCountdown(data.lockRemainingSeconds || 0);
      } catch {
        if (active) setErrorMessage('Unable to load verification session. Please sign in again.');
      } finally {
        if (active) setInitialLoading(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, [router]);

  // Resend 60s countdown
  useEffect(() => {
    if (resendCountdown <= 0) return;
    const t = setInterval(() => {
      setResendCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCountdown]);

  // 15-min lockout countdown
  useEffect(() => {
    if (lockCountdown <= 0) return;
    const t = setInterval(() => {
      setLockCountdown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [lockCountdown]);

  const handleDigitChange = (index: number, val: string) => {
    const clean = val.replace(/\D/g, '').slice(-1);
    const next = [...digits];
    next[index] = clean;
    setDigits(next);

    if (clean && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      next[i] = pasted[i];
    }
    setDigits(next);
    inputRefs.current[Math.min(pasted.length, 5)]?.focus();
  };

  const ensureCsrf = async (): Promise<string> => {
    if (csrfToken) return csrfToken;
    const res = await fetch('/api/auth/csrf', { cache: 'no-store' });
    const data = await res.json();
    setCsrfToken(data.csrfToken || '');
    return data.csrfToken || '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    const code = digits.join('');
    if (!/^\d{6}$/.test(code)) {
      setErrorMessage('Please enter the complete 6-digit verification code.');
      return;
    }

    setLoading(true);
    try {
      const token = await ensureCsrf();
      const res = await fetch('/api/auth/verify-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        },
        body: JSON.stringify({ code }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401) {
          setErrorMessage(data.error || 'Verification session expired. Redirecting to login...');
          setTimeout(() => router.replace('/'), 1500);
          return;
        }
        if (data.locked && data.retryAfterSeconds) {
          setLockCountdown(data.retryAfterSeconds);
        }
        setDigits(['', '', '', '', '', '']);
        inputRefs.current[0]?.focus();
        throw new Error(data.error || 'Verification failed.');
      }

      setVerifiedSuccess(true);
      setStatusMessage(data.message || 'Verification successful! Redirecting to your dashboard...');
      setTimeout(() => {
        window.location.href = data.redirect || '/dashboard';
      }, 900);
    } catch (err: any) {
      setErrorMessage(err.message || 'Invalid or expired verification code.');
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCountdown > 0 || resending || lockCountdown > 0) return;

    setResending(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const token = await ensureCsrf();
      const res = await fetch('/api/auth/resend-code', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': token,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.retryAfterSeconds) {
          setResendCountdown(data.retryAfterSeconds);
        }
        throw new Error(data.error || 'Unable to resend verification code.');
      }

      setStatusMessage(data.message || 'A new 6-digit verification code has been sent.');
      setResendCountdown(data.cooldownSeconds || 60);
      setStatusData((prev) =>
        prev
          ? {
              ...prev,
              resendsRemainingThisHour:
                typeof data.resendsRemainingThisHour === 'number'
                  ? data.resendsRemainingThisHour
                  : Math.max(0, prev.resendsRemainingThisHour - 1),
            }
          : prev
      );
      setDigits(['', '', '', '', '', '']);
      inputRefs.current[0]?.focus();
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not resend code.');
    } finally {
      setResending(false);
    }
  };

  const handleSwitchAccount = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    window.location.href = '/';
  };

  if (initialLoading) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#f7f8fc] p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-600">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          <span>Checking verification session...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] flex items-center justify-center p-4 sm:p-6 bg-[#f7f8fc]">
      <div className="max-w-md w-full bg-white rounded-3xl p-7 sm:p-10 border border-slate-200 shadow-lg space-y-6">
        {/* Header */}
        <div className="text-center">
          <div className="w-14 h-14 rounded-2xl bg-indigo-600 text-white flex items-center justify-center mx-auto shadow-md shadow-indigo-200 mb-4">
            {verifiedSuccess ? <CheckCircle2 className="w-7 h-7" /> : <Mail className="w-7 h-7" />}
          </div>
          <h1 className="text-2xl font-black text-slate-900 tracking-tight">
            {verifiedSuccess ? 'Email Verified!' : 'Verify your email'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-1.5 leading-relaxed">
            Enter the 6-digit verification code sent to{' '}
            <strong className="text-slate-900">{statusData?.maskedEmail || 'your Gmail'}</strong>
          </p>
        </div>

        {/* Expiry & Lockout Info */}
        <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
          <span className="flex items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 text-indigo-600" />
            Code valid for 10 minutes
          </span>
          <span className="font-semibold text-slate-700">
            {statusData ? `${statusData.resendsRemainingThisHour} resends left/hr` : ''}
          </span>
        </div>

        {/* Lockout Notice */}
        {lockCountdown > 0 && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Verification temporarily locked.</strong> Too many wrong attempts. Try again in{' '}
              <strong>
                {Math.floor(lockCountdown / 60)}m {lockCountdown % 60}s
              </strong>
              .
            </div>
          </div>
        )}

        {/* Error Message */}
        {errorMessage && (
          <div
            role="alert"
            aria-live="polite"
            className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="font-medium leading-relaxed">{errorMessage}</div>
          </div>
        )}

        {/* Success Message */}
        {statusMessage && (
          <div
            role="status"
            aria-live="polite"
            className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <div className="font-medium leading-relaxed">{statusMessage}</div>
          </div>
        )}

        {/* 6-Digit Form */}
        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider text-center mb-3">
              6-Digit Verification Code
            </label>
            <div className="flex items-center justify-center gap-2" onPaste={handlePaste}>
              {digits.map((d, i) => (
                <input
                  key={i}
                  ref={(el) => {
                    inputRefs.current[i] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  autoComplete={i === 0 ? 'one-time-code' : 'off'}
                  maxLength={1}
                  value={d}
                  disabled={loading || verifiedSuccess || lockCountdown > 0}
                  onChange={(e) => handleDigitChange(i, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(i, e)}
                  aria-label={`Verification digit ${i + 1}`}
                  className="w-12 h-14 text-center text-xl font-black text-slate-900 bg-slate-50 rounded-xl border border-slate-300 focus:bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-200 outline-none transition-all disabled:opacity-50"
                  autoFocus={i === 0}
                />
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || verifiedSuccess || lockCountdown > 0 || digits.join('').length < 6}
            className="w-full min-h-[48px] py-3.5 px-4 rounded-xl text-white font-bold text-sm bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] shadow-md shadow-indigo-200 transition-all flex items-center justify-center gap-2 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying Code...</span>
              </>
            ) : verifiedSuccess ? (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Verified! Opening Dashboard...</span>
              </>
            ) : (
              <>
                <span>Verify & Continue</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>

          {/* Resend Code */}
          <div className="text-center">
            <button
              type="button"
              onClick={handleResend}
              disabled={
                resendCountdown > 0 ||
                resending ||
                lockCountdown > 0 ||
                verifiedSuccess ||
                (statusData !== null && statusData.resendsRemainingThisHour <= 0)
              }
              className="min-h-[44px] px-4 text-xs font-semibold text-indigo-600 hover:text-indigo-800 transition-colors disabled:text-slate-400 disabled:cursor-not-allowed inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
              <span>
                {resendCountdown > 0
                  ? `Resend code in ${resendCountdown}s`
                  : statusData && statusData.resendsRemainingThisHour <= 0
                    ? 'Hourly resend limit reached (3/hr)'
                    : 'Resend code'}
              </span>
            </button>
          </div>
        </form>

        {/* Bottom Switch Account / Security */}
        <div className="pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
          <button
            type="button"
            onClick={handleSwitchAccount}
            className="min-h-[44px] hover:text-slate-800 font-medium inline-flex items-center gap-1 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Use a different account</span>
          </button>
          <div className="flex items-center gap-1 text-[11px]">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>{BRAND.displayName} Security</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#f7f8fc] text-sm font-semibold text-slate-600">
          Loading verification...
        </div>
      }
    >
      <VerifyEmailContent />
    </Suspense>
  );
}

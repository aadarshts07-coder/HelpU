'use client';

import React, { useState, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Bot,
  User,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Zap,
  AlertCircle,
  Loader2,
  Check,
  Building2,
  CheckSquare,
  CheckCircle2,
} from 'lucide-react';
import { BRAND } from '@/lib/config/brand';

interface LoginScreenProps {
  googleConfigured?: boolean;
}

function getFriendlyOAuthError(
  code: string | null,
  params: {
    retryMinutes: string | null;
    redirectUri: string | null;
    reason: string | null;
  }
): string | null {
  if (!code || code === 'missing_env' || code === 'oauth_not_configured') return null;
  switch (code) {
    case 'redirect_uri_mismatch': {
      const uri = params.redirectUri || 'http://localhost:3000/auth/google/callback';
      return `Google OAuth redirect_uri_mismatch: add "${uri}" to Authorized redirect URIs in Google Cloud Console.`;
    }
    case 'access_denied':
      return 'Google access was denied. Either sign-in was cancelled or your Gmail needs to be added under Test users in Google Cloud Console.';
    case 'invalid_client':
      return 'Google rejected the OAuth client credentials. Please check your Google Cloud Console client configuration.';
    case 'rate_limited':
      return 'Too many sign-in attempts. Please wait a few minutes before trying again.';
    case 'google_cancelled':
      return 'Google sign-in was cancelled.';
    case 'oauth_state_expired':
    case 'oauth_state_mismatch':
    case 'oauth_invalid_request':
      return 'Your Google sign-in state expired. Please try again.';
    case 'verification_locked':
      return `Verification is temporarily locked due to 5 wrong attempts. Try again in ${params.retryMinutes || '15'} minutes.`;
    case 'email_delivery_failed':
      return 'Unable to deliver the 6-digit verification code email. Check your SMTP settings or sign in with username and password.';
    case 'account_unavailable':
    case 'google_auth_failed':
    default:
      return 'Unable to complete Google sign-in right now. Please sign in with username and password or try again.';
  }
}

function LoginScreenContent({ googleConfigured = false }: LoginScreenProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams.get('redirect') || '/dashboard';
  const errorParam = searchParams.get('error');
  const retryParam = searchParams.get('retry');
  const redirectUriParam = searchParams.get('redirect_uri');
  const reasonParam = searchParams.get('reason');
  const loggedOut = searchParams.get('loggedOut') === '1' || searchParams.get('logout') === 'true';

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [identifierError, setIdentifierError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    getFriendlyOAuthError(errorParam, {
      retryMinutes: retryParam,
      redirectUri: redirectUriParam,
      reason: reasonParam,
    })
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIdentifierError(null);
    setPasswordError(null);

    const trimmedIdentifier = identifier.trim();
    let hasFieldError = false;

    if (!trimmedIdentifier) {
      setIdentifierError('Enter your username or email address.');
      hasFieldError = true;
    }
    if (!password) {
      setPasswordError('Enter your password.');
      hasFieldError = true;
    }
    if (hasFieldError) return;

    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: trimmedIdentifier,
          password,
          rememberMe,
          redirect: redirectTarget,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (data.field === 'identifier') {
          setIdentifierError(data.error);
        } else if (data.field === 'password') {
          setPasswordError(data.error);
        } else {
          setErrorMessage(data.error || 'Invalid username/email or password.');
        }
        setLoading(false);
        return;
      }

      if (data.requires2FA) {
        router.push('/verify-email');
        return;
      }

      window.location.href = data.redirect || '/dashboard';
    } catch {
      setErrorMessage('Unable to connect to the server. Please try again.');
      setLoading(false);
    }
  };

  const handleGoogleContinue = () => {
    if (!googleConfigured || googleLoading || loading) return;
    setGoogleLoading(true);
    const params = new URLSearchParams();
    if (redirectTarget && redirectTarget.startsWith('/')) {
      params.set('redirect', redirectTarget);
    }
    window.location.href = `/api/auth/google/start?${params.toString()}`;
  };

  return (
    <div className="min-h-[100dvh] flex flex-col lg:flex-row bg-slate-50">
      {/* LEFT COLUMN: Form Container */}
      <main className="w-full lg:w-[50%] xl:w-[46%] flex flex-col justify-between p-6 pb-28 sm:p-10 lg:p-14 bg-white z-10 border-r border-slate-200">
        {/* Brand Header */}
        <div className="flex items-center justify-between pb-6">
          <Link href="/login" className="flex items-center gap-2.5 group">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-100 group-hover:scale-105 transition-transform">
              <Bot className="w-6 h-6" />
            </div>
            <div>
              <span className="text-lg font-black text-slate-900 tracking-tight block">
                {BRAND.displayName}
              </span>
              <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-widest block -mt-1">
                {BRAND.tagline}
              </span>
            </div>
          </Link>

          <Link
            href="/signup"
            className="text-xs font-bold text-indigo-600 hover:text-indigo-800 transition-colors"
          >
            Create account →
          </Link>
        </div>

        {/* Center Card / Form */}
        <div className="max-w-md w-full mx-auto my-auto py-4">
          <div className="mb-6">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Welcome back
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
              Sign in with your username or email to access your HELP U workspace.
            </p>
          </div>

          {loggedOut && !errorMessage && (
            <div
              role="status"
              className="p-3 mb-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div className="font-medium">You have been signed out cleanly.</div>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              aria-live="polite"
              className="p-3 mb-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="font-medium leading-relaxed">{errorMessage}</div>
            </div>
          )}

          {/* Username / Email + Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Username or Email
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="login-identifier"
                  name="identifier"
                  type="text"
                  required
                  autoFocus
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => {
                    setIdentifier(e.target.value);
                    if (identifierError) setIdentifierError(null);
                  }}
                  aria-invalid={Boolean(identifierError)}
                  aria-describedby={identifierError ? 'login-identifier-error' : undefined}
                  placeholder="username or name@company.com"
                  className={`w-full pl-10 pr-4 py-3 text-base lg:text-xs rounded-xl border outline-none transition-all font-medium text-slate-800 min-h-[44px] ${identifierError
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                    : 'border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100'
                    }`}
                />
              </div>
              {identifierError && (
                <p id="login-identifier-error" role="alert" className="text-[11px] text-rose-600 font-medium mt-1">
                  {identifierError}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="login-password"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider"
                >
                  Password
                </label>
                <Link
                  href="/forgot-password"
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 transition-colors"
                >
                  Forgot password?
                </Link>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  aria-invalid={Boolean(passwordError)}
                  aria-describedby={passwordError ? 'login-password-error' : undefined}
                  placeholder="••••••••••••"
                  className={`w-full pl-10 pr-12 py-3 text-base lg:text-xs rounded-xl border outline-none transition-all font-medium text-slate-800 min-h-[44px] ${passwordError
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                    : 'border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100'
                    }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordError && (
                <p id="login-password-error" role="alert" className="text-[11px] text-rose-600 font-medium mt-1">
                  {passwordError}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className="flex items-center gap-2 text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-3.5 h-3.5 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300"
                />
                <span className="font-medium text-[11px]">Remember me for 30 days</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="w-full min-h-[48px] py-3 px-4 rounded-xl text-white font-extrabold text-sm bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] shadow-md shadow-indigo-100 transition-all flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <>
                  <span>Sign in</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Sign Up & Forgot Links */}
          <div className="pt-4 text-center text-xs text-slate-500 font-medium">
            New here?{' '}
            <Link
              href="/signup"
              className="font-bold text-indigo-600 hover:text-indigo-800 underline-offset-2 hover:underline transition-colors"
            >
              Create an account
            </Link>
          </div>

          {/* Divider */}
          <div className="relative my-5">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                or
              </span>
            </div>
          </div>

          {/* Optional Continue with Google */}
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={handleGoogleContinue}
              disabled={!googleConfigured || googleLoading || loading}
              aria-disabled={!googleConfigured}
              className={`w-full min-h-[46px] py-2.5 px-4 rounded-2xl border font-bold text-sm lg:text-xs transition-all active:scale-[0.99] flex items-center justify-center gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 ${googleConfigured
                ? 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 hover:border-slate-300 shadow-xs disabled:opacity-60'
                : 'border-slate-200 bg-slate-50 text-slate-400 cursor-not-allowed'
                }`}
            >
              {googleLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill={googleConfigured ? '#4285F4' : '#94a3b8'}
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill={googleConfigured ? '#34A853' : '#94a3b8'}
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill={googleConfigured ? '#FBBC05' : '#94a3b8'}
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                  />
                  <path
                    fill={googleConfigured ? '#EA4335' : '#94a3b8'}
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                  />
                </svg>
              )}
              <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
            </button>

            {!googleConfigured && (
              <p className="text-center text-[11px] text-slate-500 font-medium">
                Google sign-in not configured
              </p>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>HttpOnly encrypted session protection • Per-user isolated workspace</span>
          </div>
        </div>

        {/* Footer info */}
        <div className="pt-6 border-t border-slate-100 text-[11px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>&copy; {new Date().getFullYear()} {BRAND.displayName} Inc.</span>
          <div className="flex items-center gap-3">
            <Link href="/forgot-password" className="hover:text-slate-700 transition-colors">
              Forgot password?
            </Link>
            <span>•</span>
            <Link href="/signup" className="hover:text-slate-700 transition-colors">
              Sign up
            </Link>
          </div>
        </div>
      </main>

      {/* RIGHT COLUMN: Branded Showcase Panel (Desktop Only) */}
      <aside className="hidden lg:flex flex-1 flex-col justify-between p-10 xl:p-16 bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 text-white relative overflow-hidden">
        <div className="absolute -top-32 -right-32 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-purple-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/10 text-xs font-semibold text-indigo-200">
            <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
            <span>Autonomous AI Job Pipeline</span>
          </div>

          <span className="text-xs text-slate-400 font-medium">
            Trusted by active tech job seekers
          </span>
        </div>

        <div className="relative z-10 max-w-lg my-auto py-10 space-y-8">
          <div className="space-y-3">
            <h2 className="text-3xl xl:text-4xl font-black text-white tracking-tight leading-tight">
              Land interviews faster, with less repetitive effort.
            </h2>
            <p className="text-sm text-indigo-200 leading-relaxed font-normal">
              HELP U continuously matches verified tech openings, tailors your ATS resume to job specs, and prepares you for tough interviews.
            </p>
          </div>

          <div className="space-y-3.5">
            <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs">
              <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400 shrink-0">
                <Zap className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white">Smart ATS Resume Tailoring</h3>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                  Automatically aligns your bullet points and technical competencies to match target job descriptions with high keyword precision.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs">
              <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-400 shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white">Stealth Review Gate</h3>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                  You stay 100% in control. Review every tailored cover letter, form answer, and screening question before single-click dispatch.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs">
              <div className="p-2 rounded-xl bg-purple-500/20 text-purple-400 shrink-0">
                <CheckSquare className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white">AI Interview Copilot &amp; Question Prep</h3>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                  Simulate technical architecture and STAR behavioral questions for any applied role with real-time scoring and answer refinement.
                </p>
              </div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white/10 border border-white/15 backdrop-blur-md space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200 flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>Cisco Systems • Senior Full-Stack Engineer</span>
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[10px] border border-emerald-400/30">
                94% Match
              </span>
            </div>
            <div className="text-[11px] text-slate-300 line-clamp-2 italic">
              &ldquo;Tailored resume v2 aligned with React, TypeScript &amp; Distributed Cloud Microservices. Application ready for 1-click submission.&rdquo;
            </div>
            <div className="pt-1 flex items-center justify-between text-[10px] text-slate-400 border-t border-white/10">
              <span className="flex items-center gap-1 text-emerald-400 font-semibold">
                <Check className="w-3 h-3" /> Stealth Guard Verified
              </span>
              <span>San Jose, CA (Hybrid)</span>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-400 flex items-center gap-2">
          <span>Enterprise-grade data isolation • Strict zero scraping policy</span>
        </div>
      </aside>
    </div>
  );
}

export default function LoginScreen({ googleConfigured = false }: LoginScreenProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center font-bold text-slate-500 bg-slate-50">
          Loading {BRAND.displayName} Login...
        </div>
      }
    >
      <LoginScreenContent googleConfigured={googleConfigured} />
    </Suspense>
  );
}

'use client';

import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import {
  Bot,
  Mail,
  Lock,
  User,
  AtSign,
  Eye,
  EyeOff,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  Zap,
  AlertCircle,
  Loader2,
  Check,
  CheckCircle2,
  XCircle,
  CheckSquare,
} from 'lucide-react';
import { BRAND } from '@/lib/config/brand';

interface SignUpClientProps {
  googleConfigured?: boolean;
}

function SignUpContent({ googleConfigured = false }: SignUpClientProps) {
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const [usernameStatus, setUsernameStatus] = useState<{
    checking: boolean;
    available?: boolean;
    message?: string;
  }>({ checking: false });

  const [emailStatus, setEmailStatus] = useState<{
    checking: boolean;
    available?: boolean;
    message?: string;
  }>({ checking: false });

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Live username availability check
  useEffect(() => {
    const clean = username.trim().toLowerCase();
    if (!clean) {
      setUsernameStatus({ checking: false });
      return;
    }
    if (!/^[a-z0-9_]{3,20}$/.test(clean)) {
      setUsernameStatus({
        checking: false,
        available: false,
        message: 'Use 3-20 chars: letters, numbers, or underscore',
      });
      return;
    }

    setUsernameStatus({ checking: true });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/auth/check-availability?username=${encodeURIComponent(clean)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        setUsernameStatus({
          checking: false,
          available: Boolean(data.usernameAvailable),
          message: data.usernameAvailable
            ? 'Username available'
            : data.usernameReason || 'Username already taken',
        });
      } catch {
        setUsernameStatus({ checking: false });
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [username]);

  // Live email availability check
  useEffect(() => {
    const clean = email.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      setEmailStatus({ checking: false });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
      setEmailStatus({
        checking: false,
        available: false,
        message: 'Enter a valid email address',
      });
      return;
    }

    setEmailStatus({ checking: true });
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/auth/check-availability?email=${encodeURIComponent(clean)}`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        setEmailStatus({
          checking: false,
          available: Boolean(data.emailAvailable),
          message: data.emailAvailable
            ? 'Email available'
            : data.emailReason || 'Email already registered',
        });
      } catch {
        setEmailStatus({ checking: false });
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [email]);

  const getPasswordStrength = (pass: string) => {
    if (!pass) return { score: 0, label: '', color: 'bg-slate-200' };
    let pts = 0;
    if (pass.length >= 8) pts++;
    if (/[A-Z]/.test(pass) && /[a-z]/.test(pass)) pts++;
    if (/\d/.test(pass)) pts++;
    if (/[^A-Za-z0-9]/.test(pass) || pass.length >= 12) pts++;

    if (pts <= 1) return { score: 1, label: 'Weak', color: 'bg-rose-500' };
    if (pts === 2) return { score: 2, label: 'Fair', color: 'bg-amber-500' };
    if (pts === 3) return { score: 3, label: 'Good', color: 'bg-indigo-500' };
    return { score: 4, label: 'Strong', color: 'bg-emerald-500' };
  };

  const strength = getPasswordStrength(password);
  const passwordsMatch = confirmPassword.length > 0 && password === confirmPassword;
  const passwordsMismatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (name.trim().length < 2) {
      setErrorMessage('Please enter your full name.');
      return;
    }
    if (!/^[a-z0-9_]{3,20}$/.test(username.trim().toLowerCase())) {
      setErrorMessage('Username must be 3-20 characters using letters, numbers, or underscores.');
      return;
    }
    if (usernameStatus.available === false) {
      setErrorMessage(usernameStatus.message || 'Please choose an available username.');
      return;
    }
    if (emailStatus.available === false) {
      setErrorMessage(emailStatus.message || 'Please choose an available email.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          username: username.trim().toLowerCase(),
          email: email.trim().toLowerCase(),
          password,
          confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create account.');
      }

      window.location.href = data.redirect || '/welcome';
    } catch (err: any) {
      setErrorMessage(err.message || 'Registration failed. Please try again.');
      setLoading(false);
    }
  };

  const handleGoogleSignUp = () => {
    if (!googleConfigured || googleLoading || loading) return;
    setGoogleLoading(true);
    window.location.href = '/api/auth/google/start?redirect=/welcome';
  };

  return (
    <div className="min-h-[100dvh] flex flex-col lg:flex-row bg-slate-50">
      {/* LEFT COLUMN: Sign Up Form */}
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
            href="/login"
            className="text-xs font-bold text-slate-500 hover:text-indigo-600 transition-colors"
          >
            Sign in →
          </Link>
        </div>

        {/* Center Card */}
        <div className="max-w-md w-full mx-auto my-auto py-2">
          <div className="mb-5">
            <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
              Create your account
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium">
              Set up your personal {BRAND.displayName} workspace in under a minute.
            </p>
          </div>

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

          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {/* Full Name */}
            <div>
              <label
                htmlFor="signup-name"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Full Name
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="signup-name"
                  name="name"
                  type="text"
                  required
                  autoFocus
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Morgan"
                  className="w-full pl-10 pr-4 py-2.5 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all font-medium text-slate-800"
                />
              </div>
            </div>

            {/* Username */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="signup-username"
                  className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider"
                >
                  Username
                </label>
                <span className="text-[10px] text-slate-500 font-medium">3–20 letters, numbers, _</span>
              </div>
              <div className="relative">
                <AtSign className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="signup-username"
                  name="username"
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/\s+/g, ''))}
                  placeholder="alex_morgan"
                  aria-describedby="username-availability"
                  className="w-full pl-10 pr-9 py-2.5 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all font-medium text-slate-800"
                />
                {usernameStatus.checking && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 absolute right-3 top-3" />
                )}
              </div>
              {usernameStatus.message && (
                <p
                  id="username-availability"
                  className={`mt-1 text-[11px] font-semibold flex items-center gap-1 ${usernameStatus.available ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                >
                  {usernameStatus.available ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{usernameStatus.message}</span>
                </p>
              )}
            </div>

            {/* Email */}
            <div>
              <label
                htmlFor="signup-email"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="signup-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@domain.com"
                  aria-describedby="email-availability"
                  className="w-full pl-10 pr-9 py-2.5 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all font-medium text-slate-800"
                />
                {emailStatus.checking && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500 absolute right-3 top-3" />
                )}
              </div>
              {emailStatus.message && (
                <p
                  id="email-availability"
                  className={`mt-1 text-[11px] font-semibold flex items-center gap-1 ${emailStatus.available ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                >
                  {emailStatus.available ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5" />
                  )}
                  <span>{emailStatus.message}</span>
                </p>
              )}
            </div>

            {/* Password */}
            <div>
              <label
                htmlFor="signup-password"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="signup-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 chars, upper, lower & number"
                  className="w-full pl-10 pr-10 py-2.5 text-xs rounded-xl border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all font-medium text-slate-800"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors touch-manipulation"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {password && (
                <div className="mt-1.5 flex items-center gap-2">
                  <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${strength.color} transition-all`}
                      style={{ width: `${(strength.score / 4) * 100}%` }}
                    />
                  </div>
                  <span className="text-[10px] font-bold text-slate-500">{strength.label}</span>
                </div>
              )}
            </div>

            {/* Confirm Password */}
            <div>
              <label
                htmlFor="signup-confirm-password"
                className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1"
              >
                Confirm Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" aria-hidden="true" />
                <input
                  id="signup-confirm-password"
                  name="confirmPassword"
                  type={showConfirm ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className={`w-full pl-10 pr-10 py-2.5 text-xs rounded-xl border outline-none transition-all font-medium text-slate-800 ${passwordsMismatch
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-2 focus:ring-rose-100'
                    : 'border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100'
                    }`}
                />
                <button
                  type="button"
                  onClick={() => setShowConfirm(!showConfirm)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-slate-600 transition-colors touch-manipulation"
                  aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
                >
                  {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordsMismatch && (
                <p className="mt-1 text-[11px] text-rose-600 font-semibold">Passwords do not match</p>
              )}
              {passwordsMatch && (
                <p className="mt-1 text-[11px] text-emerald-600 font-semibold">Passwords match</p>
              )}
            </div>

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="w-full min-h-[48px] py-3 px-4 rounded-xl text-white font-extrabold text-sm bg-indigo-600 hover:bg-indigo-700 active:scale-[0.99] shadow-md shadow-indigo-100 transition-all flex items-center justify-center gap-2 disabled:opacity-60 mt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Creating account...</span>
                </>
              ) : (
                <>
                  <span>Create account</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="pt-4 text-center text-xs text-slate-500 font-medium">
            Already have an account?{' '}
            <Link
              href="/login"
              className="font-bold text-indigo-600 hover:text-indigo-800 underline-offset-2 hover:underline transition-colors"
            >
              Sign in
            </Link>
          </div>

          <div className="relative my-4">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200" />
            </div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-white px-3 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                or
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={handleGoogleSignUp}
              disabled={!googleConfigured || googleLoading || loading}
              className={`w-full min-h-[46px] py-2.5 px-4 rounded-2xl border font-bold text-sm lg:text-xs transition-all active:scale-[0.99] flex items-center justify-center gap-3 ${googleConfigured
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
              <span>{googleLoading ? 'Connecting...' : 'Continue with Google'}</span>
            </button>
            {!googleConfigured && (
              <p className="text-center text-[11px] text-slate-500 font-medium">
                Google sign-in not configured
              </p>
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
          <span>&copy; {new Date().getFullYear()} {BRAND.displayName}</span>
          <span>Scrypt-hashed passwords • Isolated workspaces</span>
        </div>
      </main>

      {/* RIGHT COLUMN: Branded Showcase Panel */}
      <aside className="hidden lg:flex flex-1 flex-col justify-between p-10 xl:p-16 bg-gradient-to-br from-indigo-950 via-slate-900 to-purple-950 text-white relative overflow-hidden">
        <div className="absolute -top-32 -right-32 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-purple-500/20 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 inline-flex items-center gap-2 self-start px-3 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-semibold text-indigo-200">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
          <span>New Account Onboarding</span>
        </div>

        <div className="relative z-10 max-w-lg my-auto space-y-6">
          <h2 className="text-3xl xl:text-4xl font-black text-white tracking-tight leading-tight">
            Launch your personalized job automation in 3 quick steps.
          </h2>
          <p className="text-sm text-indigo-200 leading-relaxed">
            Once your account is created, we&apos;ll guide you through uploading your resume, choosing target roles, and setting your work preferences.
          </p>

          <div className="space-y-3">
            <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/5 border border-white/10">
              <Zap className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-white">1. Upload or Paste Your Resume</h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  AI tailors bullet points and generates ATS-ready DOCX resumes per application.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/5 border border-white/10">
              <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-white">2. Set Target Roles &amp; Preferences</h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Match remote, hybrid, or onsite jobs filtered by location and match score.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-white/5 border border-white/10">
              <ShieldCheck className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-xs font-bold text-white">3. Strict Account Isolation</h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Your applications, resume drafts, and goal roadmaps belong exclusively to your account.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-[11px] text-slate-400 flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-400" />
          <span>Encrypted HttpOnly cookies • Instant setup</span>
        </div>
      </aside>
    </div>
  );
}

export default function SignUpClient({ googleConfigured = false }: SignUpClientProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center font-bold text-slate-500 bg-slate-50">
          Loading {BRAND.displayName} Sign Up...
        </div>
      }
    >
      <SignUpContent googleConfigured={googleConfigured} />
    </Suspense>
  );
}

import React, { useEffect, useState } from 'react';
import {
  Camera,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';

export function LoginView() {
  const { login, setupInitialAdmin, loginWithGoogle, loading, aiService } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [needsInitialAdmin, setNeedsInitialAdmin] = useState<boolean>(false);
  const [checkingBootstrap, setCheckingBootstrap] = useState<boolean>(true);
  const [setupMode, setSetupMode] = useState<boolean>(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetFeedback, setResetFeedback] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/bootstrap-status')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        const needs = Boolean(data?.needsInitialAdmin);
        setNeedsInitialAdmin(needs);
        setSetupMode(needs);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setCheckingBootstrap(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      if (setupMode && needsInitialAdmin) {
        await setupInitialAdmin(fullName, email, password);
      } else {
        await login(email, password);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    }
  }

  async function handleGoogleLogin() {
    setError(null);
    try {
      await loginWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  }

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setResetFeedback(null);
    try {
      const resp = await fetch('/api/auth/password-reset-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const data = await resp.json();
      setResetFeedback(data.message || 'Password reset request routed.');
    } catch {
      setResetFeedback('Could not submit reset request.');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
        title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
        className="fixed top-4 right-4 z-10 inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </button>
      <div className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Academic Overview */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3.5">
              <img
                src="/assets/aistudio/collage_logo_64c243a7.jpeg"
                alt="PES College of Engineering Mandya crest"
                className="w-14 h-14 object-contain rounded-lg border border-slate-200 bg-white p-1 shrink-0"
              />
              <div>
                <div className="text-blue-700 font-semibold text-sm">
                  PES College of Engineering, Mandya
                </div>
                <div className="text-xs text-slate-500">
                  An Autonomous Institution · Estd. 1962
                </div>
              </div>
            </div>
            <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-slate-900 leading-tight">
              PES College of Engineering — AI Smart Attendance
            </h1>
            <p className="mt-3 text-sm text-slate-600 leading-relaxed">
              Centralized role-based attendance workflow with multi-face classroom
              recognition, explicit liveness boundaries, teacher verification,
              interactive student calendars, and auditable correction approvals.
            </p>

            <div className="mt-6 space-y-4 border-t border-slate-200 pt-6">
              <div className="flex items-start gap-3">
                <Camera className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Multi-Face Classroom Verification
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Classroom photographs are stored securely outside public routes and
                    reviewed by faculty before attendance is published.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-purple-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Strict Role & Ownership Enforcement
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    Every API route enforces JWT/Firebase authentication, server-side
                    role guards, and student record ownership checks.
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <UserCheck className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Vision Service Status
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {aiService?.details ||
                      (aiService?.connected
                        ? 'Multi-face detection and recognition service online.'
                        : 'Manual teacher roster verification active.')}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-4 border-t border-slate-200">
            <div className="text-xs font-semibold text-slate-700 mb-2">
              Unified Role-Based Access Portals
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/60">
                <div className="font-semibold text-slate-900">Administrator</div>
                <div className="text-slate-500 mt-0.5">
                  Academics, faculty, students & audit logs
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/60">
                <div className="font-semibold text-slate-900">Teacher</div>
                <div className="text-slate-500 mt-0.5">
                  Capture, verification, analytics & profile
                </div>
              </div>
              <div className="p-3 rounded-lg border border-slate-200 bg-slate-50/60">
                <div className="font-semibold text-slate-900">Student</div>
                <div className="text-slate-500 mt-0.5">
                  Calendar, subject stats & appeals
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Sign-In / First-Run Setup Form */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-8 flex flex-col justify-center">
          {checkingBootstrap ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Checking portal initialization status...
            </div>
          ) : setupMode && needsInitialAdmin ? (
            <>
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 mb-2">
                <UserPlus className="w-4 h-4" />
                <span>Fresh Workspace Setup</span>
              </div>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Create Initial Administrator Account
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                No user accounts exist yet. Register the primary university administrator
                or sign in with Google to initialize the platform.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Administrator Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Dr. Rajesh Kulkarni"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    University Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="admin@university.edu"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Password (minimum 8 characters)
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Creating Administrator...' : 'Create Administrator & Enter Portal'}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-xs text-slate-400">or</span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full py-2.5 px-4 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-purple-600" />
                <span>Sign in with Google as Administrator</span>
              </button>
            </>
          ) : (
            <>
              <h2 className="font-display text-xl font-bold text-slate-900">
                Sign in to Your Portal
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Use your university email and password or Google Workspace sign-in.
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    University Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@university.edu"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-semibold text-slate-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setResetOpen((o) => !o)}
                      className="text-xs font-medium text-blue-600 hover:text-blue-700 cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                </div>

                {error && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>

              <div className="my-5 flex items-center gap-3">
                <div className="flex-1 h-px bg-slate-200" />
                <span className="text-xs text-slate-400">or</span>
                <div className="flex-1 h-px bg-slate-200" />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="w-full py-2.5 px-4 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <KeyRound className="w-4 h-4 text-purple-600" />
                <span>Sign in with Google</span>
              </button>

              {resetOpen && (
                <form
                  onSubmit={handleResetSubmit}
                  className="mt-5 p-4 rounded-lg border border-slate-200 bg-slate-50 space-y-3"
                >
                  <div className="text-xs font-semibold text-slate-900">
                    Request Administrator Password Reset
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="Enter your university email"
                      className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-semibold bg-purple-600 text-white rounded-lg hover:bg-purple-700 cursor-pointer"
                    >
                      Submit
                    </button>
                  </div>
                  {resetFeedback && (
                    <div className="text-xs text-slate-700">{resetFeedback}</div>
                  )}
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

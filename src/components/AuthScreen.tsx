import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import type { Theme } from '../types'
import { useAuth } from '../context/AuthContext'
import { isStandaloneClient } from '../lib/capacitor'
import { isSupabaseConfigured } from '../lib/supabase'
import { DownloadAppsModal } from './DownloadAppsModal'
import {
  AlertCircleIcon,
  CheckIcon,
  DownloadIcon,
  MoonIcon,
  SparklesIcon,
  SunIcon,
} from './icons'

type Mode = 'login' | 'register' | 'forgot' | 'reset'

interface AuthScreenProps {
  theme: Theme
  onToggleTheme: () => void
}

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  login: {
    title: 'Sign In',
    subtitle: 'Enter your email and password to access your task telemetry and board.',
    submit: 'Sign in to Saathi',
  },
  register: {
    title: 'Create Account',
    subtitle: 'Sign up with your email and password to start logging tasks and training AI.',
    submit: 'Create account',
  },
  forgot: {
    title: 'Reset Password',
    subtitle:
      'Enter your registered email to receive a single-use reset link and token (valid for 30 minutes).',
    submit: 'Send reset instructions',
  },
  reset: {
    title: 'Choose New Password',
    subtitle: 'Paste the reset token from your email and choose a new password.',
    submit: 'Update password',
  },
}

export function AuthScreen({ theme, onToggleTheme }: AuthScreenProps) {
  const { login, register, forgotPassword, resetPassword } = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [resetToken, setResetToken] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [downloadsOpen, setDownloadsOpen] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const url = new URL(window.location.href)
    const tokenFromUrl = url.searchParams.get('reset')?.trim()
    if (!tokenFromUrl) return

    setResetToken(tokenFromUrl)
    setMode('reset')
    setNotice('Reset link detected. Choose a new password below.')
    // Remove secret reset token from browser URL history and Referrer immediately.
    url.searchParams.delete('reset')
    const cleanUrl = `${url.pathname}${url.search}${url.hash}`
    window.history.replaceState({}, '', cleanUrl)
  }, [])

  const copy = COPY[mode]
  const isDark = theme === 'dark'
  const themeLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode'

  function switchMode(next: Mode, nextNotice: string | null = null) {
    setMode(next)
    setError(null)
    setNotice(nextNotice)
    setPassword('')
    setConfirm('')
    if (next !== 'reset') {
      setResetToken('')
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setNotice(null)

    if (mode === 'forgot') {
      setBusy(true)
      try {
        await forgotPassword(email.trim())
        setNotice(
          'If an account matches that email, reset instructions have been sent (valid for 30 minutes). Check your email inbox, or the server terminal in local development.',
        )
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not send reset instructions')
      } finally {
        setBusy(false)
      }
      return
    }

    if (mode === 'reset' && !resetToken.trim()) {
      setError('Paste the reset token from your email')
      return
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters')
      return
    }
    if ((mode === 'register' || mode === 'reset') && password !== confirm) {
      setError('Passwords do not match')
      return
    }

    setBusy(true)
    try {
      if (mode === 'login') {
        await login(email.trim(), password)
      } else if (mode === 'register') {
        await register(email.trim(), password)
      } else {
        await resetPassword(resetToken.trim(), password)
        setResetToken('')
        switchMode('login', 'Password updated cleanly. Sign in with your new password.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-12">
      {/* Brand Header */}
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="brand-mark shadow-md">
            <CheckIcon size={20} className="text-white" />
          </span>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold leading-tight tracking-tight text-ink">SAATHI</h1>
              <span className="rounded-md bg-accent-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent-ink">
                V2 · SQL
              </span>
            </div>
            <p className="eyebrow mt-0.5 text-[10px]">AI-Ready Task Telemetry</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={themeLabel}
          title={themeLabel}
          className="icon-btn h-10 w-10 rounded-xl border border-line bg-surface shadow-xs transition-transform hover:scale-105"
        >
          {isDark ? (
            <SunIcon size={18} className="text-amber-400" />
          ) : (
            <MoonIcon size={18} className="text-accent-ink" />
          )}
        </button>
      </header>

      {/* Hero Teaser */}
      <div className="mb-6 px-1">
        <h2 className="text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
          22-column telemetry &amp; task intelligence.
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {isSupabaseConfigured ? (
            <span className="chip border border-good/30 bg-good-soft text-good shadow-2xs font-semibold">
              <CheckIcon size={11} className="text-good" />
              <span>Supabase Cloud Connected</span>
            </span>
          ) : (
            <span className="chip border border-line bg-surface text-soft shadow-2xs">
              <CheckIcon size={11} className="text-good" />
              <span>Supabase SQL Ready</span>
            </span>
          )}
          <span className="chip border border-line bg-surface text-soft shadow-2xs">
            <SparklesIcon size={11} className="text-accent" />
            <span>AI Dataset Export</span>
          </span>
          <span className="chip border border-line bg-surface text-soft shadow-2xs">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            <span>Shift Telemetry</span>
          </span>
        </div>
      </div>

      {/* Auth Card */}
      <main className="panel rise-in p-6 sm:p-8 shadow-pop">
        {/* Mode Tabs for Login & Register */}
        <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-sunken p-1 shadow-2xs">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`rounded-lg py-1.5 text-xs font-bold transition-all ${
              mode === 'login'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-soft hover:text-ink'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`rounded-lg py-1.5 text-xs font-bold transition-all ${
              mode === 'register'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-soft hover:text-ink'
            }`}
          >
            Create account
          </button>
        </div>

        <h3 className="text-base font-bold tracking-tight text-ink">{copy.title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-soft">{copy.subtitle}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" aria-label={copy.title}>
          {mode !== 'reset' && (
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-xs font-semibold text-soft"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                className="field text-sm"
              />
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label
                htmlFor="auth-reset-token"
                className="mb-1.5 block text-xs font-semibold text-soft"
              >
                Reset token
              </label>
              <input
                id="auth-reset-token"
                type="text"
                required
                autoFocus
                autoComplete="one-time-code"
                value={resetToken}
                onChange={(event) => setResetToken(event.target.value)}
                placeholder="Paste the token from your reset email"
                className="field font-mono text-xs"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-semibold text-soft"
                >
                  {mode === 'reset' ? 'New password' : 'Password'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="cursor-pointer text-xs font-semibold text-accent hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                maxLength={200}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="At least 8 characters"
                className="field text-sm"
              />
            </div>
          )}

          {(mode === 'register' || mode === 'reset') && (
            <div>
              <label
                htmlFor="auth-confirm"
                className="mb-1.5 block text-xs font-semibold text-soft"
              >
                {mode === 'reset' ? 'Confirm new password' : 'Confirm password'}
              </label>
              <input
                id="auth-confirm"
                type="password"
                required
                minLength={8}
                maxLength={200}
                autoComplete="new-password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                placeholder="Repeat your password"
                className="field text-sm"
              />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-bad-soft px-3.5 py-2.5 text-xs font-medium text-bad"
            >
              <AlertCircleIcon size={14} className="flex-none" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-good-soft px-3.5 py-2.5 text-xs font-medium text-good"
            >
              <CheckIcon size={14} className="flex-none" />
              <span>{notice}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="btn btn-primary w-full py-3 text-sm shadow-sm transition-transform active:scale-[0.99]"
          >
            {busy ? 'Please wait…' : copy.submit}
          </button>

          {mode === 'forgot' && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => switchMode('reset')}
                className="cursor-pointer font-semibold text-accent hover:underline"
              >
                I already have a reset token
              </button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="cursor-pointer font-medium text-soft hover:text-ink hover:underline"
              >
                Back to sign in
              </button>
            </div>
          )}

          {mode === 'reset' && (
            <div className="flex items-center justify-between pt-1 text-xs">
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="cursor-pointer font-semibold text-accent hover:underline"
              >
                Request a new token
              </button>
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="cursor-pointer font-medium text-soft hover:text-ink hover:underline"
              >
                Back to sign in
              </button>
            </div>
          )}
        </form>
      </main>

      <div className="mt-5 space-y-3 text-center text-xs text-faint">
        <p>Simple authentication: email and password. Fully compatible with Supabase SQL telemetry backend.</p>
        {!isStandaloneClient() && (
          <div>
            <button
              type="button"
              onClick={() => setDownloadsOpen(true)}
              className="btn btn-quiet inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-ink cursor-pointer"
            >
              <DownloadIcon size={14} className="text-accent" />
              <span>Download App (Windows / Mac / Linux / Android)</span>
            </button>
          </div>
        )}
      </div>
      <DownloadAppsModal open={downloadsOpen} onClose={() => setDownloadsOpen(false)} />
    </div>
  )
}

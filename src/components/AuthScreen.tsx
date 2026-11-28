import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Theme } from '../types'
import { useAuth } from '../context/AuthContext'
import {
  AlertCircleIcon,
  CheckIcon,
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
    title: 'Welcome back',
    subtitle: 'Sign in to access your personal board and team workspaces.',
    submit: 'Sign in to Saathi',
  },
  register: {
    title: 'Create your account',
    subtitle: 'Your personal tasks stay private under your verified account.',
    submit: 'Create free account',
  },
  forgot: {
    title: 'Reset your password',
    subtitle: 'A reset link is generated and printed directly to the server console.',
    submit: 'Get reset link',
  },
  reset: {
    title: 'Choose a new password',
    subtitle: 'Minimum 8 characters. This will replace your previous credentials.',
    submit: 'Update password',
  },
}

export function AuthScreen({ theme, onToggleTheme }: AuthScreenProps) {
  const { login, register, forgotPassword, resetPassword } = useAuth()
  const resetToken = useMemo(
    () => new URLSearchParams(window.location.search).get('reset') ?? '',
    [],
  )

  const [mode, setMode] = useState<Mode>(resetToken ? 'reset' : 'login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const copy = COPY[mode]
  const isDark = theme === 'dark'
  const themeLabel = isDark ? 'Switch to light mode' : 'Switch to dark mode'

  function switchMode(next: Mode) {
    setMode(next)
    setError(null)
    setNotice(null)
    setPassword('')
    setConfirm('')
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setNotice(null)

    if (mode !== 'forgot' && password.length < 8) {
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
      } else if (mode === 'forgot') {
        await forgotPassword(email.trim())
        setNotice(
          'If an account exists for that email, a reset link was printed to the server console.',
        )
      } else {
        if (!resetToken) {
          setError('This reset link is missing its token. Request a new one.')
          return
        }
        await resetPassword(resetToken, password)
        window.history.replaceState({}, '', window.location.pathname)
        setNotice('Password updated. Sign in with your new password.')
        setMode('login')
        setPassword('')
        setConfirm('')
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
                PRO
              </span>
            </div>
            <p className="eyebrow mt-0.5 text-[10px]">To-Do, together</p>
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
          A calmer, faster way to get things done.
        </h2>
        <div className="mt-3 flex flex-wrap gap-2">
          <span className="chip border border-line bg-surface text-soft shadow-2xs">
            <CheckIcon size={11} className="text-good" />
            <span>Private boards</span>
          </span>
          <span className="chip border border-line bg-surface text-soft shadow-2xs">
            <SparklesIcon size={11} className="text-accent" />
            <span>Shared teams</span>
          </span>
          <span className="chip border border-line bg-surface text-soft shadow-2xs">
            <span className="h-1.5 w-1.5 rounded-full bg-accent" />
            <span>Real-time sync</span>
          </span>
        </div>
      </div>

      {/* Auth Card */}
      <main className="panel rise-in p-6 sm:p-8 shadow-pop">
        {/* Mode Tabs for Login & Register */}
        {(mode === 'login' || mode === 'register') && (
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
        )}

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
                    className="text-[11px] font-medium text-accent hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <input
                id="auth-password"
                type="password"
                required
                autoFocus={mode === 'reset'}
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
                Confirm password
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
        </form>

        {(mode === 'forgot' || mode === 'reset') && (
          <div className="mt-5 border-t border-line pt-4 text-center">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-xs font-semibold text-accent underline-offset-2 hover:underline"
            >
              ← Back to sign in
            </button>
          </div>
        )}
      </main>

      <div className="mt-5 text-center text-xs text-faint">
        <p>Passwords are securely hashed. Sessions use encrypted authentication cookies.</p>
      </div>
    </div>
  )
}

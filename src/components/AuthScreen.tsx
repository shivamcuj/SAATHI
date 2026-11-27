import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { Theme } from '../types'
import { useAuth } from '../context/AuthContext'

type Mode = 'login' | 'register' | 'forgot' | 'reset'

interface AuthScreenProps {
  theme: Theme
  onToggleTheme: () => void
}

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  login: {
    title: 'Welcome back',
    subtitle: 'Sign in to pick up where you left off.',
    submit: 'Sign in',
  },
  register: {
    title: 'Create your account',
    subtitle: 'Your tasks are stored under your email — nobody else sees them.',
    submit: 'Create account',
  },
  forgot: {
    title: 'Reset your password',
    subtitle: 'A reset link is printed to the server console, not emailed.',
    submit: 'Get reset link',
  },
  reset: {
    title: 'Choose a new password',
    subtitle: 'At least 8 characters. This replaces your old password.',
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
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="brand-mark">
            ✓
          </span>
          <div>
            <h1 className="text-xl font-bold leading-tight tracking-tight">SAATHI</h1>
            <p className="eyebrow mt-0.5">To-Do, together</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={themeLabel}
          title={themeLabel}
          className="icon-btn h-10 w-10 rounded-xl border border-line bg-surface text-base shadow-card"
        >
          <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
        </button>
      </header>

      <div className="mb-5 px-1">
        <p className="text-[26px] font-semibold leading-tight tracking-[-0.035em]">
          A calmer way to get things done.
        </p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="chip bg-surface text-soft shadow-sm">Private tasks</span>
          <span className="chip bg-surface text-soft shadow-sm">Shared teams</span>
          <span className="chip bg-surface text-soft shadow-sm">Live progress</span>
        </div>
      </div>

      <main className="panel rise-in p-6 sm:p-7">
        <h2 className="text-lg font-semibold tracking-tight">{copy.title}</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-soft">{copy.subtitle}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3.5" aria-label={copy.title}>
          {mode !== 'reset' && (
            <div>
              <label
                htmlFor="auth-email"
                className="mb-1.5 block text-[11px] font-semibold text-soft"
              >
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                autoFocus
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@example.com"
                className="field"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-[11px] font-semibold text-soft"
              >
                {mode === 'reset' ? 'New password' : 'Password'}
              </label>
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
                className="field"
              />
            </div>
          )}

          {(mode === 'register' || mode === 'reset') && (
            <div>
              <label
                htmlFor="auth-confirm"
                className="mb-1.5 block text-[11px] font-semibold text-soft"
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
                className="field"
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-bad-soft px-3 py-2 text-xs font-medium text-bad"
            >
              {error}
            </p>
          )}

          {notice && (
            <p
              role="status"
              className="rounded-xl bg-good-soft px-3 py-2 text-xs font-medium text-good"
            >
              {notice}
            </p>
          )}

          <button type="submit" disabled={busy} className="btn btn-primary w-full py-2.5">
            {busy ? 'Please wait…' : copy.submit}
          </button>
        </form>

        <div className="mt-5 space-y-2 border-t border-line pt-4 text-center text-xs">
          {mode === 'login' && (
            <>
              <p className="text-soft">
                New here?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-accent underline-offset-2 hover:underline"
                >
                  Create an account
                </button>
              </p>
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="text-faint underline-offset-2 hover:text-ink hover:underline"
              >
                Forgot your password?
              </button>
            </>
          )}

          {mode === 'register' && (
            <p className="text-soft">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-accent underline-offset-2 hover:underline"
              >
                Sign in
              </button>
            </p>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-faint underline-offset-2 hover:text-ink hover:underline"
            >
              Back to sign in
            </button>
          )}
        </div>
      </main>

      <p className="mt-4 text-center text-xs text-faint">
        Passwords are hashed on the server. Sessions use a secure cookie.
      </p>
    </div>
  )
}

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

const fieldClasses =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-900 transition ' +
  'placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none ' +
  'dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 dark:placeholder:text-slate-500 ' +
  'dark:focus:border-indigo-400 dark:focus:bg-slate-800'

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
        <div>
          <h1 className="text-3xl font-bold tracking-tight">To-Do</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Stay on top of what matters.
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-slate-200 bg-white text-lg shadow-sm transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
        >
          <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
        </button>
      </header>

      <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-lg font-semibold">{copy.title}</h2>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{copy.subtitle}</p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3" aria-label={copy.title}>
          {mode !== 'reset' && (
            <div>
              <label htmlFor="auth-email" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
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
                className={fieldClasses}
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <label htmlFor="auth-password" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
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
                className={fieldClasses}
              />
            </div>
          )}

          {(mode === 'register' || mode === 'reset') && (
            <div>
              <label htmlFor="auth-confirm" className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-300">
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
                className={fieldClasses}
              />
            </div>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300"
            >
              {error}
            </p>
          )}

          {notice && (
            <p
              role="status"
              className="rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300"
            >
              {notice}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Please wait…' : copy.submit}
          </button>
        </form>

        <div className="mt-5 space-y-2 border-t border-slate-200 pt-4 text-center text-xs dark:border-slate-800">
          {mode === 'login' && (
            <>
              <p className="text-slate-500 dark:text-slate-400">
                New here?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-semibold text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
                >
                  Create an account
                </button>
              </p>
              <button
                type="button"
                onClick={() => switchMode('forgot')}
                className="text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
              >
                Forgot your password?
              </button>
            </>
          )}

          {mode === 'register' && (
            <p className="text-slate-500 dark:text-slate-400">
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-indigo-600 underline-offset-2 hover:underline dark:text-indigo-400"
              >
                Sign in
              </button>
            </p>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="text-slate-500 underline-offset-2 hover:text-slate-800 hover:underline dark:text-slate-400 dark:hover:text-slate-200"
            >
              Back to sign in
            </button>
          )}
        </div>
      </main>

      <p className="mt-4 text-center text-xs text-slate-400 dark:text-slate-600">
        Passwords are hashed on the server. Sessions use a secure cookie.
      </p>
    </div>
  )
}

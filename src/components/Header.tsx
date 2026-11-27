import type { Theme } from '../types'

interface HeaderProps {
  title: string
  subtitle: string
  theme: Theme
  onToggleTheme: () => void
  onToggleMenu: () => void
  email: string
  onSignOut: () => void
  signingOut?: boolean
}

export function Header({
  title,
  subtitle,
  theme,
  onToggleTheme,
  onToggleMenu,
  email,
  onSignOut,
  signingOut = false,
}: HeaderProps) {
  const isDark = theme === 'dark'
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode'

  return (
    <header className="mb-6 flex items-start gap-3">
      <button
        type="button"
        onClick={onToggleMenu}
        aria-label="Open navigation"
        title="Open navigation"
        className="mt-0.5 inline-flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-slate-200 bg-white text-base shadow-sm transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 lg:hidden dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
      >
        <span aria-hidden="true">☰</span>
      </button>

      <div className="min-w-0 flex-1">
        <h1 className="truncate text-2xl font-bold tracking-tight sm:text-3xl">{title}</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
      </div>

      <div className="flex flex-none items-center gap-2">
        <div className="hidden text-right sm:block">
          <p className="text-[10px] font-medium uppercase tracking-wide text-slate-400 dark:text-slate-500">
            Signed in
          </p>
          <p
            className="max-w-[13rem] truncate text-xs font-medium text-slate-600 dark:text-slate-300"
            title={email}
          >
            {email}
          </p>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={label}
          title={label}
          className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-xl border border-slate-200 bg-white text-lg shadow-sm transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800"
        >
          <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
        </button>

        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </header>
  )
}

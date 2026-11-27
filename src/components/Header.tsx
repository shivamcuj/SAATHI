import type { Theme } from '../types'
import { useNow } from '../context/NowContext'

interface HeaderProps {
  title: string
  subtitle: string
  theme: Theme
  onToggleTheme: () => void
  onToggleMenu: () => void
  email: string
  onSignOut: () => void
  signingOut?: boolean
  isTeam?: boolean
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
  isTeam = false,
}: HeaderProps) {
  const now = useNow()
  const isDark = theme === 'dark'
  const label = isDark ? 'Switch to light mode' : 'Switch to dark mode'
  const today = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(now)

  return (
    <header className="mb-6 flex items-start gap-3">
      <button
        type="button"
        onClick={onToggleMenu}
        aria-label="Open navigation"
        title="Open navigation"
        className="icon-btn mt-6 h-10 w-10 rounded-xl border border-line bg-surface shadow-card lg:hidden"
      >
        <span aria-hidden="true" className="text-base leading-none">
          ☰
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <div className="mb-1.5 flex items-center gap-2">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-accent" />
          <p className="eyebrow">
            {isTeam ? 'Shared workspace' : 'Personal workspace'}
            <span className="mx-1.5 text-line-strong">·</span>
            <span className="text-faint">{today}</span>
          </p>
        </div>
        <h1 className="truncate text-[30px] font-semibold leading-tight tracking-[-0.035em] sm:text-[34px]">
          {title}
        </h1>
        <p className="mt-1.5 text-[13px] text-soft">{subtitle}</p>
      </div>

      <div className="mt-5 flex flex-none items-center gap-2">
        <div className="mr-1 hidden text-right xl:block">
          <p className="eyebrow">Signed in</p>
          <p
            className="max-w-[13rem] truncate text-xs font-medium text-soft"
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
          className="icon-btn h-10 w-10 rounded-xl border border-line bg-surface text-base shadow-card"
        >
          <span aria-hidden="true">{isDark ? '☀️' : '🌙'}</span>
        </button>

        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className="btn btn-quiet px-3 py-2 text-xs"
        >
          {signingOut ? 'Signing out…' : 'Sign out'}
        </button>
      </div>
    </header>
  )
}

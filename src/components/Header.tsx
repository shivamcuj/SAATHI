import type { Theme } from '../types'
import { useNow } from '../context/NowContext'
import {
  BellIcon,
  BellOffIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  SunIcon,
  WifiOffIcon,
} from './icons'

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
  online?: boolean
  pendingSyncCount?: number
  notificationsEnabled?: boolean
  onToggleNotifications?: () => void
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
  online = true,
  pendingSyncCount = 0,
  notificationsEnabled = false,
  onToggleNotifications,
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
    <header className="mb-6 flex items-start gap-4">
      {/* Mobile Menu Button */}
      <button
        type="button"
        onClick={onToggleMenu}
        aria-label="Open navigation"
        title="Open navigation"
        className="icon-btn mt-1 h-10 w-10 rounded-xl border border-line bg-surface shadow-xs lg:hidden"
      >
        <MenuIcon size={18} />
      </button>

      {/* Title & Context */}
      <div className="min-w-0 flex-1">
        <div className="mb-2 flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${isTeam ? 'bg-accent-2' : 'bg-accent'}`}
          />
          <p className="eyebrow flex items-center gap-1.5">
            <span>{isTeam ? 'Shared workspace' : 'Personal workspace'}</span>
            <span className="text-line-strong">·</span>
            <span className="font-semibold text-soft">{today}</span>
          </p>
        </div>
        <h1 className="truncate text-[28px] font-extrabold leading-tight tracking-[-0.03em] text-ink sm:text-[32px]">
          {title}
        </h1>
        <p className="mt-1 text-[13px] text-soft">{subtitle}</p>
      </div>

      {/* Quick Action Controls */}
      <div className="flex flex-none items-center gap-2 pt-1">
        {(!online || pendingSyncCount > 0) && (
          <span
            role="status"
            title={
              !online
                ? `Offline mode (${pendingSyncCount} pending change${pendingSyncCount === 1 ? '' : 's'})`
                : `Syncing ${pendingSyncCount} queued change${pendingSyncCount === 1 ? '' : 's'}…`
            }
            className={`chip gap-1.5 text-[11px] font-semibold shadow-2xs ${
              !online
                ? 'border border-warn/40 bg-warn-soft text-warn'
                : 'border border-accent/30 bg-accent-soft text-accent-ink'
            }`}
          >
            {!online && <WifiOffIcon size={12} />}
            <span className="hidden sm:inline">
              {!online
                ? pendingSyncCount > 0
                  ? `Offline · ${pendingSyncCount} queued`
                  : 'Offline mode'
                : `Syncing ${pendingSyncCount}…`}
            </span>
            <span className="sm:hidden">{!online ? 'Offline' : `${pendingSyncCount}`}</span>
          </span>
        )}

        <div className="mr-2 hidden text-right xl:block">
          <p className="eyebrow text-[10px]">Account</p>
          <p
            className="max-w-[12rem] truncate text-xs font-semibold text-ink"
            title={email}
          >
            {email}
          </p>
        </div>

        {/* Notifications Reminder Toggle */}
        {onToggleNotifications && (
          <button
            type="button"
            onClick={onToggleNotifications}
            aria-label={notificationsEnabled ? 'Disable task reminders' : 'Enable task reminders'}
            aria-pressed={notificationsEnabled}
            title={
              notificationsEnabled
                ? 'Reminders active for deadlines & daily streaks (tap to turn off)'
                : 'Enable deadline & daily streak reminders'
            }
            className={`icon-btn relative h-10 w-10 rounded-xl border shadow-xs transition-transform hover:scale-105 ${
              notificationsEnabled
                ? 'border-accent/40 bg-accent-soft/60 text-accent-ink'
                : 'border-line bg-surface text-soft'
            }`}
          >
            {notificationsEnabled ? <BellIcon size={17} /> : <BellOffIcon size={17} />}
            {notificationsEnabled && (
              <span
                aria-hidden="true"
                className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-good"
              />
            )}
          </button>
        )}

        {/* Theme Toggle Button */}
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={label}
          title={label}
          className="icon-btn h-10 w-10 rounded-xl border border-line bg-surface shadow-xs transition-transform hover:scale-105"
        >
          {isDark ? (
            <SunIcon size={18} className="text-amber-400" />
          ) : (
            <MoonIcon size={18} className="text-accent-ink" />
          )}
        </button>

        {/* Sign Out Button */}
        <button
          type="button"
          onClick={onSignOut}
          disabled={signingOut}
          className="btn btn-quiet h-10 px-3 py-2 text-xs"
          title="Sign out"
        >
          <LogOutIcon size={14} className="text-faint" />
          <span className="hidden sm:inline">{signingOut ? 'Signing out…' : 'Sign out'}</span>
        </button>
      </div>
    </header>
  )
}

import { useEffect } from 'react'
import { useAuth } from './context/AuthContext'
import { useTheme } from './hooks/useTheme'
import { syncStatusBar } from './lib/capacitor'
import { AuthScreen } from './components/AuthScreen'
import { Workspace } from './components/Workspace'
import { AlertCircleIcon, RefreshCwIcon } from './components/icons'

export default function App() {
  const { user, status, sessionExpired, retry, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()

  useEffect(() => {
    void syncStatusBar(theme)
  }, [theme])

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-3 shadow-xs">
          <span className="h-2 w-2 animate-ping rounded-full bg-accent" />
          <p className="text-xs font-medium text-soft">Checking your session…</p>
        </div>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <main className="panel rise-in w-full max-w-md p-8 text-center shadow-pop">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-warn-soft text-warn">
            <AlertCircleIcon size={28} />
          </div>
          <h1 className="text-lg font-bold text-ink">You appear to be offline</h1>
          <p className="mt-2 text-xs leading-relaxed text-soft">
            We could not reach the server to verify your session. Your tasks are safely cached — check your connection and try again.
          </p>
          <button
            type="button"
            onClick={() => void retry()}
            className="btn btn-primary mt-6 w-full py-2.5"
          >
            <RefreshCwIcon size={14} />
            <span>Retry connection</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="mt-4 block w-full text-xs font-medium text-faint underline-offset-2 hover:text-ink hover:underline"
          >
            {theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          </button>
        </main>
      </div>
    )
  }

  if (!user) {
    return (
      <>
        {sessionExpired && (
          <div
            role="status"
            className="mx-auto mt-4 w-full max-w-md rounded-xl border border-warn/30 bg-warn-soft px-4 py-2.5 text-center text-xs font-semibold text-warn shadow-2xs sm:mt-6"
          >
            Your session expired — sign in again to continue.
          </div>
        )}
        <AuthScreen theme={theme} onToggleTheme={toggleTheme} />
      </>
    )
  }

  return (
    <Workspace user={user} theme={theme} onToggleTheme={toggleTheme} onSignOut={logout} />
  )
}

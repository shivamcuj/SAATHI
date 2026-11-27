import { useAuth } from './context/AuthContext'
import { useTheme } from './hooks/useTheme'
import { AuthScreen } from './components/AuthScreen'
import { Workspace } from './components/Workspace'

export default function App() {
  const { user, status, sessionExpired, retry, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <p className="text-sm text-slate-500 dark:text-slate-400">Checking your session…</p>
      </div>
    )
  }

  if (status === 'error') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <main className="panel rise-in w-full max-w-md px-6 py-12 text-center">
          <span aria-hidden="true" className="mb-4 block text-3xl">
            ◌
          </span>
          <h1 className="text-lg font-semibold">You appear to be offline</h1>
          <p className="mt-2 text-sm leading-relaxed text-soft">
            We could not reach the server to check your session. Your tasks are safe — check your
            connection and try again.
          </p>
          <button type="button" onClick={() => void retry()} className="btn btn-primary mt-5">
            Retry connection
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="mt-4 block w-full text-xs text-faint underline-offset-2 hover:underline"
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
            className="mx-auto mt-4 w-full max-w-md rounded-xl border border-warn/30 bg-warn-soft px-4 py-2 text-center text-xs font-medium text-warn sm:mt-6"
          >
            Your session expired — sign in again.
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

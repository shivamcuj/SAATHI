import { useAuth } from './context/AuthContext'
import { useTheme } from './hooks/useTheme'
import { AuthScreen } from './components/AuthScreen'
import { Workspace } from './components/Workspace'

export default function App() {
  const { user, status, logout } = useAuth()
  const { theme, toggleTheme } = useTheme()

  if (status === 'loading') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <p className="text-sm text-slate-500 dark:text-slate-400">Checking your session…</p>
      </div>
    )
  }

  if (!user) {
    return <AuthScreen theme={theme} onToggleTheme={toggleTheme} />
  }

  return (
    <Workspace user={user} theme={theme} onToggleTheme={toggleTheme} onSignOut={logout} />
  )
}

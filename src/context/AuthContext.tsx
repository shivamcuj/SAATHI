import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { ReactNode } from 'react'
import {
  ApiError,
  getMe,
  login as apiLogin,
  logout as apiLogout,
  registerWithRecovery as apiRegisterWithRecovery,
  forgotPassword as apiForgotPassword,
  resetPassword as apiResetPassword,
  recoverWithKey as apiRecoverWithKey,
  rotateRecoveryKey as apiRotateRecoveryKey,
  type ApiUser,
} from '../lib/api'

type AuthStatus = 'loading' | 'ready' | 'error'

interface AuthContextValue {
  user: ApiUser | null
  /** `error` means the session check could not reach the server. */
  status: AuthStatus
  /** True after a data request was rejected with a 401. */
  sessionExpired: boolean
  /** Newly issued recovery key waiting for the user to copy/download after signup. */
  pendingRecoveryKey: string | null
  dismissPendingRecoveryKey: () => void
  retry: () => Promise<void>
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  forgotPassword: (email: string) => Promise<void>
  resetPassword: (token: string, password: string) => Promise<void>
  recoverWithKey: (email: string, recoveryKey: string, password: string) => Promise<string | null>
  rotateRecoveryKey: (currentPassword: string) => Promise<string>
}

const AuthContext = createContext<AuthContextValue | null>(null)
const OFFLINE_USER_KEY = 'saathi.offline.user'

function saveCachedUser(user: ApiUser | null) {
  try {
    if (user) localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(user))
    else localStorage.removeItem(OFFLINE_USER_KEY)
  } catch {}
}

function loadCachedUser(): ApiUser | null {
  try {
    const raw = localStorage.getItem(OFFLINE_USER_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as ApiUser
    return parsed && typeof parsed.id === 'string' && typeof parsed.email === 'string'
      ? parsed
      : null
  } catch {
    return null
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null)
  const [status, setStatus] = useState<AuthStatus>('loading')
  const [sessionExpired, setSessionExpired] = useState(false)
  const [pendingRecoveryKey, setPendingRecoveryKey] = useState<string | null>(null)
  const mounted = useRef(true)

  const checkSession = useCallback(async () => {
    setStatus('loading')
    try {
      const current = await getMe()
      if (!mounted.current) return
      setUser(current)
      saveCachedUser(current)
      setSessionExpired(false)
      setStatus('ready')
    } catch (err) {
      if (!mounted.current) return
      if (err instanceof ApiError && err.status === 0) {
        const cached = loadCachedUser()
        if (cached) {
          setUser(cached)
          setSessionExpired(false)
          setStatus('ready')
          return
        }
      }
      // A network failure with no cached user lets the UI offer a retry.
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    void checkSession()
    return () => {
      mounted.current = false
    }
  }, [checkSession])

  useEffect(() => {
    function handleExpiry() {
      setUser(null)
      saveCachedUser(null)
      setSessionExpired(true)
      setStatus('ready')
    }
    window.addEventListener('saathi:session-expired', handleExpiry)
    return () => window.removeEventListener('saathi:session-expired', handleExpiry)
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const nextUser = await apiLogin(email, password)
    setUser(nextUser)
    saveCachedUser(nextUser)
    setPendingRecoveryKey(null)
    setSessionExpired(false)
    setStatus('ready')
  }, [])

  const register = useCallback(async (email: string, password: string) => {
    const { user: nextUser, recoveryKey } = await apiRegisterWithRecovery(email, password)
    setUser(nextUser)
    saveCachedUser(nextUser)
    setPendingRecoveryKey(recoveryKey)
    setSessionExpired(false)
    setStatus('ready')
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiLogout()
    } catch (error) {
      // Only a 401 means the session is already gone. Keep local auth on any
      // other failure so the caller can show an error and try again.
      if (!(error instanceof ApiError && error.status === 401)) throw error
    }
    setUser(null)
    saveCachedUser(null)
    setPendingRecoveryKey(null)
    setSessionExpired(false)
  }, [])

  const forgotPassword = useCallback(async (email: string) => {
    await apiForgotPassword(email)
  }, [])

  const resetPassword = useCallback(async (token: string, password: string) => {
    await apiResetPassword(token, password)
  }, [])

  const recoverWithKey = useCallback(
    async (email: string, recoveryKey: string, password: string) => {
      const result = await apiRecoverWithKey(email, recoveryKey, password)
      return result.recoveryKey
    },
    [],
  )

  const rotateRecoveryKey = useCallback(async (currentPassword: string) => {
    const { recoveryKey, user: updatedUser } = await apiRotateRecoveryKey(currentPassword)
    setUser(updatedUser)
    saveCachedUser(updatedUser)
    return recoveryKey
  }, [])

  const dismissPendingRecoveryKey = useCallback(() => {
    setPendingRecoveryKey(null)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      sessionExpired,
      pendingRecoveryKey,
      dismissPendingRecoveryKey,
      retry: checkSession,
      login,
      register,
      logout,
      forgotPassword,
      resetPassword,
      recoverWithKey,
      rotateRecoveryKey,
    }),
    [
      user,
      status,
      sessionExpired,
      pendingRecoveryKey,
      dismissPendingRecoveryKey,
      checkSession,
      login,
      register,
      logout,
      forgotPassword,
      resetPassword,
      recoverWithKey,
      rotateRecoveryKey,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  getMe,
  login as apiLogin,
  logout as apiLogout,
  register as apiRegister,
  forgotPassword as apiForgotPassword,
  resetPassword as apiResetPassword,
  type ApiUser,
} from '../lib/api'

interface AuthContextValue {
  user: ApiUser | null
  /** `loading` until the session cookie has been checked once. */
  status: 'loading' | 'ready'
  login: (email: string, password: string) => Promise<void>
  register: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  forgotPassword: (email: string) => Promise<void>
  resetPassword: (token: string, password: string) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<ApiUser | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready'>('loading')

  useEffect(() => {
    let active = true

    getMe()
      .then((current) => {
        if (active) setUser(current)
      })
      .catch(() => {
        // A network blip should not strand the app on a spinner; treat it as
        // signed out and let the sign-in form surface any real error.
        if (active) setUser(null)
      })
      .finally(() => {
        if (active) setStatus('ready')
      })

    return () => {
      active = false
    }
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    setUser(await apiLogin(email, password))
  }, [])

  const register = useCallback(async (email: string, password: string) => {
    setUser(await apiRegister(email, password))
  }, [])

  const logout = useCallback(async () => {
    try {
      await apiLogout()
    } finally {
      // Even if the request failed, drop local auth state so the user is out.
      setUser(null)
    }
  }, [])

  const forgotPassword = useCallback(async (email: string) => {
    await apiForgotPassword(email)
  }, [])

  const resetPassword = useCallback(async (token: string, password: string) => {
    await apiResetPassword(token, password)
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({ user, status, login, register, logout, forgotPassword, resetPassword }),
    [user, status, login, register, logout, forgotPassword, resetPassword],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>')
  return context
}

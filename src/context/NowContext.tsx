import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'

const REFRESH_MS = 30_000

const NowContext = createContext<Date | null>(null)

/**
 * A shared clock for time-sensitive UI. The date advances on a 30s interval and
 * whenever the tab becomes visible/focused again, so overdue badges and the
 * header date stay current without a page reload.
 */
export function NowProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    function update() {
      setNow(new Date())
    }

    const interval = window.setInterval(update, REFRESH_MS)
    document.addEventListener('visibilitychange', update)
    window.addEventListener('focus', update)

    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', update)
      window.removeEventListener('focus', update)
    }
  }, [])

  return <NowContext.Provider value={now}>{children}</NowContext.Provider>
}

/** Falls back to the current moment when used outside a provider. */
export function useNow(): Date {
  return useContext(NowContext) ?? new Date()
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Theme } from '../types'

const THEME_KEY = 'todo-app.theme'
const THEME_COLORS: Record<Theme, string> = {
  light: '#f3f4f9',
  dark: '#0b0e16',
}

function storedTheme(): Theme | null {
  try {
    const stored = window.localStorage.getItem(THEME_KEY)
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // ignore blocked storage
  }
  return null
}

function systemTheme(): Theme {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function useTheme() {
  const hasChoice = useRef(false)
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = storedTheme()
    if (saved) {
      hasChoice.current = true
      return saved
    }
    // A system-derived theme is not a choice: don't write it to storage.
    return systemTheme()
  })

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme

    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', THEME_COLORS[theme])
  }, [theme])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)')
    if (!media) return

    const handleChange = (event: MediaQueryListEvent) => {
      if (!hasChoice.current) setTheme(event.matches ? 'dark' : 'light')
    }

    if (media.addEventListener) {
      media.addEventListener('change', handleChange)
      return () => media.removeEventListener('change', handleChange)
    }
    media.addListener(handleChange)
    return () => media.removeListener(handleChange)
  }, [])

  const toggleTheme = useCallback(() => {
    hasChoice.current = true
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try {
      window.localStorage.setItem(THEME_KEY, next)
    } catch {
      // ignore blocked storage
    }
  }, [theme])

  return { theme, toggleTheme }
}

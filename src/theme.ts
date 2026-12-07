import { useCallback, useState } from 'react'

export type Theme = 'light' | 'dark'
const COLORS: Record<Theme, string> = { dark: '#121318', light: '#f1f2fa' }

function apply(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', COLORS[theme])
}

/** Dark by default; the choice is remembered on this device. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light')
  const toggle = useCallback(() => {
    setTheme((t) => {
      const next = t === 'dark' ? 'light' : 'dark'
      apply(next)
      try { localStorage.setItem('theme', next) } catch { /* the choice just won't stick */ }
      return next
    })
  }, [])
  return { theme, toggle }
}

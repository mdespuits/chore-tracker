import { useCallback, useEffect, useState } from 'react'
import { dateKey, emptyState, parseState, startDay, type State } from './model'

const KEY = 'chore-tracker'

function load(): { state: State; error: string | null } {
  let text: string | null = null
  try {
    text = localStorage.getItem(KEY)
  } catch {
    return { state: emptyState(), error: 'This browser is blocking storage, so changes won’t be saved.' }
  }
  if (!text) return { state: emptyState(), error: null }
  try {
    return { state: parseState(text), error: null }
  } catch {
    // Set the unreadable copy aside rather than overwriting it.
    try { localStorage.setItem(`${KEY}-unreadable-${Date.now()}`, text) } catch { /* nothing else to try */ }
    return { state: emptyState(), error: 'Saved chores couldn’t be read. Import your latest export to restore them.' }
  }
}

export function useStore() {
  const [today, setToday] = useState(() => dateKey())
  const [init] = useState(load)
  const [state, setState] = useState(() => startDay(init.state, today))
  const [error, setError] = useState(init.error)

  const update = useCallback((fn: (s: State) => State) => setState(fn), [])

  useEffect(() => {
    try {
      // Skip no-op writes so two open tabs don't echo each other forever.
      const text = JSON.stringify(state)
      if (localStorage.getItem(KEY) !== text) localStorage.setItem(KEY, text)
    } catch {
      setError('Changes couldn’t be saved on this device. Export a copy now so you don’t lose them.')
    }
  }, [state])

  useEffect(() => {
    navigator.storage?.persist?.().catch(() => {})
    const tick = () => setToday(dateKey())
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || !e.newValue) return
      try { setState(parseState(e.newValue)) } catch { /* ignore a bad write */ }
    }
    const timer = setInterval(tick, 20_000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('storage', onStorage)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  // A board left open overnight rolls over to the new day by itself.
  useEffect(() => setState((s) => startDay(s, today)), [today])

  return { state, update, today, error, dismissError: () => setError(null) }
}

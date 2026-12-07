import { useCallback, useEffect, useRef, useState } from 'react'
import { dateKey, emptyState, parseState, revert, startDay, type State } from './model'

const KEY = 'chore-tracker'

export interface Undoable { label: string; before: State; after: State; id: number }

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
  const [undoable, setUndoable] = useState<Undoable | null>(null)
  // Changes are computed here, not in a setState updater, so a labelled change
  // can be captured exactly once for undo.
  const latest = useRef(state)
  const commit = useCallback((next: State) => { latest.current = next; setState(next) }, [])

  /** Applies a change. A label makes it undoable from the toast. */
  const update = useCallback((fn: (s: State) => State, label?: string) => {
    const before = latest.current
    const after = fn(before)
    if (after === before) return
    commit(after)
    if (label) setUndoable({ label, before, after, id: Date.now() })
  }, [commit])
  const undo = useCallback(() => {
    if (!undoable) return
    commit(revert(latest.current, undoable.before, undoable.after))
    setUndoable(null)
  }, [undoable, commit])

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
      try { commit(parseState(e.newValue)) } catch { /* ignore a bad write */ }
    }
    const timer = setInterval(tick, 20_000)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('storage', onStorage)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('storage', onStorage)
    }
  }, [commit])

  // A board left open overnight rolls over to the new day by itself.
  useEffect(() => commit(startDay(latest.current, today)), [today, commit])

  return {
    state, latest, update, today, error, dismissError: () => setError(null),
    undoable, undo, dismissUndo: () => setUndoable(null),
  }
}

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { mergeStates, type State } from './model'
import { deriveKeys, httpApi, HttpError, stableJson, syncOnce, type Keys } from './sync'

const CONFIG_KEY = 'chore-tracker-sync'
const POLL_MS = 60_000
const AFTER_EDIT_MS = 1_500

export type SyncStatus =
  | { kind: 'off' }
  | { kind: 'syncing' }
  | { kind: 'ok'; at: number }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }

function readCode(): string | null {
  try { return JSON.parse(localStorage.getItem(CONFIG_KEY) ?? 'null')?.code ?? null } catch { return null }
}
function writeCode(code: string | null) {
  try {
    if (code) localStorage.setItem(CONFIG_KEY, JSON.stringify({ code }))
    else localStorage.removeItem(CONFIG_KEY)
  } catch { /* storage problems are reported by the store */ }
}

function describe(e: unknown): SyncStatus {
  if (!navigator.onLine || e instanceof TypeError) return { kind: 'offline' }
  if (e instanceof HttpError) {
    return { kind: 'error', message: e.status === 429 ? 'Sync is busy. It will try again in a minute.' : 'The sync server isn’t responding. It will try again in a minute.' }
  }
  if (e instanceof DOMException && e.name === 'OperationError') {
    return { kind: 'error', message: 'The family’s data couldn’t be unlocked with this code.' }
  }
  return { kind: 'error', message: (e as Error).message }
}

export function useSync(opts: {
  state: State; latest: RefObject<State>; today: string
  update: (fn: (s: State) => State) => void
}) {
  const { state, latest, today, update } = opts
  const [code, setCodeState] = useState(readCode)
  const [status, setStatus] = useState<SyncStatus>(code ? { kind: 'syncing' } : { kind: 'off' })
  const keys = useRef<{ code: string; keys: Promise<Keys> } | null>(null)
  const running = useRef(false)
  const again = useRef(false)
  const synced = useRef<State | null>(null)
  const todayRef = useRef(today)
  todayRef.current = today

  const run = useCallback(async () => {
    const current = readCode()
    if (!current) return
    if (running.current) { again.current = true; return }
    running.current = true
    setStatus({ kind: 'syncing' })
    try {
      do {
        again.current = false
        if (keys.current?.code !== current) keys.current = { code: current, keys: deriveKeys(current) }
        await syncOnce({
          keys: await keys.current.keys, api: httpApi, today: todayRef.current,
          local: () => latest.current,
          apply: (remote) => update((s) => {
            const merged = mergeStates(s, remote, todayRef.current)
            // Keep the same object when nothing changed, so it doesn't look like an edit.
            return stableJson(merged) === stableJson(s) ? s : merged
          }),
        })
        synced.current = latest.current
      } while (again.current)
      // The code may have been turned off while this round was in flight.
      setStatus(readCode() ? { kind: 'ok', at: Date.now() } : { kind: 'off' })
    } catch (e) {
      setStatus(describe(e))
    } finally {
      running.current = false
    }
  }, [latest, update])

  // Sync on open, when the code changes, every minute while visible, and when back online.
  useEffect(() => {
    if (!code) { setStatus({ kind: 'off' }); return }
    run()
    const poll = setInterval(() => { if (document.visibilityState === 'visible') run() }, POLL_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') run() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', run)
    return () => {
      clearInterval(poll)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', run)
    }
  }, [code, run])

  // Shortly after each edit.
  useEffect(() => {
    if (!code || state === synced.current) return
    const t = setTimeout(run, AFTER_EDIT_MS)
    return () => clearTimeout(t)
  }, [code, state, run])

  const setCode = useCallback((next: string | null) => {
    writeCode(next)
    synced.current = null
    setCodeState(next)
  }, [])

  return { code, status, setCode, syncNow: run }
}

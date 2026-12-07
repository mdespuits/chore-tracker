import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowDownUp, Bookmark, CalendarDays, ChevronLeft, ChevronRight, LayoutGrid, ListChecks,
  Moon, Share, Smartphone, Sun, X,
} from 'lucide-react'
import * as m from './model'
import { useStore, type Undoable } from './store'
import { useTheme } from './theme'
import { AddPerson } from './AddPerson'
import { Board } from './Board'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Progress } from '@/components/ui/progress'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { PersonAvatar, tally, tint } from '@/components/person'
import { StatusDot, SyncPanel, statusText } from './SyncPanel'
import { normalizeCode } from './sync'
import { useSync } from './useSync'

const fmt = (d: string, o: Intl.DateTimeFormatOptions) => m.parseDate(d).toLocaleDateString(undefined, o)

export function App() {
  const { state, latest, update, today, error, dismissError, undoable, undo, dismissUndo } = useStore()
  const sync = useSync({ state, latest, today, update })
  const [syncOpen, setSyncOpen] = useState(false)
  const [invite, setInvite] = useState<string | null>(null)
  const { theme, toggle: toggleTheme } = useTheme()
  // null follows today, including across midnight.
  const [picked, setPicked] = useState<string | null>(null)
  const [view, setView] = useState<'board' | 'history'>('board')
  const [showSaved, setShowSaved] = useState(false)
  const [adding, setAdding] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const date = picked && picked < today ? picked : today
  const go = (d: string) => setPicked(d >= today ? null : d)
  const board = view === 'board'
  const [showInstallTip, hideInstallTip] = useInstallTip()

  // A scanned QR code opens the app at #join=CODE. The hash never reaches the server.
  useEffect(() => {
    const read = () => {
      const code = normalizeCode(new URLSearchParams(location.hash.slice(1)).get('join') ?? '')
      if (!code) return
      history.replaceState(null, '', location.pathname + location.search)
      if (code !== sync.code) setInvite(code)
    }
    read()
    window.addEventListener('hashchange', read)
    return () => window.removeEventListener('hashchange', read)
  }, [sync.code])

  const makeFile = () =>
    new File([JSON.stringify(state)], `chores-${today}.json`, { type: 'application/json' })

  async function exportFile() {
    const file = makeFile()
    // On phones the share sheet (AirDrop, Messages, Files) beats a hidden download.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return } catch (e) {
        if ((e as Error).name === 'AbortError') return
      }
    }
    const url = URL.createObjectURL(file)
    const a = document.createElement('a')
    a.href = url
    a.download = file.name
    document.body.append(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    setSyncOpen(false)
    setNote(`Exported ${file.name}.`)
  }

  async function importFile(file: File) {
    try {
      const incoming = m.parseState(await file.text())
      const n = m.recordedDates(incoming).length
      setSyncOpen(false)
      update((s) => m.mergeStates(s, incoming, today), `Imported ${n} ${n === 1 ? 'day' : 'days'}`)
      setNote(null)
    } catch (e) {
      setNote((e as Error).message)
    }
  }

  const nav = [
    { label: 'Board', icon: <LayoutGrid />, active: board, onClick: () => setView('board') },
    { label: 'History', icon: <CalendarDays />, active: !board, onClick: () => setView('history') },
  ]
  const savedToggle = {
    label: 'Saved chores', icon: <Bookmark />, active: board && showSaved,
    onClick: () => { setView('board'); setShowSaved(!(board && showSaved)) },
  }
  const themeToggle = {
    label: theme === 'dark' ? 'Light mode' : 'Dark mode', icon: theme === 'dark' ? <Sun /> : <Moon />, active: false, onClick: toggleTheme,
  }

  return (
    <TooltipProvider delayDuration={300}>
      {/* Icon rail, tablet and up. It stays dark in both themes. */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-20 flex-col items-center gap-2 bg-sidebar pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5 md:flex">
        <Logo className="mb-8" />
        <nav aria-label="Views" className="flex flex-col gap-2">
          {nav.map((n) => <RailButton key={n.label} {...n} pressed={undefined} />)}
          <RailButton {...savedToggle} pressed={savedToggle.active} className="xl:hidden" />
        </nav>
        <RailButton {...themeToggle} className="mt-auto" />
      </aside>

      <div className="pt-[env(safe-area-inset-top)] pb-24 md:pb-0 md:pl-20">
        <div className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6 sm:py-7 lg:px-8">
          <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
            <div className="flex min-w-0 items-center gap-3">
              <Logo className="md:hidden" />
              <div className="min-w-0">
                <p className="truncate text-sm text-muted-foreground">
                  {board
                    ? fmt(date, { weekday: 'long', month: 'long', day: 'numeric', year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })
                    : 'Every day with chores'}
                </p>
                <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                  {board ? (date === today ? 'Today' : fmt(date, { weekday: 'long' })) : 'History'}
                </h1>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {board && date !== today && <Button variant="secondary" size="lg" onClick={() => go(today)}>Back to today</Button>}
              {board && <AddPerson state={state} update={update} open={adding} setOpen={setAdding} />}
              <Button variant="outline" size="lg" onClick={() => setSyncOpen(true)} aria-label={`Sync and backup: ${statusText(sync.status)}`}>
                <ArrowDownUp />Sync<StatusDot status={sync.status} className="ml-0.5" />
              </Button>
              <input
                ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="Import file"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importFile(f) }}
              />
            </div>
          </header>

          {board && <WeekStrip state={state} date={date} today={today} go={go} />}

          <div className="mt-5 flex flex-col gap-3 empty:hidden">
            {error && <Notice text={error} onClose={dismissError} destructive />}
            {note && <Notice text={note} onClose={() => setNote(null)} />}
            {invite && (
              <Alert role="alertdialog" aria-label="Join family sync" className="rounded-xl px-4 py-3">
                <ArrowDownUp />
                <AlertTitle>{sync.code ? 'Switch to a different family?' : 'Join your family’s sync?'}</AlertTitle>
                <AlertDescription className="text-pretty">
                  <p className="mb-3!">
                    {sync.code
                      ? 'This link is for a different family code. Chores on this device will be combined with that family’s.'
                      : 'This device will stay up to date with the rest of the family. Chores already here are combined with the family’s, never erased.'}
                  </p>
                  <div className="flex gap-2">
                    <Button onClick={() => { sync.setCode(invite); setInvite(null); setSyncOpen(true) }}>Join</Button>
                    <Button variant="ghost" onClick={() => setInvite(null)}>Not now</Button>
                  </div>
                </AlertDescription>
              </Alert>
            )}
            {showInstallTip && <InstallTip exportFile={exportFile} onClose={hideInstallTip} />}
          </div>

          <main className="mt-6">
            {board
              ? <Board key={date} state={state} date={date} today={today} update={update} showSaved={showSaved} />
              : <History state={state} today={today} open={(d) => { go(d); setView('board') }} />}
          </main>
        </div>
      </div>

      {/* Bottom tab bar on phones. */}
      <nav
        aria-label="Views"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg md:hidden"
      >
        {[...nav, savedToggle, themeToggle].map((n) => (
          <button
            key={n.label} onClick={n.onClick}
            aria-current={n !== savedToggle && n.active ? 'page' : undefined}
            aria-pressed={n === savedToggle ? savedToggle.active : undefined}
            className={cn(
              'flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium text-muted-foreground [&_svg]:size-5',
              n.active && 'text-primary',
            )}
          >
            {n.icon}{n === themeToggle ? 'Theme' : n.label}
          </button>
        ))}
      </nav>

      <SyncPanel
        open={syncOpen} setOpen={setSyncOpen} code={sync.code} status={sync.status}
        setCode={sync.setCode} syncNow={sync.syncNow} exportFile={exportFile} importFile={() => fileInput.current?.click()}
      />

      {undoable && <UndoToast key={undoable.id} undoable={undoable} undo={undo} dismiss={dismissUndo} />}
    </TooltipProvider>
  )
}

function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30', className)}>
      <ListChecks className="size-6" aria-label="Chore board" />
    </span>
  )
}

function RailButton({ label, icon, active, pressed, onClick, className }: {
  label: string; icon: ReactNode; active?: boolean; pressed?: boolean; onClick: () => void; className?: string
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          aria-label={label} onClick={onClick}
          aria-current={active && pressed === undefined ? 'page' : undefined} aria-pressed={pressed}
          className={cn(
            'grid size-12 place-items-center rounded-2xl text-sidebar-foreground transition-colors outline-none hover:bg-white/8 hover:text-white focus-visible:ring-3 focus-visible:ring-ring/60 [&_svg]:size-5',
            active && 'bg-primary text-primary-foreground shadow-lg shadow-primary/30 hover:bg-primary hover:text-primary-foreground',
            className,
          )}
        >{icon}</button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

/** Seven days around the one shown, never past today. */
function WeekStrip({ state, date, today, go }: { state: m.State; date: string; today: string; go: (d: string) => void }) {
  const start = [m.addDays(date, -3), m.addDays(today, -6)].sort()[0]
  const days = Array.from({ length: 7 }, (_, i) => m.addDays(start, i))
  return (
    <div className="mt-6 flex items-center gap-1 sm:gap-2">
      <Button variant="ghost" size="icon" aria-label="Back a week" onClick={() => go(m.addDays(date, -7))}><ChevronLeft /></Button>
      <ol className="grid flex-1 grid-cols-7 gap-1 sm:gap-2">
        {days.map((d) => {
          const t = tally(m.dayEntries(state, d))
          const on = d === date
          return (
            <li key={d}>
              <button
                onClick={() => go(d)} aria-current={on ? 'date' : undefined}
                aria-label={`${fmt(d, { weekday: 'long', month: 'long', day: 'numeric' })}${t.total ? `, ${t.done} of ${t.total} done` : ''}`}
                className={cn(
                  'flex w-full flex-col items-center gap-0.5 rounded-2xl border bg-card px-1 py-2 transition-colors outline-none hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50 sm:py-2.5',
                  on && 'border-primary bg-primary text-primary-foreground shadow-lg shadow-primary/25',
                )}
              >
                <span className={cn('text-[10px] font-medium tracking-wide uppercase sm:text-xs', !on && 'text-muted-foreground')}>
                  {d === today ? 'Today' : fmt(d, { weekday: 'short' })}
                </span>
                <span className="text-lg leading-tight font-bold tabular-nums sm:text-xl">{m.parseDate(d).getDate()}</span>
                <span
                  aria-hidden="true"
                  className={cn('mt-1 h-1 w-6 overflow-hidden rounded-full sm:w-8', !t.total ? 'opacity-0' : on ? 'bg-white/30' : 'bg-muted')}
                >
                  <span
                    className={cn('block h-full rounded-full', on ? 'bg-white' : t.pct === 100 ? 'bg-success' : 'bg-primary')}
                    style={{ width: `${t.pct}%` }}
                  />
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      <Button
        variant="ghost" size="icon" aria-label="Forward a week" disabled={date === today}
        onClick={() => go([m.addDays(date, 7), today].sort()[0])}
      ><ChevronRight /></Button>
    </div>
  )
}

const TIP_KEY = 'install-tip-dismissed'

/**
 * Safari on iPhone and iPad clears a site's storage after about a week without a
 * visit, but not for apps added to the Home Screen. Only iOS Safari has
 * `navigator.standalone`, and it's false until the app is opened from the Home Screen.
 */
function useInstallTip(): [boolean, () => void] {
  const [show, setShow] = useState(() => {
    if ((navigator as { standalone?: boolean }).standalone !== false) return false
    try { return !localStorage.getItem(TIP_KEY) } catch { return true }
  })
  const hide = () => {
    setShow(false)
    try { localStorage.setItem(TIP_KEY, '1') } catch { /* it just shows again next time */ }
  }
  return [show, hide]
}

function InstallTip({ exportFile, onClose }: { exportFile: () => void; onClose: () => void }) {
  return (
    <Alert role="status" className="rounded-xl px-4 py-3">
      <Smartphone />
      <AlertTitle>Add this to your Home Screen</AlertTitle>
      <AlertDescription className="text-pretty">
        <p className="mb-2!">Safari deletes a site’s saved data after about a week without a visit. The Home Screen app keeps it, and works offline.</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-foreground">
          <li><Button variant="link" className="h-auto p-0 align-baseline" onClick={exportFile}>Export your chores</Button> (skip this if the board is empty or you use Sync).</li>
          <li>Tap <Share className="inline size-4 align-[-3px]" aria-label="Share" />, then <strong className="font-medium">Add to Home Screen</strong>.</li>
          <li>Open the new app and tap <strong className="font-medium">Sync</strong>, then join with your family code or <strong className="font-medium">Import a file</strong>, to bring your chores over. It starts out empty.</li>
        </ol>
      </AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Don’t show this again"><X /></Button>
      </AlertAction>
    </Alert>
  )
}

function Notice({ text, onClose, destructive }: { text: string; onClose: () => void; destructive?: boolean }) {
  return (
    <Alert variant={destructive ? 'destructive' : 'default'} role="status" className="rounded-xl px-4 py-3">
      <AlertDescription className={cn('pr-8', !destructive && 'text-foreground')}>{text}</AlertDescription>
      <AlertAction>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Dismiss"><X /></Button>
      </AlertAction>
    </Alert>
  )
}

const UNDO_MS = 8000

function UndoToast({ undoable, undo, dismiss }: { undoable: Undoable; undo: () => void; dismiss: () => void }) {
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused) return
    const t = setTimeout(dismiss, UNDO_MS)
    return () => clearTimeout(t)
  }, [paused, dismiss])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLInputElement && e.target.type !== 'checkbox'
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault()
        undo()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo])
  return (
    <div
      role="status"
      className="fixed inset-x-4 bottom-20 z-40 flex items-center gap-2 rounded-xl border bg-popover py-2 pr-2 pl-4 text-sm text-popover-foreground shadow-xl animate-in fade-in-0 slide-in-from-bottom-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:min-w-80"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
    >
      <span className="min-w-0 flex-1">{undoable.label}</span>
      <Button size="sm" variant="secondary" onClick={undo}>Undo</Button>
      <Button variant="ghost" size="icon-sm" onClick={dismiss} aria-label="Dismiss"><X /></Button>
    </div>
  )
}

function History({ state, today, open }: { state: m.State; today: string; open: (d: string) => void }) {
  const [limit, setLimit] = useState(60)
  const dates = m.recordedDates(state).filter((d) => d <= today)
  if (!dates.length) {
    return (
      <div className="max-w-lg rounded-2xl border bg-card p-8">
        <CalendarDays className="mb-4 size-8 text-primary" />
        <p className="font-semibold">No history yet</p>
        <p className="text-muted-foreground">Days with chores will show up here.</p>
      </div>
    )
  }
  return (
    <div className="max-w-5xl">
      <ul className="flex flex-col gap-3">
        {dates.slice(0, limit).map((d) => {
          const entries = m.dayEntries(state, d)
          const all = tally(entries)
          return (
            <li key={d}>
              <button
                onClick={() => open(d)}
                className="group flex w-full flex-col gap-4 rounded-2xl border bg-card p-4 text-left transition-colors outline-none hover:border-primary/50 focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-row sm:items-center sm:gap-6 sm:px-5"
              >
                <div className="sm:w-44 sm:shrink-0">
                  <p className="font-semibold">
                    {d === today ? 'Today' : fmt(d, { weekday: 'short', month: 'short', day: 'numeric', year: d.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <Progress value={all.pct} aria-hidden="true" className="h-1.5 w-20 bg-muted" indicatorClassName={all.pct === 100 ? 'bg-success' : undefined} />
                    <span className="text-xs text-muted-foreground tabular-nums">{all.done}/{all.total}</span>
                  </div>
                </div>
                <div className="flex flex-1 flex-wrap gap-x-6 gap-y-3">
                  {m.peopleOn(state, d).map((p) => {
                    const t = tally(entries.filter((e) => e.personId === p.id))
                    if (!t.total) return null
                    return (
                      <span key={p.id} className="flex items-center gap-2 text-sm" style={tint(p.color)}>
                        <PersonAvatar person={p} className="size-7 text-xs ring-1" />
                        <span className="font-medium">{p.name}</span>
                        <span className={cn('tabular-nums', t.pct === 100 ? 'text-success' : 'text-muted-foreground')}>{t.done}/{t.total}</span>
                      </span>
                    )
                  })}
                </div>
                <ChevronRight className="hidden size-5 text-muted-foreground transition-transform group-hover:translate-x-0.5 sm:block" />
              </button>
            </li>
          )
        })}
      </ul>
      {dates.length > limit && <Button variant="outline" className="mt-4" onClick={() => setLimit(limit + 60)}>Show older days</Button>}
    </div>
  )
}

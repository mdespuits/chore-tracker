import { useRef, useState, type CSSProperties } from 'react'
import * as m from './model'
import { useStore } from './store'
import { Board } from './Board'
import { Icon } from './Icon'

const fmt = (d: string, o: Intl.DateTimeFormatOptions) => m.parseDate(d).toLocaleDateString(undefined, o)

export function App() {
  const { state, update, today, error, dismissError } = useStore()
  // null follows today, including across midnight.
  const [picked, setPicked] = useState<string | null>(null)
  const [view, setView] = useState<'board' | 'history'>('board')
  const [showSaved, setShowSaved] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const date = picked && picked < today ? picked : today
  const go = (d: string) => setPicked(d >= today ? null : d)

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
    setNote(`Exported ${file.name}. Import it on your other device to sync.`)
  }

  async function importFile(file: File) {
    try {
      const incoming = m.parseState(await file.text())
      update((s) => m.mergeStates(s, incoming, today))
      const n = m.recordedDates(incoming).length
      setNote(`Imported ${n} ${n === 1 ? 'day' : 'days'} and merged with what was here.`)
    } catch (e) {
      setNote((e as Error).message)
    }
  }

  return (
    <div className="app">
      <header className="top">
        {view === 'board' ? (
          <div className="day">
            <button className="quiet strong" onClick={() => go(m.addDays(date, -1))} aria-label="Previous day"><Icon name="left" /></button>
            <h1>
              <span>{date === today ? 'Today' : fmt(date, { weekday: 'long' })}</span>
              <small>{fmt(date, { weekday: date === today ? 'long' : undefined, month: 'long', day: 'numeric', year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}</small>
            </h1>
            <button className="quiet strong" onClick={() => go(m.addDays(date, 1))} disabled={date === today} aria-label="Next day"><Icon name="right" /></button>
            {date !== today && <button onClick={() => go(today)}>Back to today</button>}
          </div>
        ) : <div className="day"><h1><span>History</span></h1></div>}
        <nav>
          {view === 'board' && <button aria-pressed={showSaved} onClick={() => setShowSaved(!showSaved)}>Saved chores</button>}
          <button onClick={() => setView(view === 'board' ? 'history' : 'board')}>{view === 'board' ? 'History' : 'Back to board'}</button>
          <button onClick={() => fileInput.current?.click()}>Import</button>
          <button onClick={exportFile}>Export</button>
          <input
            ref={fileInput} type="file" accept=".json,application/json" hidden aria-label="Import file"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) importFile(f) }}
          />
        </nav>
      </header>
      {error && <Banner text={error} onClose={dismissError} />}
      {note && <Banner text={note} onClose={() => setNote(null)} />}
      <main>
        {view === 'board'
          ? <Board key={date} state={state} date={date} today={today} update={update} showSaved={showSaved} />
          : <History state={state} today={today} open={(d) => { go(d); setView('board') }} />}
      </main>
    </div>
  )
}

function Banner({ text, onClose }: { text: string; onClose: () => void }) {
  return (
    <div className="banner" role="status">
      <span>{text}</span>
      <button className="quiet" onClick={onClose} aria-label="Dismiss"><Icon name="x" /></button>
    </div>
  )
}

function History({ state, today, open }: { state: m.State; today: string; open: (d: string) => void }) {
  const [limit, setLimit] = useState(60)
  const dates = m.recordedDates(state).filter((d) => d <= today)
  if (!dates.length) return <p className="empty">Days with chores will show up here.</p>
  return (
    <div className="history">
      <ul>
        {dates.slice(0, limit).map((d) => {
          const entries = m.dayEntries(state, d)
          return (
            <li key={d}>
              <button onClick={() => open(d)}>
                <span className="when">{d === today ? 'Today' : fmt(d, { weekday: 'short', month: 'short', day: 'numeric', year: d.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric' })}</span>
                <span className="scores">
                  {m.peopleOn(state, d).map((p) => {
                    const mine = entries.filter((e) => e.personId === p.id)
                    if (!mine.length) return null
                    return (
                      <span key={p.id} className="score" style={{ '--tint': `var(--p${p.color})` } as CSSProperties}>
                        <i />{p.name} {mine.filter((e) => e.done).length}/{mine.length}
                      </span>
                    )
                  })}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {dates.length > limit && <button onClick={() => setLimit(limit + 60)}>Show older days</button>}
    </div>
  )
}

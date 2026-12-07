import { useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import {
  DndContext, DragOverlay, MouseSensor, pointerWithin, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragOverEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import * as m from './model'
import { Icon } from './Icon'

type Update = (fn: (s: m.State) => m.State, label?: string) => void
interface Props { state: m.State; date: string; today: string; update: Update; showSaved: boolean }

// What's under the pointer wins, cards before columns.
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const cards = hits.filter((h) => !String(h.id).startsWith('col:'))
  return cards.length ? cards : hits
}

export function Board({ state, date, today, update, showSaved }: Props) {
  const [activeId, setActiveId] = useState<string | null>(null)
  // While dragging, the entry is previewed in place without touching saved data.
  const [preview, setPreview] = useState<{ personId: string; index: number } | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }),
  )

  const fromSaved = activeId?.startsWith('saved:') ?? false
  const shown = activeId && preview && !fromSaved
    ? m.moveEntry(state, date, activeId, preview.personId, preview.index)
    : state
  const entries = m.dayEntries(shown, date)
  const people = m.peopleOn(state, date)
  const nameOf = (id: string) => state.chores[id]?.name ?? 'Unknown chore'
  const label = (id: string | number) => {
    const s = String(id)
    if (s.startsWith('saved:')) return nameOf(s.slice(6))
    if (s.startsWith('col:')) return `${state.people[s.slice(4)]?.name}’s list`
    const e = state.days[date]?.[s]
    return e ? nameOf(e.choreId) : 'chore'
  }

  function target(e: DragOverEvent | DragEndEvent) {
    if (!e.over) return null
    const overId = String(e.over.id), id = String(e.active.id)
    if (overId.startsWith('col:')) {
      const personId = overId.slice(4)
      // Hovering blank space in the list it's already previewed in: leave it be.
      if (preview?.personId === personId) return preview
      if (!preview && state.days[date]?.[id]?.personId === personId) return null
      return { personId, index: entries.filter((x) => x.personId === personId && x.id !== id).length }
    }
    if (overId === id) return preview
    const over = entries.find((x) => x.id === overId)
    if (!over) return null
    const list = entries.filter((x) => x.personId === over.personId)
    const overIndex = list.findIndex((x) => x.id === overId)
    // Within a list, taking the hovered card's index moves past it in either direction.
    if (list.some((x) => x.id === id)) return { personId: over.personId, index: overIndex }
    const r = e.active.rect.current.translated
    const below = !!r && r.top + r.height / 2 > e.over.rect.top + e.over.rect.height / 2
    return { personId: over.personId, index: overIndex + (below ? 1 : 0) }
  }
  function onDragOver(e: DragOverEvent) {
    const id = String(e.active.id)
    if (id.startsWith('saved:')) return
    const t = target(e)
    const current = entries.find((x) => x.id === id)
    // Same-list reordering is animated by the sortable context; only preview list changes.
    if (t && current && current.personId !== t.personId) setPreview(t)
  }
  function onDragEnd(e: DragEndEvent) {
    const id = String(e.active.id)
    const t = target(e)
    if (t && e.over) {
      const to = state.people[t.personId].name
      if (id.startsWith('saved:')) {
        update((s) => m.addEntry(s, date, t.personId, id.slice(6), t.index), `Added ${label(id)} to ${to}`)
      } else {
        // Only moves to someone else are worth undoing; reordering is easy to redo by hand.
        const moved = state.days[date]?.[id]?.personId !== t.personId
        update((s) => m.moveEntry(s, date, id, t.personId, t.index), moved ? `Moved ${label(id)} to ${to}` : undefined)
      }
    }
    reset()
  }
  /** Arrow keys on a card's handle: up/down reorders, left/right changes person. */
  function nudge(entry: m.Entry, key: string) {
    const list = entries.filter((e) => e.personId === entry.personId)
    const i = list.findIndex((e) => e.id === entry.id)
    const vertical = { ArrowUp: -1, ArrowDown: 1 }[key]
    const across = { ArrowLeft: -1, ArrowRight: 1 }[key]
    const move = (to: string, index: number) => flushSync(() => update(
      (s) => m.moveEntry(s, date, entry.id, to, index),
      to === entry.personId ? undefined : `Moved ${nameOf(entry.choreId)} to ${state.people[to].name}`,
    ))
    if (vertical && list[i + vertical]) move(entry.personId, i + vertical)
    const person = across && people[people.findIndex((p) => p.id === entry.personId) + across]
    if (person) move(person.id, i)
    // The card remounts when it changes list, so put focus back on its handle.
    document.getElementById(`grip-${entry.id}`)?.focus()
  }
  const reset = () => { setActiveId(null); setPreview(null) }

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up ${label(active.id)}.`,
    onDragOver: ({ active, over }) => over ? `${label(active.id)} is over ${label(over.id)}.` : undefined,
    onDragEnd: ({ active, over }) => over ? `Dropped ${label(active.id)}.` : `${label(active.id)} was not moved.`,
    onDragCancel: ({ active }) => `Cancelled. ${label(active.id)} was not moved.`,
  }

  return (
    <DndContext
      sensors={sensors} collisionDetection={collide} accessibility={{ announcements, screenReaderInstructions: { draggable: '' } }}
      onDragStart={(e) => setActiveId(String(e.active.id))}
      onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={reset}
    >
      <div className={showSaved ? 'workspace with-saved' : 'workspace'}>
        <div className="board">
          {people.map((p) => (
            <Column
              key={p.id} person={p} state={state} date={date} today={today} update={update}
              entries={entries.filter((e) => e.personId === p.id)} nameOf={nameOf} nudge={nudge}
            />
          ))}
          <AddPerson update={update} first={people.length === 0} taken={people.filter((p) => !p.deleted).map((p) => p.name)} />
        </div>
        {showSaved && <SavedChores state={state} today={today} update={update} />}
      </div>
      <DragOverlay dropAnimation={null}>
        {activeId && <div className="card lifted"><span className="chore-name">{label(activeId)}</span></div>}
      </DragOverlay>
    </DndContext>
  )
}

const tint = (color: number) => ({ '--tint': `var(--p${color})` }) as CSSProperties

function Column({ person, state, date, today, update, entries, nameOf, nudge }: {
  person: m.Person; state: m.State; date: string; today: string; update: Update
  entries: m.Entry[]; nameOf: (id: string) => string; nudge: (e: m.Entry, key: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${person.id}` })
  const done = entries.filter((e) => e.done).length
  const remove = () => {
    update((s) => m.removePerson(s, person.id, today), `Removed ${person.name}`)
  }
  return (
    <section ref={setNodeRef} className={isOver ? 'column over' : 'column'} style={tint(person.color)} aria-label={person.name}>
      <header>
        <div className="magnet">
          <NameField
            value={person.name} label={`Rename ${person.name}`} disabled={!!person.deleted}
            onSave={(n) => update((s) => m.renamePerson(s, person.id, n))}
          />
        </div>
        <span className="tally">{entries.length ? (done === entries.length ? 'All done' : `${done} of ${entries.length}`) : ''}</span>
        {!person.deleted && (
          <button className="quiet" onClick={remove} aria-label={`Remove ${person.name}`}><Icon name="x" /></button>
        )}
      </header>
      <SortableContext items={entries.map((e) => e.id)} strategy={verticalListSortingStrategy}>
        <ul>
          {entries.map((e) => <Card key={e.id} entry={e} name={nameOf(e.choreId)} saved={!!state.chores[e.choreId]?.saved} date={date} update={update} nudge={nudge} />)}
        </ul>
      </SortableContext>
      {!person.deleted && (
        <AddChore state={state} person={person} onAdd={(n) => update((s) => m.addChoreByName(s, date, person.id, n))} />
      )}
    </section>
  )
}

function Card({ entry, name, saved, date, update, nudge }: {
  entry: m.Entry; name: string; saved: boolean; date: string; update: Update; nudge: (e: m.Entry, key: string) => void
}) {
  const { setNodeRef, listeners, transform, transition, isDragging } =
    useSortable({ id: entry.id })
  return (
    <li
      ref={setNodeRef} {...listeners}
      className={`card${entry.done ? ' done' : ''}${isDragging ? ' ghost' : ''}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        id={`grip-${entry.id}`} className="grip" aria-label={`Move ${name}. Use the arrow keys.`}
        onKeyDown={(e) => { if (e.key.startsWith('Arrow')) { e.preventDefault(); nudge(entry, e.key) } }}
      ><Icon name="grip" /></button>
      <label>
        <input type="checkbox" checked={entry.done} onChange={() => update((s) => m.toggleEntry(s, date, entry.id))} />
        <span className="box"><Icon name="check" /></span>
        <span className="chore-name">{name}</span>
      </label>
      {!saved && (
        <button
          className="quiet save" title="Save for reuse" aria-label={`Save ${name} for reuse`}
          onClick={() => update((s) => m.setSaved(s, entry.choreId, true))}
        ><Icon name="bookmark" /></button>
      )}
      <button className="quiet" onClick={() => update((s) => m.removeEntry(s, date, entry.id), `Removed ${name}`)} aria-label={`Remove ${name}`}>
        <Icon name="x" />
      </button>
    </li>
  )
}

function AddChore({ state, person, onAdd }: { state: m.State; person: m.Person; onAdd: (name: string) => void }) {
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [pick, setPick] = useState(-1)
  const q = text.trim().toLocaleLowerCase()
  const matches = m.savedChores(state).filter((c) => c.name.toLocaleLowerCase().includes(q)).slice(0, 6)
  const listId = `saved-for-${person.id}`
  const add = (name: string) => { onAdd(name); setText(''); setPick(-1) }
  return (
    <form
      className="add"
      onSubmit={(e) => { e.preventDefault(); add(open && matches[pick] ? matches[pick].name : text) }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setPick(-1) } }}
    >
      <input
        value={text} maxLength={80} placeholder="Add a chore" aria-label={`Add a chore for ${person.name}`}
        role="combobox" aria-expanded={open && matches.length > 0} aria-controls={listId} autoComplete="off"
        aria-activedescendant={open && matches[pick] ? `${listId}-${pick}` : undefined}
        onFocus={() => setOpen(true)}
        onChange={(e) => { setText(e.target.value); setOpen(true); setPick(-1) }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { setOpen(false); setPick(-1) }
          if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault(); setOpen(true)
            const n = matches.length + 1
            setPick(((pick + 1 + (e.key === 'ArrowDown' ? 1 : -1) + n) % n) - 1)
          }
        }}
      />
      <button className="quiet strong" disabled={!text.trim() && pick < 0} aria-label={`Add chore to ${person.name}`}><Icon name="plus" /></button>
      {open && matches.length > 0 && (
        <ul className="menu" role="listbox" id={listId} aria-label="Saved chores">
          {matches.map((c, i) => (
            <li
              key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === pick}
              onMouseDown={(e) => e.preventDefault()} onClick={() => add(c.name)}
            >{c.name}</li>
          ))}
        </ul>
      )}
    </form>
  )
}

function AddPerson({ update, first, taken }: { update: Update; first: boolean; taken: string[] }) {
  const [name, setName] = useState('')
  const dup = taken.some((t) => t.toLocaleLowerCase() === name.trim().toLocaleLowerCase())
  return (
    <form
      className={first ? 'add-person first' : 'add-person'}
      onSubmit={(e) => { e.preventDefault(); if (!dup) { update((s) => m.addPerson(s, name)); setName('') } }}
    >
      {first && <><h2>Who’s in the family?</h2><p>Add each person, then give them chores. Already set up on another device? Import its export instead.</p></>}
      <div className="row">
        <input value={name} maxLength={80} placeholder="Name" aria-label="New person’s name" onChange={(e) => setName(e.target.value)} />
        <button className="solid" disabled={!name.trim() || dup}>Add person</button>
      </div>
      {dup && <p role="status">{name.trim()} is already on the board.</p>}
    </form>
  )
}

/** Text that edits in place: saves on Enter or blur, reverts on Escape. */
function NameField({ value, label, onSave, disabled }: {
  value: string; label: string; onSave: (v: string) => void; disabled?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className="name" value={draft ?? value} aria-label={label} maxLength={80} disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== null) onSave(draft); setDraft(null) }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setDraft(null)
      }}
    />
  )
}

function SavedChores({ state, today, update }: { state: m.State; today: string; update: Update }) {
  const [name, setName] = useState('')
  const chores = m.savedChores(state)
  const candidates = m.saveCandidates(state, today)
  return (
    <aside className="saved" aria-label="Saved chores">
      <h2>Saved chores</h2>
      <p>{chores.length
        ? 'Suggested when adding chores. Drag one onto a person, or click a name to rename it.'
        : 'Save chores you’ll reuse, and they’ll be suggested whenever you add one.'}</p>
      <ul>{chores.map((c) => <SavedRow key={c.id} chore={c} update={update} />)}</ul>
      <form className="add" onSubmit={(e) => { e.preventDefault(); update((s) => m.ensureChore(s, name, true)[0]); setName('') }}>
        <input value={name} maxLength={80} placeholder="Save a new chore" aria-label="Save a new chore" onChange={(e) => setName(e.target.value)} />
        <button className="quiet strong" disabled={!name.trim()} aria-label="Save chore"><Icon name="plus" /></button>
      </form>
      {candidates.length > 0 && (
        <section className="candidates" aria-label="Not saved yet">
          <h3>Not saved yet</h3>
          <p>One-off chores from the last 30 days.</p>
          <ul>
            {candidates.map(({ chore, days }) => (
              <li key={chore.id}>
                <span className="chore-name">{chore.name}</span>
                <span className="uses">{days === 1 ? '1 day' : `${days} days`}</span>
                <button className="small" onClick={() => update((s) => m.setSaved(s, chore.id, true))} aria-label={`Save ${chore.name}`}>Save</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  )
}

function SavedRow({ chore, update }: { chore: m.Chore; update: Update }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `saved:${chore.id}` })
  const remove = () => update((s) => m.setSaved(s, chore.id, false), `Removed ${chore.name} from saved chores`)
  return (
    <li ref={setNodeRef} {...listeners} className={isDragging ? 'card ghost' : 'card'}>
      <span className="grip"><Icon name="grip" /></span>
      <NameField value={chore.name} label={`Rename ${chore.name}`} onSave={(n) => update((s) => m.renameChore(s, chore.id, n))} />
      <button className="quiet" onClick={remove} aria-label={`Remove ${chore.name} from saved chores`}><Icon name="x" /></button>
    </li>
  )
}

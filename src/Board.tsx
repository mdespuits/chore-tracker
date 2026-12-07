import { useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  DndContext, DragOverlay, MouseSensor, pointerWithin, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragOverEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Bookmark, GripVertical, MoreHorizontal, Pencil, Plus, UserMinus, Users, X } from 'lucide-react'
import * as m from './model'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { PersonAvatar, tally, tint } from '@/components/person'
import { AddPersonForm } from './AddPerson'

type Update = (fn: (s: m.State) => m.State, label?: string) => void
interface Props { state: m.State; date: string; today: string; update: Update; showSaved: boolean }

// What's under the pointer wins, cards before columns.
const collide: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  const cards = hits.filter((h) => !String(h.id).startsWith('col:'))
  return cards.length ? cards : hits
}

/** Hover-only actions, always shown where there's no hover. */
const revealed = 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100'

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
      <div className="flex flex-col gap-5 xl:flex-row xl:items-start">
        <div className="grid flex-1 grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] items-start gap-4">
          {people.map((p) => (
            <Column
              key={p.id} person={p} state={state} date={date} today={today} update={update}
              entries={entries.filter((e) => e.personId === p.id)} nameOf={nameOf} nudge={nudge}
            />
          ))}
          {people.length === 0 && <Welcome state={state} update={update} />}
        </div>
        <aside
          aria-label="Saved chores and progress"
          className={cn('flex shrink-0 flex-col gap-4 xl:sticky xl:top-6 xl:w-80', showSaved ? 'order-first xl:order-none' : 'hidden xl:flex')}
        >
          <DaySummary state={state} date={date} />
          <SavedChores state={state} today={today} update={update} />
        </aside>
      </div>
      <DragOverlay dropAnimation={null}>
        {activeId && (
          <div className="flex cursor-grabbing items-center gap-2 rounded-xl border bg-card px-3 py-2.5 text-sm font-medium shadow-2xl ring-2 ring-primary/50 rotate-[1.5deg]">
            <GripVertical className="size-4 text-muted-foreground" />{label(activeId)}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}

function Welcome({ state, update }: { state: m.State; update: Update }) {
  return (
    <div className="col-span-full max-w-lg rounded-2xl border bg-card p-6 sm:p-8">
      <span className="mb-5 grid size-12 place-items-center rounded-2xl bg-primary/15 text-primary"><Users className="size-6" /></span>
      <h2 className="text-2xl font-bold tracking-tight">Who’s in the family?</h2>
      <p className="mt-1.5 mb-5 text-muted-foreground">
        Add each person, then give them chores. Already set up on another device? Tap <strong className="font-semibold text-foreground">Sync</strong> to join your family instead.
      </p>
      <AddPersonForm state={state} update={update} autoFocus />
    </div>
  )
}

/** Today's progress for the whole family, at a glance. */
function DaySummary({ state, date }: { state: m.State; date: string }) {
  const entries = m.dayEntries(state, date)
  const people = m.peopleOn(state, date)
  if (!people.length) return null
  const all = tally(entries)
  return (
    <section className="hidden rounded-2xl border bg-card p-4 xl:block">
      <div className="flex items-baseline justify-between">
        <h2 className="font-semibold">Family progress</h2>
        <span className="text-sm text-muted-foreground tabular-nums">{all.done}/{all.total}</span>
      </div>
      <div className="mt-3 mb-4 flex items-end gap-3">
        <span className="text-4xl font-bold tracking-tight tabular-nums">{all.pct}%</span>
        <span className="pb-1 text-sm text-muted-foreground">{all.total === 0 ? 'nothing to do yet' : all.done === all.total ? 'all done' : 'done'}</span>
      </div>
      <ul className="flex flex-col gap-3">
        {people.map((p) => {
          const t = tally(entries.filter((e) => e.personId === p.id))
          return (
            <li key={p.id} className="flex items-center gap-3" style={tint(p.color)}>
              <PersonAvatar person={p} className="size-8 text-xs" />
              <div className="min-w-0 flex-1">
                <div className="flex justify-between gap-2 text-sm">
                  <span className="truncate font-medium">{p.name}</span>
                  <span className="text-muted-foreground tabular-nums">{t.done}/{t.total}</span>
                </div>
                <Progress value={t.pct} aria-label={`${p.name}: ${t.done} of ${t.total} done`} className="mt-1.5 h-1.5 bg-muted" indicatorClassName="bg-tint" />
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Column({ person, state, date, today, update, entries, nameOf, nudge }: {
  person: m.Person; state: m.State; date: string; today: string; update: Update
  entries: m.Entry[]; nameOf: (id: string) => string; nudge: (e: m.Entry, key: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${person.id}` })
  const renaming = useRef(false)
  const t = tally(entries)
  const nameId = `name-${person.id}`
  return (
    <section
      ref={setNodeRef} style={tint(person.color)} aria-label={person.name} data-over={isOver}
      className="rounded-2xl bg-lane p-3 ring-2 ring-transparent transition-shadow data-[over=true]:ring-tint/60"
    >
      <header className="flex items-center gap-2.5 px-1 pt-1 pb-3">
        <PersonAvatar person={person} />
        <div className="min-w-0 flex-1">
          <NameField
            id={nameId} value={person.name} label={`Rename ${person.name}`} disabled={!!person.deleted}
            className="text-base font-semibold"
            onSave={(n) => update((s) => m.renamePerson(s, person.id, n))}
          />
          <p className={cn('px-1.5 text-xs tabular-nums', t.total && t.done === t.total ? 'font-medium text-success' : 'text-muted-foreground')}>
            {person.deleted ? 'No longer in the family' : !t.total ? 'No chores yet' : t.done === t.total ? 'All done' : `${t.done} of ${t.total} done`}
          </p>
        </div>
        {!person.deleted && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label={`Options for ${person.name}`}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end" className="w-48"
              onCloseAutoFocus={(e) => {
                if (!renaming.current) return
                renaming.current = false
                e.preventDefault()
                const input = document.getElementById(nameId) as HTMLInputElement | null
                input?.focus()
                input?.select()
              }}
            >
              <DropdownMenuItem onSelect={() => { renaming.current = true }}><Pencil />Rename</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => update((s) => m.removePerson(s, person.id, today), `Removed ${person.name}`)}>
                <UserMinus />Remove from family
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </header>
      <Progress value={t.pct} aria-hidden="true" className="mb-3 h-1.5 bg-foreground/8" indicatorClassName="bg-tint" />
      <SortableContext items={entries.map((e) => e.id)} strategy={verticalListSortingStrategy}>
        <ul className="flex min-h-2 flex-col gap-2">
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
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({ id: entry.id })
  const id = `done-${entry.id}`
  return (
    <li
      ref={setNodeRef} {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cn(
        'group flex cursor-grab touch-manipulation items-center rounded-xl border bg-card py-1 pr-1 pl-0.5 shadow-xs select-none [-webkit-touch-callout:none]',
        isDragging && 'opacity-40',
      )}
    >
      <button
        id={`grip-${entry.id}`} aria-label={`Move ${name}. Use the arrow keys.`}
        className="grid h-9 w-6 shrink-0 cursor-grab place-items-center rounded-md text-muted-foreground/50 outline-none hover:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        onKeyDown={(e) => { if (e.key.startsWith('Arrow')) { e.preventDefault(); nudge(entry, e.key) } }}
      ><GripVertical className="size-4" /></button>
      <Checkbox
        id={id} checked={entry.done} onCheckedChange={() => update((s) => m.toggleEntry(s, date, entry.id))}
        className="size-5 rounded-md border-2 border-foreground/25 data-checked:border-tint data-checked:bg-tint data-checked:text-card dark:bg-transparent dark:data-checked:bg-tint"
      />
      <label
        htmlFor={id}
        className={cn('min-w-0 flex-1 cursor-pointer py-2 pl-2.5 text-sm font-medium [overflow-wrap:anywhere]', entry.done && 'text-muted-foreground line-through decoration-foreground/30')}
      >{name}</label>
      {!saved && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost" size="icon-sm" className={cn('text-muted-foreground', revealed)}
              aria-label={`Save ${name} for reuse`} onClick={() => update((s) => m.setSaved(s, entry.choreId, true))}
            ><Bookmark /></Button>
          </TooltipTrigger>
          <TooltipContent>Save for reuse</TooltipContent>
        </Tooltip>
      )}
      <Button
        variant="ghost" size="icon-sm" className={cn('text-muted-foreground hover:text-destructive', revealed)}
        aria-label={`Remove ${name}`} onClick={() => update((s) => m.removeEntry(s, date, entry.id), `Removed ${name}`)}
      ><X /></Button>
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
      className="relative mt-2"
      onSubmit={(e) => { e.preventDefault(); add(open && matches[pick] ? matches[pick].name : text) }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setPick(-1) } }}
    >
      <Plus aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        value={text} maxLength={80} placeholder="Add a chore" aria-label={`Add a chore for ${person.name}`}
        role="combobox" aria-expanded={open && matches.length > 0} aria-controls={listId} autoComplete="off"
        aria-activedescendant={open && matches[pick] ? `${listId}-${pick}` : undefined}
        className="h-10 rounded-xl border-dashed border-foreground/20 bg-transparent pr-16 pl-9 dark:bg-transparent"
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
      {(text.trim() || pick >= 0) && (
        <Button size="xs" className="absolute top-1/2 right-2 -translate-y-1/2" aria-label={`Add chore to ${person.name}`}>Add</Button>
      )}
      {open && matches.length > 0 && (
        <ul
          role="listbox" id={listId} aria-label="Saved chores"
          className="absolute inset-x-0 top-full z-20 mt-1.5 rounded-xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/10 animate-in fade-in-0 zoom-in-95"
        >
          {matches.map((c, i) => (
            <li
              key={c.id} id={`${listId}-${i}`} role="option" aria-selected={i === pick}
              className="cursor-pointer rounded-lg px-2.5 py-2 text-sm [overflow-wrap:anywhere] hover:bg-accent aria-selected:bg-accent"
              onMouseDown={(e) => e.preventDefault()} onClick={() => add(c.name)}
            >{c.name}</li>
          ))}
        </ul>
      )}
    </form>
  )
}

/** Text that edits in place: saves on Enter or blur, reverts on Escape. */
function NameField({ id, value, label, onSave, disabled, className }: {
  id?: string; value: string; label: string; onSave: (v: string) => void; disabled?: boolean; className?: string
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      id={id} value={draft ?? value} aria-label={label} maxLength={80} disabled={disabled}
      className={cn(
        'w-full min-w-0 truncate rounded-md bg-transparent px-1.5 py-0.5 outline-none hover:bg-foreground/5 focus:bg-background focus:ring-3 focus:ring-ring/50 disabled:hover:bg-transparent',
        className,
      )}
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
    <section aria-label="Saved chores" className="rounded-2xl border bg-card p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Saved chores</h2>
        {chores.length > 0 && <Badge variant="secondary" className="tabular-nums">{chores.length}</Badge>}
      </div>
      <p className="mt-1 mb-3 text-sm text-muted-foreground">
        {chores.length
          ? 'Suggested when adding chores. Drag one onto a person, or click a name to rename it.'
          : 'Save chores you’ll reuse, and they’ll be suggested whenever you add one.'}
      </p>
      <ul className="flex max-h-[45vh] flex-col gap-1.5 overflow-y-auto xl:max-h-[50vh]">
        {chores.map((c) => <SavedRow key={c.id} chore={c} update={update} />)}
      </ul>
      <form className="relative mt-2" onSubmit={(e) => { e.preventDefault(); update((s) => m.ensureChore(s, name, true)[0]); setName('') }}>
        <Input
          value={name} maxLength={80} placeholder="Save a new chore" aria-label="Save a new chore"
          className="h-9 rounded-lg pr-16" onChange={(e) => setName(e.target.value)}
        />
        {name.trim() && <Button size="xs" className="absolute top-1/2 right-1.5 -translate-y-1/2">Save</Button>}
      </form>
      {candidates.length > 0 && (
        <section aria-label="Not saved yet" className="mt-5 border-t pt-4">
          <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Not saved yet</h3>
          <p className="mt-0.5 mb-2 text-xs text-muted-foreground">One-off chores from the last 30 days.</p>
          <ul className="flex flex-col">
            {candidates.map(({ chore, days }) => (
              <li key={chore.id} className="flex items-center gap-2 py-1">
                <span className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">{chore.name}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{days === 1 ? '1 day' : `${days} days`}</span>
                <Button size="xs" variant="secondary" onClick={() => update((s) => m.setSaved(s, chore.id, true))} aria-label={`Save ${chore.name}`}>Save</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}

function SavedRow({ chore, update }: { chore: m.Chore; update: Update }) {
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `saved:${chore.id}` })
  const remove = () => update((s) => m.setSaved(s, chore.id, false), `Removed ${chore.name} from saved chores`)
  return (
    <li
      ref={setNodeRef} {...listeners}
      className={cn('group flex cursor-grab touch-manipulation items-center gap-1 rounded-lg bg-lane py-0.5 pr-0.5 pl-1.5 select-none', isDragging && 'opacity-40')}
    >
      <GripVertical aria-hidden="true" className="size-4 shrink-0 text-muted-foreground/50" />
      <NameField value={chore.name} label={`Rename ${chore.name}`} className="text-sm" onSave={(n) => update((s) => m.renameChore(s, chore.id, n))} />
      <Button
        variant="ghost" size="icon-xs" className={cn('text-muted-foreground hover:text-destructive', revealed)}
        onClick={remove} aria-label={`Remove ${chore.name} from saved chores`}
      ><X /></Button>
    </li>
  )
}

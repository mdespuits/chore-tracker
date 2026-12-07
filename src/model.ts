/**
 * Pure data model. Every record carries `updatedAt` and is tombstoned rather
 * than removed, so two devices' exports can be merged in any order.
 */
export interface Rec {
  id: string
  updatedAt: number
  deleted?: boolean
}
export interface Person extends Rec {
  name: string
  color: number
  order: number
  mergedInto?: string
}
export interface Chore extends Rec {
  name: string
  /** Saved chores are offered for reuse; the rest are one-offs. */
  saved: boolean
  mergedInto?: string
}
/** One chore assigned to one person on one day. */
export interface Entry extends Rec {
  choreId: string
  personId: string
  done: boolean
  order: number
}
export type Table<T> = Record<string, T>
export interface State {
  app: 'chore-tracker'
  version: 1
  people: Table<Person>
  chores: Table<Chore>
  /** Keyed by local date, YYYY-MM-DD. */
  days: Record<string, Table<Entry>>
}

export const PALETTE_SIZE = 8
const TOMBSTONE_MS = 60 * 24 * 60 * 60 * 1000

export const emptyState = (): State => ({
  app: 'chore-tracker', version: 1, people: {}, chores: {}, days: {},
})

// ---------- dates ----------
export function dateKey(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
export function parseDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}
export function addDays(key: string, n: number): string {
  const d = parseDate(key)
  d.setDate(d.getDate() + n)
  return dateKey(d)
}

// ---------- helpers ----------
const newId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
/** Always moves forward, even if this device's clock is behind the last editor's. */
const stamp = (prev?: Rec) => Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1)
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase()
const clean = (s: string) => s.trim().replace(/\s+/g, ' ').slice(0, 80)
const byOrder = (a: { order: number; id: string }, b: { order: number; id: string }) =>
  a.order - b.order || (a.id < b.id ? -1 : 1)

export const livePeople = (s: State) =>
  Object.values(s.people).filter((p) => !p.deleted).sort(byOrder)
export const liveChores = (s: State) =>
  Object.values(s.chores).filter((c) => !c.deleted).sort((a, b) => a.name.localeCompare(b.name))
export const savedChores = (s: State) => liveChores(s).filter((c) => c.saved)
/** One-off chores used recently, most-repeated first: the ones worth saving. */
export function saveCandidates(s: State, today: string, days = 30): { chore: Chore; days: number }[] {
  const since = addDays(today, -days)
  const used = new Map<string, number>()
  for (const d of Object.keys(s.days)) {
    if (d < since || d > today) continue
    for (const id of new Set(dayEntries(s, d).map((e) => e.choreId))) used.set(id, (used.get(id) ?? 0) + 1)
  }
  return liveChores(s)
    .filter((c) => !c.saved && used.has(c.id))
    .map((chore) => ({ chore, days: used.get(chore.id)! }))
    .sort((a, b) => b.days - a.days || a.chore.name.localeCompare(b.chore.name))
}
export const dayEntries = (s: State, date: string) =>
  Object.values(s.days[date] ?? {}).filter((e) => !e.deleted).sort(byOrder)
/** Current family, plus removed people who still have chores on this date. */
export function peopleOn(s: State, date: string): Person[] {
  const ids = new Set(dayEntries(s, date).map((e) => e.personId))
  return Object.values(s.people).filter((p) => !p.deleted || ids.has(p.id)).sort(byOrder)
}
export const recordedDates = (s: State) =>
  Object.keys(s.days).filter((d) => dayEntries(s, d).length > 0).sort().reverse()

function setEntry(s: State, date: string, e: Entry): State {
  return { ...s, days: { ...s.days, [date]: { ...s.days[date], [e.id]: e } } }
}

// ---------- people ----------
export function addPerson(s: State, rawName: string): State {
  const name = clean(rawName)
  if (!name) return s
  const same = Object.values(s.people).filter((p) => norm(p.name) === norm(name) && !p.mergedInto)
  if (same.some((p) => !p.deleted)) return s
  const live = livePeople(s)
  const order = live.length ? live[live.length - 1].order + 1 : 0
  if (same[0]) {
    const p: Person = { ...same[0], name, order, deleted: false, updatedAt: stamp(same[0]) }
    return { ...s, people: { ...s.people, [p.id]: p } }
  }
  const used = new Set(live.map((p) => p.color))
  let color = live.length % PALETTE_SIZE
  for (let i = 0; i < PALETTE_SIZE; i++) if (!used.has(i)) { color = i; break }
  const p: Person = { id: newId(), name, color, order, updatedAt: stamp() }
  return { ...s, people: { ...s.people, [p.id]: p } }
}
function renameIn<T extends Person | Chore>(table: Table<T>, id: string, raw: string): Table<T> {
  const name = clean(raw)
  const r = table[id]
  if (!r || !name || name === r.name) return table
  if (Object.values(table).some((o) => o.id !== id && !o.deleted && norm(o.name) === norm(name))) return table
  return { ...table, [id]: { ...r, name, updatedAt: stamp(r) } }
}
export const renamePerson = (s: State, id: string, name: string): State =>
  ({ ...s, people: renameIn(s.people, id, name) })
/** Removes from the family and from `today`. Earlier days are left intact. */
export function removePerson(s: State, id: string, today: string): State {
  const p = s.people[id]
  if (!p) return s
  let next: State = { ...s, people: { ...s.people, [id]: { ...p, deleted: true, updatedAt: stamp(p) } } }
  for (const e of dayEntries(s, today)) if (e.personId === id) next = removeEntry(next, today, e.id)
  return next
}

// ---------- chores ----------
/** Finds or creates the chore with this name. `save` also marks it saved. */
export function ensureChore(s: State, rawName: string, save = false): [State, string | null] {
  const name = clean(rawName)
  if (!name) return [s, null]
  const same = Object.values(s.chores).filter((c) => norm(c.name) === norm(name) && !c.mergedInto)
  const live = same.find((c) => !c.deleted)
  if (live) return [save && !live.saved ? setSaved(s, live.id, true) : s, live.id]
  const c: Chore = same[0]
    ? { ...same[0], name, saved: save, deleted: false, updatedAt: stamp(same[0]) }
    : { id: newId(), name, saved: save, updatedAt: stamp() }
  return [{ ...s, chores: { ...s.chores, [c.id]: c } }, c.id]
}
export const renameChore = (s: State, id: string, name: string): State =>
  ({ ...s, chores: renameIn(s.chores, id, name) })
/** Saving only changes whether it's offered for reuse; days that use it are untouched. */
export function setSaved(s: State, id: string, saved: boolean): State {
  const c = s.chores[id]
  return c && c.saved !== saved ? { ...s, chores: { ...s.chores, [id]: { ...c, saved, updatedAt: stamp(c) } } } : s
}

// ---------- a day's chores ----------
export function addEntry(s: State, date: string, personId: string, choreId: string, index?: number): State {
  if (!s.people[personId] || !s.chores[choreId]) return s
  const e: Entry = {
    id: newId(), choreId, personId, done: false, updatedAt: stamp(),
    order: orderAt(s, date, personId, index),
  }
  return setEntry(s, date, e)
}
export function addChoreByName(s: State, date: string, personId: string, name: string): State {
  const [next, choreId] = ensureChore(s, name)
  return choreId ? addEntry(next, date, personId, choreId) : s
}
export function toggleEntry(s: State, date: string, id: string): State {
  const e = s.days[date]?.[id]
  return e ? setEntry(s, date, { ...e, done: !e.done, updatedAt: stamp(e) }) : s
}
export function removeEntry(s: State, date: string, id: string): State {
  const e = s.days[date]?.[id]
  return e ? setEntry(s, date, { ...e, deleted: true, updatedAt: stamp(e) }) : s
}
/** `index` is the position in the person's list with the moved entry taken out. */
export function moveEntry(s: State, date: string, id: string, personId: string, index?: number): State {
  const e = s.days[date]?.[id]
  if (!e || !s.people[personId]) return s
  const order = orderAt(s, date, personId, index, id)
  return setEntry(s, date, { ...e, personId, order, updatedAt: stamp(e) })
}
function orderAt(s: State, date: string, personId: string, index?: number, exclude?: string): number {
  const list = dayEntries(s, date).filter((e) => e.personId === personId && e.id !== exclude)
  const i = Math.max(0, Math.min(index ?? list.length, list.length))
  const before = list[i - 1]?.order
  const after = list[i]?.order
  if (before === undefined) return after === undefined ? 0 : after - 1
  return after === undefined ? before + 1 : (before + after) / 2
}

// ---------- daily clone ----------
/**
 * Clones keep the source entry's id, and an `updatedAt` from before the day
 * began. So two devices that each clone the same morning merge to one copy,
 * and any real edit made during the day beats an untouched clone.
 */
function cloneOf(s: State, date: string): Table<Entry> {
  const source = Object.keys(s.days)
    .filter((d) => d < date && Object.keys(s.days[d]).length > 0)
    .sort().pop()
  if (!source) return {}
  const start = parseDate(date).getTime()
  const out: Table<Entry> = {}
  for (const e of Object.values(s.days[source])) {
    const updatedAt = Math.min(e.updatedAt, start - 1)
    // Recent deletions travel forward so a stale device can't resurrect them.
    if (e.deleted ? start - updatedAt > TOMBSTONE_MS : s.people[e.personId]?.deleted) continue
    out[e.id] = { ...e, done: false, updatedAt }
  }
  return out
}
/** Starts `date` from the most recent earlier day, if it hasn't been started. */
export function startDay(s: State, date: string): State {
  if (s.days[date]) return s
  const clone = cloneOf(s, date)
  return Object.keys(clone).length ? { ...s, days: { ...s.days, [date]: clone } } : s
}

// ---------- undo ----------
/**
 * Undoes the change from `before` to `after` by re-applying the old records as
 * fresh edits on top of `now`. Anything changed since is left alone, and the
 * undo wins when synced, even on a device that already imported the change.
 */
export function revert(now: State, before: State, after: State): State {
  const back = <T extends Rec>(cur: Table<T>, b: Table<T> = {}, a: Table<T> = {}): Table<T> => {
    const out = { ...cur }
    // Edits replace only the records they touch, so unchanged ones are identical.
    for (const id of new Set([...Object.keys(b), ...Object.keys(a)])) {
      if (b[id] === a[id]) continue
      const old = b[id] ?? { ...a[id], deleted: true }
      out[id] = { ...old, updatedAt: stamp(cur[id] ?? a[id]) }
    }
    return out
  }
  const days = { ...now.days }
  for (const d of new Set([...Object.keys(before.days), ...Object.keys(after.days)]))
    if (before.days[d] !== after.days[d]) days[d] = back(now.days[d] ?? {}, before.days[d], after.days[d])
  return {
    ...now,
    people: back(now.people, before.people, after.people),
    chores: back(now.chores, before.chores, after.chores),
    days,
  }
}

// ---------- merge ----------
function newer<T extends Rec>(a: T, b: T): T {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b
  // Any deterministic tie-break works, so long as both devices pick the same one.
  return canonical(a) >= canonical(b) ? a : b
}
const canonical = (r: object) => JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)))
function mergeTable<T extends Rec>(a: Table<T>, b: Table<T>): Table<T> {
  const out = { ...a }
  for (const [id, r] of Object.entries(b)) out[id] = out[id] ? newer(out[id], r) : r
  return out
}
/** Folds same-named records (created separately on two devices) into one. */
function unify<T extends Person | Chore>(table: Table<T>): Table<T> {
  const out = { ...table }
  const first = new Map<string, string>()
  for (const id of Object.keys(out).sort()) {
    const r = out[id]
    if (r.deleted) continue
    const keep = first.get(norm(r.name))
    if (!keep) { first.set(norm(r.name), id); continue }
    out[id] = { ...r, deleted: true, mergedInto: keep, updatedAt: r.updatedAt + 1 }
    // If either copy was saved, the folded chore stays saved.
    const k = out[keep]
    if ('saved' in r && r.saved && !(k as Chore).saved) out[keep] = { ...k, saved: true, updatedAt: k.updatedAt + 1 }
  }
  return out
}
function resolve(table: Table<Person> | Table<Chore>, id: string): string {
  const seen = new Set<string>()
  while (table[id]?.mergedInto && table[table[id].mergedInto!] && !seen.has(id)) {
    seen.add(id)
    id = table[id].mergedInto!
  }
  return id
}

export function mergeStates(a: State, b: State, today: string): State {
  const people = unify(mergeTable(a.people, b.people))
  const chores = unify(mergeTable(a.chores, b.chores))
  const days: State['days'] = { ...a.days }
  for (const [d, t] of Object.entries(b.days)) days[d] = mergeTable(days[d] ?? {}, t)
  const merged: State = { ...a, people, chores, days }

  // Today may have been cloned before the missing days were imported: re-apply.
  const clone = cloneOf(merged, today)
  if (Object.keys(clone).length) days[today] = mergeTable(days[today] ?? {}, clone)

  for (const [d, t] of Object.entries(days)) days[d] = resolveEntries(t, people, chores)
  return merged
}
function resolveEntries(t: Table<Entry>, people: Table<Person>, chores: Table<Chore>): Table<Entry> {
  const out: Table<Entry> = {}
  const remapped: string[] = []
  for (const e of Object.values(t)) {
    const personId = resolve(people, e.personId)
    const choreId = resolve(chores, e.choreId)
    const changed = personId !== e.personId || choreId !== e.choreId
    out[e.id] = changed ? { ...e, personId, choreId } : e
    if (changed && !e.deleted) remapped.push(e.id)
  }
  // Folding duplicates can leave the same chore listed twice for one person.
  for (const id of remapped.sort()) {
    const e = out[id]
    const twin = Object.values(out)
      .filter((o) => o.id !== id && !o.deleted && o.personId === e.personId && o.choreId === e.choreId)
      .sort(byOrder)[0]
    if (!twin || e.deleted) continue
    if (e.done && !twin.done) out[twin.id] = { ...twin, done: true, updatedAt: twin.updatedAt + 1 }
    out[id] = { ...e, deleted: true, updatedAt: e.updatedAt + 1 }
  }
  return out
}

// ---------- validation ----------
/** Parses untrusted JSON (import file or storage). Throws a readable message. */
export function parseState(text: string): State {
  let raw: any
  try { raw = JSON.parse(text) } catch { throw new Error('That file isn’t valid JSON.') }
  if (!raw || raw.app !== 'chore-tracker') throw new Error('That file isn’t a chore board export.')
  if (raw.version !== 1) throw new Error('That file came from a newer version of the app. Reload the app here, then try again.')

  const bad = () => new Error('That file is damaged, so nothing was imported.')
  const str = (v: unknown): v is string => typeof v === 'string'
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
  const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v)
  const table = <T extends Rec>(v: unknown, read: (r: any) => Omit<T, keyof Rec>): Table<T> => {
    if (!obj(v)) throw bad()
    const out: Table<T> = {}
    for (const [id, r] of Object.entries(v)) {
      if (!/^[a-z0-9-]{1,64}$/i.test(id) || !obj(r) || r.id !== id || !num(r.updatedAt)) throw bad()
      out[id] = { ...read(r), id, updatedAt: r.updatedAt, ...(r.deleted === true ? { deleted: true } : {}) } as T
    }
    return out
  }
  const name = (r: any): string => {
    if (!str(r.name) || !r.name.trim()) throw bad()
    return r.name.slice(0, 80)
  }
  const alias = (r: any) => (str(r.mergedInto) ? { mergedInto: r.mergedInto } : {})

  const people = table<Person>(raw.people, (r) => {
    if (!num(r.order)) throw bad()
    const color = Number.isInteger(r.color) && r.color >= 0 ? r.color % PALETTE_SIZE : 0
    return { name: name(r), color, order: r.order, ...alias(r) }
  })
  // Exports from before one-off chores existed have no `saved`: all of those were saved.
  const chores = table<Chore>(raw.chores, (r) => ({ name: name(r), saved: r.saved !== false, ...alias(r) }))
  if (!obj(raw.days)) throw bad()
  const days: State['days'] = {}
  for (const [d, t] of Object.entries(raw.days)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || dateKey(parseDate(d)) !== d) throw bad()
    days[d] = table<Entry>(t, (r) => {
      if (!str(r.choreId) || !str(r.personId) || !Object.hasOwn(people, r.personId) ||
        !Object.hasOwn(chores, r.choreId) || !num(r.order) || typeof r.done !== 'boolean') throw bad()
      return { choreId: r.choreId, personId: r.personId, done: r.done, order: r.order }
    })
  }
  return { app: 'chore-tracker', version: 1, people, chores, days }
}

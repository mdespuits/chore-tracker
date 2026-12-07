import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as m from './model'

const D1 = '2026-03-01', D2 = '2026-03-02', D3 = '2026-03-03'
const at = (d: string, h = 9) => vi.setSystemTime(m.parseDate(d).getTime() + h * 3600_000)
const person = (s: m.State, n: string) => m.livePeople(s).find((p) => p.name === n)!.id
const names = (s: m.State, d: string, p: string) =>
  m.dayEntries(s, d).filter((e) => e.personId === person(s, p)).map((e) => s.chores[e.choreId].name)
const find = (s: m.State, d: string, chore: string) =>
  m.dayEntries(s, d).find((e) => s.chores[e.choreId].name === chore)!
const copy = (s: m.State) => m.parseState(JSON.stringify(s))

function seed() {
  let s = m.addPerson(m.addPerson(m.emptyState(), 'Ana'), 'Ben')
  s = m.addChoreByName(s, D1, person(s, 'Ana'), 'Dishes')
  s = m.addChoreByName(s, D1, person(s, 'Ana'), 'Trash')
  return m.addChoreByName(s, D1, person(s, 'Ben'), 'Laundry')
}
beforeEach(() => { vi.useFakeTimers(); at(D1) })
afterEach(() => vi.useRealTimers())

describe('chores', () => {
  it('reuses saved chores regardless of case and spacing', () => {
    let s = seed()
    s = m.addChoreByName(s, D1, person(s, 'Ben'), '  dishes ')
    expect(m.liveChores(s)).toHaveLength(3)
    expect(names(s, D1, 'Ben')).toEqual(['Laundry', 'Dishes'])
  })
  it('adds one-off chores unless saved, and reuses either', () => {
    let s = seed()
    expect(m.savedChores(s)).toEqual([])
    s = m.ensureChore(s, 'Vacuum', true)[0]
    s = m.addChoreByName(s, D1, person(s, 'Ben'), 'vacuum')
    s = m.addChoreByName(s, D1, person(s, 'Ben'), 'trash')
    expect(m.savedChores(s).map((c) => c.name)).toEqual(['Vacuum'])
    expect(m.liveChores(s)).toHaveLength(4)
    expect(names(s, D1, 'Ben')).toEqual(['Laundry', 'Vacuum', 'Trash'])
  })
  it('suggests recently repeated one-offs for saving', () => {
    let s = m.startDay(seed(), D2)
    at(D2); s = m.removeEntry(s, D2, find(s, D2, 'Laundry').id)
    s = m.setSaved(s, find(s, D2, 'Dishes').choreId, true)
    expect(m.saveCandidates(s, D2).map((c) => [c.chore.name, c.days])).toEqual([['Trash', 2], ['Laundry', 1]])
    expect(m.saveCandidates(s, m.addDays(D2, 40))).toEqual([])
  })
  it('moves between people at a position and reorders', () => {
    let s = seed()
    s = m.moveEntry(s, D1, find(s, D1, 'Trash').id, person(s, 'Ben'), 0)
    expect(names(s, D1, 'Ben')).toEqual(['Trash', 'Laundry'])
    s = m.moveEntry(s, D1, find(s, D1, 'Trash').id, person(s, 'Ben'), 1)
    expect(names(s, D1, 'Ben')).toEqual(['Laundry', 'Trash'])
    expect(names(s, D1, 'Ana')).toEqual(['Dishes'])
  })
  it('keeps history when a person is removed', () => {
    let s = m.startDay(seed(), D2)
    s = m.removePerson(s, person(s, 'Ben'), D2)
    expect(m.peopleOn(s, D2).map((p) => p.name)).toEqual(['Ana'])
    expect(m.peopleOn(s, D1).map((p) => p.name)).toEqual(['Ana', 'Ben'])
  })
})

describe('daily clone', () => {
  it('copies the last recorded day, unchecked, across gaps', () => {
    let s = seed()
    s = m.toggleEntry(s, D1, find(s, D1, 'Dishes').id)
    s = m.startDay(s, D3)
    expect(names(s, D3, 'Ana')).toEqual(['Dishes', 'Trash'])
    expect(find(s, D3, 'Dishes').done).toBe(false)
    expect(find(s, D1, 'Dishes').done).toBe(true)
  })
  it('never restarts a day, even one that was emptied', () => {
    let s = m.startDay(seed(), D2)
    at(D2)
    for (const e of m.dayEntries(s, D2)) s = m.removeEntry(s, D2, e.id)
    expect(m.dayEntries(m.startDay(s, D2), D2)).toEqual([])
    expect(m.dayEntries(m.startDay(s, D3), D3)).toEqual([])
  })
})

describe('sync', () => {
  it('merges edits from two devices, in either order, idempotently', () => {
    let a = m.startDay(seed(), D2), b = copy(a)
    at(D2, 8); a = m.toggleEntry(a, D2, find(a, D2, 'Dishes').id)
    at(D2, 9); b = m.moveEntry(b, D2, find(b, D2, 'Laundry').id, person(b, 'Ana'))
    const ab = m.mergeStates(a, b, D2), ba = m.mergeStates(b, a, D2)
    expect(ab).toEqual(ba)
    expect(m.mergeStates(ab, b, D2)).toEqual(ab)
    expect(find(ab, D2, 'Dishes').done).toBe(true)
    expect(names(ab, D2, 'Ana')).toContain('Laundry')
    expect(m.dayEntries(ab, D2)).toHaveLength(3)
  })
  it('a fresh clone never unchecks work done on another device', () => {
    const base = seed()
    let a = m.startDay(base, D2)
    at(D2, 8); a = m.toggleEntry(a, D2, find(a, D2, 'Dishes').id)
    at(D2, 20)
    const b = m.startDay(copy(base), D2)
    expect(find(m.mergeStates(b, a, D2), D2, 'Dishes').done).toBe(true)
  })
  it('does not resurrect deleted chores from a stale device', () => {
    const base = seed()
    at(D1, 12)
    let a = m.removeEntry(base, D1, find(base, D1, 'Trash').id)
    a = m.startDay(m.startDay(a, D2), D3)
    const b = m.startDay(copy(base), D3)
    for (const s of [m.mergeStates(a, b, D3), m.mergeStates(b, a, D3)])
      expect(names(s, D3, 'Ana')).toEqual(['Dishes'])
  })
  it('picks up changes from days missing here after today was cloned', () => {
    const base = seed()
    let a = m.startDay(base, D2)
    at(D2); a = m.addChoreByName(a, D2, person(a, 'Ben'), 'Vacuum')
    at(D3)
    const b = m.mergeStates(m.startDay(copy(base), D3), a, D3)
    expect(names(b, D3, 'Ben')).toEqual(['Laundry', 'Vacuum'])
  })
  it('folds people and chores set up separately on two devices', () => {
    const a = seed()
    at(D1, 10)
    const b = seed()
    const ab = m.mergeStates(a, b, D1)
    expect(m.livePeople(ab)).toHaveLength(2)
    expect(m.liveChores(ab)).toHaveLength(3)
    expect(m.dayEntries(ab, D1)).toHaveLength(3)
    expect(m.mergeStates(b, a, D1)).toEqual(ab)
    const saved = m.mergeStates(a, m.setSaved(b, find(b, D1, 'Trash').choreId, true), D1)
    expect(m.savedChores(saved).map((c) => c.name)).toEqual(['Trash'])
    const again = m.mergeStates(ab, b, D1)
    expect(m.dayEntries(again, D1)).toHaveLength(3)
  })
})

describe('undo', () => {
  it('restores a removed person and their chores for today', () => {
    const before = m.startDay(seed(), D2)
    at(D2)
    const after = m.removePerson(before, person(before, 'Ben'), D2)
    const undone = m.revert(after, before, after)
    expect(m.livePeople(undone).map((p) => p.name)).toEqual(['Ana', 'Ben'])
    expect(names(undone, D2, 'Ben')).toEqual(['Laundry'])
  })
  it('keeps changes made after the undone one', () => {
    const before = seed()
    const after = m.moveEntry(before, D1, find(before, D1, 'Trash').id, person(before, 'Ben'))
    const later = m.toggleEntry(after, D1, find(after, D1, 'Dishes').id)
    const undone = m.revert(later, before, after)
    expect(names(undone, D1, 'Ana')).toEqual(['Dishes', 'Trash'])
    expect(find(undone, D1, 'Dishes').done).toBe(true)
  })
  it('removes what the change added', () => {
    const before = seed()
    const after = m.addChoreByName(before, D1, person(before, 'Ben'), 'Vacuum')
    const undone = m.revert(after, before, after)
    expect(names(undone, D1, 'Ben')).toEqual(['Laundry'])
    expect(m.liveChores(undone).map((c) => c.name)).not.toContain('Vacuum')
  })
  it('wins over a device that already synced the change', () => {
    const before = seed()
    at(D1, 10)
    const after = m.removeEntry(before, D1, find(before, D1, 'Trash').id)
    const other = copy(after)
    at(D1, 11)
    const undone = m.revert(after, before, after)
    for (const s of [m.mergeStates(undone, other, D1), m.mergeStates(other, undone, D1)])
      expect(names(s, D1, 'Ana')).toEqual(['Dishes', 'Trash'])
  })
})

describe('import validation', () => {
  it('round-trips', () => expect(copy(seed())).toEqual(seed2))
  const seed2 = expect.objectContaining({ app: 'chore-tracker', version: 1 })
  it('treats chores from older exports as saved', () => {
    const old = seed()
    for (const c of Object.values(old.chores)) delete (c as Partial<m.Chore>).saved
    expect(m.savedChores(m.parseState(JSON.stringify(old)))).toHaveLength(3)
  })
  it('rejects bad files', () => {
    const ok = seed()
    const first = Object.keys(ok.days[D1])[0]
    const bad: unknown[] = [null, [], { app: 'other' }, { ...ok, version: 2 }, { ...ok, people: [] },
      { ...ok, people: {} }, { ...ok, days: { '2026-02-31': {} } },
      { ...ok, days: { [D1]: { [first]: { ...ok.days[D1][first], done: 'yes' } } } }]
    for (const x of bad) expect(() => m.parseState(JSON.stringify(x))).toThrow()
    expect(() => m.parseState('nope')).toThrow('valid JSON')
  })
})

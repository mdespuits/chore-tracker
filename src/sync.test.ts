import { describe, expect, it } from 'vitest'
import * as m from './model'
import * as s from './sync'

const D = '2026-03-01'
function fakeServer() {
  const rooms = new Map<string, { version: number; data: string }>()
  const api: s.Api = {
    async get(room) { const r = rooms.get(room); return { version: r?.version ?? 0, data: r?.data ?? null } },
    async put(room, version, data) {
      if ((rooms.get(room)?.version ?? 0) !== version) return false
      rooms.set(room, { version: version + 1, data })
      return true
    },
  }
  return { api, rooms }
}
function device(state: m.State, keys: s.Keys, api: s.Api) {
  const d = {
    state,
    sync: () => s.syncOnce({
      keys, api, today: D, local: () => d.state, apply: (r) => { d.state = m.mergeStates(d.state, r, D) },
    }),
  }
  return d
}
const people = (st: m.State) => m.livePeople(st).map((p) => p.name).sort()

describe('family codes', () => {
  it('generates valid codes and forgives typing slips', () => {
    const code = s.generateCode()
    expect(s.normalizeCode(code)).toBe(code)
    expect(s.normalizeCode(s.formatCode(code).toLowerCase())).toBe(code)
    expect(s.normalizeCode('o1il-0000-0000-0000')).toBe('0111000000000000')
    expect(s.normalizeCode('TOO-SHORT')).toBeNull()
    expect(s.normalizeCode('UUUU-0000-0000-0000')).toBeNull()
  })
})

describe('encryption', () => {
  it('round-trips and needs the right code', async () => {
    const state = m.addPerson(m.emptyState(), 'Ana')
    const keys = await s.deriveKeys('A'.repeat(16))
    const data = await s.encrypt(state, keys)
    expect(data).not.toContain('Ana')
    expect(await s.decrypt(data, keys)).toEqual(state)
    const other = await s.deriveKeys('B'.repeat(16))
    await expect(s.decrypt(data, other)).rejects.toThrow()
    await expect(s.decrypt(data, { ...keys, room: other.room })).rejects.toThrow()
  })
  it('derives the same room and key on every device', async () => {
    const [a, b] = await Promise.all([s.deriveKeys('C'.repeat(16)), s.deriveKeys('C'.repeat(16))])
    expect(a.room).toBe(b.room)
    expect(a.room).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('syncOnce', () => {
  it('two devices converge without losing either side', async () => {
    const keys = await s.deriveKeys('D'.repeat(16))
    const { api, rooms } = fakeServer()
    const a = device(m.addPerson(m.emptyState(), 'Ana'), keys, api)
    const b = device(m.addPerson(m.emptyState(), 'Ben'), keys, api)
    await a.sync()
    await b.sync()
    await a.sync()
    expect(people(a.state)).toEqual(['Ana', 'Ben'])
    expect(people(b.state)).toEqual(['Ana', 'Ben'])
    const v = rooms.get(keys.room)!.version
    await a.sync()
    await b.sync()
    expect(rooms.get(keys.room)!.version).toBe(v) // nothing new, nothing uploaded
  })
  it('retries when another device saves in between', async () => {
    const keys = await s.deriveKeys('E'.repeat(16))
    const { api } = fakeServer()
    const b = device(m.addPerson(m.emptyState(), 'Ben'), keys, api)
    let raced = false
    const racing: s.Api = {
      get: api.get,
      async put(room, version, data) {
        if (!raced) { raced = true; await b.sync() }
        return api.put(room, version, data)
      },
    }
    const a = device(m.addPerson(m.emptyState(), 'Ana'), keys, racing)
    await a.sync()
    await b.sync()
    expect(people(b.state)).toEqual(['Ana', 'Ben'])
  })
})

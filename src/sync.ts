/**
 * End-to-end encrypted sync. The family code never leaves the device: from it we
 * derive an AES key and a room id. The server only ever sees the room id and
 * ciphertext. Because `mergeStates` is safe in any order, a sync is just
 * download → merge → upload, retried if another device saved in between.
 */
import { mergeStates, parseState, type State } from './model'

// Crockford base32: no I, L, O or U, so codes are easy to read aloud and type.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 16 // 80 bits

export function generateCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (b) => ALPHABET[b & 31]).join('')
}
/** Returns the canonical code, or null if `input` isn't one. */
export function normalizeCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  return code.length === CODE_LENGTH && [...code].every((c) => ALPHABET.includes(c)) ? code : null
}
export const formatCode = (code: string) => code.match(/.{4}/g)!.join('-')

export interface Keys { room: string; key: CryptoKey }
const enc = new TextEncoder()
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('')

export async function deriveKeys(code: string): Promise<Keys> {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('chore-tracker sync v1'), iterations: 300_000 }, base, 512)
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt'])
  // The room id is a one-way hash of separate bits, so it reveals nothing about the key.
  const room = hex(await crypto.subtle.digest('SHA-256', bits.slice(32)))
  return { room, key }
}

async function pipe(data: BufferSource, stream: CompressionStream | DecompressionStream) {
  return new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer()
}
const toB64 = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

export async function encrypt(state: State, { room, key }: Keys): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const zipped = await pipe(enc.encode(JSON.stringify(state)), new CompressionStream('gzip'))
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(room) }, key, zipped)
  const out = new Uint8Array(12 + sealed.byteLength)
  out.set(iv)
  out.set(new Uint8Array(sealed), 12)
  return `v1.${toB64(out)}`
}
export async function decrypt(data: string, { room, key }: Keys): Promise<State> {
  if (!data.startsWith('v1.')) throw new Error('This family’s data came from a newer version of the app. Reload to update.')
  const bytes = fromB64(data.slice(3))
  const zipped = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: enc.encode(room) }, key, bytes.subarray(12))
  return parseState(new TextDecoder().decode(await pipe(zipped, new DecompressionStream('gzip'))))
}

// ---------- server ----------
export interface Remote { version: number; data: string | null }
export interface Api {
  get(room: string): Promise<Remote>
  /** Resolves false if someone else saved since `version`. */
  put(room: string, version: number, data: string): Promise<boolean>
}
export class HttpError extends Error {
  constructor(readonly status: number) { super(`Sync server answered ${status}`) }
}
export const httpApi: Api = {
  async get(room) {
    const r = await fetch(`/api/sync?room=${room}`, { cache: 'no-store' })
    if (!r.ok) throw new HttpError(r.status)
    return r.json()
  },
  async put(room, version, data) {
    const r = await fetch('/api/sync', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room, version, data }),
    })
    if (r.status === 409) return false
    if (!r.ok) throw new HttpError(r.status)
    return true
  },
}

/** Key order doesn't matter to the data, so compare with keys sorted. */
export function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().filter((k) => (v as any)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableJson((v as any)[k])}`).join(',')}}`
  }
  return JSON.stringify(v)
}

/**
 * One round: download, hand the family's copy to `apply` (which merges it into
 * local state), then upload the merged result if it adds anything.
 */
export async function syncOnce(opts: {
  keys: Keys; api: Api; today: string
  local: () => State
  apply: (remote: State) => void
}): Promise<void> {
  const { keys, api, today } = opts
  for (let attempt = 0; attempt < 5; attempt++) {
    const remote = await api.get(keys.room)
    const theirs = remote.data ? await decrypt(remote.data, keys) : null
    if (theirs) opts.apply(theirs)
    const merged = theirs ? mergeStates(opts.local(), theirs, today) : opts.local()
    if (theirs && stableJson(merged) === stableJson(theirs)) return
    if (await api.put(keys.room, remote.version, await encrypt(merged, keys))) return
  }
  throw new Error('Another device kept saving at the same time. Will try again shortly.')
}

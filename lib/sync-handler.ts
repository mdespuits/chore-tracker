/**
 * Stores each family's encrypted data as one opaque blob. The server can't read
 * it: rooms are named by a hash derived from the family code, and the data is
 * encrypted on the device with a key the server never sees.
 */
import { Ratelimit } from '@upstash/ratelimit'
import { redis } from './redis.js'

const ROOM = /^[0-9a-f]{64}$/
const MAX_DATA = 4_000_000 // Vercel rejects request bodies over 4.5 MB.
const TTL_SECONDS = 400 * 24 * 60 * 60 // A family that stops syncing for 400 days is forgotten.

const ratelimit = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(120, '1 m'),
  prefix: 'chores:rl',
})

// Compare-and-set: only writes if nobody else has saved since the client's read.
const SAVE = `
local current = tonumber(redis.call('HGET', KEYS[1], 'v') or '0')
if current ~= tonumber(ARGV[1]) then return {0, current} end
redis.call('HSET', KEYS[1], 'v', current + 1, 'd', ARGV[2])
redis.call('EXPIRE', KEYS[1], ARGV[3])
return {1, current + 1}
`

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

export async function handleSync(req: Request): Promise<Response> {
  if (req.method !== 'GET' && req.method !== 'PUT') return json({ error: 'Method not allowed' }, 405)

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  const { success } = await ratelimit.limit(ip)
  if (!success) return json({ error: 'Too many requests' }, 429)

  if (req.method === 'GET') {
    const room = new URL(req.url).searchParams.get('room') ?? ''
    if (!ROOM.test(room)) return json({ error: 'Bad room' }, 400)
    const key = `chores:room:${room}`
    const [v, d] = await redis.hmget<{ v: number; d: string }>(key, 'v', 'd').then((r) => [r?.v, r?.d])
    if (d) await redis.expire(key, TTL_SECONDS)
    return json({ version: Number(v ?? 0), data: d ? String(d) : null })
  }

  if (Number(req.headers.get('content-length') ?? 0) > MAX_DATA + 1000) return json({ error: 'Too large' }, 413)
  let body: { room?: unknown; version?: unknown; data?: unknown }
  try { body = await req.json() } catch { return json({ error: 'Bad JSON' }, 400) }
  const { room, version, data } = body
  if (typeof room !== 'string' || !ROOM.test(room) || !Number.isSafeInteger(version) || (version as number) < 0 ||
    typeof data !== 'string' || !data.startsWith('v1.') || data.length > MAX_DATA) {
    return json({ error: 'Bad request' }, 400)
  }
  const [ok, current] = await redis.eval<string[], [number, number]>(
    SAVE, [`chores:room:${room}`], [String(version), data, String(TTL_SECONDS)])
  return ok ? json({ version: current }) : json({ error: 'Conflict', version: current }, 409)
}

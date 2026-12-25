import { readSigns } from '../shared'
import { cacheControl } from './cache'
import { Rooms, isSeatToken, type RoomRecord, silenceLimit, LOBBY_REPLACEMENT_DELAY } from './rooms'

interface Statement {
  bind(...args: (number | string)[]): Omit<Statement, 'bind'>
  first<T>(): Promise<T | null>
  run(): Promise<{ meta: { changes: number } }>
}
interface Database {
  prepare(sql: string): Pick<Statement, 'bind'>
}
type Env = { DB: Database; ASSETS?: { fetch(request: Request): Promise<Response> } }
const CAPACITY = 100
type Row = { revision: number; snapshot: string }

const json = (value: unknown, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  })
const failure = (message: string, status = 400) =>
  json({ events: [{ type: 'error', message }], version: 0, now: Date.now() }, status)

// Only count creations. Polls do not touch a global counter. Bucket IDs
// rotate each minute, and the admission table contains no raw IP addresses.
async function admit(db: Database, request: Request, now: number) {
  const minute = Math.floor(now / 60000)
  const bytes = new TextEncoder().encode(
    minute + '|' + (request.headers.get('cf-connecting-ip') || 'shared'),
  )
  const key = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
    .slice(0, 16)
    .join('-')
  const result = await db
    .prepare(
      'INSERT INTO admissions(bucket,attempts,expiry) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 WHERE attempts<12 RETURNING attempts',
    )
    .bind(key, now + 120000)
    .first()
  if (!result) return false
  for (const table of ['arenas', 'admissions']) {
    await db
      .prepare(
        'DELETE FROM ' +
          table +
          ' WHERE rowid IN (SELECT rowid FROM ' +
          table +
          ' WHERE expiry<=? LIMIT 32)',
      )
      .bind(now)
      .run()
  }
  return true
}

async function handle(req: Request, db: Database) {
  if (req.method !== 'POST' || !req.headers.get('content-type')?.startsWith('application/json'))
    return failure('Expected JSON.')
  const origin = req.headers.get('origin')
  if (
    (origin && origin !== new URL(req.url).origin) ||
    req.headers.get('sec-fetch-site') === 'cross-site'
  )
    return failure('Open this game directly.', 403)
  if (Number(req.headers.get('content-length')) > 1024) return failure('Request too large.', 413)
  let input
  try {
    const reader = req.body?.getReader()
    if (!reader) return failure('Empty request.')
    let text = ''
    const decoder = new TextDecoder()
    let size = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > 1024) {
        void reader.cancel()
        return failure('Request too large.', 413)
      }
      text += decoder.decode(value, { stream: true })
    }
    input = JSON.parse(text + decoder.decode())
  } catch {
    return failure('Invalid request.')
  }
  const event = input?.event
  const type = event?.type
  if (
    ![
      'check',
      'create',
      'join',
      'resume',
      'ready',
      'mode',
      'sign',
      'rematch',
      'poll',
      'leave',
    ].includes(type)
  )
    return failure('Unknown room command.')
  if (type === 'sign' && !readSigns(event)) return failure('Invalid sign.')
  if (type === 'join' && event.token !== undefined && !isSeatToken(event.token))
    return failure('Invalid seat.')
  const creating = type === 'create'
  const code = event.room ?? input.room
  if (!creating && (typeof code !== 'string' || !/^[A-HJ-NP-Z2-9]{10}$/.test(code)))
    return failure('Room not found or expired.', 404)
  if (creating && !(await admit(db, req, Date.now())))
    return failure('Too many new rooms. Try again in a minute.', 429)
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now()
    const row = creating
      ? null
      : await db
          .prepare('SELECT revision,snapshot FROM arenas WHERE code=? AND expiry>?')
          .bind(code, now)
          .first<Row>()
    if (!creating && !row) return failure('Room not found or expired.', 404)
    const saved: RoomRecord | null = row ? JSON.parse(row.snapshot) : null
    if (type === 'check' && saved) {
      if (saved.room.sessions[1]) return failure('This room is full.', 409)
      if (saved.seen[0] + silenceLimit(saved.room.state.phase) <= now)
        return failure('Room not found or expired.', 404)
      return json({ available: true })
    }
    const outcome = new Rooms(100, 10).request(saved, event, input.token ?? event.token, now)
    if (!outcome.record)
      return failure(
        outcome.error ?? 'Invalid request.',
        outcome.error?.startsWith('Invalid seat') ? 403 : 409,
      )
    const { room } = outcome.record
    const snapshot = JSON.stringify(outcome.record)
    // The room closes when the first seat expires, even if its rival keeps polling.
    const expiry = Math.min(
      room.idleUntil,
      Math.min(...outcome.record.seen) + silenceLimit(room.state.phase),
    )
    let version = row?.revision ?? 0
    // Compare-and-swap makes racing players retry against the winner's
    // committed state. A normal poll is just one indexed read.
    if (snapshot !== row?.snapshot) {
      let changed
      if (!row) {
        changed = await db
          .prepare(
            'INSERT OR IGNORE INTO arenas(code,revision,expiry,snapshot) SELECT ?,1,?,? WHERE (SELECT COUNT(*) FROM arenas WHERE expiry>?)<?',
          )
          .bind(room.state.room, expiry, snapshot, now, CAPACITY)
          .run()
        if (!changed.meta.changes) {
          // Recheck capacity and choose the victim inside the same write. A
          // concurrent heartbeat, match start or create cannot race the selection.
          changed = await db
            .prepare(
              `UPDATE OR IGNORE arenas SET code=?, revision=1, expiry=?, snapshot=?
              WHERE (SELECT COUNT(*) FROM arenas WHERE expiry>?)=?
                AND code=(
                  SELECT a.code FROM arenas a, json_each(a.snapshot, '$.seen') seat
                  WHERE a.expiry>? AND json_extract(a.snapshot, '$.room.state.phase')='lobby'
                  GROUP BY a.code
                  HAVING MAX(seat.value) < ?
                  ORDER BY MAX(seat.value), a.code LIMIT 1
                )`,
            )
            .bind(
              room.state.room,
              expiry,
              snapshot,
              now,
              CAPACITY,
              now,
              now - LOBBY_REPLACEMENT_DELAY,
            )
            .run()
        }
        if (!changed.meta.changes)
          return failure('All arenas are busy. Please try again later.', 429)
      } else if (room.state.phase === 'left') {
        changed = await db
          .prepare('DELETE FROM arenas WHERE code=? AND revision=?')
          .bind(code, version)
          .run()
      } else {
        changed = await db
          .prepare(
            'UPDATE arenas SET snapshot=?,expiry=?,revision=revision+1 WHERE code=? AND revision=?',
          )
          .bind(snapshot, expiry, code, version)
          .run()
      }
      if (!changed.meta.changes) continue
      version++
    }
    const events = outcome.events
    if (version !== input.version || type !== 'poll')
      events.push({ type: 'state', state: room.state, now })
    return json({ version, now, events })
  }
  return json({ retry: true }, 503)
}

export default {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url)
    if (url.pathname === '/api/duel') {
      try {
        return await handle(req, env.DB)
      } catch {
        return json({ retry: true }, 503)
      }
    }
    if (url.pathname === '/health') return json({ ok: true })
    if (!env.ASSETS) return new Response('Not found', { status: 404 })
    const res = await env.ASSETS.fetch(req)
    const headers = new Headers(res.headers)
    // A missing file can fall back to the page, which must never be kept for a year.
    const page = headers.get('content-type')?.startsWith('text/html')
    if (res.ok || res.status === 304)
      headers.set('Cache-Control', cacheControl(page ? '/' : url.pathname))
    headers.set('Referrer-Policy', 'no-referrer')
    headers.set('Permissions-Policy', 'camera=(self), microphone=()')
    return new Response(res.body, { status: res.status, headers })
  },
}

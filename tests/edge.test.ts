import test from 'node:test'
import assert from 'node:assert/strict'
import { createEdgeDb } from './edge-db'
import worker from '../server/edge'

function simulation() {
  const { DB, data } = createEdgeDb()
  let calls = 0
  async function post(event: object, player?: { room: string; token: string }, version?: number) {
    const res = await worker.fetch(
      new Request('https://game.test/api/duel', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://game.test',
          'cf-connecting-ip': '192.0.2.' + (calls++ % 15),
        },
        body: JSON.stringify({ event, room: player?.room, token: player?.token, version }),
      }),
      { DB },
    )
    const result = await res.json()
    return {
      status: res.status,
      state: result.events?.find((e: { type: string }) => e.type === 'state')?.state,
      seat: result.events?.find((e: { type: string }) => e.type === 'welcome'),
      ...result,
    }
  }
  return { post, data }
}

test('edge API isolates two seats and commits one simultaneous hit, supports resume and leave', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { post, data } = simulation()
  const a = await post({ type: 'create', name: 'Ember' })
  assert.equal(a.status, 200)
  const room = a.seat.room
  assert.equal((await post({ type: 'check', room })).available, true)
  const guests = await Promise.all(
    ['Frost', 'Other'].map((name) => post({ type: 'join', room, name })),
  )
  assert.deepEqual(guests.map((g) => g.status).sort(), [200, 409])
  const b = guests.find((g) => g.status === 200)
  assert.equal(JSON.stringify(b).includes(a.seat.token), false)
  assert.equal((await post({ type: 'poll' }, { room, token: 'bad' })).status, 403)
  assert.equal((await post({ type: 'check', room })).status, 409)
  await Promise.all([a, b].map((p) => post({ type: 'ready', value: true }, p.seat)))
  t.mock.timers.tick(3100)
  const { state, version } = await post({ type: 'poll' }, a.seat)
  assert.equal(state.phase, 'battle')
  assert.equal((await post({ type: 'poll' }, a.seat, version)).events.length, 0)
  for (const [index, sign] of state.sequence.entries())
    await Promise.all(
      [a, b].map((p) => post({ type: 'sign', turn: state.turn, sign, index }, p.seat)),
    )
  const settled = await post({ type: 'poll' }, b.seat)
  assert.equal(settled.state.phase, 'attack')
  assert.equal(settled.state.players[0].hp + settled.state.players[1].hp, 166)
  t.mock.timers.tick(10000)
  await post({ type: 'poll' }, b.seat)
  t.mock.timers.tick(10000)
  const paused = await post({ type: 'poll' }, b.seat)
  assert.equal(paused.state.phase, 'paused')
  assert.ok(paused.state.until > Date.now())
  const resume = await post({ type: 'resume', token: a.seat.token, room })
  assert.equal(resume.seat.token, a.seat.token)
  assert.equal(resume.state.phase, 'countdown')
  await post({ type: 'leave' }, b.seat)
  assert.equal((await post({ type: 'poll' }, a.seat)).status, 404)
  assert.equal(data.prepare('SELECT count(*) AS n FROM arenas').get()?.n, 0)
})

test('edge pilot limits new admissions, allows existing pairs to poll and reclaims abandoned rooms', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { post } = simulation()
  const create = () => post({ type: 'create', name: 'Test' })
  const players: { room: string; token: string }[] = []
  for (let i = 0; i < 100; i++) players.push((await create()).seat)
  assert.equal((await create()).status, 429)
  const results = await Promise.all(players.map((p) => post({ type: 'poll' }, p)))
  assert.ok(results.every((r, i) => r.state.room === players[i].room))
  t.mock.timers.tick(618000)
  assert.equal((await post({ type: 'poll' }, players[0])).status, 404)
  assert.equal((await create()).status, 200)
})

test('edge rejects malformed batches and accepts a bounded ordered finish', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { post } = simulation()
  const a = await post({ type: 'create', name: 'Ember' })
  const b = await post({ type: 'join', room: a.seat.room, name: 'Frost' })
  for (const player of [a, b]) await post({ type: 'ready', value: true }, player.seat)
  t.mock.timers.tick(3100)
  const { state } = await post({ type: 'poll' }, a.seat)
  const submit = (index: number, signs: unknown) =>
    post({ type: 'sign', turn: state.turn, index, signs }, a.seat)
  for (const signs of [[], 'palm', ['palm', 'bad'], Array(5).fill('palm')])
    assert.equal((await submit(0, signs)).status, 400)
  for (const index of [-1, 0.5, 4]) assert.equal((await submit(index, ['palm'])).status, 400)
  assert.equal((await submit(0, ['x'.repeat(1024)])).status, 413)
  const result = await submit(0, state.sequence)
  assert.equal(result.state.players[1].hp, 66)
  assert.equal(result.state.players[0].hits, 1)
})

test('hosted lobby allows a five-minute invite break and keeps battle deadlines', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { post } = simulation()
  const host = (await post({ type: 'create', name: 'Host' })).seat
  const room = host.room
  t.mock.timers.tick(300000)
  assert.equal((await post({ type: 'check', room })).available, true)
  assert.equal((await post({ type: 'create', name: 'Other' })).status, 200)
  const guest = (await post({ type: 'join', room, name: 'Guest' })).seat
  const back = await post({ type: 'resume', room, token: host.token })
  assert.deepEqual(back.seat, host)
  assert.equal(back.state.players[0].name, 'Host')
  t.mock.timers.tick(300000)
  assert.deepEqual((await post({ type: 'resume', room, token: guest.token })).seat, guest)
  for (const player of [host, guest]) await post({ type: 'ready', value: true }, player)
  t.mock.timers.tick(3000)
  assert.equal((await post({ type: 'poll' }, guest)).state.phase, 'battle')
  t.mock.timers.tick(15000)
  const paused = await post({ type: 'poll' }, guest)
  assert.equal(paused.state.phase, 'paused')
  assert.equal(paused.state.until, Date.now() + 45000)
  t.mock.timers.tick(45000)
  assert.equal((await post({ type: 'poll' }, host)).status, 404)
})

test('hosted lobby check, join and resume expire at 18 seconds plus ten minutes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { post } = simulation()
  const { room, token } = (await post({ type: 'create', name: 'Host' })).seat
  t.mock.timers.tick(617999)
  assert.equal((await post({ type: 'check', room })).available, true)
  t.mock.timers.tick(1)
  for (const event of [
    { type: 'check', room },
    { type: 'resume', room, token },
    { type: 'join', room, name: 'Guest' },
  ])
    assert.equal((await post(event)).status, 404)
})

test('at capacity concurrent creates replace only the longest-silent lobbies', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 100000 })
  const { post, data } = simulation()
  const create = () => post({ type: 'create', name: 'Host' })
  const first = (await create()).seat
  const pair = (await create()).seat
  const active = (await post({ type: 'join', room: pair.room, name: 'Guest' })).seat
  t.mock.timers.tick(1000)
  const second = (await create()).seat
  t.mock.timers.tick(62000)
  await post({ type: 'poll' }, active)
  const match = (await create()).seat
  const rival = (await post({ type: 'join', room: match.room, name: 'Rival' })).seat
  for (const seat of [match, rival]) await post({ type: 'ready', value: true }, seat)
  for (let i = 0; i < 96; i++) assert.equal((await create()).status, 200)
  assert.equal((await create()).status, 429)
  t.mock.timers.tick(1001)
  assert.equal((await create()).status, 200)
  assert.equal((await post({ type: 'check', room: first.room })).status, 404)
  assert.equal((await post({ type: 'check', room: second.room })).available, true)
  const results = await Promise.all([create(), create(), create()])
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 429, 429])
  assert.equal((await post({ type: 'check', room: second.room })).status, 404)
  assert.equal((await post({ type: 'poll' }, active)).state.phase, 'lobby')
  assert.equal((await post({ type: 'poll' }, match)).state.phase, 'countdown')
  assert.equal(data.prepare('SELECT count(*) AS n FROM arenas').get()?.n, 100)
})

test('versioned files are kept for a year and the page is always revalidated', async () => {
  const { DB } = createEdgeDb()
  const cached = async (path: string, type: string, status = 200) => {
    const ASSETS = {
      fetch: async () => new Response(null, { status, headers: { 'Content-Type': type } }),
    }
    const res = await worker.fetch(new Request('https://game.test' + path), { DB, ASSETS })
    return res.headers.get('cache-control')
  }
  const year = 'public, max-age=31536000, immutable'
  assert.equal(await cached('/vision/wasm-1/a.wasm', 'application/wasm'), year)
  assert.equal(await cached('/assets/index-abc.js', 'text/javascript'), year)
  assert.equal(await cached('/', 'text/html'), 'no-cache')
  // A missing file must not leave the fallback page cached under its name.
  assert.equal(await cached('/assets/old.js', 'text/html; charset=utf-8'), 'no-cache')
  assert.equal(await cached('/vision/old.task', 'text/plain', 404), null)
})

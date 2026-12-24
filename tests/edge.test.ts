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
  t.mock.timers.tick(65000)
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

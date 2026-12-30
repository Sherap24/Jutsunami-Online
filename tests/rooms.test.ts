import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import test from 'node:test'
import { WebSocket } from 'ws'
import { Rooms } from '../server/rooms'
import { attachSocket } from '../server/socket'
import { cutaways, type Match, type ServerEvent, type Sign } from '../shared'

function peer() {
  const events: ServerEvent[] = []
  let state: Match
  let token: string
  return {
    send(event: ServerEvent) {
      events.push(structuredClone(event))
      if (event.type === 'state') state = structuredClone(event.state)
      if (event.type === 'welcome') token = event.token
    },
    get state() {
      return state
    },
    get token() {
      return token
    },
    get last() {
      return events.at(-1)
    },
  }
}

function duel(hp = 100) {
  const rooms = new Rooms(hp)
  const a = peer(),
    b = peer()
  rooms.receive(a.send, { type: 'create', name: ' Ada ' }, 0)
  const room = a.state.room
  rooms.receive(b.send, { type: 'join', room, name: 'Bob' }, 0)
  rooms.receive(a.send, { type: 'ready', value: true }, 0)
  rooms.receive(b.send, { type: 'ready', value: true }, 0)
  const sign = (player: typeof a, index: number, sign: Sign, now: number, turn = a.state.turn) =>
    rooms.receive(player.send, { type: 'sign', index, sign, turn }, now)
  const finish = (player: typeof a, now: number) =>
    a.state.sequence.forEach((s, i) => sign(player, i, s, now))
  return { rooms, a, b, room, sign, finish }
}

test('invalid room, name, join and resume attempts never replace seats or leak credentials', () => {
  const { rooms, a, b, room } = duel()
  const outsider = peer()
  assert.match(room, /^[A-Z2-9]{6}$/)
  assert.equal(a.state.players[0]?.name, 'Ada')
  assert.notEqual(a.token, b.token)
  assert.ok(!JSON.stringify(a.state).includes(b.token))
  for (const attempt of [
    { type: 'join', room: 'expired', name: 'Bob' },
    { type: 'join', room, name: 'Charlie' },
    { type: 'create', name: '  ' },
    { type: 'create', name: 'x'.repeat(17) },
    { type: 'create', name: 'a\u202Eb' },
    { type: 'resume', room, token: 'bad' },
  ]) {
    rooms.receive(outsider.send, attempt, 10)
    assert.equal(outsider.last?.type, 'error')
  }
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.phase, 'countdown')
})

test('server receipt order resolves simultaneous finishes exactly once and ignores stale inputs', () => {
  const { rooms, a, b, sign, finish } = duel()
  assert.equal(a.state.until, 3000)
  assert.deepEqual(a.state.sequence, ['palm', 'fist', 'peace'])
  finish(a, 2999)
  rooms.tick(3000)
  sign(a, 1, 'fist', 3000)
  sign(a, 0, 'fist', 3000)
  assert.equal(a.state.players[0]?.progress, 0)
  const first = a.state.turn
  for (const player of [a, b]) {
    sign(player, 0, 'palm', 3100)
    sign(player, 0, 'palm', 3100)
    sign(player, 1, 'fist', 3200)
  }
  sign(b, 2, 'peace', 3300)
  sign(a, 2, 'peace', 3300)
  sign(b, 2, 'peace', 3300)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.winner, 1)
  assert.equal(a.state.players[0]?.hp, 66)
  assert.equal(a.state.players[1]?.hp, 100)
  assert.equal(b.state.players[1]?.fastest, 300)
  assert.equal(a.state.phase, 'attack')
  rooms.tick(5800)
  assert.equal(a.state.round, 2)
  assert.notEqual(a.state.turn, first)
  sign(a, 0, a.state.sequence[0], 7301, first)
  assert.equal(a.state.players[0]?.progress, 0)
})

test('both clients agree on knockout, stats and unanimous rematch', () => {
  const { rooms, a, b, finish } = duel()
  for (let i = 1; i <= 3; i++) {
    const start = a.state.until
    rooms.tick(start)
    assert.equal(a.state.round, i)
    finish(a, start + 300 * i)
    assert.equal(a.state.damage, i === 3 ? 32 : 34)
    rooms.tick(a.state.until)
  }
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.phase, 'results')
  assert.equal(a.state.winner, 0)
  assert.equal(a.state.players[0]?.hits, 3)
  assert.equal(a.state.players[0]?.fastest, 300)
  assert.equal(a.state.players[1]?.hp, 0)
  const vote = { type: 'rematch', value: true }
  rooms.receive(a.send, vote, 16000)
  rooms.receive(a.send, vote, 16001)
  assert.equal(a.state.phase, 'results')
  rooms.receive(b.send, vote, 16002)
  assert.equal(b.state.phase, 'countdown')
  assert.equal(b.state.round, 1)
  assert.equal(b.state.winner, null)
  for (const player of b.state.players) {
    assert.equal(player?.hits, 0)
    assert.equal(player?.hp, 100)
    assert.equal(player?.rematch, false)
    assert.equal(player?.fastest, null)
  }
  assert.deepEqual(a.state, b.state)
})

test('longer duels use four signs, a blast every fourth round, and the same damage', () => {
  const { rooms, a, finish } = duel(200)
  const rounds = []
  while (a.state.phase !== 'results') {
    const { round, sequence, attack } = a.state
    assert.equal(sequence.length, round > 2 ? 4 : 3)
    // The hand has to leave each sign before it can count again.
    sequence.forEach((sign, i) => i && assert.notEqual(sign, sequence[i - 1]))
    rounds.push(attack === 'Aura Overload')
    finish(a, a.state.until + 100)
    assert.equal(a.state.damage, round === 6 ? 30 : 34)
    rooms.tick(a.state.until)
  }
  assert.deepEqual(rounds, [false, false, false, true, false, false])
})

test('a duel saved by an older release drops a retired sign and can be finished', () => {
  const { rooms, a, b } = duel()
  rooms.tick(3000)
  const saved = JSON.parse(JSON.stringify(rooms.only))
  saved.state.sequence = ['fist', '67']
  saved.state.attack = 'Six Seven'
  const after = new Rooms()
  after.restore(saved, [a.send, b.send], 3100)
  const { turn, sequence } = after.only!.state
  assert.deepEqual(sequence, ['palm', 'fist', 'peace'])
  after.receive(a.send, { type: 'sign', turn, index: 0, signs: sequence }, 3200)
  assert.equal(a.state.phase, 'attack')
  assert.equal(a.state.attack, 'Aura Overload')
  assert.equal(a.state.players[1]?.hp, 66)
})

test('refresh rotates turns, preserves damage, and retires the previous socket', () => {
  const { rooms, a, b, room, finish, sign } = duel()
  finish(a, 3050)
  rooms.disconnect(b.send, 3100)
  rooms.tick(5550)
  assert.equal(a.state.phase, 'paused')
  assert.equal(a.state.players[1]?.hp, 66)
  const replacement = peer()
  rooms.receive(replacement.send, { type: 'resume', token: b.token, room }, 6000)
  assert.equal(a.state.phase, 'countdown')
  assert.deepEqual(a.state, replacement.state)
  const stale = a.state.turn
  sign(a, 0, a.state.sequence[0], 9150)
  assert.equal(a.state.players[0]?.progress, 1)
  const refresh = peer()
  rooms.receive(refresh.send, { type: 'resume', token: b.token, room }, 9300)
  rooms.disconnect(replacement.send, 9301)
  assert.equal(replacement.last?.type, 'error')
  assert.notEqual(a.state.turn, stale)
  assert.equal(refresh.state.players[0]?.progress, 0)
  assert.equal(a.state.players[1]?.hp, 66)
  sign(a, 0, a.state.sequence[0], 12600, stale)
  finish(replacement, 12601)
  assert.equal(a.state.players[0]?.progress, 0)
  assert.equal(a.state.players[1]?.progress, 0)
  finish(refresh, 12602)
  assert.equal(a.state.winner, 1)
})

test('leave, idle and reconnect deadlines release rooms, including for late arrivals', () => {
  for (const reason of ['leave', 'idle', 'disconnect']) {
    const { rooms, a, b, room } = duel()
    if (reason === 'leave') rooms.receive(b.send, { type: 'leave' }, 1)
    if (reason === 'disconnect') rooms.disconnect(b.send, 1)
    const now = reason === 'idle' ? 1_800_000 : 45001
    rooms.receive(b.send, { type: 'resume', room, token: b.token }, now)
    assert.equal(a.state.phase, 'left')
    // Already-connected idle sockets get the final state before any new command.
    rooms.receive(b.send, { type: 'resume', room, token: b.token }, now + 1)
    assert.equal(b.last?.type, 'error')
    rooms.receive(a.send, { type: 'create', name: 'New' }, now + 1)
    assert.equal(a.state.phase, 'lobby')
  }
})

test('WebSocket transport checks origin, synchronizes clocks and rejects invalid JSON', async (t) => {
  const server = createServer()
  attachSocket(server)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const host = '127.0.0.1:' + address.port
  const url = 'ws://' + host + '/ws'
  const denied = new WebSocket(url, { origin: 'https://example.org' })
  await assert.rejects(once(denied, 'open'))
  const ws = new WebSocket(url, { origin: 'http://' + host })
  t.after(() => ws.terminate())
  await once(ws, 'open')
  ws.send(JSON.stringify({ type: 'ping', at: 42 }))
  const [data] = await once(ws, 'message')
  const pong = JSON.parse(data.toString())
  assert.equal(pong.type, 'pong')
  assert.equal(pong.at, 42)
  assert.ok(Number.isFinite(pong.now))
  ws.send('not JSON')
  const [code] = await once(ws, 'close')
  assert.equal(code, 1007)
})

test('disconnecting both seats keeps independent recovery deadlines', () => {
  const { rooms, a, b, room } = duel()
  rooms.disconnect(a.send, 1000)
  rooms.disconnect(b.send, 2000)
  rooms.receive(a.send, { type: 'resume', room, token: a.token }, 45000)
  assert.equal(a.state.phase, 'paused')
  assert.equal(a.state.until, 47000)
  rooms.tick(46000)
  rooms.receive(b.send, { type: 'resume', room, token: b.token }, 46001)
  assert.equal(b.state.phase, 'countdown')
  assert.deepEqual(a.state, b.state)
})

test('cutaways agree on both screens, survive a pause, and rotate on a rematch', () => {
  const { a, b, rooms, finish } = duel()
  const openings = new Set()
  for (let match = 0; match < 3; match++) {
    const first = a.state.attack
    openings.add(first)
    const seen = new Set<string>()
    const now = a.state.until
    rooms.disconnect(b.send, now - 200)
    rooms.receive(b.send, { type: 'resume', room: a.state.room, token: b.token }, now)
    assert.equal(a.state.attack, first)
    for (let i = 1; i <= 3; i++) {
      assert.equal(a.state.attack, b.state.attack)
      seen.add(a.state.attack)
      finish(a, a.state.until + 500)
      const end = a.state.until
      rooms.tick(end)
      if (i === 3)
        for (const peer of [a, b])
          rooms.receive(peer.send, { type: 'rematch', value: true }, end + 100)
    }
    assert.deepEqual([...seen].sort(), [...cutaways].sort())
  }
  assert.equal(openings.size, 3)
})

test('ordered batches skip acknowledged steps, reject gaps and cannot replay hits', () => {
  const { rooms, a, b } = duel()
  rooms.tick(3000)
  const { turn, sequence } = a.state
  const send = (index: number, signs: Sign[]) =>
    rooms.receive(a.send, { type: 'sign', turn, index, signs }, 3100)
  send(1, sequence.slice(1))
  assert.equal(a.state.players[0]?.progress, 0)
  send(0, ['palm', 'peace', 'peace'])
  assert.equal(a.state.players[0]?.progress, 1)
  send(0, sequence.slice(0, 2))
  send(0, ['palm'])
  assert.equal(a.state.players[0]?.progress, 2)
  send(1, sequence.slice(1))
  send(0, sequence)
  assert.equal(a.state.players[0]?.hits, 1)
  assert.equal(b.state.players[1]?.hp, 66)
  rooms.tick(a.state.until)
  rooms.tick(a.state.until)
  send(0, a.state.sequence)
  assert.equal(a.state.players[0]?.progress, 0)
  assert.equal(b.state.players[1]?.hp, 66)
})

test('socket lobby seats survive five minutes away and expire at ten minutes', () => {
  const rooms = new Rooms()
  const host = peer(),
    guest = peer()
  rooms.receive(host.send, { type: 'create', name: 'Host' }, 0)
  const room = host.state.room
  rooms.disconnect(host.send, 100)
  rooms.receive(guest.send, { type: 'join', room, name: 'Guest' }, 300100)
  assert.equal(guest.state?.phase, 'lobby')
  rooms.receive(host.send, { type: 'resume', room, token: host.token }, 300101)
  assert.equal(host.state.players[0]?.online, true)
  assert.equal(host.state.players[0]?.name, 'Host')
  rooms.disconnect(guest.send, 300102)
  rooms.receive(guest.send, { type: 'resume', room, token: guest.token }, 900101)
  for (const player of [host, guest])
    rooms.receive(player.send, { type: 'ready', value: true }, 900102)
  rooms.tick(903102)
  assert.equal(host.state.phase, 'battle')
  rooms.disconnect(host.send, 903103)
  rooms.tick(948102)
  assert.equal(guest.state.phase, 'paused')
  rooms.tick(948103)
  assert.equal(guest.state.phase, 'left')

  rooms.receive(host.send, { type: 'create', name: 'Host' }, 1000000)
  const expired = host.state.room
  rooms.disconnect(host.send, 1000001)
  rooms.receive(guest.send, { type: 'join', room: expired, name: 'Guest' }, 1600001)
  assert.equal(guest.last?.type, 'error')
})

test('only the host changes the mode, between matches, and doing so withdraws votes', () => {
  const rooms = new Rooms(34)
  const a = peer(),
    b = peer()
  const send = (player: typeof a, event: object, now: number) =>
    rooms.receive(player.send, event, now)
  send(a, { type: 'create', name: 'Ada' }, 0)
  assert.equal(a.state.mode, 'next')
  send(b, { type: 'join', name: 'Bob', room: a.state.room }, 0)
  send(b, { type: 'ready', value: true }, 0)
  send(b, { type: 'mode', value: 'memory' }, 1)
  for (const value of ['hard', null, 'next']) send(a, { type: 'mode', value }, 1)
  assert.equal(a.state.mode, 'next')
  assert.equal(a.state.players[1]?.ready, true)
  send(a, { type: 'mode', value: 'memory' }, 2)
  assert.equal(b.state.mode, 'memory')
  assert.equal(b.state.players[1]?.ready, false)
  for (const p of [a, b]) send(p, { type: 'ready', value: true }, 3)
  for (const now of [4, 3003]) {
    send(a, { type: 'mode', value: 'next' }, now)
    assert.equal(a.state.mode, 'memory')
  }
  const { turn, sequence } = a.state
  send(a, { type: 'sign', turn, index: 0, signs: sequence }, 3100)
  rooms.tick(a.state.until)
  assert.equal(a.state.phase, 'results')
  send(b, { type: 'rematch', value: true }, 6000)
  send(a, { type: 'mode', value: 'next' }, 6001)
  assert.equal(b.state.mode, 'next')
  assert.equal(b.state.players[1]?.rematch, false)
})

test('memory mode gives every round the full countdown', () => {
  for (const [mode, wait] of [
    ['next', 1500],
    ['memory', 3000],
  ] as const) {
    const rooms = new Rooms()
    const a = peer(),
      b = peer()
    rooms.receive(a.send, { type: 'create', name: 'Ada' }, 0)
    rooms.receive(b.send, { type: 'join', name: 'Bob', room: a.state.room }, 0)
    rooms.receive(a.send, { type: 'mode', value: mode }, 0)
    for (const p of [a, b]) rooms.receive(p.send, { type: 'ready', value: true }, 0)
    assert.equal(a.state.until, 3000)
    rooms.tick(3000)
    const { turn, sequence } = a.state
    rooms.receive(a.send, { type: 'sign', turn, index: 0, signs: sequence }, 3100)
    const end = a.state.until
    rooms.tick(end)
    assert.equal(a.state.round, 2)
    assert.equal(a.state.until - end, wait)
  }
})

test('video details pass between two players only while both agree', () => {
  const rooms = new Rooms(34)
  const a = peer(),
    b = peer()
  const heard: unknown[] = []
  const listen = (event: Parameters<typeof b.send>[0]) => {
    if (event.type === 'signal') heard.push(event.data)
    b.send(event)
  }
  const data = { id: 'one', description: { type: 'offer', sdp: 'v=0' } }
  rooms.receive(a.send, { type: 'create', name: 'Ada' }, 0)
  rooms.receive(listen, { type: 'join', name: 'Bob', room: a.state.room }, 0)
  const { token } = rooms.only!.sessions[1]!
  rooms.receive(a.send, { type: 'signal', data }, 0)
  rooms.receive(a.send, { type: 'video', value: true }, 0)
  rooms.receive(a.send, { type: 'video', value: 'yes' }, 0)
  rooms.receive(a.send, { type: 'signal', data }, 0)
  assert.equal(b.state.players[0]?.video, true)
  assert.deepEqual(heard, [])
  rooms.receive(listen, { type: 'video', value: true }, 0)
  rooms.receive(a.send, { type: 'signal', data }, 0)
  assert.deepEqual(heard, [data])
  assert.ok(!JSON.stringify(rooms.only).includes('v=0'))

  for (const p of [a.send, listen]) rooms.receive(p, { type: 'ready', value: true }, 1)
  assert.equal(a.state.phase, 'countdown')
  assert.deepEqual(
    a.state.players.map((p) => p?.video),
    [true, true],
  )
  // A returning browser has to agree again.
  rooms.disconnect(listen, 2)
  rooms.receive(listen, { type: 'resume', room: a.state.room, token }, 3)
  assert.equal(a.state.players[1]?.video, false)
  rooms.receive(a.send, { type: 'signal', data }, 4)
  assert.equal(heard.length, 1)
})

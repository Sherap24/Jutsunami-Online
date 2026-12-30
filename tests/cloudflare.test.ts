import test from 'node:test'
import assert from 'node:assert/strict'
import type { Match, ServerEvent, Sign } from '../shared'
import {
  relayServers,
  RoomHost,
  type Attachment,
  type Context,
  type Socket,
} from '../cloudflare/room'

const code = 'ABCDEFGHJK'

class Wire implements Socket {
  open = true
  heard: Date | null = null
  events: ServerEvent[] = []
  constructor(public attachment: Attachment) {}
  send(message: string) {
    this.events.push(JSON.parse(message))
  }
  close() {
    this.open = false
  }
  serializeAttachment(value: Attachment) {
    this.attachment = structuredClone(value)
  }
  deserializeAttachment() {
    return structuredClone(this.attachment)
  }
  get state() {
    return this.events.filter((e) => e.type === 'state').at(-1)?.state as Match
  }
  get token() {
    return this.events.filter((e) => e.type === 'welcome').at(-1)!.token
  }
}

/** One room whose memory is wiped before every event, as after hibernation. */
function cloud(forget = true, blocks = Infinity) {
  let now = 1_000_000
  let alarm: number | undefined
  let host: RoomHost
  const data = new Map<string, string>()
  const wires: Wire[] = []
  const billed = { rows: 0, requests: 0, blocks: 1 }
  const more = async () => billed.blocks < blocks && !!++billed.blocks
  const ctx: Context = {
    storage: {
      kv: {
        get: <T>(key: string) => data.get(key) as T | undefined,
        put: (key, value) => {
          billed.rows++
          data.set(key, value)
        },
      },
      setAlarm: async (at) => {
        billed.rows++
        alarm = at
      },
      deleteAlarm: async () => {
        alarm = undefined
      },
      deleteAll: async () => {
        billed.rows++
        data.clear()
      },
    },
    getWebSockets: () => wires.filter((w) => w.open),
    getWebSocketAutoResponseTimestamp: (socket) => (socket as Wire).heard,
  }
  const wake = () => {
    if (forget || !host) host = new RoomHost(ctx, now, more)
    return host
  }
  const api = {
    billed,
    data,
    get now() {
      return now
    },
    connect(create = false) {
      billed.requests++
      const wire = new Wire({ code, create, payer: create ? 'payer' : undefined })
      wires.push(wire)
      return wire
    },
    send(wire: Wire, event: object) {
      billed.requests += 1 / 20
      wake().message(wire, JSON.stringify(event), now)
    },
    lose(wire: Wire) {
      wire.open = false
      wake().closed(wire, now)
    },
    status: () => wake().status(now),
    agreed: (token: unknown) => wake().agreed(token),
    /** Pass time, firing alarms and each connected client's pings. */
    pass(ms: number, alive = wires) {
      for (const end = now + ms; now < end;) {
        now += 100
        if (now % 3000 === 0)
          for (const wire of alive) {
            if (!wire.open) continue
            if (now % 15_000 === 0) api.send(wire, { type: 'ping', at: now })
            else {
              billed.requests += 1 / 20
              wire.heard = new Date(now)
            }
          }
        if (alarm !== undefined && alarm <= now) {
          alarm = undefined
          billed.requests++
          wake().alarm(now)
        }
      }
    },
  }
  return api
}

function lobby(forget = true) {
  const room = cloud(forget)
  const host = room.connect(true)
  room.send(host, { type: 'create', name: 'Host' })
  const guest = room.connect()
  room.send(guest, { type: 'join', name: 'Guest', room: code })
  return { room, host, guest }
}
function start(forget = true) {
  const duel = lobby(forget)
  for (const wire of [duel.host, duel.guest]) duel.room.send(wire, { type: 'ready', value: true })
  duel.room.pass(3100)
  assert.equal(duel.host.state.phase, 'battle')
  return duel
}
const sign = (state: Match, index: number, signs: Sign[]) => ({
  type: 'sign',
  turn: state.turn,
  index,
  signs,
})

test('a full match survives losing its memory before every event', () => {
  const { room, host, guest } = start()
  for (let round = 1; round <= 3; round++) {
    const { state } = host
    assert.equal(state.round, round)
    for (const [i, s] of state.sequence.entries()) {
      room.pass(2500)
      room.send(host, sign(state, i, [s]))
    }
    assert.equal(guest.state.phase, 'attack')
    assert.equal(guest.state.winner, 0)
    room.pass(4200)
  }
  assert.equal(guest.state.phase, 'results')
  assert.equal(guest.state.players[1]!.hp, 0)
  for (const wire of [host, guest]) room.send(wire, { type: 'rematch', value: true })
  assert.equal(guest.state.phase, 'countdown')
  assert.equal(guest.state.players[1]!.hp, 100)
})

test('one match uses few enough writes and requests for thousands a day', () => {
  const { room, host } = lobby()
  room.pass(60_000)
  assert.equal(host.state.phase, 'lobby')
  const duel = start()
  for (let round = 1; round <= 3; round++) {
    const { state } = duel.host
    for (const [i, s] of state.sequence.entries()) {
      duel.room.pass(2500)
      duel.room.send(duel.host, sign(state, i, [s]))
    }
    duel.room.pass(4200)
  }
  duel.room.pass(20_000)
  duel.room.send(duel.host, { type: 'leave' })
  const { rows, requests } = duel.room.billed
  console.log('one match:', rows, 'rows written,', requests.toFixed(1), 'requests')
  assert.ok(rows <= 32, rows + ' rows')
  assert.ok(requests <= 20, requests + ' requests')
  assert.equal(duel.room.data.size, 0, 'a closed room leaves nothing behind')
})

test('only the first guest gets the second seat, and only its token resumes it', () => {
  const { room, host, guest } = lobby()
  assert.equal(room.status(), 'full')
  const late = room.connect()
  room.send(late, { type: 'join', name: 'Late', room: code })
  assert.deepEqual(late.events, [{ type: 'error', message: 'This room is full.' }])
  const thief = room.connect()
  room.send(thief, { type: 'resume', room: code, token: 'guess' })
  assert.equal(thief.events[0].type, 'error')
  room.send(thief, { type: 'create', name: 'Thief' })
  assert.equal(thief.events.length, 1)
  assert.ok(!JSON.stringify(guest.events).includes(host.token))
  const tab = room.connect()
  room.send(tab, { type: 'resume', room: code, token: guest.token })
  assert.equal(tab.state.players[1]!.name, 'Guest')
  assert.equal(guest.events.at(-1)!.type, 'error')
  // The replaced tab no longer controls the seat, and its closing changes nothing.
  room.lose(guest)
  assert.equal(host.state.players[1]!.online, true)
})

test('a dropped player pauses the match and can return within 45 seconds', () => {
  const { room, host, guest } = start()
  const { token } = guest
  room.lose(guest)
  assert.equal(host.state.phase, 'paused')
  room.pass(40_000)
  const back = room.connect()
  room.send(back, { type: 'resume', room: code, token })
  assert.equal(host.state.phase, 'countdown')
  room.pass(3100)
  assert.equal(back.state.phase, 'battle')
  room.lose(back)
  room.pass(45_100)
  assert.equal(host.state.phase, 'left')
  assert.equal(room.status(), 'missing')
})

test('a connection lost while the room slept is noticed when it wakes', () => {
  const { room, host, guest } = start()
  guest.open = false
  room.send(host, { type: 'ping', at: room.now })
  assert.equal(host.state.phase, 'paused')
})

test('a phone that goes silent without closing is noticed within 35 seconds', () => {
  const { room, host, guest } = start()
  room.pass(6000)
  room.pass(35_000, [host])
  assert.equal(host.state.phase, 'paused')
  assert.equal(guest.open, false)
})

test('a lobby waits ten minutes for a host who is away sharing the invite', () => {
  const room = cloud()
  const host = room.connect(true)
  room.send(host, { type: 'create', name: 'Host' })
  const { token } = host
  room.lose(host)
  room.pass(300_000)
  assert.equal(room.status(), 'open')
  const guest = room.connect()
  room.send(guest, { type: 'join', name: 'Guest', room: code })
  const back = room.connect()
  room.send(back, { type: 'resume', room: code, token })
  assert.equal(guest.state.players[0]!.online, true)
  room.lose(back)
  room.pass(600_100)
  assert.equal(room.status(), 'missing')
})

test('oversized, malformed and flooding sockets are closed', () => {
  const { room, host } = lobby(false)
  for (const event of [{ type: 'x'.repeat(17_000) }]) {
    const wire = room.connect()
    room.send(wire, event)
    assert.equal(wire.open, false)
  }
  const flood = room.connect()
  for (let i = 0; i < 31; i++) room.send(flood, { type: 'ping', at: 1 })
  assert.equal(flood.open, false)
  assert.equal(host.open, true)
})

test('flipping video never saves the room, and consent survives hibernation', () => {
  const { room, host, guest } = lobby()
  const { rows } = room.billed
  for (let i = 0; i <= 200; i++) {
    room.pass(1000)
    room.send(host, { type: 'video', value: i % 2 === 0 })
  }
  assert.equal(room.billed.rows, rows)
  assert.equal(guest.state.players[0]!.video, true)
  room.send(guest, { type: 'video', value: true })
  assert.equal(room.agreed(host.token), true)
  room.send(host, { type: 'video', value: false })
  assert.equal(room.agreed(guest.token), false)
})

test('a player who floods settings cannot save the room without limit', async () => {
  const { room, host } = lobby(false)
  const { rows } = room.billed
  // An hour of one toggle every 400 ms, which stays under the message limit.
  for (let i = 0; i < 9000; i++) {
    room.pass(400, [])
    room.send(host, { type: 'ready', value: i % 2 === 0 })
    await new Promise(setImmediate)
  }
  assert.equal(host.open, true)
  assert.ok(room.billed.rows - rows < 3600, room.billed.rows - rows + ' rows')
})

test('a sleeping room remembers a granted block instead of taking more', async () => {
  const room = cloud(true)
  const host = room.connect(true)
  room.send(host, { type: 'create', name: 'Host' })
  for (let i = 0; room.billed.blocks < 2; i++) {
    room.pass(2000, [])
    room.send(host, { type: 'ready', value: i % 2 === 0 })
    await new Promise(setImmediate)
  }
  // Every ping wakes a room that has lost its memory.
  for (let i = 0; i < 100; i++) {
    room.pass(15_000)
    await new Promise(setImmediate)
  }
  assert.ok(room.billed.blocks <= 3, room.billed.blocks + ' blocks')
})

test('a room without more allowance closes and says why', async () => {
  const room = cloud(false, 3)
  const host = room.connect(true)
  room.send(host, { type: 'create', name: 'Host' })
  for (let i = 0; i < 2000 && host.open; i++) {
    room.pass(2000, [])
    room.send(host, { type: 'ready', value: i % 2 === 0 })
    await new Promise(setImmediate)
  }
  assert.equal(host.open, false)
  assert.equal((host.events.at(-1) as { limit?: boolean }).limit, true)
  assert.equal(room.data.size, 0)
  assert.ok(room.billed.rows <= 3 * 50 + 25, room.billed.rows + ' rows')
})

test('a video call survives hibernation, stays out of storage and needs a seat for its relay', () => {
  const { room, host, guest } = lobby()
  room.send(host, { type: 'video', value: true })
  assert.equal(room.agreed(host.token), false)
  room.send(guest, { type: 'video', value: true })
  const rows = room.billed.rows
  const data = { id: 'one', description: { type: 'offer', sdp: 'x'.repeat(8000) } }
  room.send(host, { type: 'signal', data })
  assert.deepEqual(guest.events.at(-1), { type: 'signal', data })
  assert.equal(room.billed.rows, rows)
  assert.ok(![...room.data.values()].join().includes('xxx'))
  assert.equal(room.agreed(host.token), true)
  assert.equal(room.agreed(guest.token), true)
  for (const token of ['guess', undefined, null]) assert.equal(room.agreed(token), false)
})

test('the relay is off unless every setting is present', () => {
  const env = { RELAY_URLS: 'turn:a:3478, turn:b:443?transport=tcp', RELAY_USERNAME: 'u' }
  assert.deepEqual(relayServers({}), [])
  assert.deepEqual(relayServers(env), [])
  assert.deepEqual(relayServers({ ...env, RELAY_PASSWORD: 'p' }), [
    { urls: ['turn:a:3478', 'turn:b:443?transport=tcp'], username: 'u', credential: 'p' },
  ])
})

import { advanceSign, cutaways, modes, readSigns, signIndex } from '../shared'
import type { Fighter, Match, Seat, ServerEvent, Sign, Signal } from '../shared'

// Public state is serialized as a whole. Seat credentials and connections stay separate.
export type Peer = (event: ServerEvent) => void
type Session = { token: string; peer: Peer | null; expires: number }
export type Room = {
  state: Match
  sessions: [Session, Session?]
  idleUntil: number
  started: number
  opener: number
}
const IDLE = 30 * 60_000
const OFFLINE = 18_000
const RECONNECT = 45_000
const LOBBY_RECONNECT = 10 * 60_000
const reconnectWindow = (phase: Match['phase']) => (phase === 'lobby' ? LOBBY_RECONNECT : RECONNECT)
export const silenceLimit = (phase: Match['phase']) => OFFLINE + reconnectWindow(phase)
export const LOBBY_REPLACEMENT_DELAY = OFFLINE + RECONNECT
// How long a connected player may go without a sign of life on Cloudflare.
export const silent = 15_000
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

// Web Crypto works in Node and in the hosted worker.
function randomInt(size: number) {
  return Math.floor((crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * size)
}

// A guest picks its own seat token, so repeating a join whose reply was lost
// returns the same seat instead of finding the room full.
export const isSeatToken = (token: unknown): token is string =>
  typeof token === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(token)
const repeatsJoin = (room: Room, event: Record<string, unknown>) =>
  event.type === 'join' && isSeatToken(event.token) && room.sessions[1]?.token === event.token

export const roomCode = (digits: number) =>
  Array.from({ length: digits }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
export const isRoomCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-HJ-NP-Z2-9]{10}$/.test(code)

export type RoomRecord = {
  room: Room
  seen: number[]
}

function fighter(name: string, hp: number): Fighter {
  return {
    name,
    online: true,
    ready: false,
    hp,
    progress: 0,
    hits: 0,
    fastest: null,
    rematch: false,
  }
}

function sequence(round: number): Sign[] {
  if (round === 1) return ['palm', 'fist', 'peace']
  if (round % 2 === 1) return [randomInt(2) ? 'palm' : 'fist', '67']
  const trio: Sign[] = ['palm', 'fist', 'peace']
  const combo: Sign[] = []
  while (trio.length) combo.push(...trio.splice(randomInt(trio.length), 1))
  if (round === 2 && combo.join() === 'palm,fist,peace') combo.reverse()
  if (round > 2) combo.push(combo[0])
  return combo
}

function countdown(room: Room, now: number, next: boolean) {
  const state = room.state
  if (next) {
    state.round++
    state.sequence = sequence(state.round)
    // Two different TV gags up front, then the motion special and energy
    // finisher. Keep the selection fixed when a paused turn restarts.
    state.attack =
      state.round <= 2
        ? cutaways[(room.opener + state.round - 1) % cutaways.length]
        : state.sequence.includes('67')
          ? 'Six Seven'
          : 'Aura Overload'
  }
  state.phase = 'countdown'
  state.turn = crypto.randomUUID()
  state.winner = null
  state.damage = 0
  // Memory players need the full countdown to study every combo.
  const quick = next && state.round > 1 && state.mode !== 'memory'
  state.until = now + (quick ? 1500 : 3000)
  for (const player of state.players) {
    player!.progress = 0
    player!.alt = 0
  }
  if (!state.players.every((p) => p?.online)) pause(room)
}

function pause(room: Room) {
  room.state.phase = 'paused'
  room.state.turn = ''
  room.state.until = Math.min(...room.sessions.map((s) => s!.expires))
}

function broadcast(room: Room, now: number) {
  for (const session of room.sessions) {
    session?.peer?.({ type: 'state', state: room.state, now })
  }
}

function play(room: Room, seat: Seat, event: Record<string, unknown>, now: number) {
  const state = room.state
  const player = state.players[seat]!
  const enemy = state.players[1 - seat]!
  if (state.phase !== 'battle' || event.turn !== state.turn) return
  const batch = readSigns(event)
  if (!batch) return
  const skip = signIndex(player) - batch.index
  if (skip < 0 || skip >= batch.signs.length) return
  for (let i = skip; i < batch.signs.length; i++) {
    if (!advanceSign(state.sequence, player, batch.signs[i])) return i > skip
    if (player.progress === state.sequence.length) break
  }
  if (player.progress < state.sequence.length) return true

  // Process in server receipt order. Changing phase here closes the turn atomically.
  state.phase = 'attack'
  state.until = now + 2500
  state.winner = seat
  state.damage = Math.min(enemy.hp, state.attack === 'Six Seven' ? 50 : 34)
  enemy.hp -= state.damage
  player.hits++
  player.fastest = Math.min(player.fastest ?? Infinity, now - room.started)
  return true
}

export class Rooms {
  private rooms = new Map<string, Room>()
  private active = new Map<Peer, { room: Room; seat: Seat }>()

  constructor(
    private readonly maxHp = 100,
    private readonly digits = 6,
    private readonly code?: string,
  ) {
    if (!Number.isInteger(maxHp) || maxHp < 1 || maxHp > 1000) {
      throw new Error('START_HP must be an integer from 1 to 1000')
    }
  }

  private create(name: string): Room {
    let code: string
    do {
      code = this.code ?? roomCode(this.digits)
    } while (this.rooms.has(code))
    const state: Match = {
      room: code,
      phase: 'lobby',
      maxHp: this.maxHp,
      mode: 'next',
      round: 0,
      turn: '',
      sequence: [],
      attack: 'Aura Overload',
      until: 0,
      winner: null,
      damage: 0,
      players: [fighter(name, this.maxHp), null],
    }
    const room: Room = {
      state,
      started: 0,
      opener: randomInt(cutaways.length),
      idleUntil: 0,
      sessions: [{ token: crypto.randomUUID(), peer: null, expires: Infinity }],
    }
    this.rooms.set(code, room)
    return room
  }

  private close(room: Room, now: number) {
    room.state.phase = 'left'
    room.state.until = 0
    broadcast(room, now)
    this.rooms.delete(room.state.room)
    for (const session of room.sessions) {
      if (session?.peer) this.active.delete(session.peer)
    }
  }

  private advance(room: Room, now: number) {
    const state = room.state
    if (now >= room.idleUntil || room.sessions.some((s) => now >= s!.expires)) {
      this.close(room, now)
      return
    }
    if (!state.until || now < state.until) return
    if (state.phase === 'countdown') {
      room.started = state.until
      state.phase = 'battle'
      state.until = 0
    } else if (state.phase === 'attack') {
      if (state.players.some((p) => p?.hp === 0)) {
        state.phase = 'results'
        state.until = 0
      } else countdown(room, now, true)
    }
    broadcast(room, now)
  }

  tick(now: number) {
    for (const room of this.rooms.values()) this.advance(room, now)
  }

  /** The room, where this instance hosts a single one. */
  get only(): Room | undefined {
    return this.rooms.values().next().value
  }

  /** Whether this token belongs to a player, and both players have video on. */
  agreed(token: unknown) {
    return this.videoSeat(token) !== null
  }
  videoSeat(token: unknown) {
    const room = this.only
    const seat = room?.sessions.findIndex((s) => s && s.token === token) ?? -1
    return seat >= 0 && room!.state.players.every((p) => p?.online && p.video) ? seat : null
  }

  /** When this room next changes without input. */
  deadline(room: Room) {
    return Math.min(
      room.idleUntil,
      room.state.until || Infinity,
      ...room.sessions.map((s) => s!.expires),
    )
  }

  /** Reload a saved room with the players who are still connected. */
  restore(room: Room, peers: (Peer | null)[], now: number) {
    this.rooms.set(room.state.room, room)
    room.sessions.forEach((session, index) => {
      const peer = peers[index]
      const online = room.state.players[index]!.online
      session!.peer = null
      // JSON stores Infinity as null.
      session!.expires ??= Infinity
      if (!online) return
      session!.peer = peer ?? (() => {})
      this.active.set(session!.peer, { room, seat: index as Seat })
    })
    // A connection that ended while the room was unloaded counts as lost now.
    room.sessions.forEach((session, index) => {
      if (session!.peer && !peers[index]) this.disconnect(session!.peer, now)
    })
  }

  disconnect(peer: Peer, now: number) {
    const active = this.active.get(peer)
    if (!active) return
    this.active.delete(peer)
    const { room, seat } = active
    const session = room.sessions[seat]!
    session.peer = null
    session.expires = now + reconnectWindow(room.state.phase)
    const player = room.state.players[seat]!
    player.online = false
    player.ready = false
    player.rematch = false
    player.video = false
    // An earned hit (including a KO) still resolves during a disconnect.
    if (['countdown', 'battle', 'paused'].includes(room.state.phase)) pause(room)
    broadcast(room, now)
  }

  receive(peer: Peer, message: unknown, now: number) {
    if (!message || typeof message !== 'object') return
    const event = message as Record<string, unknown>
    if (event.type === 'ping') {
      if (event.at === undefined) return peer({ type: 'pong' })
      if (typeof event.at === 'number' && Number.isFinite(event.at))
        return peer({ type: 'pong', at: event.at, now })
      return
    }
    const active = this.active.get(peer)
    if (!active) return this.enter(peer, event, now)
    const { room, seat } = active
    this.advance(room, now)
    const state = room.state
    if (state.phase === 'left') return
    if (event.type === 'leave') {
      state.players[seat]!.online = false
      room.sessions[seat]!.peer = null
      this.active.delete(peer)
      return this.close(room, now)
    }
    if (event.type === 'signal') {
      // Both players must have agreed. Nothing here is saved or broadcast.
      if (event.data && typeof event.data === 'object' && state.players.every((p) => p?.video))
        room.sessions[1 - seat]!.peer?.({ type: 'signal', data: event.data as Signal })
      return
    }
    if (event.type === 'sign') {
      if (!play(room, seat, event, now)) return
    } else if (event.type === 'video') {
      const player = state.players[seat]!
      if (typeof event.value !== 'boolean' || event.value === (player.video ?? false)) return
      player.video = event.value
    } else if (event.type === 'mode') {
      const mode = modes.find((m) => m === event.value)
      if (seat !== 0 || !mode || mode === (state.mode ?? 'next')) return
      if (state.phase !== 'lobby' && state.phase !== 'results') return
      state.mode = mode
      // Nobody should start a mode they did not agree to.
      for (const player of state.players) if (player) player.ready = player.rematch = false
    } else {
      const vote = state.phase === 'lobby' ? 'ready' : state.phase === 'results' ? 'rematch' : null
      if (!vote || event.type !== vote || typeof event.value !== 'boolean') return
      const player = state.players[seat]!
      if (player[vote] === event.value) return
      player[vote] = event.value
      if (state.players.every((p) => p?.online && p[vote])) {
        const [host, guest] = state.players
        state.players = [
          { ...fighter(host!.name, this.maxHp), video: host!.video },
          { ...fighter(guest!.name, this.maxHp), video: guest!.video },
        ]
        if (vote === 'rematch') room.opener = (room.opener + 2) % cutaways.length
        state.round = 0
        countdown(room, now, true)
      }
    }
    room.idleUntil = now + IDLE
    broadcast(room, now)
  }

  // A hosted request gets a fresh Rooms instance and just one persisted room.
  // Rebuild transient peers without exposing either seat token to the other.
  request(saved: RoomRecord | null, event: Record<string, unknown>, token: unknown, now: number) {
    const events: ServerEvent[] = []
    const peer: Peer = (e) => {
      if (e.type !== 'state') events.push(e)
    }
    const seen = saved?.seen ?? []
    let room = saved?.room
    if (room) {
      if (repeatsJoin(room, event)) {
        token = event.token
        event = { type: 'resume', room: room.state.room, token }
      }
      const seat = event.type === 'join' ? -1 : room.sessions.findIndex((s) => s?.token === token)
      if (event.type !== 'join' && seat < 0) return { error: 'Invalid seat. Ask for a new invite.' }
      this.rooms.set(room.state.room, room)
      room.sessions.forEach((s, index) => {
        if (!s || !room!.state.players[index]?.online) return
        s.peer = index === seat ? peer : () => {}
        s.expires = Infinity
        this.active.set(s.peer, { room: room!, seat: index as Seat })
      })
      // Rehydrate both Infinity deadlines (encoded as null) before pausing.
      room.sessions.forEach((s, index) => {
        if (!s?.peer) return
        const timeout = seen[index] + OFFLINE
        if (now >= timeout) this.disconnect(s.peer, timeout)
      })
      this.advance(room, now)
      if (room.state.phase === 'left') return { error: 'Room not found or expired.' }
      if (event.type === 'join') {
        this.receive(peer, event, now)
      } else {
        // A returning tab can reclaim only its own seat.
        if (!this.active.has(peer))
          this.receive(peer, { type: 'resume', room: room.state.room, token }, now)
        else if (event.type === 'resume')
          peer({
            type: 'welcome',
            room: room.state.room,
            token: room.sessions[seat]!.token,
            seat: seat as Seat,
          })
        if (event.type !== 'poll' && event.type !== 'resume') this.receive(peer, event, now)
      }
    } else {
      this.receive(peer, event, now)
      room = this.active.get(peer)?.room
    }
    const failure = events.find((e) => e.type === 'error')
    if (failure || !room) return { error: failure?.message ?? 'Room not found or expired.' }
    const owner = this.active.get(peer)
    if (owner && now - (seen[owner.seat] ?? 0) >= 5000) seen[owner.seat] = now
    return { events, record: { room, seen } }
  }

  private enter(peer: Peer, event: Record<string, unknown>, now: number) {
    const fail = (message: string) => peer({ type: 'error', message })
    const name = typeof event.name === 'string' ? event.name.trim() : ''
    if (event.type === 'join' || event.type === 'create') {
      if (!name || Array.from(name).length > 16 || /[\p{Cc}\p{Cf}]/u.test(name)) {
        return fail('Choose a name with 1–16 visible characters.')
      }
    }
    let room: Room
    let seat: Seat = 0
    if (event.type === 'create') {
      if (this.rooms.size >= 1000) return fail('All arenas are busy. Try again later.')
      room = this.create(name)
    } else if (event.type === 'join' || event.type === 'resume') {
      const found = typeof event.room === 'string' && this.rooms.get(event.room.toUpperCase())
      if (found) this.advance(found, now)
      if (!found || found.state.phase === 'left') return fail('Room not found or expired.')
      room = found
      if (event.type === 'join' && !repeatsJoin(room, event)) {
        if (room.sessions[1]) return fail('This room is full.')
        seat = 1
        room.sessions[1] = {
          token: isSeatToken(event.token) ? event.token : crypto.randomUUID(),
          peer: null,
          expires: Infinity,
        }
        room.state.players[1] = fighter(name, this.maxHp)
      } else {
        seat = room.sessions[0].token === event.token ? 0 : 1
        const session = room.sessions[seat]
        if (!session || session.token !== event.token)
          return fail('Invalid seat. Ask for a new invite.')
        if (session.peer) {
          const previous = session.peer
          this.disconnect(previous, now)
          previous({ type: 'error', message: 'Your seat was opened in another tab.' })
        }
      }
    } else return

    const session = room.sessions[seat]!
    session.peer = peer
    session.expires = Infinity
    room.state.players[seat]!.online = true
    this.active.set(peer, { room, seat })
    room.idleUntil = now + IDLE
    if (room.state.phase === 'paused') {
      if (room.state.players.every((p) => p?.online)) countdown(room, now, false)
      else pause(room)
    }
    peer({ type: 'welcome', seat, room: room.state.room, token: session.token })
    broadcast(room, now)
  }
}

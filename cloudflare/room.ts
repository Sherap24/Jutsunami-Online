import { Rooms, silent, type Peer, type Room } from '../server/rooms'
import { maxMessage, type ServerEvent } from '../shared'

export const lightPing = '{"type":"ping"}'
export const lightPong = '{"type":"pong"}'

// The parts of a Durable Object this uses, so tests can run it on a fake clock.
export interface Socket {
  send(message: string): void
  close(code?: number, reason?: string): void
  serializeAttachment(value: Attachment): void
  deserializeAttachment(): Attachment | null
}
export interface Context {
  storage: {
    kv: { get<T>(key: string): T | undefined; put(key: string, value: string): void }
    setAlarm(at: number): Promise<void>
    deleteAlarm(): Promise<void>
    deleteAll(): Promise<void>
  }
  getWebSockets(): Socket[]
  getWebSocketAutoResponseTimestamp(socket: Socket): Date | null
}
// Survives hibernation with its socket and costs no storage write.
export type Attachment = {
  code: string
  create: boolean
  seat?: number
  turn?: string
  progress?: number
  alt?: number
}
type Saved = { room: Room; alarm?: number }

// Optional secrets. Without them, video works only where players can connect directly.
export type Relay = { RELAY_URLS?: string; RELAY_USERNAME?: string; RELAY_PASSWORD?: string }

/**
 * Players' browsers receive this password, so a player can copy and misuse it.
 * Only use a relay account that cannot be charged. See CLOUDFLARE.md.
 */
export function relayServers({ RELAY_URLS, RELAY_USERNAME, RELAY_PASSWORD }: Relay) {
  if (!RELAY_URLS || !RELAY_USERNAME || !RELAY_PASSWORD) return []
  const urls = RELAY_URLS.split(',').map((url) => url.trim())
  return [{ urls, username: RELAY_USERNAME, credential: RELAY_PASSWORD }]
}

/**
 * One duel. The runtime may drop this object from memory between events while
 * players stay connected, so everything needed is in storage or on the sockets.
 */
export class RoomHost {
  private rooms?: Rooms
  private peers = new Map<Socket, Peer>()
  private heard = new Map<Socket, { at: number; window: number; count: number }>()
  private savedKey = ''
  private alarmAt?: number

  constructor(
    private ctx: Context,
    now: number,
  ) {
    const text = ctx.storage.kv.get<string>('room')
    if (!text) return
    const { room, alarm } = JSON.parse(text) as Saved
    this.alarmAt = alarm
    const seated: (Peer | null)[] = [null, null]
    for (const socket of ctx.getWebSockets()) {
      const at = socket.deserializeAttachment()
      if (at?.seat === undefined) continue
      seated[at.seat] = this.peer(socket)
      const player = room.state.players[at.seat]
      // Signs made since the last save are kept on the socket.
      if (player && at.turn && at.turn === room.state.turn && room.state.phase === 'battle') {
        player.progress = at.progress ?? 0
        player.alt = at.alt ?? 0
      }
    }
    this.savedKey = this.key(room)
    this.rooms = new Rooms(room.state.maxHp, 10, room.state.room)
    this.rooms.restore(room, seated, now)
  }

  status(now: number): 'missing' | 'full' | 'open' {
    this.rooms?.tick(now)
    this.commit()
    const room = this.rooms?.only
    return !room ? 'missing' : room.sessions[1] ? 'full' : 'open'
  }

  videoSeat(token: unknown) {
    return this.rooms?.videoSeat(token) ?? null
  }
  agreed(token: unknown) {
    return this.rooms?.agreed(token) ?? false
  }

  message(socket: Socket, data: unknown, now: number) {
    const heard = this.heard.get(socket) ?? { at: now, window: now, count: 0 }
    this.heard.set(socket, heard)
    heard.at = now
    if (now - heard.window >= 1000) Object.assign(heard, { window: now, count: 0 })
    if (typeof data !== 'string' || data.length > maxMessage || ++heard.count > 30)
      return this.drop(socket, now, 1008)
    let event: Record<string, unknown>
    try {
      event = JSON.parse(data)
    } catch {
      return this.drop(socket, now, 1007)
    }
    const attached = socket.deserializeAttachment()
    if (!attached) return
    // Only a socket that the Worker opened for a new code may create its room.
    if (event?.type === 'create' && (!attached.create || this.rooms?.only)) return
    this.rooms ??= new Rooms(100, 10, attached.code)
    this.dropSilent(socket, now)
    this.rooms.receive(this.peer(socket), event, now)
    this.commit()
  }

  closed(socket: Socket, now: number) {
    const peer = this.peers.get(socket)
    this.peers.delete(socket)
    this.heard.delete(socket)
    if (peer) this.rooms?.disconnect(peer, now)
    this.commit()
  }

  alarm(now: number) {
    this.alarmAt = undefined
    this.rooms?.tick(now)
    this.commit()
  }

  private drop(socket: Socket, now: number, code: number) {
    this.closed(socket, now)
    socket.close(code)
  }

  // A phone that loses signal never says goodbye. Its rival's clock sync, sent
  // every 15 seconds, is what notices. This avoids waking the room on a timer.
  private dropSilent(active: Socket, now: number) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === active || socket.deserializeAttachment()?.seat === undefined) continue
      const auto = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0
      const last = Math.max(auto, this.heard.get(socket)?.at ?? 0)
      if (last && now - last > silent) this.drop(socket, now, 1001)
    }
  }

  private peer(socket: Socket): Peer {
    let peer = this.peers.get(socket)
    if (!peer) {
      peer = (event: ServerEvent) => {
        if (event.type === 'welcome') this.seat(socket, event.seat)
        try {
          socket.send(JSON.stringify(event))
        } catch {
          // Already closing. The close event marks the player offline.
        }
      }
      this.peers.set(socket, peer)
    }
    return peer
  }

  private seat(socket: Socket, seat: number) {
    for (const other of this.ctx.getWebSockets()) {
      const attached = other.deserializeAttachment()
      if (other !== socket && attached?.seat === seat)
        other.serializeAttachment({ code: attached.code, create: false })
    }
    const { code } = socket.deserializeAttachment()!
    socket.serializeAttachment({ code, create: false, seat })
  }

  // The free plan limits storage writes most, so signs and idle time alone do not save.
  private key(room: Room) {
    return JSON.stringify(room, (name, value) =>
      ['progress', 'alt', 'idleUntil', 'peer'].includes(name) ? undefined : value,
    )
  }

  private commit() {
    const room = this.rooms?.only
    if (!room) {
      if (!this.savedKey) return
      this.savedKey = ''
      this.alarmAt = undefined
      void this.ctx.storage.deleteAlarm()
      void this.ctx.storage.deleteAll()
      return
    }
    const deadline = this.rooms!.deadline(room)
    const moved = this.alarmAt === undefined || deadline < this.alarmAt
    if (moved) {
      this.alarmAt = deadline
      void this.ctx.storage.setAlarm(deadline)
    }
    const key = this.key(room)
    if (moved || key !== this.savedKey) {
      this.savedKey = key
      this.ctx.storage.kv.put('room', JSON.stringify({ room, alarm: this.alarmAt } satisfies Saved))
    }
    if (room.state.phase !== 'battle') return
    for (const socket of this.ctx.getWebSockets()) {
      const attached = socket.deserializeAttachment()
      const player = attached?.seat === undefined ? null : room.state.players[attached.seat]
      if (!attached || !player) continue
      const { progress, alt } = player
      const { turn } = room.state
      if (attached.turn !== turn || attached.progress !== progress || attached.alt !== alt)
        socket.serializeAttachment({ ...attached, turn, progress, alt })
    }
  }
}

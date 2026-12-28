import type { Socket as RoomSocket } from './room'

/**
 * Backup route for live video, used when two networks block a direct call.
 * Pictures pass through this object and are never stored.
 *
 * The free plan allows 100,000 requests and 13,000 GB-seconds a day, shared with
 * the game. 20 pictures count as one request. A lease below costs about 100
 * requests and 15 GB-seconds, so a full day of leases uses less than half of both.
 */
export const lease = { ms: 120_000, pictures: 2000 }
export const leasesPerDay = 400
const leasesPerRoom = 15
const maxPicture = 16 * 1024
const maxPerSecond = 20

export type Seated = { seat?: number }
export type Socket = Pick<RoomSocket, 'close'> & {
  send(message: string | ArrayBuffer): void
  serializeAttachment(value: Seated): void
  deserializeAttachment(): Seated | null
}

export class FaceHost {
  private left = 0
  private until = 0
  private leases = 0
  private asking?: Promise<boolean>
  private windows = new Map<Socket, { at: number; count: number }>()

  constructor(
    private sockets: () => Socket[],
    private seatOf: (token: unknown) => Promise<number | null>,
    private grant: () => Promise<boolean>,
  ) {}

  async message(socket: Socket, data: unknown, now: number) {
    const seat = socket.deserializeAttachment()?.seat
    if (seat === undefined) return this.enter(socket, data)
    if (!(data instanceof ArrayBuffer) || data.byteLength > maxPicture || !this.paced(socket, now))
      return this.drop(socket)
    if (this.left <= 0 || now >= this.until) {
      this.asking ??= this.renew(now).finally(() => (this.asking = undefined))
      if (!(await this.asking)) {
        for (const each of this.sockets()) each.close(1013, 'limit')
        return
      }
    }
    this.left--
    for (const other of this.sockets())
      if (other.deserializeAttachment()?.seat === 1 - seat) {
        try {
          other.send(data)
        } catch {
          // Already closing.
        }
      }
  }
  closed(socket: Socket) {
    this.windows.delete(socket)
  }

  private async enter(socket: Socket, data: unknown) {
    const seat = typeof data === 'string' && data.length <= 100 ? await this.seatOf(data) : null
    if (seat === null) return this.drop(socket)
    for (const other of this.sockets())
      if (other !== socket && other.deserializeAttachment()?.seat === seat) this.drop(other)
    socket.serializeAttachment({ seat })
    socket.send('ready')
  }
  private async renew(now: number) {
    if (this.leases >= leasesPerRoom || !(await this.grant())) return false
    this.leases++
    this.left = lease.pictures
    this.until = now + lease.ms
    return true
  }
  private paced(socket: Socket, now: number) {
    let window = this.windows.get(socket)
    if (!window || now - window.at >= 1000)
      this.windows.set(socket, (window = { at: now, count: 0 }))
    return ++window.count <= maxPerSecond
  }
  private drop(socket: Socket) {
    this.closed(socket)
    socket.close(1008)
  }
}

type Store = { get<T>(key: string): T | undefined; put(key: string, value: unknown): void }
/** Hands out the day's leases for every room, so video cannot use up the game's allowance. */
export function grantLease(store: Store, now: number) {
  // The free allowance resets at 00:00 UTC.
  const day = Math.floor(now / 86_400_000)
  const saved = store.get<{ day: number; used: number }>('leases')
  const used = saved?.day === day ? saved.used : 0
  if (used >= leasesPerDay) return false
  store.put('leases', { day, used: used + 1 })
  return true
}

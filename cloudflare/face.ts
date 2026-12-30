import { lease } from './allowance'
import type { Socket as RoomSocket } from './room'

/**
 * Backup route for live video, used when two networks block a direct call.
 * Pictures pass through this object and are never stored.
 * Leases from the day's allowance limit how many can.
 */
// Every message starts with two counters.
const minMessage = 2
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
    if (
      !(data instanceof ArrayBuffer) ||
      data.byteLength < minMessage ||
      data.byteLength > maxPicture ||
      !this.paced(socket, now)
    )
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
    if (!(await this.grant())) return false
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

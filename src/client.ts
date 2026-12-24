import { HttpTransport } from './http'
import type { ClientEvent, ServerEvent, Seat, Match, Sign } from '../shared'

export const invite = (room: string) => location.origin + '/?room=' + room
export const tokenFor = (room: string) => sessionStorage.getItem('seat:' + room)
export type Connection = {
  match?: Match
  seat: Seat
  status: string
  offset: number
  rtt: number
  error?: string
}
export const initial: Connection = { seat: 0, status: 'Connecting…', offset: 0, rtt: 0 }

export class Duel {
  private http?: HttpTransport
  private ws?: WebSocket
  private timer?: number
  private retry?: number
  private stopped = false
  private state = initial
  private attempts = 0
  private hello: ClientEvent
  constructor(
    name: string,
    room: string,
    private update: (s: Connection) => void,
  ) {
    const token = tokenFor(room)
    this.hello = !room
      ? { type: 'create', name }
      : token
        ? { type: 'resume', room, token }
        : { type: 'join', name, room }
    if (import.meta.env.VITE_ROOM_HTTP === '1') {
      this.http = new HttpTransport(
        this.hello,
        (event) => this.receive(event),
        (patch) => this.publish(patch),
      )
    } else this.connect()
  }
  private publish(patch: Partial<Connection>) {
    this.state = { ...this.state, ...patch }
    this.update(this.state)
  }
  private connect() {
    const ws = (this.ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws',
    ))
    let lastSeen = Date.now()
    this.timer = window.setInterval(() => {
      if (Date.now() - lastSeen > 11000) ws.close()
      else this.send({ type: 'ping', at: Date.now() })
    }, 3000)
    ws.onopen = () => {
      if (this.stopped) return ws.close()
      this.send({ type: 'ping', at: Date.now() })
      this.send(this.hello)
    }
    ws.onmessage = (e) => {
      if (this.stopped) return
      lastSeen = Date.now()
      this.receive(JSON.parse(e.data))
    }
    ws.onclose = () => {
      clearInterval(this.timer)
      if (this.stopped) return
      if (++this.attempts > 12) {
        this.publish({ error: 'Connection lost. Check your network and try again.' })
        return
      }
      this.publish({ status: 'Reconnecting…' })
      this.retry = window.setTimeout(() => this.connect(), Math.min(500 * this.attempts, 3000))
    }
  }
  private receive(event: ServerEvent) {
    if (this.stopped) return
    switch (event.type) {
      case 'pong': {
        const rtt = Date.now() - event.at
        this.publish({ rtt, offset: event.now + rtt / 2 - Date.now() })
        break
      }
      case 'welcome': {
        this.attempts = 0
        const { seat, room, token } = event
        sessionStorage.setItem('seat:' + room, token)
        history.replaceState(null, '', invite(room))
        this.hello = { type: 'resume', room, token }
        this.publish({ seat, status: 'Online' })
        break
      }
      case 'state':
        this.publish({ match: event.state })
        if (event.state.phase === 'left') this.stop(false)
        break
      case 'error':
        this.publish({ error: event.message })
        this.stop(false)
    }
  }
  send(event: ClientEvent) {
    if (this.http) return this.http.send(event)
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(event))
  }
  play(sign: Sign) {
    const { match, seat, status } = this.state
    if (match?.phase !== 'battle' || status !== 'Online') return
    const me = match.players[seat]!
    this.send({ type: 'sign', sign, turn: match.turn, index: me.progress + (me.alt ?? 0) })
  }
  stop(leave = true) {
    if (this.stopped) return
    if (this.http) this.http.stop(leave)
    else if (leave) this.send({ type: 'leave' })
    this.stopped = true
    if (this.hello.type === 'resume') sessionStorage.removeItem('seat:' + this.hello.room)
    clearInterval(this.timer)
    clearTimeout(this.retry)
    this.ws?.close()
  }
}

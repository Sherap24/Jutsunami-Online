import { advanceSign, signIndex } from '../shared'
import { HttpTransport } from './http'
import { BotTransport, type Level } from './bot'
import { askRoom, refusal, untilReset } from './limit'
import { LiveVideo, type Rival, type VideoStatus } from './video'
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
  limit?: boolean // the day's free allowance is gone
  video: VideoStatus
  rival?: Rival
}
export const initial: Connection = {
  video: 'off',
  seat: 0,
  status: 'Connecting…',
  offset: 0,
  rtt: 0,
}

export class Duel {
  readonly video = new LiveVideo(
    (event) => this.send(event),
    (video, rival) => this.publish({ video, rival }),
    () => (this.hello.type === 'resume' ? this.hello : undefined),
  )
  private http?: HttpTransport
  private bot?: BotTransport
  private ws?: WebSocket
  private timer?: number
  private retry?: number
  private stopped = false
  private state = initial
  private attempts = 0
  private pinged = 0
  private pending?: Extract<ClientEvent, { type: 'sign' }>
  private resend?: number
  private hello: ClientEvent
  constructor(
    name: string,
    room: string,
    private update: (s: Connection) => void,
    bot?: Level,
  ) {
    if (bot) {
      this.hello = { type: 'create', name }
      this.bot = new BotTransport(name, bot, (event) => this.receive(event))
      return
    }
    const token = tokenFor(room)
    this.hello = !room
      ? { type: 'create', name }
      : token
        ? { type: 'resume', room, token }
        : { type: 'join', name, room, token: crypto.randomUUID() }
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
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        '/ws' +
        ('room' in this.hello ? '?room=' + this.hello.room : ''),
    ))
    let lastSeen = Date.now()
    let beats = 0
    this.timer = window.setInterval(() => {
      if (Date.now() - lastSeen > 11000) ws.close()
      else {
        // A plain ping shows the line is alive. Cloudflare answers it without waking
        // the room. Every fifth one also compares clocks.
        this.pinged = Date.now()
        this.send(++beats % 5 ? { type: 'ping' } : { type: 'ping', at: this.pinged })
      }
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
      if (this.attempts === 3) void this.explain()
      this.retry = window.setTimeout(() => this.connect(), Math.min(500 * this.attempts, 3000))
    }
  }
  /** A browser hides why a socket was refused, so ask over HTTP. */
  private async explain() {
    const room = 'room' in this.hello ? this.hello.room : 'AAAAAAAAAA'
    const reason = await askRoom(room)
      .then(refusal)
      .catch(() => undefined)
    if (!reason?.limit || this.stopped || !this.attempts) return
    this.publish({ error: reason.message, limit: true })
    this.stop(false)
  }
  private receive(event: ServerEvent) {
    if (this.stopped) return
    switch (event.type) {
      case 'pong': {
        const rtt = Date.now() - (event.at ?? this.pinged)
        this.publish(
          event.at === undefined ? { rtt } : { rtt, offset: event.now + rtt / 2 - Date.now() },
        )
        break
      }
      case 'welcome': {
        this.attempts = 0
        const { seat, room, token } = event
        // A bot duel lives in this page. There is nothing to resume or share.
        if (this.bot) return this.publish({ seat, status: 'Online' })
        sessionStorage.setItem('seat:' + room, token)
        history.replaceState(null, '', invite(room))
        this.hello = { type: 'resume', room, token }
        this.publish({ seat, status: 'Online' })
        this.video.welcome()
        break
      }
      case 'state':
        this.reconcile(event.state)
        this.video.sync(event.state, this.state.seat)
        if (event.state.phase === 'left') this.stop(false)
        break
      case 'signal':
        this.video.signal(event.data)
        break
      case 'error':
        this.publish(
          event.limit
            ? { error: untilReset(event.message), limit: true }
            : { error: event.message },
        )
        this.stop(false)
    }
  }
  setLevel(level: Level) {
    this.bot?.setLevel(level)
  }
  /** Only a bot can wait for the player. */
  pause(value: boolean) {
    this.bot?.pause(value)
  }
  send(event: ClientEvent) {
    if (this.bot) return this.bot.send(event)
    if (this.http) return this.http.send(event)
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(event))
  }
  private clearPending() {
    clearTimeout(this.resend)
    this.pending = undefined
  }
  private reconcile(match: Match) {
    const pending = this.pending
    if (pending && match.phase === 'battle' && match.turn === pending.turn) {
      const player = match.players[this.state.seat]!
      const index = signIndex(player)
      const remaining = pending.signs.slice(index - pending.index)
      // Replay the unconfirmed suffix over this fresh server snapshot.
      if (remaining.length) {
        this.pending = { ...pending, index, signs: remaining }
        for (const sign of remaining) advanceSign(match.sequence, player, sign)
        this.publish({ match })
        return
      }
    }
    this.clearPending()
    this.publish({ match })
  }
  private flush() {
    if (!this.pending || this.stopped || this.state.error) return
    this.send(this.pending)
    // A failed POST may be hidden by a newer successful poll. Retry until
    // acknowledged even when there is no next gesture to carry the batch.
    clearTimeout(this.resend)
    this.resend = window.setTimeout(() => this.flush(), 1100)
  }
  // Camera frames must follow the same turn as play(), even before React renders.
  get battleTurn() {
    const { match } = this.state
    return match?.phase === 'battle' ? match.turn : undefined
  }
  play(sign: Sign) {
    const { match, seat, error } = this.state
    if (match?.phase !== 'battle' || this.stopped || error) return
    const player = { ...match.players[seat]! }
    const index = this.pending?.index ?? signIndex(player)
    if (!advanceSign(match.sequence, player, sign)) return
    this.pending = {
      type: 'sign',
      turn: match.turn,
      index,
      signs: [...(this.pending?.signs ?? []), sign],
    }
    const players: Match['players'] = [...match.players]
    players[seat] = player
    this.publish({ match: { ...match, players } })
    this.flush()
  }
  stop(leave = true) {
    if (this.stopped) return
    this.clearPending()
    if (this.bot) this.bot.stop()
    else if (this.http) this.http.stop(leave)
    else if (leave) this.send({ type: 'leave' })
    this.stopped = true
    this.video.close()
    if (this.hello.type === 'resume') sessionStorage.removeItem('seat:' + this.hello.room)
    clearInterval(this.timer)
    clearTimeout(this.retry)
    this.ws?.close()
  }
}

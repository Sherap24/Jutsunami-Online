import type { ClientEvent, Match, Seat, ServerEvent } from '../shared'
import type { Connection } from './client'

type Command = ClientEvent | { type: 'poll' }
type Reply = { events: ServerEvent[]; version: number; now: number }
type Session = { room: string; token: string }

// The server holds a silent seat for 63 seconds during a match. Keep trying for longer.
// Counting failures too gives a device that just woke up a fair number of attempts.
const GIVE_UP = 70_000

function post(event: Command, session?: Session, version?: number) {
  const keepalive = event.type === 'leave'
  return fetch('/api/duel', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event, ...session, version }),
    keepalive,
    signal: keepalive ? undefined : AbortSignal.timeout(5000),
  })
}

export class HttpTransport {
  private session?: Session
  private version?: number
  private seat: Seat = 0
  private match?: Match
  private deadline = 0
  private timer?: number
  private due = 0
  private stopped = false
  private pollFailures = 0
  private lastReply = performance.now()
  private sent = 0
  private answered = 0

  constructor(
    hello: ClientEvent,
    private receive: (event: ServerEvent) => void,
    private report: (patch: Partial<Connection>) => void,
  ) {
    void this.poll(hello)
  }

  // Polls never overlap. A gesture can bypass an in-flight poll.
  send(event: ClientEvent) {
    if (this.session && !this.stopped) void this.exchange(event)
  }

  stop(leave: boolean) {
    this.stopped = true
    clearTimeout(this.timer)
    if (leave && this.session) void post({ type: 'leave' }, this.session).catch(() => {})
  }

  private async poll(event: Command) {
    await this.exchange(event, true)
    if (this.stopped) return
    if (!this.session && event.type === 'create') {
      // Without a welcome token we cannot safely replay a create.
      this.receive({
        type: 'error',
        message: 'Could not confirm your seat. Check your connection and try again.',
      })
      return
    }
    // A failed create, join or resume is repeated until it yields a seat.
    const next: Command = this.session ? { type: 'poll' } : event
    const wait = this.pollFailures
      ? Math.min(4000, 500 * 2 ** (this.pollFailures - 1)) * (0.5 + Math.random())
      : event.type === 'poll'
        ? this.interval()
        : 0
    this.schedule(next, wait)
  }

  private schedule(event: Command, wait: number) {
    clearTimeout(this.timer)
    this.due = performance.now() + wait
    this.timer = window.setTimeout(() => {
      this.timer = undefined
      void this.poll(event)
    }, wait)
  }

  private interval() {
    const match = this.match
    // Nothing can happen before these deadlines except a rival leaving, so both
    // players sleep until just after them instead of asking repeatedly.
    if (match?.phase === 'countdown' || match?.phase === 'attack')
      return Math.max(70, this.deadline - performance.now())
    const jitter = 0.9 + Math.random() * 0.2
    if (match?.phase === 'battle') return 360 * jitter
    // A match needs both votes. Until this player votes, it cannot start unseen.
    const me = match?.players[this.seat]
    if (match?.phase === 'lobby' && !me?.ready) return (match.players[1] ? 1200 : 2000) * jitter
    if (match?.phase === 'results' && !me?.rematch) return 3000 * jitter
    return 950 * jitter
  }

  private async exchange(event: Command, polling = false) {
    const request = ++this.sent
    const start = performance.now()
    let reply: Reply
    try {
      const response = await post(event, this.session, this.version)
      if (response.status >= 500) throw new Error()
      reply = (await response.json()) as Reply
      if (!Array.isArray(reply.events)) throw new Error()
      if (!response.ok && !reply.events.some((e) => e.type === 'error')) throw new Error()
    } catch {
      if (this.stopped || request < this.answered) return
      // Only the poll loop owns backoff and exhaustion, independent of sign retries.
      if (polling) this.pollFailures++
      if (polling && this.pollFailures >= 12 && performance.now() - this.lastReply >= GIVE_UP) {
        this.stop(false)
        this.report({ error: 'Connection lost. Reload to try resuming your seat.' })
      } else this.report({ status: 'Reconnecting…' })
      return
    }

    const welcome = reply.events.find((e) => e.type === 'welcome')
    if (this.stopped) {
      // A player can return to the menu before their first reply arrives.
      if (welcome && !this.session) {
        const { room, token } = welcome
        void post({ type: 'leave' }, { room, token }).catch(() => {})
      }
      return
    }
    const error = reply.events.find((e) => e.type === 'error')
    if (error) {
      if (request >= this.answered) this.receive(error)
      return
    }

    // Server order decides game state. Request order only determines link feedback.
    if (request >= this.answered) {
      this.answered = request
      if (polling) this.pollFailures = 0
      this.lastReply = performance.now()
      const rtt = Math.round(this.lastReply - start)
      this.report({ status: 'Online', rtt, offset: reply.now + rtt / 2 - Date.now() })
    }
    if (this.version !== undefined && reply.version <= this.version) return
    if (welcome) {
      this.session = { room: welcome.room, token: welcome.token }
      this.seat = welcome.seat
    }
    this.version = reply.version
    for (const message of reply.events) {
      if (message.type === 'state') {
        this.match = message.state
        this.deadline = start + message.state.until - reply.now + 25
      }
      this.receive(message)
    }
    // A vote can make the next change urgent while a slow poll is still waiting.
    if (!polling && this.timer !== undefined && !this.pollFailures) {
      const wait = this.interval()
      if (performance.now() + wait < this.due) this.schedule({ type: 'poll' }, wait)
    }
  }
}

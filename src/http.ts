import type { ClientEvent, Match, ServerEvent } from '../shared'
import type { Connection } from './client'

type Command = ClientEvent | { type: 'poll' }
type Reply = { events: ServerEvent[]; version: number; now: number }
type Session = { room: string; token: string }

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
  private phase: Match['phase'] = 'lobby'
  private countdownEnd = 0
  private timer?: number
  private stopped = false
  private pollFailures = 0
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
    if (!this.session && event.type !== 'resume') {
      // Without a welcome token we cannot safely replay a create or join.
      this.receive({
        type: 'error',
        message: 'Could not confirm your seat. Check your connection and try again.',
      })
      return
    }
    const base =
      this.phase === 'results'
        ? 1800
        : this.phase === 'battle' || this.phase === 'countdown'
          ? 360
          : this.phase === 'attack'
            ? 550
            : 950
    const delay = this.pollFailures
      ? Math.min(4000, 500 * 2 ** (this.pollFailures - 1))
      : event.type === 'poll'
        ? base
        : 0
    let wait = delay * (0.9 + Math.random() * 0.2)
    // Both players ask for battle state just as the countdown finishes.
    if (!this.pollFailures && this.phase === 'countdown') {
      wait = Math.min(wait, Math.max(70, this.countdownEnd - Date.now()))
    }
    this.timer = window.setTimeout(() => this.poll(this.session ? { type: 'poll' } : event), wait)
  }

  private async exchange(event: Command, polling = false) {
    const request = ++this.sent
    const start = Date.now()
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
      if (polling && ++this.pollFailures >= 12) {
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
      const end = Date.now()
      const rtt = end - start
      this.report({ status: 'Online', rtt, offset: reply.now + rtt / 2 - end })
    }
    if (this.version !== undefined && reply.version <= this.version) return
    if (welcome) this.session = { room: welcome.room, token: welcome.token }
    this.version = reply.version
    for (const message of reply.events) {
      if (message.type === 'state') {
        this.phase = message.state.phase
        this.countdownEnd = start + message.state.until - reply.now + 25
      }
      this.receive(message)
    }
  }
}

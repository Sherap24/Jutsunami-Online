import type { ClientEvent, Seat, ServerEvent, Sign } from '../shared'
import { Rooms, type Peer } from '../server/rooms'

export const levels = ['easy', 'medium', 'hard'] as const
export type Level = (typeof levels)[number]

// Average time the bot spends on each sign, in ms. Chosen by feel.
// Real players' times with a camera have not been measured.
const pace: Record<Level, number> = { easy: 2400, medium: 1600, hard: 1000 }
// Six Seven takes two swaps, so it takes longer than holding one sign.
const swapping = 1.5
const reaction = 300
const ME: Seat = 0
const BOT: Seat = 1

export function thinking(level: Level, sign: Sign, random = Math.random) {
  return pace[level] * (sign === '67' ? swapping : 1) * (0.8 + 0.4 * random())
}

/** A duel against the computer. The server's own rules run inside this page,
 * so nothing is sent anywhere and the bot cannot do what a player could not. */
export class BotTransport {
  private rooms = new Rooms()
  private timer?: number
  private token = ''
  private turn = ''
  private due = 0
  /** Total time spent paused, and when the current pause began. */
  private lost = 0
  private pausedAt?: number

  constructor(
    name: string,
    private level: Level,
    private receive: (event: ServerEvent) => void,
  ) {
    // The caller finishes its own setup before the first event arrives.
    queueMicrotask(() => {
      this.rooms.receive(this.me, { type: 'create', name }, this.now())
      const { room } = this.rooms.only!.state
      this.rooms.receive(this.bot, { type: 'join', name: 'Bot', room }, this.now())
      this.step()
    })
    this.timer = window.setInterval(() => this.step(), 50)
  }

  // The caller may change what it receives. The room must not change with it.
  private me: Peer = (event) => {
    if (event.type === 'welcome') this.token = event.token
    this.receive(structuredClone(event))
  }
  private bot: Peer = () => {}
  // The duel's clock stands still while paused.
  private now = () => (this.pausedAt ?? Date.now()) - this.lost

  setLevel(level: Level) {
    this.level = level
  }

  send(event: ClientEvent) {
    this.rooms.receive(this.me, event, this.now())
  }

  /** Stop the bot while the player cannot sign. The interrupted turn restarts. */
  pause(value: boolean) {
    const state = this.rooms.only?.state
    if (!state || value === (this.pausedAt !== undefined)) return
    if (value) {
      this.pausedAt = Date.now()
      if (state.phase !== 'countdown' && state.phase !== 'battle') return
      this.rooms.disconnect(this.me, this.now())
      this.receive({ type: 'state', state: structuredClone(state), now: this.now() })
      return
    }
    const at = Date.now()
    this.lost += at - this.pausedAt!
    this.pausedAt = undefined
    this.receive({ type: 'pong', at, now: this.now() })
    if (state.phase === 'paused') this.send({ type: 'resume', room: state.room, token: this.token })
  }

  private step() {
    if (this.pausedAt !== undefined) return
    const now = this.now()
    this.rooms.tick(now)
    const state = this.rooms.only?.state
    if (!state) return this.stop()
    const answer = (event: ClientEvent) => this.rooms.receive(this.bot, event, now)
    const bot = state.players[BOT]
    if (state.phase === 'lobby' && !bot?.ready) return answer({ type: 'ready', value: true })
    if (state.phase === 'results' && state.players[ME]?.rematch)
      return answer({ type: 'rematch', value: true })
    if (state.phase !== 'battle' || !bot) return
    const { turn, sequence } = state
    const index = bot.progress
    if (turn !== this.turn) {
      this.turn = turn
      this.due = now + reaction + thinking(this.level, sequence[index])
    } else if (now >= this.due) {
      if (index + 1 < sequence.length) this.due = now + thinking(this.level, sequence[index + 1])
      answer({ type: 'sign', turn, index, signs: [sequence[index]] })
    }
  }

  stop() {
    clearInterval(this.timer)
  }
}

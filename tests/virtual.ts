// Runs the real hosted client against the real edge handler on a virtual clock,
// so minutes of play by many rooms take seconds and give the same timing each run.
import type { Fighter, Match, Seat, ServerEvent } from '../shared'
import type { Connection } from '../src/client'
import { HttpTransport } from '../src/http'
import worker from '../server/edge'
import { createEdgeDb } from './edge-db'

type Command = { type: string; value?: boolean }
type Options = { rtt?: number; queryMs?: number }

export async function virtual(
  { rtt = 100, queryMs = 0 }: Options,
  run: (w: World) => Promise<void>,
) {
  const original = {
    now: Date.now,
    perf: performance.now,
    fetch: globalThis.fetch,
    window: globalThis.window,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
  }
  const world = new World(rtt, queryMs)
  Date.now = () => world.now
  performance.now = () => world.now
  globalThis.fetch = world.fetch
  globalThis.setTimeout = world.setTimeout as unknown as typeof setTimeout
  globalThis.clearTimeout = world.clearTimeout as unknown as typeof clearTimeout
  globalThis.window = globalThis as unknown as typeof window
  try {
    await run(world)
  } finally {
    Date.now = original.now
    performance.now = original.perf
    Object.assign(globalThis, {
      fetch: original.fetch,
      window: original.window,
      setTimeout: original.setTimeout,
      clearTimeout: original.clearTimeout,
    })
    world.close()
  }
}

export class World {
  now = 1_000_000
  requests: { type: string; at: number; took?: number; status?: number }[] = []
  queries = 0
  /** Return true to lose this exchange, before or after the server handles it. */
  lose?: (command: Command, when: 'request' | 'reply', token?: string) => boolean
  private timers = new Map<number, { at: number; run: () => void }>()
  private nextId = 1
  private working = 0
  private databaseFree = 0
  private address = 0
  private database = createEdgeDb()
  constructor(
    private rtt: number,
    private queryMs: number,
  ) {}
  close() {
    this.database.data.close()
  }
  setTimeout = (run: () => void, wait = 0) => {
    this.timers.set(this.nextId, { at: this.now + Math.max(0, wait), run })
    return this.nextId++
  }
  clearTimeout = (id?: number) => void this.timers.delete(id!)

  async advance(ms: number) {
    const end = this.now + ms
    for (;;) {
      await this.settle()
      let next: number | undefined
      for (const [id, timer] of this.timers)
        if (timer.at <= end && (next === undefined || timer.at < this.timers.get(next)!.at))
          next = id
      if (next === undefined) break
      const { at, run } = this.timers.get(next)!
      this.timers.delete(next)
      this.now = at
      run()
    }
    this.now = end
  }
  // Request bodies and hashing finish in real time, outside the virtual clock.
  private async settle() {
    let quiet = 0
    while (quiet < 3) {
      await new Promise(setImmediate)
      quiet = this.working ? 0 : quiet + 1
    }
  }
  private async sleep(ms: number) {
    this.working--
    await new Promise<void>((done) => this.setTimeout(done, ms))
    this.working++
  }
  // D1 runs one query at a time, so queries queue behind each other.
  private async query() {
    this.queries++
    if (!this.queryMs) return
    this.databaseFree = Math.max(this.now, this.databaseFree) + this.queryMs
    await this.sleep(this.databaseFree - this.now)
  }
  private DB = {
    prepare: (sql: string) => ({
      bind: (...args: (number | string)[]) => {
        const statement = this.database.DB.prepare(sql).bind(...args)
        return {
          first: async <T>() => (await this.query(), statement.first<T>()),
          run: async () => (await this.query(), statement.run()),
        }
      },
    }),
  }
  fetch = async (_: unknown, init?: RequestInit) => {
    this.working++
    try {
      const { event, token } = JSON.parse(init!.body as string)
      const entry: World['requests'][number] = { type: event.type, at: this.now }
      this.requests.push(entry)
      await this.sleep(this.rtt / 2)
      if (this.lose?.(event, 'request', token)) throw new TypeError('Failed to fetch')
      const response = await worker.fetch(
        new Request('https://game.test/api/duel', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            // Room creation is limited per address. Real players have different ones.
            'cf-connecting-ip': 'player-' + this.address++,
          },
          body: init!.body,
        }),
        { DB: this.DB },
      )
      await this.sleep(this.rtt / 2)
      if (this.lose?.(event, 'reply', token)) throw new TypeError('Failed to fetch')
      entry.took = this.now - entry.at
      entry.status = response.status
      return response
    } finally {
      this.working--
    }
  }
}

export class Player {
  match?: Match
  seat: Seat = 0
  room = ''
  token = ''
  error = ''
  status = ''
  /** When this client first saw each phase of each turn. */
  seen: { phase: Match['phase']; turn: string; until: number; at: number }[] = []
  transport: HttpTransport
  constructor(
    private world: World,
    hello: ConstructorParameters<typeof HttpTransport>[0],
  ) {
    this.transport = new HttpTransport(
      hello,
      (event) => this.receive(event),
      (patch: Partial<Connection>) => {
        this.status = patch.status ?? this.status
        this.error = patch.error ?? this.error
      },
    )
  }
  private receive(event: ServerEvent) {
    if (event.type === 'welcome') Object.assign(this, event)
    if (event.type === 'error') {
      this.error = event.message
      this.transport.stop(false)
    }
    if (event.type !== 'state') return
    const { phase, turn, until } = (this.match = event.state)
    const last = this.seen.at(-1)
    if (last?.phase !== phase || last.turn !== turn)
      this.seen.push({ phase, turn, until, at: this.world.now })
  }
  get me(): Fighter {
    return this.match!.players[this.seat]!
  }
  vote(type: 'ready' | 'rematch') {
    this.transport.send({ type, value: true })
  }
  sign() {
    const { turn, sequence } = this.match!
    const index = this.me.progress
    if (index < sequence.length)
      this.transport.send({ type: 'sign', turn, index, signs: [sequence[index]] })
  }
}

export async function pair(world: World) {
  const host = new Player(world, { type: 'create', name: 'Host' })
  await world.advance(2000)
  const guest = new Player(world, { type: 'join', name: 'Guest', room: host.room })
  await world.advance(2500)
  return [host, guest] as const
}

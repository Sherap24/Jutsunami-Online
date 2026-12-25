// npm run load -- 25 50 100   (rooms) with optional QUERY_MS=1 RTT_MS=80 SECONDS=60
// Every room plays nonstop with the real client and edge code on a virtual clock.
// Queries run one at a time, as in D1. This models queueing, not a real network,
// so use it to compare changes and find limits, not to promise live capacity.
import { Player, virtual } from '../tests/virtual'

const rtt = Number(process.env.RTT_MS ?? 80)
const queryMs = Number(process.env.QUERY_MS ?? 1)
const seconds = Number(process.env.SECONDS ?? 60)
const sizes = process.argv.slice(2).map(Number)
if (!sizes.length) sizes.push(10, 25, 50, 100)
if ([rtt, queryMs, seconds, ...sizes].some((n) => !(n >= 0)))
  throw new Error('Pass room counts such as 25 50 100')

for (const size of sizes) {
  await virtual({ rtt, queryMs }, async (world) => {
    const rooms: (readonly [Player, Player])[] = []
    let refused = 0
    for (let i = 0; i < size; i++) {
      const host = new Player(world, { type: 'create', name: 'Host' })
      await world.advance(200)
      if (!host.room) {
        refused++
        continue
      }
      rooms.push([host, new Player(world, { type: 'join', name: 'Guest', room: host.room })])
      await world.advance(200)
    }
    await world.advance(2000)
    const start = world.now
    const first = world.requests.length
    const queries = world.queries
    let matches = 0
    // One player signs about every 2.5 seconds. Rooms start spread over that time.
    for (let step = 0; world.now - start < seconds * 1000; step++) {
      for (const [i, players] of rooms.entries()) {
        if ((step + i) % 25) continue
        const phase = players[0].match?.phase
        if (phase === 'battle') players[i % 2].sign()
        else if (phase === 'lobby' || phase === 'results') {
          const type = phase === 'lobby' ? 'ready' : 'rematch'
          if (type === 'rematch' && players.every((p) => !p.me.rematch)) matches++
          for (const player of players) if (!player.me[type]) player.vote(type)
        }
      }
      await world.advance(100)
    }
    const sent = world.requests.slice(first)
    const times = sent.flatMap((r) => r.took ?? []).sort((a, b) => a - b)
    const p = (q: number) => Math.round(times[Math.floor((times.length - 1) * q)] ?? 0)
    console.log({
      rooms: rooms.length,
      refused,
      requestsPerSecond: Math.round(sent.length / seconds),
      queriesPerSecond: Math.round((world.queries - queries) / seconds),
      replyMs: { p50: p(0.5), p95: p(0.95), max: p(1) },
      serverErrors: sent.filter((r) => (r.status ?? 200) >= 500).length,
      droppedPlayers: rooms.flat().filter((player) => player.error).length,
      matches,
    })
    for (const player of rooms.flat()) player.transport.stop(false)
  })
}

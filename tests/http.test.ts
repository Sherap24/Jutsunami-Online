import test from 'node:test'
import assert from 'node:assert/strict'
import { Player, pair, virtual, type World } from './virtual'

const count = (world: World) => world.requests.length

async function finish(world: World, winner: Player) {
  for (let i = 0; i < 400 && winner.match!.phase !== 'results'; i++) {
    if (winner.match!.phase === 'battle') winner.sign()
    await world.advance(500)
  }
  assert.equal(winner.match!.phase, 'results')
}

test('both players sleep through countdowns and attacks yet enter battle on time', async () => {
  await virtual({ rtt: 200 }, async (world) => {
    const players = await pair(world)
    for (const player of players) player.vote('ready')
    // The first voter needs one more poll to learn that the rival is ready too.
    await world.advance(1300)
    const before = count(world)
    await world.advance(1200)
    assert.equal(count(world), before, 'no requests during a countdown')
    await finish(world, players[0])
    for (const player of players) {
      const battles = player.seen.filter((s) => s.phase === 'battle')
      assert.equal(battles.length, 3)
      for (const battle of battles) {
        const countdown = player.seen.find(
          (s) => s.phase === 'countdown' && s.turn === battle.turn,
        )!
        const late = battle.at - countdown.until
        assert.ok(late >= 0 && late < 300, 'battle seen ' + late + ' ms after the countdown')
      }
    }
  })
})

test('the first voter sees the countdown quickly whenever the rival votes', async () => {
  for (let offset = 0; offset < 3300; offset += 150) {
    await virtual({ rtt: 200 }, async (world) => {
      const [first, second] = await pair(world)
      for (const player of [first, second]) player.vote('ready')
      await finish(world, first)
      // Vote at different points of the slow results poll, then let the rival follow.
      await world.advance(4000 + offset)
      first.vote('rematch')
      await world.advance(250)
      second.vote('rematch')
      await world.advance(1600)
      assert.equal(first.match!.phase, 'countdown', 'missed at offset ' + offset)
      assert.equal(first.match!.round, 1)
    })
  }
})

test('a paused match resumes promptly for the player who waited', async () => {
  await virtual({}, async (world) => {
    const [host, guest] = await pair(world)
    for (const player of [host, guest]) player.vote('ready')
    await world.advance(4000)
    guest.transport.stop(false)
    await world.advance(25_000)
    assert.equal(host.match!.phase, 'paused')
    const { room, token } = guest
    new Player(world, { type: 'resume', room, token })
    await world.advance(1500)
    assert.equal(host.match!.phase, 'countdown')
  })
})

test('a rival leaving mid-countdown is reported when the countdown ends', async () => {
  await virtual({}, async (world) => {
    const [host, guest] = await pair(world)
    for (const player of [host, guest]) player.vote('ready')
    await world.advance(500)
    guest.transport.stop(true)
    await world.advance(3000)
    assert.equal(host.error, 'Room not found or expired.')
  })
})

test('a guest whose join reply was lost still gets the seat', async () => {
  await virtual({}, async (world) => {
    const host = new Player(world, { type: 'create', name: 'Host' })
    await world.advance(1000)
    let lost = 0
    world.lose = (command, when) => command.type === 'join' && when === 'reply' && lost++ < 2
    const token = crypto.randomUUID()
    const join = { type: 'join', name: 'Guest', room: host.room } as const
    const guest = new Player(world, { ...join, token })
    await world.advance(5000)
    assert.equal(lost, 3)
    assert.deepEqual([guest.seat, guest.token, guest.error], [1, token, ''])
    assert.equal(host.match!.players[1]!.name, 'Guest')
    const other = new Player(world, { ...join, token: crypto.randomUUID() })
    const keyless = new Player(world, join)
    await world.advance(1000)
    for (const player of [other, keyless]) assert.equal(player.error, 'This room is full.')
    const malformed = new Player(world, { ...join, token: 'guess' })
    await world.advance(1000)
    assert.equal(malformed.error, 'Invalid seat.')
  })
})

test('a match survives a server outage shorter than the reconnect window', async () => {
  await virtual({}, async (world) => {
    const [host, guest] = await pair(world)
    for (const player of [host, guest]) player.vote('ready')
    await world.advance(4000)
    world.lose = () => true
    await world.advance(50_000)
    world.lose = undefined
    // A retry can be 6 seconds away, then the turn restarts with a 3 second countdown.
    await world.advance(10_000)
    for (const player of [host, guest]) {
      assert.equal(player.error, '')
      assert.equal(player.match!.phase, 'battle')
    }
    world.lose = () => true
    await world.advance(80_000)
    assert.match(host.error, /Connection lost/)
  })
})

test('a two-minute session stays within its request budget', async () => {
  await virtual({ rtt: 80 }, async (world) => {
    const host = new Player(world, { type: 'create', name: 'Host' })
    await world.advance(60_000)
    const guest = new Player(world, { type: 'join', name: 'Guest', room: host.room })
    await world.advance(15_000)
    for (const player of [host, guest]) player.vote('ready')
    for (let i = 0; i < 40 && guest.match!.phase !== 'results'; i++) {
      if (guest.match!.phase === 'battle') guest.sign()
      await world.advance(2500)
    }
    await world.advance(20_000)
    assert.equal(guest.match!.phase, 'results')
    assert.ok(count(world) < 190, count(world) + ' requests')
  })
})

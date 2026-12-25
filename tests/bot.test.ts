import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import type { Match, ServerEvent, Sign } from '../shared'
import { BotTransport, levels, thinking, type Level } from '../src/bot'

async function play(t: TestContext, level: Level) {
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: 1_000_000 })
  const original = globalThis.window
  globalThis.window = globalThis as unknown as typeof window
  let match!: Match
  let offset = 0
  const bot = new BotTransport('Player', level, (event: ServerEvent) => {
    if (event.type === 'state') match = event.state
    if (event.type === 'pong' && event.at !== undefined) offset = event.now - event.at
  })
  t.after(() => {
    bot.stop()
    globalThis.window = original
  })
  await Promise.resolve()
  const wait = (ms: number) => {
    for (let i = 0; i < ms; i += 50) t.mock.timers.tick(50)
  }
  const until = (phase: Match['phase'], limit = 60_000) => {
    for (let i = 0; match.phase !== phase && i < limit; i += 50) wait(50)
    assert.equal(match.phase, phase)
  }
  const start = () => {
    wait(50)
    bot.send({ type: 'ready', value: true })
    until('battle')
  }
  const sign = (value: Sign) =>
    bot.send({ type: 'sign', turn: match.turn, index: match.players[0]!.progress, signs: [value] })
  return { bot, wait, until, start, sign, match: () => match, offset: () => offset }
}

test('an idle player loses to every bot, then can win a rematch', async (t) => {
  const game = await play(t, 'hard')
  assert.equal(game.match().players[1]!.name, 'Bot')
  game.start()
  game.until('results')
  assert.equal(game.match().winner, 1)
  assert.equal(game.match().players[0]!.hp, 0)
  game.bot.send({ type: 'rematch', value: true })
  game.until('battle')
  assert.deepEqual(
    game.match().players.map((p) => p!.hp),
    [100, 100],
  )
  for (let round = 0; round < 6 && game.match().phase !== 'results'; round++) {
    game.until('battle')
    for (const value of game.match().sequence) game.sign(value)
    assert.equal(game.match().phase, 'attack')
    while (game.match().phase === 'attack') game.wait(50)
  }
  game.until('results')
  assert.equal(game.match().winner, 0)
  assert.equal(game.match().players[0]!.hp, 100)
})

test('the bot signs one at a time at its level and accepts a mode change', async (t) => {
  const game = await play(t, 'easy')
  game.wait(50)
  assert.equal(game.match().players[1]!.ready, true)
  game.bot.send({ type: 'mode', value: 'memory' })
  assert.equal(game.match().players[1]!.ready, false)
  game.start()
  assert.equal(game.match().mode, 'memory')
  const seen = new Set<number>()
  const before = Date.now()
  while (game.match().phase === 'battle') {
    seen.add(game.match().players[1]!.progress)
    game.wait(50)
  }
  assert.deepEqual([...seen], [0, 1, 2])
  const took = Date.now() - before
  assert.ok(took >= 300 + 3 * 2400 * 0.8 && took <= 300 + 3 * 2400 * 1.2 + 200, String(took))
  for (const random of [() => 0, () => 1])
    for (const sign of ['palm', '67'] as const) {
      const times = levels.map((level) => thinking(level, sign, random))
      assert.deepEqual(
        times,
        [...times].sort((a, b) => b - a),
      )
    }
})

test('a pause stops the bot for any length of time and restarts the turn', async (t) => {
  const game = await play(t, 'hard')
  game.start()
  const { turn } = game.match()
  game.sign('palm')
  game.bot.pause(true)
  assert.equal(game.match().phase, 'paused')
  // Longer than the server would hold a real seat.
  game.wait(40 * 60_000)
  assert.equal(game.match().phase, 'paused')
  game.bot.pause(false)
  assert.equal(game.match().phase, 'countdown')
  assert.notEqual(game.match().turn, turn)
  assert.equal(game.match().players[0]!.progress, 0)
  assert.equal(game.match().until, Date.now() + game.offset() + 3000)
  game.until('battle', 3100)
  // A hit that has landed stays landed.
  for (const value of game.match().sequence) game.sign(value)
  game.bot.pause(true)
  game.wait(60_000)
  assert.equal(game.match().phase, 'attack')
  game.bot.pause(false)
  game.until('countdown', 2600)
  assert.equal(game.match().players[1]!.hp, 66)
})

test('changing what the player received does not change the duel', async (t) => {
  const game = await play(t, 'medium')
  game.start()
  game.match().players[1]!.hp = 1
  game.sign('palm')
  assert.equal(game.match().players[1]!.hp, 100)
})

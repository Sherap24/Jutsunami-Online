// Node 22+. Use only on an authorized origin. One disposable game, no media.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'

const names = ['QA Ember', 'QA Frost']
const players = []
let endpoint
let stage = 'validate origin'
let checks = 0
class Check extends Error {}
function check(ok, description) {
  if (!ok) throw new Check(description)
  checks++
}

async function post(event, player, deny = false) {
  const payload = { event }
  if (player) Object.assign(payload, { room: player.room, token: player.token })
  const response = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
    headers: { 'Content-Type': 'application/json', Origin: endpoint.origin },
    body: JSON.stringify(payload),
  })
  if (deny && [401, 403, 404].includes(response.status)) {
    const data = await response.json().catch(() => ({}))
    check(
      !data?.state && !data?.events?.some((e) => ['state', 'welcome'].includes(e.type)),
      'unauthorized state disclosure',
    )
    return
  }
  check(response.ok, 'unexpected HTTP status ' + response.status)
  const { events, now, version } = await response.json()
  check(Array.isArray(events), 'malformed response')
  if (deny) {
    check(
      events.length > 0 && events.every((e) => e.type === 'error'),
      'invalid credential accepted',
    )
    return
  }
  check(
    events.every((e) => e.type !== 'error'),
    'API returned error event',
  )
  check(Number.isFinite(now) && Number.isFinite(version), 'invalid server clock or version')
  const state = events.findLast((e) => e.type === 'state')?.state
  if (state && player) check(state.room === player.room, 'unexpected match')
  return { state, now, welcome: events.find((e) => e.type === 'welcome') }
}

async function enter(event) {
  const { welcome, state } = await post(event)
  check(
    welcome?.token && welcome.room && welcome.seat === players.length,
    'missing or incorrect seat',
  )
  players.push(welcome)
  check(state?.phase === 'lobby' && state.room === welcome.room, 'incorrect lobby')
}

const poll = (player) => post({ type: 'poll' }, player)
async function settled(target) {
  const deadline = Date.now() + 25_000
  while (Date.now() < deadline) {
    const { state, now } = await poll(players[0])
    check(state, 'missing state on unversioned poll')
    if (state.phase === target) {
      const peer = await poll(players[1])
      check(isDeepStrictEqual(state, peer.state), 'players disagree')
      return state
    }
    check(
      ['countdown', 'attack'].includes(state.phase),
      'unexpected phase while waiting for ' + target,
    )
    await sleep(Math.min(2500, Math.max(200, state.until - now + 50)))
  }
  throw new Check('phase deadline exceeded')
}

async function vote(type, expected) {
  const event = { type, value: true }
  await post(event, players[0])
  const { state } = await poll(players[1])
  check(
    state?.phase === expected && state.players[0][type] && !state.players[1][type],
    'unilateral vote advanced game',
  )
  await post(event, players[1])
}

async function run() {
  const url = new URL(process.argv[2])
  check(!url.username && !url.password && url.href === url.origin + '/', 'pass a bare origin')
  check(
    url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)),
    'HTTPS required outside loopback',
  )
  endpoint = new URL('/api/duel', url)
  stage = 'create'
  await enter({ type: 'create', name: names[0] })
  stage = 'join'
  await enter({ type: 'join', name: names[1], room: players[0].room })
  check(
    players[0].room === players[1].room && players[0].token !== players[1].token,
    'seat isolation',
  )
  stage = 'bad credential'
  await post({ type: 'poll' }, { room: players[0].room, token: randomUUID() }, true)
  stage = 'ready'
  await vote('ready', 'lobby')
  const start = await settled('battle')
  const hp = start.maxHp
  check(Number.isInteger(hp) && hp > 0 && hp <= 1000, 'invalid starting HP')
  check(
    start.players.every((p, i) => p.hp === hp && p.name === names[i] && p.online),
    'initial roster',
  )
  let state = start
  let winner
  let round = 0
  let remaining = hp
  while (remaining > 0) {
    round++
    stage = 'round ' + round
    check(state.round === round && state.turn && state.sequence.length >= 2, 'unexpected turn')
    const entrants = round === 1 ? players : [players[winner]]
    for (const [index, sign] of state.sequence.entries()) {
      const event = { type: 'sign', turn: state.turn, index, sign }
      // Synchronize the race only on the last sign to avoid other ordering ambiguity.
      if (index === state.sequence.length - 1) {
        const done = await Promise.allSettled(entrants.map((p) => post(event, p)))
        done.forEach((outcome) => {
          if (outcome.status === 'rejected') throw outcome.reason
        })
      } else {
        for (const player of entrants) {
          const { state: after } = await post(event, player)
          check(after?.players[player.seat].progress === index + 1, 'missed sign')
        }
      }
    }
    const attack = await settled('attack')
    if (round === 1) winner = attack.winner
    check((winner === 0 || winner === 1) && attack.winner === winner, 'invalid winner')
    const damage = Math.min(remaining, state.attack === 'Six Seven' ? 50 : 34)
    remaining -= damage
    check(attack.turn === state.turn && attack.damage === damage, 'unexpected damage')
    check(
      attack.players[winner].hp === hp &&
        attack.players[1 - winner].hp === remaining &&
        attack.players[winner].hits === round &&
        attack.players[1 - winner].hits === 0,
      'duplicate hit or health mismatch',
    )
    state = await settled(remaining ? 'battle' : 'results')
  }
  stage = 'knockout'
  check(state.winner === winner && state.players[1 - winner].hp === 0, 'missing knockout')
  stage = 'rematch'
  await vote('rematch', 'results')
  const next = await settled('battle')
  check(
    next.round === 1 && next.turn !== start.turn && next.winner === null,
    'rematch did not restart',
  )
  check(
    next.players.every(
      (p) => p.hp === hp && !p.hits && !p.progress && !p.rematch && p.fastest === null,
    ),
    'rematch stats not reset',
  )
  return round
}

// Never print credentials, invite codes, bodies, URLs, or exception stacks.
try {
  let rounds
  try {
    rounds = await run()
  } finally {
    if (players[0]) {
      try {
        await post({ type: 'leave' }, players[0])
      } catch {
        console.error('Cleanup failed. The session may remain until expiry.')
        process.exitCode = 1
      }
    }
  }
  if (!process.exitCode)
    console.log(
      'PASS: join, denied credential, race, KO, rematch and leave;',
      rounds,
      'rounds;',
      checks,
      'checks',
    )
} catch (error) {
  console.error(
    'FAIL:',
    stage,
    error instanceof Check ? error.message : 'request or response failed',
  )
  process.exitCode = 1
}

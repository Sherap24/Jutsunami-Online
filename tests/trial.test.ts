import assert from 'node:assert/strict'
import test from 'node:test'
import type { Sign } from '../shared'
import {
  advance,
  begin,
  chain,
  fastest,
  finish,
  readBest,
  saveBest,
  storageKey,
  verdict,
} from '../src/trialRules'

function race(signs: Sign[], step = 500) {
  let run = begin(1000)
  signs.forEach((sign, i) => (run = advance(run, sign, 1000 + (i + 1) * step)))
  return run
}
function memory(initial?: string) {
  const data = new Map(initial === undefined ? [] : [[storageKey, initial]])
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  }
}
const blocked = () => {
  throw new Error('SecurityError')
}

test('the chain is six signs and never waits on a cooldown', () => {
  assert.equal(chain.length, 6)
  chain.forEach((sign, i) => assert.ok(!chain.slice(Math.max(0, i - 2), i).includes(sign)))
})

test('splits add up to the time', () => {
  const result = finish(race(chain, 333.4))!
  assert.equal(result.time, 2000)
  assert.equal(result.splits.length, 6)
  assert.equal(
    result.splits.reduce((a, b) => a + b),
    result.time,
  )
})

test('wrong and late signs change nothing, and each run has a fresh turn', () => {
  const run = begin(0)
  assert.equal(advance(run, 'peace', 100), run)
  assert.equal(finish(run), undefined)
  const done = race(chain)
  assert.equal(advance(done, 'fist', 9000), done)
  assert.notEqual(begin(0).turn, run.turn)
})

test('only a strictly faster run is a new best', () => {
  const run = race(chain) // 3.00 s
  const cases: [number | undefined, boolean, string][] = [
    [undefined, true, 'First time set.'],
    [3400, true, '0.40 s faster than your old best.'],
    [3000, false, 'You matched your best exactly.'],
    [2750, false, '0.25 s behind your best.'],
  ]
  for (const [previous, best, text] of cases) {
    const result = finish(run, previous)!
    assert.equal(result.best, best)
    assert.equal(verdict(result), text)
  }
})

test('the best survives a round trip, and bad or blocked storage is ignored', () => {
  const store = memory()
  assert.equal(
    readBest(() => store),
    undefined,
  )
  assert.equal(
    saveBest(() => store, 3000),
    true,
  )
  assert.equal(
    readBest(() => store),
    3000,
  )
  for (const bad of ['', '{', 'null', '0', '-7', '[]', '"3"', '{"two":3000}', '1e999'])
    assert.equal(
      readBest(() => memory(bad)),
      undefined,
    )
  assert.equal(readBest(blocked), undefined)
  assert.equal(saveBest(blocked, 1), false)
  assert.equal(fastest(5, 3), 3)
  assert.equal(fastest(undefined, 9), 9)
  assert.equal(fastest(), undefined)
})

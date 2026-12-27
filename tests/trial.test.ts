import assert from 'node:assert/strict'
import test from 'node:test'
import type { Sign } from '../shared'
import {
  advance,
  begin,
  chain,
  fastest,
  finish,
  readBests,
  saveBests,
  storageKey,
  verdict,
  type Bests,
} from '../src/trialRules'

const alternative: Sign[] = ['peace', 'fist', 'peace']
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

test('the chain is six signs, ends in Six Seven and never waits on a cooldown', () => {
  assert.equal(chain.length, 6)
  assert.equal(chain.at(-1), '67')
  for (const inputs of [chain, [...chain.slice(0, -1), alternative[0]]])
    inputs.forEach((sign, i) => i && assert.notEqual(sign, inputs[i - 1]))
})

test('both routes finish with their own label, and splits add up to the time', () => {
  const two = finish(race(chain, 333.4), {})!
  assert.equal(two.route, 'two')
  assert.equal(two.time, 2000)
  assert.equal(two.splits.length, 6)
  assert.equal(
    two.splits.reduce((a, b) => a + b),
    two.time,
  )
  const one = finish(race([...chain.slice(0, -1), ...alternative]), {})!
  assert.equal(one.route, 'one')
  assert.equal(one.time, 4000)
  assert.deepEqual(one.splits, [500, 500, 500, 500, 500, 1500])
  // Starting one-handed and then swapping both hands is a two-hand finish.
  assert.equal(race([...chain.slice(0, -1), 'peace', '67']).route, 'two')
})

test('wrong and late signs change nothing, and each run has a fresh turn', () => {
  const run = begin(0)
  assert.equal(advance(run, 'peace', 100), run)
  assert.equal(advance(run, '67', 100), run)
  assert.equal(finish(run, {}), undefined)
  const done = race(chain)
  assert.equal(advance(done, 'fist', 9000), done)
  assert.notEqual(begin(0).turn, run.turn)
})

test('only a strictly faster run on the same route is a new best', () => {
  const run = race(chain) // 3.00 s, two hands
  const cases: [Bests, boolean, string][] = [
    [{}, true, 'First two-hand time set.'],
    [{ one: 1000 }, true, 'First two-hand time set.'],
    [{ two: 3400 }, true, '0.40 s faster than your old best.'],
    [{ two: 3000 }, false, 'You matched your best exactly.'],
    [{ two: 2750 }, false, '0.25 s behind your best.'],
  ]
  for (const [bests, best, text] of cases) {
    const result = finish(run, bests)!
    assert.equal(result.best, best)
    assert.equal(verdict(result), text)
  }
})

test('bests survive a round trip, and bad or blocked storage is ignored', () => {
  const store = memory()
  assert.equal(
    saveBests(() => store, { two: 3000, one: 4120 }),
    true,
  )
  assert.deepEqual(
    readBests(() => store),
    { two: 3000, one: 4120 },
  )
  for (const bad of ['', '{', 'null', '7', '[]', '{"two":"3","one":-1}', '{"two":1e999}'])
    assert.deepEqual(
      readBests(() => memory(bad)),
      {},
    )
  assert.deepEqual(
    readBests(() => memory('{"two":0,"one":4000,"extra":1}')),
    { one: 4000 },
  )
  assert.deepEqual(readBests(blocked), {})
  assert.equal(saveBests(blocked, { two: 1 }), false)
  assert.deepEqual(fastest({ two: 5, one: 9 }, { two: 3 }), { two: 3, one: 9 })
})

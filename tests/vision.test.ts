import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluate } from '../src/vision/evidence'
import { TemporalGate } from '../src/vision/gate'

import { hand } from './hand'

test('static signs work on either side and across scales, with unknown for other poses', () => {
  for (const mirror of [-1, 1]) {
    for (const scale of [0.09, 0.12, 0.19]) {
      const poses = [0, 1, 2, 3, 4].map(
        (i) => evaluate(hand(i, 0.5, 0.5, scale, mirror), 16 / 9)?.pose,
      )
      assert.deepEqual(poses, ['fist', null, 'peace', null, 'palm'])
    }
  }
})

test('reject incomplete, clipped, tiny, malformed and degenerate hands', () => {
  const invalid = hand()
  invalid[9].x = NaN
  for (const h of [
    invalid,
    hand().slice(1),
    hand(4, 0.99),
    hand(2, 0.5, 0.5, 0.05),
    hand().fill(hand()[0]),
  ]) {
    assert.equal(evaluate(h, 1), null)
  }
})

test('hold needs fresh stable frames, is sign-specific and cannot retrigger during cooldown', () => {
  const gate = new TemporalGate()
  const step = (ms: number, fingers: number) => gate.update([hand(fingers)], ms).activated
  assert.deepEqual(
    [0, 100, 200, 300, 400, 500].map((t) => step(t, 4)),
    [null, null, 'palm', null, null, null],
  )
  assert.deepEqual(
    [550, 650, 750].map((t) => step(t, 2)),
    [null, null, 'peace'],
  )
  assert.deepEqual(
    [850, 950, 1050].map((t) => step(t, 4)),
    [null, null, null],
  )
  assert.deepEqual(
    [1100, 1200, 1300].map((t) => step(t, 4)),
    [null, null, 'palm'],
  )
  assert.deepEqual(
    [1400, 1400, 1300, 1600, 1950, 2050, 2150].map((t) => step(t, 0)),
    [null, null, null, null, null, null, 'fist'],
  )
})

test('lost visibility, ambiguity and fleeting poses interrupt a hold', () => {
  const gate = new TemporalGate()
  const samples = [
    [hand()],
    [hand()],
    [],
    [hand()],
    [hand()],
    [hand(1)],
    [hand()],
    [hand(2)],
    [hand()],
  ]
  samples.forEach((hands, i) => assert.equal(gate.update(hands, i * 130).activated, null))
})

test('fresh holds respect the global pause and per-sign cooldown', () => {
  const gate = new TemporalGate()
  const step = (t: number, n: number) => gate.update([hand(n)], t).activated
  assert.deepEqual(
    [0, 100, 200].map((t) => step(t, 0)),
    [null, null, 'fist'],
  )
  assert.deepEqual(
    [210, 310, 410, 450].map((t) => step(t, 4)),
    [null, null, null, 'palm'],
  )
  assert.deepEqual(
    [610, 810, 1010, 1100, 1200, 1300].map((t) => step(t, 0)),
    [null, null, null, null, null, 'fist'],
  )
})

test('a battle turn requires a fresh hold regardless of countdown timing', () => {
  for (let lead = 100; lead <= 1100; lead += 100) {
    const gate = new TemporalGate()
    const step = (at: number, turn?: string) => gate.update([hand()], at, 1, turn).activated
    for (let at = 1200 - lead; at < 1200; at += 50) step(at)
    const times = [0, 50, 100, 150, 200, 250, 400, 600]
    assert.deepEqual(
      times.filter((t) => step(1200 + t, 'first')),
      [200],
      'lead ' + lead,
    )
    // A new turn clears both cooldowns even if the previous sign just fired.
    assert.deepEqual(
      [0, 100, 200].map((t) => step(1850 + t, 'second')),
      [null, null, 'palm'],
    )
  }
})

test('two visible hands never activate a sign, and one hand works again straight after', () => {
  const gate = new TemporalGate()
  for (let at = 0; at <= 600; at += 100) {
    const frame = gate.update([hand(4, 0.3), hand(4, 0.7)], at)
    assert.equal(frame.activated, null)
    assert.equal(frame.hint, 'Show one hand at a time')
  }
  assert.deepEqual(
    [700, 800, 900].map((at) => gate.update([hand()], at).activated),
    [null, null, 'palm'],
  )
})

test('static hold keeps progress across a lost frame up to the 120 ms boundary', () => {
  const gate = new TemporalGate()
  gate.update([hand()], 0)
  const held = gate.update([hand()], 80)
  assert.equal(held.progress, 0.4)
  const lost = gate.update([], 150)
  assert.equal(lost.progress, held.progress)
  assert.equal(lost.activated, null)
  assert.equal(gate.update([hand()], 200).activated, 'palm')
})

test('static hold expires after 120 ms without a match, including on return', () => {
  for (const visible of [true, false]) {
    const gate = new TemporalGate()
    gate.update([hand()], 0)
    gate.update([hand()], 100)
    const missing = gate.update([], 220)
    assert.equal(missing.activated, null)
    assert.equal(missing.progress, 0.5)
    const late = gate.update(visible ? [hand()] : [], 221)
    assert.equal(late.progress, 0)
    assert.equal(late.activated, null)
  }
})

test('static hold cannot cross a different sign, unclear hand or new turn after a gap', () => {
  for (const reason of ['fist', 'unclear', 'turn']) {
    const gate = new TemporalGate()
    gate.update([hand()], 0)
    gate.update([hand()], 100)
    assert.equal(gate.update([], 150).progress, 0.5)
    const next =
      reason === 'turn'
        ? gate.update([hand()], 200, 1, 'next')
        : gate.update([hand(reason === 'fist' ? 0 : 1)], 200)
    assert.equal(next.progress, 0)
    assert.equal(next.activated, null)
    assert.equal(gate.update([hand()], 250).activated, null)
  }
})

test('static hold counts only matching samples during alternating losses', () => {
  const gate = new TemporalGate()
  for (const [i, at] of [0, 50, 100, 150, 200].entries()) {
    const result = gate.update(i % 2 ? [] : [hand()], at)
    assert.equal(result.activated, i === 4 ? 'palm' : null)
    assert.equal(result.progress, [0, 0, 0.5, 0.5, 1][i])
  }
  const sparse = new TemporalGate()
  sparse.update([hand()], 0)
  sparse.update([], 50)
  sparse.update([hand()], 120)
  const missing = sparse.update([], 210)
  assert.equal(missing.progress, 0.6)
  assert.equal(missing.activated, null)
  assert.equal(sparse.update([hand()], 240).activated, 'palm')
})

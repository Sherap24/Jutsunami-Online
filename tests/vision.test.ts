import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluate, type Hand, type Point } from '../src/vision/evidence'
import { TemporalGate } from '../src/vision/gate'

// Same joint chains and offsets as src/jutsunami/synthetic.py::make_hand.
// These test geometry and timing, not detector quality or real hands.
function hand(fingers = 4, x = 0.5, y = 0.5, scale = 0.12, mirror = 1): Point[] {
  const point = (dx: number, dy: number) => ({
    x: x + mirror * dx * scale,
    y: y + dy * scale,
    z: 0,
  })
  const points = [point(0, 0.55)]
  for (const [i, offset] of [-0.58, -0.35, -0.1, 0.18, 0.44].entries()) {
    const direction = offset > 0 ? -1 : 1
    points.push(point(offset, 0))
    if (i > 0 && i <= fingers) {
      points.push(point(offset, -0.3), point(offset, -0.62), point(offset, -0.96))
    } else {
      points.push(
        point(offset, -0.18),
        point(offset + 0.22 * direction, -0.03),
        point(offset + 0.2 * direction, 0.2),
      )
    }
  }
  return points
}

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

function palms(left: number, right: number, shift = 0): Hand[] {
  return [hand(4, 0.32 + shift, left), hand(4, 0.68 + shift, right)]
}

function motion(make: (i: number, offset: number) => Hand[], period = 55) {
  const gate = new TemporalGate()
  const offsets = [0, 0.09, 0.13, 0.09, 0, -0.08, -0.11, -0.1, 0, 0.08, 0.12, 0.08]
  return offsets.map((dy, i) => gate.update(make(i, dy), period * i))
}

test('67 requires two opposing swaps and tolerates detector list reordering', () => {
  for (const direction of [-1, 1]) {
    const frames = motion((i, dy) => {
      const pair = palms(0.5 + dy * direction, 0.5 - dy * direction + Math.sin(i) * 0.008)
      return i % 2 ? pair.reverse() : pair
    })
    assert.deepEqual(
      frames.filter((f) => f.activated).map((f) => f.activated),
      ['67'],
    )
    assert.equal(frames[2].progress, 1 / 3)
    assert.equal(frames[6].progress, 2 / 3)
    assert.equal(frames[10].progress, 1)
  }
})

test('67 rejects stillness, jitter, common motion, only one moving hand and crossed hands', () => {
  for (const frames of [
    motion(() => palms(0.3, 0.65)),
    motion((_, d) => palms(0.5 + d / 6, 0.5 - d / 6)),
    motion((_, d) => palms(0.48 + d, 0.52 + d)),
    motion((_, d) => palms(0.5 + 2 * d, 0.5)),
    motion((_, d) => palms(0.5 + d, 0.5 - d, d > 0 ? 0.1 : -0.1)),
    motion((_, d) => [hand(4, 0.46, 0.5 + d), hand(4, 0.54, 0.5 - d)]),
  ])
    assert.ok(frames.every((f) => !f.activated))
})

test('67 rejects a missing or closed hand, stale swaps and isolated tracking spikes', () => {
  const sample = (d: number) => palms(0.5 + d, 0.5 - d)
  for (const frames of [
    motion((i, d) => (i === 4 ? [hand()] : sample(d))),
    motion((i, d) => (i === 8 ? [hand(), hand(0)] : sample(d))),
    motion((i, d) => (i === 5 || i === 7 ? sample(0) : sample(d))),
    motion((_, d) => sample(d), 320),
  ])
    assert.ok(frames.every((f) => f.activated !== '67'))
  const gate = new TemporalGate()
  for (let i = 0; i <= 24; i++) {
    const dy = i < 2 || i >= 20 ? 0.12 : i < 16 ? 0 : -0.12
    assert.equal(gate.update(sample(dy), i * 110).activated, null)
  }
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

test('67 accepts a continuous alternating wave with level transitions at different frame rates', () => {
  for (const frameMs of [50, 80, 120]) {
    const gate = new TemporalGate()
    const events = []
    for (let ms = 0; ms <= 1400; ms += frameMs) {
      const dy = 0.14 * Math.cos((ms * Math.PI) / 600)
      const frame = gate.update(palms(0.5 + dy, 0.5 - dy), ms, 4 / 3)
      if (frame.activated) events.push(frame.activated)
    }
    assert.deepEqual(events, ['67'])
  }
})

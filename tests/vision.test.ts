import assert from 'node:assert/strict'
import test from 'node:test'
import { evaluate, type Hand } from '../src/vision/evidence'
import { TemporalGate } from '../src/vision/gate'

import { arms, hand, upturned } from './hand'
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
    motion((i, d) => (i >= 3 && i <= 6 ? [hand()] : sample(d))),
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

test('first held palm calibrates swap travel within a bounded range', () => {
  function motion(scale: number, span: number, weight = 1) {
    const gate = new TemporalGate()
    for (const t of [0, 100, 200]) gate.update([hand(4, 0.5, 0.5, scale)], t)
    const positions = [1, 1, -1, -1, 1, 1]
    return positions.some(
      (s, i) =>
        gate.update(
          [
            hand(4, 0.25, 0.5 + (s * span * weight) / 2, scale),
            hand(4, 0.75, 0.5 - (s * span * (2 - weight)) / 2, scale),
          ],
          500 + 100 * i,
        ).activated === '67',
    )
  }
  assert.equal(motion(0.1, 0.09), true)
  assert.equal(motion(0.1, 0.055), true)
  assert.equal(motion(0.1, 0.044), false)
  // Compact swaps work at both scales. Calibration only adjusts how far the less active hand must move.
  assert.equal(motion(0.22, 0.09), true)
  assert.equal(motion(0.1, 0.09, 0.4), true)
  assert.equal(motion(0.22, 0.09, 0.4), false)
  assert.equal(motion(0.22, 0.16), true)
})

test('67 follows cupped palms toward the lens despite foreshortening and brief loss', () => {
  assert.notEqual(evaluate(upturned(0.28, 0.52), 1)?.pose, 'palm')
  for (const gap of [-1, 4, 8]) {
    const frames = motion((i, d) => {
      const pair = [upturned(0.28, 0.48 + d), upturned(0.7, 0.54 - d, -1)]
      return i === gap ? pair.slice(0, 1) : pair
    })
    assert.deepEqual(
      frames.filter((f) => f.activated).map((f) => f.activated),
      ['67'],
    )
    if (gap >= 0) assert.equal(frames[gap].activated, null)
  }
})

test('67 uses local 3D finger bend without treating hand-relative coordinates as motion', () => {
  const gate = new TemporalGate()
  const bones = [hand(4), hand(4)]
  const samples = [0.13, 0.13, 0, -0.13, -0.13, 0, 0.13, 0.13]
  const outcomes = samples.map((d, i) =>
    gate.update([upturned(0.25, 0.5 + d), upturned(0.75, 0.5 - d)], i * 80, 1, bones),
  )
  assert.equal(outcomes.at(-1)?.activated, '67')
  const closed = new TemporalGate()
  samples.forEach((d, i) =>
    assert.equal(
      closed.update(palms(0.5 + d, 0.5 - d), i * 80, 1, [hand(0), hand(4)]).activated,
      null,
    ),
  )
})

test('compact and fast Six Seven waves survive variable sampling phase and short occlusions', () => {
  for (const [amplitude, cycle, dropouts] of [
    [0.026, 620, 0],
    [0.036, 620, 0],
    [0.08, 420, 0],
    [0.1, 800, 1],
  ]) {
    for (const dt of [50, 67, 83, 100])
      for (let phase = 0; phase < 12; phase++) {
        const gate = new TemporalGate()
        const hits = []
        for (let at = 0; at <= cycle * 1.8; at += dt) {
          const d = amplitude * Math.cos(2 * Math.PI * (at / cycle + phase / 12))
          const pair = [upturned(0.3, 0.5 + d), upturned(0.7, 0.5 - d, -1)]
          if (dropouts && (at / dt) % 3 === 1) pair.pop()
          const f = gate.update(pair, at, 4 / 3)
          if (f.activated) hits.push(f.activated)
        }
        assert.deepEqual(hits, ['67'], JSON.stringify({ amplitude, cycle, dt, phase }))
      }
  }
})

test('opposed wrists can alternate around different resting heights', () => {
  const results = motion((_, d) => palms(0.35 + d, 0.65 - d))
  assert.deepEqual(
    results.filter((f) => f.activated).map((f) => f.activated),
    ['67'],
  )
})

test('pose wrists take over when one or both hand shapes disappear', () => {
  for (const mode of ['none', 'one', 'interleaved']) {
    const gate = new TemporalGate()
    const frames = [0.08, 0.08, 0, -0.08, -0.08, 0, 0.08, 0.08].map((d, i) => {
      const hands = [upturned(0.26, 0.5 + d), upturned(0.74, 0.5 - d, -1)]
      const take = mode === 'none' ? 0 : mode === 'one' ? 1 : i % 3
      return gate.update(
        hands.slice(0, take),
        i * 75,
        1,
        [],
        take === 2 ? undefined : arms(0.5 + d, 0.5 - d),
      )
    })
    assert.ok(frames.some((f) => f.wrists))
    assert.equal(frames.at(-1)?.activated, '67')
  }
})

test('pose fallback rejects weak, hanging, crossed, static or parallel arms and visible fists', () => {
  for (const issue of ['weak', 'hanging', 'crossed', 'still', 'parallel', 'one arm', 'fist']) {
    const gate = new TemporalGate()
    ;[0.08, 0.08, 0, -0.08, -0.08, 0, 0.08, 0.08].forEach((d, i) => {
      const body = arms(0.5 + d, 0.5 - d)
      if (issue === 'weak') body[16].visibility = 0.3
      if (issue === 'hanging') body[14].y = 0.3
      if (issue === 'crossed') body[16].x = 0.96
      if (issue === 'still') body[16].y = body[15].y = 0.5
      if (issue === 'parallel') body[16].y = body[15].y + 0.1
      if (issue === 'one arm') body[16].y = 0.53
      assert.notEqual(
        gate.update(issue === 'fist' ? [hand(0)] : [], i * 75, 1, [], body).activated,
        '67',
        issue,
      )
    })
  }
})

test('a single peace or fist can still activate when pose sees two wrists', () => {
  const gate = new TemporalGate()
  const results = [2, 0, 2].map((n, i) => {
    const frames = [0, 100, 200].map((dt) =>
      gate.update([hand(n)], i * 550 + dt, 1, [], arms(0.36, 0.58)),
    )
    return frames.at(-1)?.activated
  })
  assert.deepEqual(results, ['peace', 'fist', 'peace'])
})

test('small waves work through wrist tracking while low-amplitude jitter stays quiet', () => {
  for (const amplitude of [0.022, 0.026]) {
    for (const dt of [50, 67, 83, 100]) {
      for (let phase = 0; phase < 12; phase++) {
        const gate = new TemporalGate()
        const events = []
        for (let at = 0; at < 1116; at += dt) {
          const d = amplitude * Math.cos(2 * Math.PI * (at / 620 + phase / 12))
          const f = gate.update([], at, 4 / 3, [], arms(0.5 + d, 0.5 - d))
          if (f.activated) events.push(f.activated)
        }
        assert.deepEqual(
          events,
          amplitude === 0.026 ? ['67'] : [],
          JSON.stringify({ amplitude, dt, phase }),
        )
      }
    }
  }
})

test('small opposing swaps can start from different resting heights', () => {
  const frames = motion((_, d) => palms(0.35 - d * 0.36, 0.65 + d * 0.36))
  assert.deepEqual(
    frames.filter((f) => f.activated).map((f) => f.activated),
    ['67'],
  )
})

test('one large wave with small tracking noise on the resting hand does not count', () => {
  const gate = new TemporalGate()
  for (const t of [0, 100, 200]) gate.update([hand(4, 0.5, 0.5, 0.1)], t)
  for (let i = 0; i < 18; i++) {
    const d = Math.cos((2 * Math.PI * i) / 8)
    const frame = gate.update(palms(0.5 + 0.15 * d, 0.5 - 0.02 * d), 500 + i * 75)
    assert.equal(frame.activated, null)
  }
})

test('a battle turn requires a fresh hold regardless of countdown timing', () => {
  for (let lead = 100; lead <= 1100; lead += 100) {
    const gate = new TemporalGate()
    const step = (at: number, turn?: string) =>
      gate.update([hand()], at, 1, [], undefined, turn).activated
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

test('battle starts clear partial swaps and still require three fresh samples', () => {
  const gate = new TemporalGate()
  for (const [i, dy] of [0.1, 0.1, -0.1, -0.1].entries())
    gate.update(palms(0.5 + dy, 0.5 - dy), i * 60)
  const first = gate.update(palms(0.6, 0.4), 240, 1, [], undefined, 'first')
  assert.equal(first.progress, 0)
  const step = (at: number) => gate.update([hand()], at, 1, [], undefined, 'second').activated
  assert.deepEqual([300, 500, 550].map(step), [null, null, 'palm'])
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
        ? gate.update([hand()], 200, 1, [], undefined, 'next')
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

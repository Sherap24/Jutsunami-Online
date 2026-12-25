import assert from 'node:assert/strict'
import test from 'node:test'
import type { Sign } from '../shared'
import type { Body, Point } from '../src/vision/evidence'
import { TemporalGate } from '../src/vision/gate'
import { arms, jointed, type Shape } from './hand'

// Seeded movement that is not meant as a sign, played through the real gate.
// The shapes, speeds and noise are estimates, not recordings. Rates compare
// versions of the rules. They say nothing about accuracy on a real webcam.

const aspect = 4 / 3
// One simulated minute per seed. Rare hits need more: NEARMISS_MINUTES=60 npm test
const minutes = Number(process.env.NEARMISS_MINUTES ?? 3)
const seeds = Array.from({ length: minutes }, (_, i) => i + 1)
const seconds = 60

function random(seed: number) {
  let state = seed * 0x9e3779b9
  const next = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const between = (low: number, high: number) => low + (high - low) * next()
  let spare: number | undefined
  const normal = () => {
    if (spare !== undefined) {
      const value = spare
      spare = undefined
      return value
    }
    const radius = Math.sqrt(-2 * Math.log(1 - next()))
    const angle = 2 * Math.PI * next()
    spare = radius * Math.sin(angle)
    return radius * Math.cos(angle)
  }
  /** Smooth wandering between -1 and 1 with a frequency range in Hz. */
  const drift = (low: number, high: number) => {
    const waves = [0, 1, 2].map(() => [between(low, high), between(0, 2 * Math.PI)])
    return (t: number) =>
      waves.reduce((sum, [hz, phase]) => sum + Math.sin(2 * Math.PI * hz * t + phase), 0) / 3
  }
  return { next, between, normal, drift }
}
type Random = ReturnType<typeof random>
type Scene = (t: number) => { hands: Shape[]; body?: Body; held?: Sign }

const straight = [0, 0, 0, 0]
const folded = [1, 1, 1, 1]
// A resting hand folds more towards the little finger.
const relaxed = [0.3, 0.38, 0.44, 0.5]

/** Give one hand small, slow changes in finger bend, position and angle. */
function posed(r: Random, curl: number[], x = 0.5, y = 0.5, bend = 0.06, size = 0.2) {
  const curls = curl.map(() => r.drift(0.1, 0.6))
  const [dx, dy, yaw, pitch, roll] = [0, 0, 0, 0, 0].map(() => r.drift(0.05, 0.4))
  return (t: number): Shape => ({
    curl: curl.map((c, i) => Math.min(1, Math.max(0, c + bend * curls[i](t)))),
    x: x + 0.02 * dx(t),
    y: y + 0.02 * dy(t),
    size,
    yaw: 0.35 * yaw(t),
    pitch: 0.3 * pitch(t),
    roll: 0.3 * roll(t),
  })
}

const one =
  (curl: number[], bend?: number) =>
  (r: Random): Scene => {
    const hand = posed(r, curl, 0.5, 0.5, bend)
    return (t) => ({ hands: [hand(t)] })
  }

/** Two hands that move without following each other. */
const two =
  (curl: number[], travel: number, low: number, high: number) =>
  (r: Random): Scene => {
    const sides = [0.3, 0.7].map((x) => ({
      hand: posed(r, curl, x, 0.6, 0.1, 0.17),
      dy: r.drift(low, high),
    }))
    return (t) => ({
      hands: sides.map(({ hand, dy }) => {
        const shape = hand(t)
        return { ...shape, y: shape.y + travel * dy(t) }
      }),
    })
  }

const sweep =
  (curl: number[]) =>
  (r: Random): Scene => {
    const hand = posed(r, curl)
    const pass = r.between(0.8, 1.2)
    return (t) => {
      // Cross the image, then stay out of view for a second.
      const at = t % (pass + 1)
      return { hands: at > pass ? [] : [{ ...hand(t), x: -0.15 + (1.3 * at) / pass }] }
    }
  }

/** Palm and fist, each held for 600 ms, with a 200 ms change between them. */
function palmFist(r: Random): Scene {
  const hand = posed(r, straight, 0.5, 0.5, 0)
  // Fingers rarely fold together. The little finger leads, as in a real grip.
  const lag = [0.06, 0.04, 0.02, 0]
  return (t) => {
    const at = t % 1.6
    const closing = at < 0.8
    const phase = closing ? at : at - 0.8
    const curl = lag.map((late) => {
      const c = Math.min(1, Math.max(0, (phase - 0.6 - late) / 0.14))
      return closing ? c : 1 - c
    })
    // Either end is a real sign. Any other sign would be a mistake.
    return { hands: [{ ...hand(t), curl }], held: closing ? 'palm' : 'fist' }
  }
}

/** Open and close without stopping at either end. */
function flexing(r: Random): Scene {
  const hand = posed(r, straight, 0.5, 0.5, 0)
  const period = r.between(0.6, 0.9)
  return (t) => {
    const c = 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / period)
    return { hands: [{ ...hand(t), curl: [c, c, c, c] }] }
  }
}

function clipped(r: Random): Scene {
  const hand = posed(r, straight)
  // Fingertips stay past the top edge, where the model extrapolates them.
  return (t) => ({ hands: [{ ...hand(t), y: 0.13 + 0.02 * Math.sin(t) }] })
}

function scratching(r: Random): Scene {
  const hand = posed(r, [0.35, 0.5, 0.6, 0.65], 0.6, 0.4, 0.1)
  const hz = r.between(3, 5)
  return (t) => {
    const stroke = Math.sin(2 * Math.PI * hz * t)
    const shape = hand(t)
    return {
      hands: [
        {
          ...shape,
          curl: shape.curl.map((c) => c + 0.08 * stroke),
          y: shape.y + 0.015 * stroke,
          yaw: 0.8 + shape.yaw!,
        },
      ],
    }
  }
}

/** Six Seven prompt with hands lost: only the pose model's wrists are seen. */
function wristsOnly(r: Random): Scene {
  const [left, right] = [r.drift(0.3, 1), r.drift(0.3, 1)]
  return (t) => ({ hands: [], body: arms(0.55 + 0.06 * left(t), 0.55 + 0.06 * right(t)) })
}

/** Noise shared by near misses and true signs. Video landmarks are smoothed, so
 * most error wanders slowly (2% of palm size) with 1% fresh jitter per frame.
 * Depth is twice as noisy. 4% of hands are lost, plus gaps of up to 200 ms.
 * More fresh jitter breaks holds, which hides false activations as well as
 * real signs. The true sign tests below guard against that. */
function play(make: (r: Random) => Scene, hz: number, seed: number, duration = seconds) {
  const r = random(seed)
  const scene = make(r)
  const gate = new TemporalGate()
  const hits: { sign: Sign; at: number; held?: Sign }[] = []
  // One slowly changing error per hand, point and axis, in palm sizes.
  const error = Array.from({ length: 126 }, () => 0.02 * r.normal())
  let lostUntil = 0
  for (let ms = 0; ms < duration * 1000; ms += (1000 / hz) * r.between(0.9, 1.1)) {
    const { hands, body, held } = scene(ms / 1000)
    if (r.next() < 0.1 / hz) lostUntil = ms + r.between(50, 200)
    const keep = Math.exp(-1 / hz / 0.3)
    for (let i = 0; i < error.length; i++)
      error[i] = keep * error[i] + Math.sqrt(1 - keep * keep) * 0.02 * r.normal()
    const noisy = (points: Point[], hand: number, size: number) =>
      points.map((p, i) => {
        const [x, y, z] = [0, 1, 2].map(
          (axis) => size * (error[hand * 63 + i * 3 + axis] + 0.01 * r.normal()),
        )
        return { x: p.x + x / aspect, y: p.y + y, z: p.z + (2 * z) / aspect }
      })
    const seen = hands.flatMap((h, i) => {
      if (h.x <= 0 || h.x >= 1 || ms < lostUntil || r.next() < 0.04) return []
      const { image, world } = jointed(h, aspect)
      return [{ image: noisy(image, i, h.size), world: noisy(world, i, 0.1) }]
    })
    const frame = gate.update(
      seen.map((h) => h.image),
      ms,
      aspect,
      seen.map((h) => h.world),
      body?.map((p) => ({ ...p, y: p.y + 0.005 * r.normal() })),
    )
    if (frame.activated) hits.push({ sign: frame.activated, at: ms, held })
  }
  return hits
}

function rate(make: (r: Random) => Scene, hz: number) {
  const signs: Partial<Record<Sign, number>> = {}
  for (const seed of seeds)
    for (const { sign, held } of play(make, hz, seed))
      if (sign !== held) signs[sign] = (signs[sign] ?? 0) + 1
  const total = Object.values(signs).reduce((a, b) => a + b, 0)
  return { perMinute: total / ((seeds.length * seconds) / 60), signs }
}

// No false activations, also checked over 60 simulated minutes at each rate.
const quiet: Record<string, (r: Random) => Scene> = {
  'three fingers up': one([0.05, 0.05, 0.1, 0.9]),
  'one finger pointing': one([0.05, 0.8, 0.9, 0.9]),
  'palm to fist changes': palmFist,
  'relaxed hand sweeping past': sweep(relaxed),
  'clipped open hand': clipped,
  'two resting hands': two(relaxed, 0.004, 0.2, 0.4),
}

// These do trigger. Each number is the most false activations per minute
// allowed at 20 and 10 Hz, a little above the measured rate. It records a known
// weakness, not a target. Lower it when the rules improve. Do not change gate
// thresholds to improve it without evidence from a real camera.
const known: Record<string, { make: (r: Random) => Scene; most: [number, number]; sign?: Sign }> = {
  // Quiet in the short run. An hour of simulation finds a few hits.
  'relaxed hand': { make: one(relaxed, 0.1), most: [1, 1] },
  'half-curled hand': { make: one([0.5, 0.5, 0.5, 0.5], 0.1), most: [1, 1] },
  'typing with two hands': {
    make: two([0.45, 0.45, 0.45, 0.45], 0.012, 2, 4),
    most: [1, 1],
    sign: '67',
  },
  // The gate has no motion check for a single hand, so an open hand that
  // stays in view for 200 ms counts as a palm even while it crosses the image.
  'open hand sweeping past': { make: sweep(straight), most: [35, 32], sign: 'palm' },
  // Slow turns at each end look the same as a brief hold.
  'continuous flexing': { make: flexing, most: [80, 60] },
  // Fingers may bend about a third of the way before a palm becomes unclear,
  // and a fist need not be tight.
  'loose, nearly open hand': { make: one([0.2, 0.26, 0.3, 0.36], 0.1), most: [32, 30] },
  'loosely closed hand': { make: one([0.62, 0.66, 0.7, 0.72], 0.1), most: [46, 44] },
  // Independent hands sometimes move in opposite directions twice in a row,
  // which is exactly the evidence that Six Seven looks for.
  'talking, small gestures': { make: two(relaxed, 0.03, 0.3, 1), most: [1, 1], sign: '67' },
  'talking, large gestures': { make: two(relaxed, 0.08, 0.3, 1), most: [16, 14], sign: '67' },
  // The app only uses these wrists during a Six Seven prompt.
  'talking, wrists only': { make: wristsOnly, most: [14, 12], sign: '67' },
  // Fingers bent towards the face occasionally pass for peace.
  'scratching face': { make: scratching, most: [1, 2] },
}

const show = (name: string, hz: number, { perMinute, signs }: ReturnType<typeof rate>) =>
  `${name}, ${hz} Hz: ${perMinute.toFixed(1)}/min ${JSON.stringify(signs)}`

for (const [name, make] of Object.entries(quiet))
  test('near miss stays quiet: ' + name, (t) => {
    for (const hz of [20, 10]) {
      const result = rate(make, hz)
      t.diagnostic(show(name, hz, result))
      assert.equal(result.perMinute, 0, show(name, hz, result))
    }
  })

for (const [name, { make, most, sign }] of Object.entries(known))
  test('known false activations do not increase: ' + name, (t) => {
    for (const [i, hz] of [20, 10].entries()) {
      const result = rate(make, hz)
      t.diagnostic(show(name, hz, result))
      assert.ok(result.perMinute <= most[i], show(name, hz, result))
      if (sign) assert.ok(Object.keys(result.signs).every((s) => s === sign))
    }
  })

// The same noise and lost frames must not hide real signs. Otherwise the
// quiet cases above could pass by rejecting everything.
const signs: Record<Sign, (r: Random) => Scene> = {
  palm: one(straight),
  peace: one([0, 0, 1, 1]),
  fist: one(folded),
  '67': (r) => {
    const [left, right] = [0.3, 0.7].map((x) => posed(r, relaxed, x, 0.55, 0.06, 0.17))
    return (t) => {
      const d = 0.08 * Math.cos((2 * Math.PI * t) / 0.8)
      const [a, b] = [left(t), right(t)]
      return {
        hands: [
          { ...a, y: a.y + d },
          { ...b, y: b.y - d },
        ],
      }
    }
  },
}
for (const [sign, make] of Object.entries(signs))
  test('true sign still activates with the same noise: ' + sign, (t) => {
    for (const hz of [20, 10]) {
      const tries = 100
      const length = sign === '67' ? 2 : 0.8
      let found = 0
      for (let seed = 1; seed <= tries; seed++) {
        const hits = play(make, hz, seed, length)
        assert.ok(hits.every((h) => h.sign === sign))
        if (hits.length) found++
      }
      t.diagnostic(`${sign}, ${hz} Hz: ${found} of ${tries} within ${length} s`)
      assert.ok(found >= tries * 0.95, `${found} of ${tries}`)
    }
  })

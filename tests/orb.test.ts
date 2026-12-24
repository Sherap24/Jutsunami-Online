import assert from 'node:assert/strict'
import test from 'node:test'
import { ease, Orb, place } from '../src/orb'
import { evaluate, palmPoint } from '../src/vision/evidence'
import { TemporalGate, type Frame } from '../src/vision/gate'
import { hand } from './hand'

const near = (a: number, b: number, tolerance = 1e-6) =>
  assert.ok(Math.abs(a - b) <= tolerance, a + ' should be near ' + b)
type Seen = Pick<Frame, 'candidate' | 'activated' | 'palm'>
const at = (x = 0.5, y = 0.5) => ({ x, y, size: 0.2 })
const palm = (x?: number, y?: number): Seen => ({
  candidate: 'palm',
  activated: null,
  palm: at(x, y),
})
const fist: Seen = { candidate: 'fist', activated: null, palm: at() }
const unsure: Seen = { candidate: null, activated: null, palm: at() }
const lost: Seen = { candidate: null, activated: null }

/** Draw every `draw` ms, with one tracking result every `track` ms. */
function run(orb: Orb, from: number, to: number, see: Seen, draw = 10, track = 50) {
  let thrown = false
  for (let now = from; now <= to; now += draw) {
    if ((now - from) % track === 0) thrown = orb.observe(see, now) || thrown
    orb.step(now)
  }
  return thrown
}

test('camera points map through mirroring and letterboxing', () => {
  const box = { width: 400, height: 300 }
  // Matching shapes only mirror and scale.
  assert.deepEqual(place({ x: 0.25, y: 0.5, size: 0.2 }, { width: 640, height: 480 }, box), {
    x: 300,
    y: 150,
    size: 60,
  })
  // A wide camera leaves bars above and below: 400 x 225 at y = 37.5.
  assert.deepEqual(place({ x: 0, y: 0, size: 0.2 }, { width: 1280, height: 720 }, box), {
    x: 400,
    y: 37.5,
    size: 45,
  })
  // A portrait phone leaves bars at the sides: 225 x 300 at x = 87.5.
  assert.deepEqual(place({ x: 1, y: 1, size: 0.2 }, { width: 480, height: 640 }, box), {
    x: 87.5,
    y: 300,
    size: 60,
  })
  // Without video (dev input) the box itself is the image.
  assert.equal(place(at(), { width: 0, height: 0 }, box).x, 200)
})

test('worker reports one palm point only for exactly one usable hand', () => {
  const aspect = 4 / 3
  const score = evaluate(hand(4, 0.3, 0.6, 0.3), aspect)!
  assert.deepEqual(palmPoint([hand(4, 0.3, 0.6, 0.3)], aspect), {
    x: score.x,
    y: score.y,
    size: score.scale,
  })
  // An unclear pose still has a position. A tiny second hand is not usable.
  assert.ok(palmPoint([hand(1)], aspect))
  assert.ok(palmPoint([hand(), hand(4, 0.2, 0.5, 0.01)], aspect))
  assert.equal(palmPoint([], aspect), undefined)
  assert.equal(palmPoint([hand(4, 0.25), hand(4, 0.75)], aspect), undefined)
  assert.equal(palmPoint([hand(4, 0.99)], aspect), undefined)
})

test('charge and motion depend on elapsed time, not on the draw rate', () => {
  near(1 - (1 - ease(10, 55)) ** 3, ease(30, 55))
  const results = [5, 10, 25].map((draw) => {
    const orb = new Orb()
    run(orb, 0, 800, palm(), draw)
    return orb.charge
  })
  for (const charge of results) near(charge, 0.5, 0.01)

  // The same step to the right, sampled at three draw rates.
  const positions = [5, 10, 25].map((draw) => {
    const orb = new Orb()
    run(orb, 0, 500, palm(0.3), draw)
    run(orb, 550, 700, palm(0.6), draw)
    return orb.at.x
  })
  for (const x of positions) near(x, positions[0], 0.02)
})

test('full after 1.6 s of palm, with one start and one full event', () => {
  const orb = new Orb()
  const events = []
  for (let now = 0; now <= 2500; now += 20) {
    if (now % 60 === 0) orb.observe(palm(), now)
    const event = orb.step(now)
    if (event) events.push([event, now])
  }
  assert.deepEqual(
    events.map(([name]) => name),
    ['start', 'full'],
  )
  near(events[1][1] as number, 1600, 40)
  assert.equal(orb.status(2500), 'full')
})

test('the gate cooldown does not interrupt charging', () => {
  const gate = new TemporalGate()
  const orb = new Orb()
  for (let now = 0; now <= 1700; now += 50) {
    const frame = gate.update([hand()], now)
    orb.observe({ ...frame, palm: palmPoint([hand()], 1) }, now)
    orb.step(now)
  }
  assert.equal(orb.charge, 1)
})

test('orb leads a moving hand by at most 80 ms and settles after it stops', () => {
  const orb = new Orb()
  const speed = 0.0004
  for (let now = 0; now <= 1000; now += 10) {
    if (now % 50 === 0) orb.observe(palm(0.2 + speed * now), now)
    orb.step(now)
    if (now > 400) near(orb.at.x, 0.2 + speed * now, speed * 80)
  }
  // Tracking stops. Prediction must not carry the orb away.
  for (let now = 1010; now <= 1250; now += 10) {
    orb.step(now)
    assert.ok(orb.at.x <= 0.6 + speed * 80 + 1e-9)
  }
  run(orb, 1260, 1800, palm(0.6))
  near(orb.at.x, 0.6, 0.002)
})

test('a 250 ms dropout keeps the charge and a longer one fades it', () => {
  const orb = new Orb()
  run(orb, 0, 1000, palm())
  const charge = orb.charge
  run(orb, 1010, 1250, lost)
  assert.equal(orb.charge, charge)
  assert.equal(orb.status(1250), 'charging')
  run(orb, 1260, 1600, lost)
  assert.ok(orb.charge < charge * 0.7)
  assert.equal(orb.status(1600), 'idle')
  run(orb, 1610, 2200, lost)
  assert.equal(orb.charge, 0)
})

test('an unclear hand holds the charge briefly without adding to it', () => {
  const orb = new Orb()
  run(orb, 0, 1000, palm())
  const charge = orb.charge
  run(orb, 1010, 1590, unsure)
  assert.equal(orb.charge, charge)
  run(orb, 1600, 2600, unsure)
  assert.equal(orb.charge, 0)
})

test('a fist throws once when activated or held for 120 ms, then a palm recharges', () => {
  const orb = new Orb()
  run(orb, 0, 1700, palm())
  assert.equal(orb.observe(fist, 1750), false)
  assert.equal(orb.observe(fist, 1800), false)
  // A single other frame restarts the hold.
  assert.equal(orb.observe(unsure, 1820), false)
  assert.equal(orb.observe(fist, 1840), false)
  assert.equal(orb.observe(fist, 1900), false)
  assert.equal(orb.observe(fist, 1960), true)
  assert.equal(orb.status(1960), 'thrown')
  assert.equal(orb.observe({ ...fist, activated: 'fist' }, 2010), false)
  orb.step(2010)
  assert.equal(orb.charge, 0)
  run(orb, 3000, 4700, palm())
  assert.equal(orb.burst, undefined)
  assert.equal(orb.observe({ ...fist, activated: 'fist' }, 4750), true)
  assert.equal(orb.throws, 2)
})

test('a fist cannot throw a weak orb', () => {
  const orb = new Orb()
  run(orb, 0, 600, palm())
  assert.equal(run(orb, 610, 1500, fist), false)
  assert.equal(orb.charge, 0)
  assert.equal(orb.throws, 0)
})

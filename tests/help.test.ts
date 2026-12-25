import assert from 'node:assert/strict'
import test from 'node:test'
import { cameraProblem, LightMeter, Pace, readLight, sample } from '../src/vision/help'

const picture = (luma: (x: number, y: number) => number) =>
  Array.from({ length: sample.width * sample.height }, (_, i) => {
    const v = luma(i % sample.width, Math.floor(i / sample.width))
    return [v, v, v, 255]
  }).flat()
const player = (x: number, y: number) => x > 9 && x < 22 && y > 5

test('camera problems name something the player can do', () => {
  const said = (name: string) => cameraProblem({ name, message: 'raw' })
  assert.match(said('NotAllowedError'), /allow camera access/i)
  assert.match(said('NotFoundError'), /connect a webcam/i)
  assert.match(said('NotReadableError'), /close other apps/i)
  assert.equal(said('Error'), 'raw')
})

test('light tips cover dark and backlit rooms but not ordinary ones', () => {
  assert.equal(readLight(picture(() => 20)), 'dark')
  assert.equal(readLight(picture((x, y) => (player(x, y) ? 40 : 220))), 'backlit')
  assert.equal(readLight(picture(() => 120)), undefined)
  // A dark shirt in a normal room, and a lit face in front of a dark wall.
  assert.equal(readLight(picture((x, y) => (player(x, y) ? 60 : 130))), undefined)
  assert.equal(readLight(picture((x, y) => (player(x, y) ? 170 : 25))), undefined)
})

test('a light tip needs three checks in a row and leaves at once', () => {
  const meter = new LightMeter()
  let reads = 0
  const at = (time: number, light?: 'dark') => meter.update(time, () => (reads++, light))
  assert.equal(at(0, 'dark'), undefined)
  assert.equal(at(100, 'dark'), undefined)
  assert.equal(at(500, 'dark'), undefined)
  assert.equal(at(1000, 'dark'), 'dark')
  assert.equal(at(1100), 'dark')
  assert.equal(reads, 3)
  assert.equal(at(1500), undefined)
})

test('slow tracking is reported after warming up, not for one slow picture', () => {
  const pace = new Pace()
  for (let i = 0; i < 10; i++) assert.equal(pace.add(900), false)
  for (let i = 0; i < 20; i++) assert.equal(pace.add(40), false)
  assert.equal(pace.add(900), false)
  let slow = false
  for (let i = 0; i < 30; i++) slow = pace.add(260)
  assert.equal(slow, true)
  for (let i = 0; i < 30; i++) slow = pace.add(60)
  assert.equal(slow, false)
})

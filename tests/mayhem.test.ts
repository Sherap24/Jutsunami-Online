import test from 'node:test'
import assert from 'node:assert/strict'
import { Mayhem, STRIKE, type Move, type Noise } from '../src/mayhem'
import { cutaways, type Seat } from '../shared'

const moves: Move[] = [...cutaways, 'Aura Overload', 'Aftermath']
const stages = [
  [1440, 430],
  [390, 330],
  [330, 165],
]
function* scenes() {
  for (const move of moves)
    for (const [width, height] of stages)
      for (const target of [0, 1] as Seat[])
        for (const ko of move === 'Aftermath' ? [false] : [false, true])
          for (let i = 0; i < 12; i++) yield { width, height, move, target, ko, seed: 'turn' + i }
}

test('every hit keeps the body in one piece, on stage and within the particle budget', () => {
  for (const options of scenes()) {
    const scene = new Mayhem(options)
    const label = JSON.stringify(options)
    const end = options.move === 'Aftermath' ? 8000 : 2500
    for (let time = 0; time <= end; time += 50) {
      scene.advance(time)
      assert.ok(scene.bits.length < 300, label)
      const { doll } = scene
      if (time > STRIKE + 20 && options.move !== 'Aftermath') assert.ok(doll, label)
      if (!doll || scene.stuck >= 0) continue
      const [head, neck, hip] = doll.points
      const torso = Math.hypot(neck.x - hip.x, neck.y - hip.y) / doll.size
      const throat = Math.hypot(neck.x - head.x, neck.y - head.y) / doll.size
      assert.ok(torso > 0.2 && torso < 0.9, label + ' torso ' + torso)
      assert.ok(throat > 0.15 && throat < 0.9, label + ' neck ' + throat)
      for (const p of doll.points) {
        assert.ok(p.x >= -1 && p.x <= options.width + 1, label + ' x ' + p.x)
        assert.ok(p.y >= -1 && p.y <= options.height + 1, label + ' y ' + p.y)
      }
    }
  }
})

test('both players see the same tumble at any frame rate, and other turns differ', () => {
  const play = (seed: string, frame: number) => {
    const scene = new Mayhem({
      width: 800,
      height: 400,
      move: 'Aura Overload',
      target: 1,
      ko: false,
      seed,
    })
    for (let time = 0; time < 2000; time += frame) scene.advance(time)
    scene.advance(2000)
    return scene.doll!.points.map(({ x, y }) => [x, y])
  }
  assert.deepEqual(play('a', 16), play('a', 41))
  assert.notDeepEqual(play('a', 16), play('b', 16))
})

test('the screen never flashes three times in a second', () => {
  for (const options of scenes()) {
    const scene = new Mayhem(options)
    const flashes: number[] = []
    let before = 0
    for (let time = 0; time < (options.move === 'Aftermath' ? 9500 : 2600); time += 10) {
      scene.advance(time)
      if (scene.flash > before) flashes.push(time)
      before = scene.flash
    }
    flashes.forEach((at, i) =>
      assert.ok(i < 2 || at - flashes[i - 2] >= 900, JSON.stringify(options) + flashes),
    )
  }
})

test('the hit is heard at the strike and the results screen calms down', () => {
  for (const move of moves.slice(0, 4)) {
    const heard: [Noise, number][] = []
    const scene = new Mayhem({
      width: 800,
      height: 400,
      move,
      target: 0,
      ko: false,
      seed: 'x',
      noise: (noise) => heard.push([noise, scene.time]),
    })
    scene.advance(2500)
    const boom = heard.find(([noise]) => noise === 'bigBoom' || noise === 'boom')!
    assert.ok(Math.abs(boom[1] - STRIKE) < 10, move)
  }
  const after = new Mayhem({
    width: 390,
    height: 844,
    move: 'Aftermath',
    target: 1,
    ko: false,
    seed: 'x',
  })
  after.advance(12_000)
  assert.equal(after.doll, undefined)
  assert.ok(after.still)
})

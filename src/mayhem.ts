import type { AttackName, Seat } from '../shared'
import { Doll, STEP, type Room } from './doll'

// The script for every hit: who gets launched, what lands on them and what blows
// up. It draws nothing and has no clock of its own, so it can be tested and
// replayed. Sound, health and numbers all land at STRIKE.
export const STRIKE = 840
const TAU = Math.PI * 2

export type Move = AttackName | 'Aftermath'
export type Noise = 'boom' | 'bigBoom' | 'bonk' | 'boing' | 'moo' | 'zap' | 'splat' | 'smash'
export type Shape =
  'puff' | 'fire' | 'spark' | 'chunk' | 'star' | 'petal' | 'ring' | 'burst' | 'word' | 'zap'
export type Bit = {
  shape: Shape
  x: number
  y: number
  vx: number
  vy: number
  size: number
  angle: number
  spin: number
  age: number
  life: number
  color: string
  text?: string
  /** Lightning and lasers join two places. */
  to?: { x: number; y: number }
}
export type Prop = {
  kind: 'cow' | 'tomato'
  x: number
  y: number
  vx: number
  vy: number
  angle: number
  spin: number
  size: number
  hit?: boolean
}

const palettes = {
  fire: ['#fff6c8', '#ffd23b', '#ff8a1f', '#f0401c'],
  ice: ['#f2ffff', '#8ff3ff', '#2fb4ff', '#3a59e8'],
  slime: ['#fbffd9', '#c8ff5a', '#4fe08a', '#138a72'],
  dirt: ['#f5ffc9', '#b8e34a', '#5aa52c', '#6b4423'],
  show: ['#fff7d6', '#ffe144', '#ff7ac0', '#a932d6'],
}
type Palette = keyof typeof palettes
const bonks = ['BONK!', 'BOING!', 'OOF!', 'DONK!', 'BAP!', 'SPLAT!']

/** Repeatable random numbers from any text, so both players see one fight. */
export function seeded(text: string) {
  let seed = 7
  for (const letter of text) seed = (seed * 31 + letter.charCodeAt(0)) % 2147483647
  const next = () => (seed = ((seed || 1) * 16807) % 2147483647) / 2147483647
  next()
  return next
}

type Options = {
  width: number
  height: number
  move: Move
  /** Who gets hurt. The fox stands on the left, the tiger on the right. */
  target: Seat
  ko: boolean
  seed: string
  noise?: (noise: Noise) => void
}

export class Mayhem {
  time = 0
  doll?: Doll
  bits: Bit[] = []
  props: Prop[] = []
  glove?: { x: number; y: number; from: number; shake: number }
  /** A knocked out player ends up stuck to the inside of the screen. */
  glass?: { since: number; x: number; y: number }
  zoom = 1
  /** Zoom at the glass. The whole body fits on the stage. */
  private readonly closest: number
  soot = 0
  flash = 0
  smoking = 0
  readonly size: number
  readonly room: Room
  readonly target: { x: number; y: number }
  readonly source: { x: number; y: number }
  /** Points the way the victim is thrown. */
  readonly away: 1 | -1
  private cues: [at: number, act: () => void][] = []
  private random: () => number
  private limit: number
  private chain = 0
  private flashed = -1000
  private trail = false
  private colors: Palette
  private words = 0

  constructor(readonly options: Options) {
    const { width, height, move, target, ko, seed } = options
    this.random = seeded(seed + move)
    this.limit = width < 600 ? 130 : 240
    const results = move === 'Aftermath'
    this.size = Math.min(height * (results ? 0.2 : 0.33), width * (results ? 0.2 : 0.19), 190)
    this.closest = Math.max(1.3, Math.min(2.4, height / 1.95 / this.size))
    this.room = { left: 0, right: width, top: 0, bottom: height * (results ? 0.985 : 0.95) }
    this.away = target ? 1 : -1
    const side = (at: number) => width * (target ? at : 1 - at)
    this.target = { x: side(0.76), y: height * 0.55 }
    this.source = { x: side(0.24), y: height * 0.5 }
    this.colors =
      move === 'Alien Pickup'
        ? 'slime'
        : move === 'Touch Grass'
          ? 'dirt'
          : move === 'Talent Show'
            ? 'show'
            : target
              ? 'fire'
              : 'ice'
    if (move === 'Alien Pickup') this.alien()
    else if (move === 'Touch Grass') this.grass()
    else if (move === 'Talent Show') this.talent()
    else if (results) this.aftermath()
    else this.aura()
    if (ko) this.knockout()
    this.cues.sort((a, b) => a[0] - b[0])
  }

  /** Play up to a time in milliseconds. Going back is not possible. */
  advance(to: number) {
    while (this.time + STEP <= to) {
      this.time += STEP
      while (this.cues.length && this.cues[0][0] <= this.time) this.cues.shift()![1]()
      this.step()
    }
  }
  /** Nothing left to happen, and nothing still moving. */
  get still() {
    return !this.cues.length && !this.bits.length && (this.doll?.speed ?? 0) < 0.4
  }

  private at(time: number, act: () => void) {
    this.cues.push([time, act])
  }
  private between(from: number, to: number) {
    return from + (to - from) * this.random()
  }
  private pick<T>(list: readonly T[]) {
    return list[Math.floor(this.random() * list.length)]
  }
  private noise(noise: Noise) {
    this.options.noise?.(noise)
  }

  // Scripts. Each one has its own setup, then a hit at STRIKE, then trouble.

  private aura() {
    for (let t = 60; t < 560; t += 45) this.at(t, () => this.gather())
    for (let t = 200; t < 580; t += 95)
      this.at(t, () => {
        const angle = this.between(0, TAU)
        const reach = this.size * this.between(0.9, 1.5)
        this.bolt(this.source, {
          x: this.source.x + Math.cos(angle) * reach,
          y: this.source.y + Math.sin(angle) * reach,
        })
      })
    const style = this.pick(['pinball', 'rocket', 'copter'] as const)
    this.at(STRIKE, () => {
      const doll = this.drop()
      this.soot = 1
      this.boom(this.target.x, this.target.y, 1.5)
      if (style === 'pinball') {
        doll.bounce = 0.98
        doll.weight = 0.5
        this.chain = 4
        doll.launch(this.away * 13, -13, this.away * 14)
      } else if (style === 'rocket') {
        doll.weight = -0.35
        this.trail = true
        doll.launch(this.away * -5, -7, this.away * -9)
      } else {
        doll.weight = 0.25
        doll.bounce = 0.9
        doll.launch(this.away * -6, -5, this.away * 34, 1)
      }
    })
    if (style === 'rocket') {
      for (const [i, t] of [1050, 1230, 1410].entries())
        this.at(t, () => {
          if (this.glass) return
          this.doll!.launch(this.away * (i % 2 ? -11 : 11), i === 1 ? 7 : -9, 16 * (i % 2 ? 1 : -1))
        })
      this.at(1600, () => this.finale())
    }
    if (style === 'copter') this.at(1560, () => this.finale())
    if (style === 'pinball') this.at(1700, () => this.settle())
  }
  private settle() {
    if (!this.doll || this.glass) return
    this.doll.weight = 1
    this.doll.bounce = 0.6
    this.chain = 0
    this.trail = false
  }
  private finale() {
    if (this.glass) return
    this.settle()
    const { x, y } = this.doll!.middle
    this.boom(x, y, 1.1)
    this.doll!.launch(this.between(-4, 4), -9, this.between(-16, 16))
  }

  private alien() {
    const top = this.options.height * 0.36
    this.at(380, () => {
      const doll = this.drop()
      this.puffs(this.target.x, this.room.bottom - this.size, 7, 0.5)
      // Hauled up by the collar, kicking all the way.
      doll.weight = -0.9
      doll.launch(0, -3, this.away * 7)
    })
    for (let t = 440; t < 740; t += 60)
      this.at(t, () => {
        const doll = this.doll!
        if (doll.middle.y < top) doll.launch(this.between(-3, 3), 2, this.between(-14, 14), 8)
      })
    this.at(750, () => {
      this.doll!.weight = 2
      this.doll!.launch(0, 26, 4, 0)
    })
    this.at(STRIKE, () => {
      this.boom(this.doll!.middle.x, this.room.bottom, 1.35)
      this.debris(this.doll!.middle.x, this.room.bottom, 12)
      this.doll!.weight = 1
      this.doll!.bounce = 0.75
      this.doll!.launch(this.away * -4, -14, 13)
    })
    // The saucer gets a few parting shots in, and it does not miss.
    for (const [i, t] of [1230, 1530, 1830].entries())
      this.at(t, () => {
        if (this.glass) return
        const { x, y } = this.doll!.middle
        this.add('zap', {
          x: this.target.x,
          y: this.options.height * 0.3,
          to: { x, y },
          life: 0.16,
          size: this.size * 0.16,
          color: '#a7ff4f',
        })
        this.noise('zap')
        this.boom(x, y + this.size * 0.3, 0.6)
        this.doll!.launch((i % 2 ? 1 : -1) * 5, -9, 18)
      })
  }

  private grass() {
    const drop = (at: number, x: number, scale: number) => {
      const fall = 300
      this.at(at - fall, () =>
        this.props.push({
          kind: 'cow',
          x,
          y: -this.size * 1.4,
          vx: 0,
          vy: (this.room.bottom - this.size * 0.2) / (fall / 1000),
          angle: this.between(-0.4, 0.4),
          spin: this.between(-2, 2),
          size: this.size * scale,
        }),
      )
    }
    const { width } = this.options
    drop(STRIKE, this.target.x, 1.5)
    this.at(STRIKE - 320, () => this.noise('moo'))
    this.at(STRIKE, () => {
      const doll = this.drop()
      doll.bounce = 0.8
      this.boom(this.target.x, this.room.bottom - this.size * 0.4, 1.35)
      this.debris(this.target.x, this.room.bottom, 10)
      this.petals(this.target.x, this.room.bottom - this.size, 26)
      doll.launch(this.away * -7, -15, this.away * -15)
      this.word('MOO!', this.target.x + this.away * this.size, this.size * 0.7, 1.1)
    })
    // It is raining cattle, unless a knockout needs the room.
    if (this.options.ko) return
    for (const at of [1260, 1560]) {
      const x = width * this.between(0.38, 0.62)
      drop(at, x, 1.1)
      this.at(at, () => {
        this.boom(x, this.room.bottom - this.size * 0.2, 0.65)
        this.petals(x, this.room.bottom - this.size * 0.5, 9)
        if (!this.glass) this.doll!.launch(this.between(-6, 6), -10, this.between(-18, 18))
      })
    }
  }

  private talent() {
    this.at(560, () => {
      this.glove = {
        x: this.source.x - this.away * this.size * 3,
        y: this.target.y,
        from: 0,
        shake: 0,
      }
      this.glove.from = this.glove.x
    })
    this.at(STRIKE, () => {
      const doll = this.drop()
      doll.bounce = 0.92
      doll.weight = 0.7
      this.boom(this.target.x, this.target.y, 1.2)
      this.confetti(this.target.x, this.target.y, 28)
      doll.launch(this.away * 20, -7, this.away * 20)
    })
    for (let i = 0; i < 6; i++) {
      const at = 1160 + i * 130
      this.at(at, () => {
        if (!this.doll || this.glass) return
        const flight = 0.24
        const aim = this.doll.middle
        const x = this.source.x - this.away * this.size
        const y = this.room.bottom - this.size * this.between(0.2, 1)
        const pull = 14 * this.size
        this.props.push({
          kind: 'tomato',
          x,
          y,
          vx: (aim.x - x) / flight,
          vy: (aim.y - y) / flight - (pull * flight) / 2,
          angle: 0,
          spin: 14,
          size: this.size * 0.2,
        })
        this.at(at + flight * 1000, () => {
          const shot = this.props.find((p) => p.kind === 'tomato' && !p.hit)
          if (!shot) return
          shot.hit = true
          this.splat(shot.x, shot.y)
          if (!this.glass) this.doll!.launch(this.away * 4, -6, this.between(-12, 12))
        })
        this.cues.sort((a, b) => a[0] - b[0])
      })
    }
  }

  private knockout() {
    this.at(STRIKE, () => this.rays())
    this.at(STRIKE + 300, () => {
      const { x } = this.doll!.middle
      this.soot = 1
      this.boom(x, this.room.bottom, 2.3)
      this.debris(x, this.room.bottom, 18)
      this.settle()
      this.doll!.launch(((this.target.x + this.options.width / 2) / 2 - x) / this.size, -13, 20)
      this.glass = { since: this.time, x: 0, y: 0 }
    })
    this.at(STRIKE + 620, () => {
      const at = this.doll!.middle
      this.glass = { since: this.glass!.since, x: at.x, y: at.y }
      this.noise('smash')
      this.word(
        'SPLAT!',
        this.options.width * (this.options.target ? 0.38 : 0.62),
        this.options.height * 0.84,
        1.2,
      )
    })
    for (const t of [880, 1080, 1300])
      this.at(STRIKE + t, () =>
        this.boom(
          this.options.width * this.between(0.12, 0.88),
          this.options.height * this.between(0.3, 0.9),
          this.between(0.6, 1),
        ),
      )
  }
  /** Milliseconds since the splat on the glass, or below zero before it. */
  get stuck() {
    return this.glass ? this.time - STRIKE - 620 : -1
  }

  private aftermath() {
    const { width, height } = this.options
    this.soot = 1
    const launch = (t: number, i: number) =>
      this.at(t, () => {
        const doll = this.doll!
        const { x } = doll.middle
        this.boom(x, this.room.bottom, 1.2)
        this.debris(x, this.room.bottom, 6)
        doll.launch((x < width / 2 ? 1 : -1) * this.between(3, 7), -17 - (i % 3) * 2, 18)
      })
    this.at(150, () => {
      this.doll = new Doll(width * this.between(0.15, 0.3), height * 0.35, this.size, this.random)
      this.doll.bounce = 0.7
      this.doll.launch(6, -4, 12)
    })
    for (let i = 0; i < 3; i++) launch(1500 + i * 2300, i)
    // The last blast sends them out of sight, so the buttons end up clear.
    this.at(8400, () => {
      this.boom(this.doll!.middle.x, this.room.bottom, 1.4)
      this.room.top = -Infinity
      this.trail = true
      this.doll!.weight = -1.2
      this.doll!.launch(0, -8, 16)
    })
  }

  // Parts shared by every move.

  private drop() {
    this.doll ??= new Doll(this.target.x, this.room.bottom, this.size, this.random)
    return this.doll
  }
  private add(shape: Shape, bit: Partial<Bit> & Pick<Bit, 'x' | 'y'>) {
    // Words and lasers carry meaning. Loose bits can be dropped on small screens.
    if (this.bits.length >= this.limit && !['word', 'zap', 'burst'].includes(shape)) return
    this.bits.push({
      shape,
      vx: 0,
      vy: 0,
      size: this.size * 0.1,
      angle: this.random() * TAU,
      spin: 0,
      age: 0,
      life: 0.6,
      color: '#fff',
      ...bit,
    })
  }
  private word(text: string, x: number, y: number, scale = 1) {
    const size = this.size * 0.42 * scale
    const half = size * text.length * 0.34
    this.add('word', {
      text,
      x: Math.min(this.options.width - half, Math.max(half, x)),
      y: Math.min(this.room.bottom - size, Math.max(size * 1.1, y)),
      size,
      angle: this.between(-0.22, 0.22),
      life: 0.55,
      color: this.words++ % 2 ? '#ffe14a' : '#fff6e8',
    })
  }
  private boom(x: number, y: number, power: number) {
    const [hot, bright, mid, dark] = palettes[this.colors]
    const unit = this.size * power
    // Far enough apart to stay well under three flashes in any second.
    if (power > 1 && this.time - this.flashed > 450) {
      this.flash = 1
      this.flashed = this.time
    }
    this.add('burst', { x, y, size: unit * 1.5, life: 0.34, color: mid, spin: this.random() })
    this.add('ring', { x, y, size: unit * 1.9, life: 0.36, color: hot })
    const count = Math.round(12 * power)
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * TAU + this.random()
      const push = unit * this.between(1.5, 5)
      this.add('fire', {
        x: x + Math.cos(angle) * unit * 0.3,
        y: y + Math.sin(angle) * unit * 0.3,
        vx: Math.cos(angle) * push,
        vy: Math.sin(angle) * push - unit,
        size: unit * this.between(0.18, 0.4),
        life: this.between(0.25, 0.5),
        color: this.pick([bright, mid, dark]),
      })
      this.add('spark', {
        x,
        y,
        vx: Math.cos(angle) * push * 3.2,
        vy: Math.sin(angle) * push * 3.2,
        size: unit * 0.06,
        life: this.between(0.2, 0.55),
        color: this.pick([hot, bright]),
      })
    }
    this.puffs(x, y, Math.round(8 * power), power)
    this.noise(power > 1.25 ? 'bigBoom' : 'boom')
  }
  private puffs(x: number, y: number, count: number, power: number) {
    for (let i = 0; i < count; i++) {
      const angle = this.between(0, TAU)
      const push = this.size * power * this.between(0.5, 2.6)
      this.add('puff', {
        x,
        y,
        vx: Math.cos(angle) * push,
        vy: Math.sin(angle) * push - this.size * 0.8,
        size: this.size * power * this.between(0.16, 0.34),
        life: this.between(0.45, 0.95),
        color: this.pick(['#5b5170', '#786d8d', '#463d5c']),
      })
    }
  }
  private debris(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++)
      this.add('chunk', {
        x: x + this.size * this.between(-0.6, 0.6),
        y: y - this.size * 0.2,
        vx: this.size * this.between(-7, 7),
        vy: this.size * this.between(-15, -5),
        size: this.size * this.between(0.07, 0.2),
        spin: this.between(-14, 14),
        life: this.between(0.8, 1.5),
        color: this.colors === 'dirt' ? this.pick(['#7a4c26', '#59a52f']) : '#67597f',
      })
  }
  private petals(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++)
      this.add('petal', {
        x,
        y,
        vx: this.size * this.between(-8, 8),
        vy: this.size * this.between(-11, -2),
        size: this.size * this.between(0.07, 0.13),
        spin: this.between(-9, 9),
        life: this.between(0.8, 1.5),
        color: this.pick(['#fffbea', '#ffd439', '#a7f245', '#ff9ecb']),
      })
  }
  private confetti(x: number, y: number, count: number) {
    for (let i = 0; i < count; i++)
      this.add('petal', {
        x,
        y,
        vx: this.size * this.between(-9, 9),
        vy: this.size * this.between(-13, -1),
        size: this.size * this.between(0.05, 0.11),
        spin: this.between(-16, 16),
        life: this.between(0.8, 1.6),
        color: this.pick(['#ffe144', '#ff7ac0', '#55efff', '#a7f245', '#fff7d6']),
      })
  }
  private splat(x: number, y: number) {
    this.noise('splat')
    for (let i = 0; i < 9; i++)
      this.add('chunk', {
        x,
        y,
        vx: this.size * this.between(-6, 6),
        vy: this.size * this.between(-7, 3),
        size: this.size * this.between(0.05, 0.12),
        life: this.between(0.3, 0.7),
        color: this.pick(['#f2351f', '#c81e14', '#ff7a4d']),
      })
  }
  private gather() {
    for (let i = 0; i < 4; i++) {
      const angle = this.between(0, TAU)
      const reach = this.size * this.between(1.6, 2.6)
      this.add('spark', {
        x: this.source.x + Math.cos(angle) * reach,
        y: this.source.y + Math.sin(angle) * reach,
        vx: (-Math.cos(angle) * reach) / 0.24,
        vy: (-Math.sin(angle) * reach) / 0.24,
        size: this.size * 0.05,
        life: 0.22,
        color: palettes[this.colors][1],
      })
    }
  }
  private bolt(from: { x: number; y: number }, to: { x: number; y: number }) {
    this.add('zap', {
      ...from,
      to,
      life: 0.1,
      size: this.size * 0.05,
      color: palettes[this.colors][1],
    })
  }
  private rays() {
    for (let i = 0; i < 6; i++)
      this.bolt(this.target, {
        x: this.target.x + this.size * this.between(-4, 4),
        y: this.target.y + this.size * this.between(-3, 3),
      })
  }

  /** The world crawls for a moment when a hit lands, which makes it feel heavy. */
  private pace() {
    const since = this.time - STRIKE
    if (this.options.move === 'Aftermath' || since < 0) return 1
    if (this.options.ko) return since < 260 ? 0.3 : 1
    return since < 60 ? 0.12 : 1
  }

  private slow = 0
  private step() {
    this.flash = Math.max(0, this.flash - STEP / 130)
    // Skipping whole steps keeps the body stable at any speed.
    this.slow += this.pace()
    if (this.slow < 1) return
    this.slow--
    const dt = STEP / 1000
    this.move(dt)
    const doll = this.doll
    if (this.glove) {
      const since = this.time - 560
      const reach = this.target.x - this.away * this.size * 0.5
      const out = Math.min(1, since / 270) ** 3
      const back = Math.max(0, Math.min(1, (since - 380) / 300))
      this.glove.x = this.glove.from + (reach - this.glove.from) * (out - back * back)
      this.glove.shake = since > 270 ? Math.sin(since / 14) * Math.exp(-(since - 270) / 90) : 0
      if (back === 1) this.glove = undefined
    }
    if (!doll) return
    if (this.glass) {
      const since = this.time - this.glass.since
      this.zoom = 1 + (this.closest - 1) * Math.min(1, since / 320) ** 2
      if (this.stuck >= 0) return this.spread()
    }
    doll.step(this.room)
    if (doll.middle.y < -2 * this.size) {
      const { x } = doll.middle
      this.doll = undefined
      this.trail = false
      this.add('star', {
        x,
        y: this.size,
        vy: -this.size,
        size: this.size * 0.5,
        spin: 9,
        life: 0.7,
        color: '#ffe14a',
      })
      return
    }
    if (this.trail && Math.floor(this.time / STEP) % 3 === 0) {
      const { x, y } = doll.points[2]
      this.puffs(x, y, 1, 0.55)
      this.add('fire', {
        x,
        y,
        vy: this.size * 3,
        size: this.size * 0.22,
        life: 0.2,
        color: this.pick(palettes[this.colors]),
      })
    }
    for (const bump of doll.bumps.splice(0)) this.bumped(bump)
  }

  private bumped({ x, y, speed, side }: Doll['bumps'][number]) {
    const doll = this.doll!
    if (this.chain > 0) {
      this.chain--
      this.boom(x, y, 0.75)
      const { width, height } = this.options
      const { x: mx, y: my } = doll.middle
      // Aim the next bounce across the stage, never along the wall.
      doll.launch(
        side === 'wall' ? (x < width / 2 ? 17 : -17) : mx < width / 2 ? 9 : -9,
        side === 'floor' ? -15 : side === 'roof' ? 13 : my > height / 2 ? -11 : 6,
        this.between(-22, 22),
      )
      return
    }
    this.puffs(x, y, 4, 0.55)
    for (let i = 0; i < 4; i++)
      this.add('star', {
        x,
        y,
        vx: this.size * this.between(-5, 5),
        vy: this.size * this.between(-6, 1),
        size: this.size * 0.13,
        spin: 8,
        life: 0.5,
        color: '#ffe14a',
      })
    if (speed > 9) {
      this.noise(doll.bounce > 0.7 ? 'boing' : 'bonk')
      if (!this.bits.some((bit) => bit.shape === 'word' && bit.age < 0.2))
        this.word(this.pick(bonks), x, y - this.size * 0.7)
    }
  }

  private move(dt: number) {
    const pull = this.size * 18
    for (const bit of this.bits) {
      bit.age += dt
      bit.x += bit.vx * dt
      bit.y += bit.vy * dt
      bit.angle += bit.spin * dt
      if (bit.shape === 'chunk' || bit.shape === 'star') bit.vy += pull * dt
      else if (bit.shape === 'petal') {
        bit.vy = bit.vy * 0.975 + pull * 0.16 * dt
        bit.vx *= 0.975
      } else if (bit.shape !== 'word') {
        bit.vx *= 0.95
        bit.vy *= 0.95
      }
      if (bit.shape === 'chunk' && bit.y > this.room.bottom && bit.vy > 0) {
        bit.y = this.room.bottom
        bit.vy *= -0.4
        bit.vx *= 0.6
      }
    }
    this.bits = this.bits.filter((bit) => bit.age < bit.life)
    for (const prop of this.props) {
      prop.x += prop.vx * dt
      prop.y += prop.vy * dt
      prop.angle += prop.spin * dt
      if (prop.kind === 'tomato') prop.vy += this.size * 14 * dt
      else if (prop.hit) prop.vy += this.size * 26 * dt
      else if (prop.y > this.room.bottom - prop.size * 0.35) {
        // A cow bounces once, then leaves through the floor.
        prop.hit = true
        prop.vy = -this.size * 11
        prop.vx = -this.away * this.size * this.between(1, 5)
        prop.spin = this.between(6, 11) * (this.random() < 0.5 ? -1 : 1)
      }
    }
    this.props = this.props.filter(
      (p) => p.y < this.options.height + p.size * 2 && !(p.kind === 'tomato' && p.hit),
    )
  }

  /** Arms and legs out, sliding down the glass. */
  private spread() {
    const { points, size } = this.doll!
    const pose: [number, number][] = [
      [0, -0.6],
      [0, -0.16],
      [0, 0.34],
      [-0.3, -0.26],
      [-0.52, -0.5],
      [0.3, -0.26],
      [0.52, -0.5],
      [-0.2, 0.58],
      [-0.42, 0.78],
      [0.2, 0.58],
      [0.42, 0.78],
    ]
    const slide = Math.max(0, this.stuck - 350) ** 2 / 9e5
    const { x, y } = this.glass!
    points.forEach((p, i) => {
      if (i >= pose.length) return this.hang(i)
      const ease = 0.35
      p.x += (x + pose[i][0] * size - p.x) * ease
      p.y += (y + (pose[i][1] + slide) * size - p.y) * ease
    })
  }
  private hang(i: number) {
    const { points, size } = this.doll!
    const p = points[i]
    const root = i < 16 ? points[1] : points[2]
    const step = i < 16 ? i - 10 : i - 15
    p.x += (root.x + (i < 16 ? 0.13 : -0.15) * step * size - p.x) * 0.2
    p.y += (root.y + 0.06 * step * size - p.y) * 0.2
  }

  /** Where a point of the body appears, once it flies at the viewer. */
  place(x: number, y: number) {
    if (this.zoom === 1 || !this.doll) return { x, y }
    const centre = this.doll.middle
    const { width, height } = this.options
    const pull = (this.zoom - 1) / (this.closest - 1)
    const drift = this.glass?.y ? centre.y - this.glass.y : 0
    const cx = centre.x + (width * (this.options.target ? 0.7 : 0.3) - centre.x) * pull
    const cy = centre.y + (height * 0.55 + drift * this.zoom - centre.y) * pull
    return { x: cx + (x - centre.x) * this.zoom, y: cy + (y - centre.y) * this.zoom }
  }
}

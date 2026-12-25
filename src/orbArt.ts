import { BURST_MS, type PalmPoint } from './orb'

// Original procedural art. Soft glows are painted once into small sprites.
// Every wisp is one tapered ribbon wound around a sphere and projected flat.
const TAU = Math.PI * 2
const SPRITE = 256

type Stop = [number, string]
function sprite(...stops: Stop[]) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SPRITE
  const ctx = canvas.getContext('2d')!
  const half = SPRITE / 2
  const fill = ctx.createRadialGradient(half, half, 0, half, half, half)
  for (const [at, color] of stops) fill.addColorStop(at, color)
  ctx.fillStyle = fill
  ctx.fillRect(0, 0, SPRITE, SPRITE)
  return canvas
}

// Repeatable random numbers keep the wisp layout balanced on every visit.
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
}

type Vector = [number, number, number]
type Wisp = {
  u: Vector
  v: Vector
  w: Vector
  from: number
  to: number
  start: number
  sweep: number
  speed: number
  radius: number
  width: number
  color: string
}
function wisps(): Wisp[] {
  const random = seeded(67)
  return Array.from({ length: 30 }, (_, i) => {
    // Three shells spin in alternating directions about different axes.
    const shell = i % 3
    const tilt = [0.42, -0.95, 1.35][shell] + (random() - 0.5) * 0.5
    const turn = [0.5, 2.3, -0.9][shell] + (random() - 0.5) * 0.6
    const w: Vector = [
      Math.sin(tilt) * Math.cos(turn),
      Math.sin(tilt) * Math.sin(turn),
      Math.cos(tilt),
    ]
    const length = Math.hypot(w[0], w[2])
    const u: Vector = [w[2] / length, 0, -w[0] / length]
    const v: Vector = [
      w[1] * u[2] - w[2] * u[1],
      w[2] * u[0] - w[0] * u[2],
      w[0] * u[1] - w[1] * u[0],
    ]
    const from = (random() - 0.5) * 2.3
    return {
      u,
      v,
      w,
      from,
      to: from + (random() - 0.5) * 1.1,
      start: random() * TAU,
      sweep: 1.3 + random() * 1.5,
      speed: [1, -1.25, 0.8][shell] * (0.8 + random() * 0.4),
      radius: [0.97, 0.82, 0.62][shell],
      width: 0.035 + random() * 0.05,
      color: ['#7be6ff', '#3f8dff', '#e4fbff'][shell],
    }
  })
}

type Spark = {
  angle: number
  distance: number
  turn: number
  drift: number
  life: number
  age: number
  size: number
}

export class OrbArt {
  private shade = sprite([0, '#020a2cb8'], [0.55, '#030b3090'], [1, '#02061800'])
  private halo = sprite([0, '#5ccfffb0'], [0.3, '#2f8dff80'], [0.6, '#1a4dff2c'], [1, '#0a1cff00'])
  private body = sprite(
    [0, '#0d49d020'],
    [0.6, '#1161f050'],
    [0.78, '#2a93ff80'],
    [0.9, '#8fe6ffa8'],
    [0.95, '#6fd4ff60'],
    [1, '#3aa0ff00'],
  )
  private core = sprite(
    [0, '#ffffff'],
    [0.2, '#f4fdffee'],
    [0.42, '#9be9ff90'],
    [0.7, '#3d9dff30'],
    [1, '#1e5cff00'],
  )
  private wisps = wisps()
  private sparks: Spark[] = []
  private spin = 0
  private owed = 0
  private blast?: number

  constructor(
    private ctx: CanvasRenderingContext2D,
    private limit: number,
  ) {}

  private glow(image: HTMLCanvasElement, x: number, y: number, radius: number, alpha: number) {
    this.ctx.globalAlpha = Math.min(1, Math.max(0, alpha))
    this.ctx.drawImage(image, x - radius, y - radius, radius * 2, radius * 2)
  }

  /** Paint one frame in CSS pixels. Size is the palm length on screen. */
  draw(scene: {
    dt: number
    now: number
    height: number
    orb?: PalmPoint
    charge: number
    burst?: { at: PalmPoint; since: number; power: number }
    calm: boolean
  }) {
    const { ctx } = this
    const { charge, orb, burst, calm } = scene
    const dt = Math.min(scene.dt, 100) / 1000
    this.spin += dt * (calm ? 0.35 : 2.4 + 4.6 * charge)
    const reach = (size: number) =>
      Math.min(scene.height * 0.3, Math.max(scene.height * 0.12, size * 1.2))
    if (burst) {
      const t = Math.min(1, (scene.now - burst.since) / BURST_MS)
      const radius = reach(burst.at.size) * grow(burst.power)
      if (calm) this.sphere(burst.at.x, burst.at.y, radius * (1 + 0.12 * t), 1, (1 - t) ** 1.5, 0)
      else this.explode(burst.at.x, burst.at.y, radius, t)
      if (this.blast !== burst.since) {
        this.blast = burst.since
        this.sparks = []
        if (!calm) for (let i = 0; i < this.limit; i++) this.sparks.push(ember(true))
      }
    }
    if (orb && charge > 0) {
      const pulse = calm || charge < 1 ? 1 : 1 + 0.025 * Math.sin(this.spin * 2.2)
      const radius = reach(orb.size) * grow(charge) * pulse
      this.sphere(orb.x, orb.y, radius, charge, Math.min(1, charge * 9), calm ? 0 : charge)
    }
    ctx.globalCompositeOperation = 'lighter'
    const centre = burst ? burst.at : orb
    if (!calm && centre) {
      const full = charge === 1
      this.owed = Math.min(8, this.owed + (charge > 0 && !burst ? dt * (full ? 46 : 34) : 0))
      while (this.owed >= 1) {
        this.owed--
        if (this.sparks.length < this.limit) this.sparks.push(full ? ember(false) : gather())
      }
      const radius = reach(centre.size) * grow(burst ? burst.power : charge)
      this.paintSparks(centre.x, centre.y, radius, dt, charge > 0 || !!burst)
    } else this.sparks = []
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }

  private sphere(
    x: number,
    y: number,
    radius: number,
    charge: number,
    alpha: number,
    energy: number,
  ) {
    const { ctx, spin } = this
    // A darker bed keeps the light readable over a bright room.
    ctx.globalCompositeOperation = 'source-over'
    this.glow(this.shade, x, y, radius * 1.3, alpha * 0.85)
    ctx.globalCompositeOperation = 'lighter'
    this.glow(this.halo, x, y, radius * (1.75 + 0.45 * charge), alpha * (0.45 + 0.4 * charge))
    this.glow(this.body, x, y, radius * 1.05, alpha * (0.6 + 0.35 * charge))
    // Wisps join one by one, each fading in, as the charge grows.
    const count = this.wisps.length * (0.4 + 0.6 * charge)
    this.wisps.forEach((wisp, i) => {
      if (i < count) this.wind(wisp, x, y, radius, alpha * Math.min(1, count - i))
    })
    this.vortex(x, y, radius, alpha, charge)
    if (energy > 0.35) this.gusts(x, y, radius, alpha * (energy - 0.35) * 1.3)
    const beat = 1 + 0.06 * Math.sin(spin * 3)
    this.glow(this.core, x, y, radius * (0.42 + 0.26 * charge) * beat, alpha)
    // An off-centre glint gives the flat rim a sense of volume.
    this.glow(this.core, x - radius * 0.38, y - radius * 0.46, radius * 0.22, alpha * 0.55)
  }

  private wind(wisp: Wisp, x: number, y: number, radius: number, alpha: number) {
    const { ctx } = this
    const steps = 16
    const { u, v, w } = wisp
    const spine: number[] = []
    let depth = 0
    const head = wisp.start + this.spin * wisp.speed
    const direction = Math.sign(wisp.speed)
    for (let i = 0; i <= steps; i++) {
      const t = i / steps
      const latitude = wisp.from + (wisp.to - wisp.from) * t
      const angle = head - direction * wisp.sweep * (1 - t)
      const a = Math.cos(latitude) * Math.cos(angle)
      const b = Math.cos(latitude) * Math.sin(angle)
      const c = Math.sin(latitude)
      spine.push(
        x + radius * wisp.radius * (a * u[0] + b * v[0] + c * w[0]),
        y + radius * wisp.radius * (a * u[1] + b * v[1] + c * w[1]),
      )
      depth += (a * u[2] + b * v[2] + c * w[2]) / (steps + 1)
    }
    const near = (depth + 1) / 2
    ctx.fillStyle = wisp.color
    // A wide translucent pass softens the edge without a blur filter.
    ctx.globalAlpha = alpha * (0.05 + 0.2 * near)
    ribbon(ctx, spine, radius * wisp.width * (1 + near) * 1.5)
    ctx.globalAlpha = alpha * (0.12 + 0.75 * near * near)
    ribbon(ctx, spine, radius * wisp.width * (0.35 + 0.35 * near))
  }

  /** Flat spiral arms feed the core, against the outer shell's rotation. */
  private vortex(x: number, y: number, radius: number, alpha: number, charge: number) {
    const { ctx, spin } = this
    ctx.fillStyle = '#c9f5ff'
    for (let arm = 0; arm < 5; arm++) {
      const spine: number[] = []
      const turn = (arm / 5) * TAU - spin * 1.5
      for (let i = 0; i <= 14; i++) {
        const t = i / 14
        const distance = radius * (0.86 - 0.72 * t ** 0.8)
        const angle = turn - t * 2.7
        spine.push(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance)
      }
      ctx.globalAlpha = alpha * 0.12
      ribbon(ctx, spine, radius * 0.13)
      ctx.globalAlpha = alpha * (0.25 + 0.3 * charge)
      ribbon(ctx, spine, radius * 0.035)
    }
  }

  /** Loose arcs of wind just outside the shell. */
  private gusts(x: number, y: number, radius: number, alpha: number) {
    const { ctx, spin } = this
    ctx.fillStyle = '#8fe9ff'
    for (let i = 0; i < 6; i++) {
      const spine: number[] = []
      const way = i % 2 ? -1 : 1
      const turn = (i / 6) * TAU + spin * way * (0.75 + 0.07 * i)
      const far = 1.1 + 0.055 * i
      for (let j = 0; j <= 12; j++) {
        const angle = turn - way * (1 - j / 12) * 1.25
        const distance = radius * (far + 0.09 * (1 - j / 12))
        spine.push(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance)
      }
      ctx.globalAlpha = alpha * 0.2
      ribbon(ctx, spine, radius * 0.1)
      ctx.globalAlpha = alpha * 0.8
      ribbon(ctx, spine, radius * 0.032)
    }
  }

  private explode(x: number, y: number, radius: number, t: number) {
    const { ctx } = this
    const out = 1 - (1 - t) ** 3
    // First the orb rushes at the viewer, then it opens into rings and rays.
    if (t < 0.4) this.sphere(x, y, radius * (1 + 5 * t), 1, 1 - (t / 0.4) ** 1.6, 0)
    ctx.globalCompositeOperation = 'lighter'
    this.glow(this.halo, x, y, radius * (2 + 4.5 * out), (1 - t) ** 1.4)
    this.glow(this.core, x, y, radius * (1 + 2.2 * out), 0.85 * (1 - t) ** 2.4)
    ctx.fillStyle = '#a9efff'
    for (let i = 0; i < 26; i++) {
      const angle = i * 2.39996
      const uneven = 0.65 + 0.35 * Math.sin(i * 7.3)
      const near = radius * (0.5 + 4.2 * out * uneven)
      const far = near + radius * 2.1 * uneven * (1 - t)
      const spine: number[] = []
      for (let j = 0; j <= 6; j++) {
        const distance = near + ((far - near) * j) / 6
        const bend = angle + 0.16 * (j / 6) + 0.5 * out
        spine.push(x + Math.cos(bend) * distance, y + Math.sin(bend) * distance)
      }
      ctx.globalAlpha = 0.8 * (1 - t) ** 1.2
      ribbon(ctx, spine, radius * 0.06 * (1 - 0.6 * t))
    }
    ctx.strokeStyle = '#d6faff'
    for (const [delay, size] of [
      [0, 4.8],
      [0.12, 3.3],
    ]) {
      const u = Math.max(0, (t - delay) / (1 - delay))
      if (!u) continue
      const ring = radius * (0.9 + size * (1 - (1 - u) ** 2.6))
      for (const [width, strength] of [
        [0.6, 0.12],
        [0.3, 0.2],
        [0.12, 0.35],
        [0.035, 0.9],
      ]) {
        ctx.globalAlpha = strength * (1 - u) ** 1.5
        ctx.lineWidth = radius * width * (1 - 0.7 * u)
        ctx.beginPath()
        ctx.arc(x, y, ring, 0, TAU)
        ctx.stroke()
      }
    }
  }

  private paintSparks(x: number, y: number, radius: number, dt: number, alive: boolean) {
    const { ctx } = this
    this.sparks = this.sparks.filter((spark) => {
      spark.age += dt * (alive ? 1 : 3)
      return spark.age < spark.life && spark.distance > 0.3
    })
    ctx.strokeStyle = '#d8f9ff'
    ctx.lineCap = 'round'
    for (const spark of this.sparks) {
      spark.angle += spark.turn * dt
      spark.distance += spark.drift * dt
      const fade = Math.sin(Math.PI * Math.min(1, spark.age / spark.life + 0.12))
      const tail = 0.07
      const at = (back: number): [number, number] => {
        const angle = spark.angle - spark.turn * back
        const distance = radius * (spark.distance - spark.drift * back)
        return [x + Math.cos(angle) * distance, y + Math.sin(angle) * distance]
      }
      ctx.globalAlpha = Math.max(0, fade)
      ctx.lineWidth = Math.max(1, radius * spark.size)
      ctx.beginPath()
      ctx.moveTo(...at(tail))
      ctx.lineTo(...at(0))
      ctx.stroke()
      this.glow(this.core, ...at(0), radius * spark.size * 4.5, fade * 0.7)
    }
  }
}

const grow = (charge: number) => 0.3 + 0.7 * (1 - (1 - charge) ** 1.7)

function gather(): Spark {
  return {
    angle: Math.random() * TAU,
    distance: 1.7 + Math.random() * 0.9,
    turn: 1.6 + Math.random() * 1.6,
    drift: -1.9 - Math.random(),
    life: 0.8,
    age: 0,
    size: 0.012 + Math.random() * 0.016,
  }
}
function ember(burst: boolean): Spark {
  return {
    angle: Math.random() * TAU,
    distance: burst ? 0.6 + Math.random() * 0.5 : 1,
    turn: (Math.random() - 0.2) * (burst ? 1 : 3.4),
    drift: burst ? 2.5 + Math.random() * 6 : 0.4 + Math.random() * 0.9,
    life: 0.35 + Math.random() * 0.45,
    age: 0,
    size: (burst ? 0.02 : 0.012) + Math.random() * 0.018,
  }
}

/** Fill a line of x, y pairs that swells towards its leading end. */
function ribbon(ctx: CanvasRenderingContext2D, spine: number[], width: number) {
  const count = spine.length / 2
  const left: number[] = []
  const right: number[] = []
  for (let i = 0; i < count; i++) {
    const before = Math.max(0, i - 1) * 2
    const after = Math.min(count - 1, i + 1) * 2
    const dx = spine[after] - spine[before]
    const dy = spine[after + 1] - spine[before + 1]
    const length = Math.hypot(dx, dy) || 1
    const t = i / (count - 1)
    const half = width * t * Math.sqrt(1 - t) * 1.3
    left.push(spine[2 * i] - (dy / length) * half, spine[2 * i + 1] + (dx / length) * half)
    right.push(spine[2 * i] + (dy / length) * half, spine[2 * i + 1] - (dx / length) * half)
  }
  ctx.beginPath()
  ctx.moveTo(left[0], left[1])
  for (let i = 2; i < left.length; i += 2) ctx.lineTo(left[i], left[i + 1])
  for (let i = right.length - 2; i >= 0; i -= 2) ctx.lineTo(right[i], right[i + 1])
  ctx.fill()
}

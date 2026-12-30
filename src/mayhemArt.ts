import type { Seat } from '../shared'
import { HEAD, HIP, NECK, SCARF, TAIL, type Doll } from './doll'
import type { Bit, Mayhem, Prop } from './mayhem'

// Comic ink on a canvas. Thick outlines match the two portraits.
const INK = '#0b0814'
const TAU = Math.PI * 2
type Ctx = CanvasRenderingContext2D
type Spot = { x: number; y: number }

// Heads are cut from the portraits already on the page, so nothing extra loads.
// Outlines and eyes are in portrait pixels.
const heads = [
  {
    src: '/ember.webp',
    outline: [
      150, 0, 800, 0, 790, 330, 765, 400, 722, 425, 735, 470, 800, 545, 772, 592, 768, 640, 690,
      680, 640, 688, 560, 760, 470, 770, 380, 710, 300, 700, 235, 690, 262, 645, 205, 625, 225, 600,
      180, 565, 262, 560, 262, 520, 215, 555, 185, 555, 200, 510, 120, 475, 160, 345,
    ],
    eyes: [
      [362, 582, 52],
      [556, 578, 60],
    ],
    skin: { fur: '#ff7a16', tip: '#ffe6bd', trim: '#ff7a16', wrap: '#f0d5ac', scarf: '#ff2a1c' },
  },
  {
    src: '/frost.webp',
    outline: [
      640, 0, 880, 240, 830, 390, 762, 395, 752, 465, 790, 560, 740, 615, 655, 668, 600, 690, 560,
      715, 460, 740, 390, 730, 318, 692, 300, 640, 285, 650, 235, 632, 250, 590, 222, 570, 240, 520,
      212, 505, 252, 480, 250, 410, 185, 425, 225, 330, 210, 240, 240, 170, 330, 160,
    ],
    eyes: [
      [328, 550, 46],
      [476, 536, 56],
    ],
    skin: { fur: '#f3f5ff', tip: '#15121f', trim: '#23e6f2', wrap: '#343244', scarf: '#19e5ee' },
  },
]
const CHIN = { x: 440, y: 700 }
const SPRITE = 320
const REACH = 780

type Head = { clean: HTMLCanvasElement; burnt: HTMLCanvasElement }
const cut: (Head | undefined)[] = []
/** Load both heads early, so the first hit has a face. */
export async function loadHeads() {
  await Promise.all(
    heads.map(async ({ src, outline }, i) => {
      if (cut[i]) return
      const image = new Image()
      image.src = src
      await image.decode()
      const make = (burnt: boolean) => {
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = SPRITE
        const ctx = canvas.getContext('2d')!
        ctx.scale(SPRITE / REACH, SPRITE / REACH)
        ctx.translate(-105, 0)
        ctx.beginPath()
        for (let j = 0; j < outline.length; j += 2) ctx.lineTo(outline[j], outline[j + 1])
        ctx.closePath()
        ctx.clip()
        ctx.drawImage(image, 0, 0, 1254, 1254)
        if (burnt) {
          ctx.globalCompositeOperation = 'source-atop'
          ctx.fillStyle = '#17101fc4'
          ctx.fillRect(0, 0, 1254, 1254)
        }
        return canvas
      }
      cut[i] = { clean: make(false), burnt: make(true) }
    }),
  )
}

/** Paint one frame. The stage is measured in CSS pixels. */
export function paint(ctx: Ctx, scene: Mayhem, panel: boolean) {
  const { bits, options, size } = scene
  const { width, height } = options
  ctx.clearRect(0, 0, width, height)
  ctx.lineJoin = ctx.lineCap = 'round'
  for (const bit of bits) if (bit.shape === 'ring') ring(ctx, bit)
  for (const bit of bits) if (bit.shape === 'burst') burst(ctx, bit)
  smoke(ctx, bits)
  for (const bit of bits) if (bit.shape === 'fire') flame(ctx, bit)
  const { glove, doll, stuck } = scene
  const throwables = () =>
    scene.props.forEach((prop) => (prop.kind === 'cow' ? cow(ctx, prop) : tomato(ctx, prop)))
  // Nothing passes in front of someone stuck to the glass.
  if (stuck >= 0) {
    throwables()
    cracks(ctx, scene)
  }
  if (doll) body(ctx, scene, doll, panel)
  if (glove) punch(ctx, scene, glove)
  if (stuck < 0) throwables()
  for (const bit of bits) loose(ctx, bit, size)
  if (scene.flash > 0) {
    ctx.globalAlpha = scene.flash * 0.55
    ctx.fillStyle = '#fff8e2'
    ctx.fillRect(0, 0, width, height)
    ctx.globalAlpha = 1
  }
}

const fade = (bit: Bit) => 1 - bit.age / bit.life
function disc(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, Math.max(0, r), 0, TAU)
}
function ring(ctx: Ctx, bit: Bit) {
  const t = bit.age / bit.life
  const r = bit.size * (1 - (1 - t) ** 3)
  for (const [color, width] of [
    [INK, 0.13],
    [bit.color, 0.08],
  ] as const) {
    ctx.strokeStyle = color
    ctx.lineWidth = bit.size * width * (1 - t)
    disc(ctx, bit.x, bit.y, r)
    ctx.stroke()
  }
}
function spikes(ctx: Ctx, x: number, y: number, r: number, count: number, turn: number) {
  ctx.beginPath()
  for (let i = 0; i < count * 2; i++) {
    const angle = turn + (i / count) * Math.PI
    const uneven = 0.82 + 0.18 * Math.sin(i * 5.3 + turn * 9)
    const reach = r * (i % 2 ? 0.58 : 1) * uneven
    ctx.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
  }
  ctx.closePath()
}
function burst(ctx: Ctx, bit: Bit) {
  const t = bit.age / bit.life
  // Snaps open, then collapses like a drawn explosion.
  const r = bit.size * (t < 0.25 ? 0.5 + 2 * t : 1 - ((t - 0.25) / 0.75) ** 2)
  for (const [color, scale] of [
    [INK, 1.08],
    [bit.color, 1],
    ['#ffe262', 0.74],
    ['#fffdf0', 0.46],
  ] as const) {
    ctx.fillStyle = color
    spikes(ctx, bit.x, bit.y, r * scale, 13, bit.angle)
    ctx.fill()
  }
}
/** Ink first, then colour, so touching puffs join into one cloud. */
function smoke(ctx: Ctx, bits: Bit[]) {
  const clouds = bits.filter((bit) => bit.shape === 'puff')
  const radius = (bit: Bit) => {
    const t = bit.age / bit.life
    return bit.size * Math.min(1, t * 6 + 0.4) * (1 - t ** 3)
  }
  ctx.fillStyle = INK
  for (const bit of clouds) {
    disc(ctx, bit.x, bit.y, radius(bit) + 3)
    ctx.fill()
  }
  for (const bit of clouds) {
    const r = radius(bit)
    ctx.fillStyle = bit.color
    disc(ctx, bit.x, bit.y, r)
    ctx.fill()
    ctx.fillStyle = '#fff2'
    disc(ctx, bit.x - r * 0.25, bit.y - r * 0.3, r * 0.55)
    ctx.fill()
  }
}
function flame(ctx: Ctx, bit: Bit) {
  const r = bit.size * fade(bit)
  ctx.fillStyle = bit.color
  disc(ctx, bit.x, bit.y, r)
  ctx.fill()
  ctx.fillStyle = '#fff3a8'
  disc(ctx, bit.x, bit.y, r * 0.5)
  ctx.fill()
}
function loose(ctx: Ctx, bit: Bit, unit: number) {
  const left = fade(bit)
  if (bit.shape === 'spark') {
    ctx.strokeStyle = bit.color
    ctx.lineWidth = Math.max(1.5, bit.size * left)
    ctx.beginPath()
    ctx.moveTo(bit.x - bit.vx * 0.035, bit.y - bit.vy * 0.035)
    ctx.lineTo(bit.x, bit.y)
    ctx.stroke()
  } else if (bit.shape === 'chunk' || bit.shape === 'petal' || bit.shape === 'star') {
    ctx.save()
    ctx.translate(bit.x, bit.y)
    ctx.rotate(bit.angle)
    const r = bit.size * Math.min(1, left * 3)
    ctx.fillStyle = bit.color
    ctx.strokeStyle = INK
    ctx.lineWidth = Math.max(1.5, unit * 0.022)
    if (bit.shape === 'star') spikes(ctx, 0, 0, r, 5, 0)
    else if (bit.shape === 'petal') {
      ctx.beginPath()
      // Turning in the air, seen as a changing width.
      ctx.ellipse(0, 0, r, r * (0.25 + 0.5 * Math.abs(Math.sin(bit.angle * 2))), 0, 0, TAU)
    } else {
      ctx.beginPath()
      for (const [x, y] of [
        [-1, -0.4],
        [-0.2, -0.9],
        [0.9, -0.5],
        [0.7, 0.7],
        [-0.6, 0.8],
      ])
        ctx.lineTo(x * r, y * r)
      ctx.closePath()
    }
    ctx.stroke()
    ctx.fill()
    ctx.restore()
  } else if (bit.shape === 'zap') {
    const { x, y } = bit.to!
    const steps = 7
    ctx.beginPath()
    for (let i = 0; i <= steps; i++) {
      const wobble = i && i < steps ? Math.sin(i * 12.9 + bit.angle * 7) * bit.size * 2.2 : 0
      const t = i / steps
      const length = Math.hypot(x - bit.x, y - bit.y) || 1
      ctx.lineTo(
        bit.x + (x - bit.x) * t - ((y - bit.y) / length) * wobble,
        bit.y + (y - bit.y) * t + ((x - bit.x) / length) * wobble,
      )
    }
    for (const [color, width] of [
      [INK, 2.2],
      [bit.color, 1.4],
      ['#fff', 0.5],
    ] as const) {
      ctx.strokeStyle = color
      ctx.lineWidth = bit.size * width
      ctx.stroke()
    }
  } else if (bit.shape === 'word') {
    const t = bit.age / bit.life
    const pop = t < 0.18 ? 0.4 + 4.4 * t : 1.19 - 0.19 * Math.min(1, (t - 0.18) * 5)
    ctx.save()
    ctx.translate(bit.x, bit.y)
    ctx.rotate(bit.angle)
    ctx.scale(pop, pop)
    ctx.globalAlpha = Math.min(1, left * 4)
    ctx.font = '400 ' + bit.size + 'px Bangers, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.strokeStyle = INK
    ctx.lineWidth = bit.size * 0.2
    ctx.strokeText(bit.text!, 0, 0)
    ctx.fillStyle = bit.color
    ctx.fillText(bit.text!, 0, 0)
    ctx.restore()
    ctx.globalAlpha = 1
  }
}

function limb(ctx: Ctx, points: Spot[], width: number, color: string, line: number) {
  ctx.beginPath()
  for (const { x, y } of points) ctx.lineTo(x, y)
  ctx.strokeStyle = INK
  ctx.lineWidth = width + line * 2
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}
function ball(ctx: Ctx, { x, y }: Spot, r: number, color: string, line: number) {
  disc(ctx, x, y, r + line)
  ctx.fillStyle = INK
  ctx.fill()
  disc(ctx, x, y, r)
  ctx.fillStyle = color
  ctx.fill()
}
const between = (a: Spot, b: Spot, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
})

function body(ctx: Ctx, scene: Mayhem, doll: Doll, panel: boolean) {
  const seat: Seat = scene.options.target
  const { skin, eyes } = heads[seat]
  const unit = doll.size * scene.zoom
  const at = doll.points.map(({ x, y }) => scene.place(x, y))
  const line = Math.max(1.5, unit * 0.028)
  const coat = seat ? '#2440b4' : '#28306b'
  const dark = '#211d33'

  // Tail, striped or tipped.
  const tail = [at[HIP], ...at.slice(TAIL)]
  limb(ctx, tail, unit * 0.17, skin.fur, line)
  if (seat)
    for (const p of tail.slice(1)) {
      ctx.fillStyle = skin.tip
      disc(ctx, p.x, p.y, unit * 0.055)
      ctx.fill()
    }
  else ball(ctx, tail.at(-1)!, unit * 0.1, skin.tip, line)
  limb(ctx, [at[NECK], ...at.slice(SCARF, TAIL)], unit * 0.13, skin.scarf, line)

  const leg = (knee: number) => {
    limb(ctx, [at[HIP], at[knee], at[knee + 1]], unit * 0.19, dark, line)
    ctx.strokeStyle = skin.wrap
    ctx.lineWidth = unit * 0.19
    ctx.beginPath()
    const cuff = between(at[knee], at[knee + 1], 0.45)
    const end = between(at[knee], at[knee + 1], 0.7)
    ctx.moveTo(cuff.x, cuff.y)
    ctx.lineTo(end.x, end.y)
    ctx.stroke()
    ball(ctx, at[knee + 1], unit * 0.13, dark, line)
  }
  const arm = (elbow: number) => {
    limb(ctx, [at[NECK], at[elbow]], unit * 0.2, coat, line)
    limb(ctx, [at[elbow], at[elbow + 1]], unit * 0.13, skin.wrap, line)
    ball(ctx, at[elbow], unit * 0.09, coat, 0)
    ball(ctx, at[elbow + 1], unit * 0.12, dark, line)
  }
  leg(7)
  arm(3)
  limb(ctx, [between(at[NECK], at[HIP], 0.12), at[HIP]], unit * 0.36, coat, line)
  limb(
    ctx,
    [between(at[NECK], at[HIP], 0.1), between(at[NECK], at[HIP], 1.2)],
    unit * 0.035,
    skin.trim,
    0,
  )
  leg(9)

  if (!panel) {
    const face = cut[seat]
    const scale = (unit * 1.22) / 700
    ctx.save()
    ctx.translate(at[NECK].x, at[NECK].y)
    ctx.rotate(doll.lean)
    // The fox faces right in a duel. Its portrait faces left.
    ctx.scale(seat ? scale : -scale, scale)
    ctx.translate(-CHIN.x, -CHIN.y)
    if (face) {
      ctx.drawImage(scene.soot ? face.burnt : face.clean, 105, 0, REACH, REACH)
      eyes.forEach(([x, y, r], i) => {
        // Googly eyes. The pupils roll with the clock and never agree.
        const turn = scene.time / (i ? 70 : -95)
        ctx.lineWidth = 11
        ctx.strokeStyle = INK
        ctx.fillStyle = '#fff'
        disc(ctx, x, y, r * 1.15)
        ctx.fill()
        ctx.stroke()
        ctx.fillStyle = INK
        disc(ctx, x + Math.cos(turn) * r * 0.55, y + Math.sin(turn) * r * 0.55, r * 0.42)
        ctx.fill()
      })
    }
    ctx.restore()
  }
  // The scarf covers the join.
  const up = between(at[NECK], at[HEAD], 0.12)
  const across = { x: Math.cos(doll.lean) * unit * 0.2, y: Math.sin(doll.lean) * unit * 0.2 }
  limb(
    ctx,
    [
      { x: up.x - across.x, y: up.y - across.y },
      { x: up.x + across.x, y: up.y + across.y },
    ],
    unit * 0.17,
    skin.scarf,
    line,
  )
  arm(5)
  // Stars circle whoever has stopped moving.
  if (doll.speed < 3 && scene.time > 1500 && !panel) {
    for (let i = 0; i < 3; i++) {
      const turn = scene.time / 190 + (i / 3) * TAU
      ctx.fillStyle = '#ffe14a'
      ctx.strokeStyle = INK
      ctx.lineWidth = line
      spikes(
        ctx,
        at[HEAD].x + Math.cos(turn) * unit * 0.62,
        at[HEAD].y - unit * 0.45 + Math.sin(turn) * unit * 0.14,
        unit * 0.11,
        5,
        turn,
      )
      ctx.stroke()
      ctx.fill()
    }
  }
}

function cracks(ctx: Ctx, scene: Mayhem) {
  const { width, height } = scene.options
  const x = width * (scene.options.target ? 0.7 : 0.3)
  const y = height * 0.5
  const reach = scene.size * 4 * Math.min(1, scene.stuck / 60 + 0.3)
  ctx.beginPath()
  for (let i = 0; i < 13; i++) {
    const angle = (i / 13) * TAU + Math.sin(i * 7) * 0.2
    ctx.moveTo(x, y)
    for (let j = 1; j <= 5; j++) {
      const bend = angle + Math.sin(i * 3.7 + j * 5.1) * 0.13
      const far = (reach * j * (0.7 + 0.3 * Math.sin(i * 11))) / 5
      ctx.lineTo(x + Math.cos(bend) * far, y + Math.sin(bend) * far)
    }
  }
  for (const r of [0.28, 0.52])
    for (let i = 0; i <= 13; i++) {
      const angle = (i / 13) * TAU
      const far = reach * r * (0.85 + 0.15 * Math.sin(i * 4.1))
      const spot = [x + Math.cos(angle) * far, y + Math.sin(angle) * far] as const
      if (i % 4 === 0) ctx.moveTo(...spot)
      else ctx.lineTo(...spot)
    }
  ctx.strokeStyle = '#0b081499'
  ctx.lineWidth = 5
  ctx.stroke()
  ctx.strokeStyle = '#ecfbff'
  ctx.lineWidth = 2
  ctx.stroke()
}

function punch(ctx: Ctx, scene: Mayhem, glove: NonNullable<Mayhem['glove']>) {
  const { size, away } = scene
  const line = Math.max(2, size * 0.035)
  const from = glove.from
  const span = glove.x - from
  const spring: Spot[] = []
  for (let i = 0; i <= 16; i++)
    spring.push({
      x: from + (span * i) / 16,
      y: glove.y + (i % 2 ? 1 : -1) * size * 0.2 * (1 + glove.shake),
    })
  limb(ctx, spring, size * 0.07, '#cfd3e6', line)
  ctx.save()
  ctx.translate(glove.x, glove.y)
  ctx.scale(away * (1 + glove.shake * 0.25), 1 - glove.shake * 0.25)
  ctx.lineWidth = line * 2
  ctx.strokeStyle = INK
  const shape = (color: string, draw: () => void) => {
    ctx.beginPath()
    draw()
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fill()
  }
  shape('#fff3d8', () => ctx.rect(-size * 0.62, -size * 0.3, size * 0.28, size * 0.6))
  shape('#ff3322', () => ctx.ellipse(0, 0, size * 0.5, size * 0.46, 0, 0, TAU))
  shape('#ff3322', () =>
    ctx.ellipse(-size * 0.02, size * 0.3, size * 0.3, size * 0.17, -0.2, 0, TAU),
  )
  ctx.fillStyle = '#ffffffa0'
  ctx.beginPath()
  ctx.ellipse(size * 0.14, -size * 0.22, size * 0.17, size * 0.08, 0.4, 0, TAU)
  ctx.fill()
  ctx.restore()
}

function tomato(ctx: Ctx, { x, y, size, angle }: Prop) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ball(ctx, { x: 0, y: 0 }, size, '#f2351f', 3)
  ctx.fillStyle = '#4faa2c'
  spikes(ctx, 0, -size * 0.75, size * 0.6, 5, 0)
  ctx.fill()
  ctx.restore()
}

function cow(ctx: Ctx, { x, y, size: s, angle }: Prop) {
  const line = Math.max(2, s * 0.028)
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  for (const [i, foot] of [-0.38, -0.2, 0.2, 0.38].entries()) {
    // Stiff legs, slightly splayed. A cow does not plan for this.
    limb(
      ctx,
      [
        { x: foot, y: 0.1 },
        { x: foot * 1.35, y: 0.52 + (i % 2) * 0.04 },
      ].map((p) => ({ x: p.x * s, y: p.y * s })),
      s * 0.1,
      '#fff',
      line,
    )
    ball(ctx, { x: foot * 1.35 * s, y: (0.54 + (i % 2) * 0.04) * s }, s * 0.06, '#3a3145', line)
  }
  ball(ctx, { x: 0.12 * s, y: 0.27 * s }, s * 0.12, '#ff9fb8', line)
  limb(
    ctx,
    [
      { x: 0.5 * s, y: -0.1 * s },
      { x: 0.68 * s, y: -0.36 * s },
      { x: 0.6 * s, y: -0.52 * s },
    ],
    s * 0.035,
    '#fff',
    line,
  )
  const hide = () => {
    ctx.beginPath()
    ctx.ellipse(0, 0, s * 0.56, s * 0.33, 0, 0, TAU)
  }
  hide()
  ctx.strokeStyle = INK
  ctx.lineWidth = line * 2
  ctx.stroke()
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.save()
  hide()
  ctx.clip()
  ctx.fillStyle = '#231c33'
  for (const [px, py, w, h] of [
    [-0.16, -0.2, 0.2, 0.17],
    [0.3, 0.02, 0.17, 0.2],
    [-0.02, 0.27, 0.16, 0.1],
  ]) {
    ctx.beginPath()
    ctx.ellipse(px * s, py * s, w * s, h * s, 0.4, 0, TAU)
    ctx.fill()
  }
  ctx.restore()
  const head = { x: -0.62 * s, y: -0.2 * s }
  for (const way of [-1, 1]) {
    limb(
      ctx,
      [head, { x: head.x + way * 0.17 * s, y: head.y - 0.26 * s }],
      s * 0.05,
      '#ffe9b0',
      line,
    )
    ball(ctx, { x: head.x + way * 0.23 * s, y: head.y - 0.08 * s }, s * 0.07, '#231c33', line)
  }
  ball(ctx, head, s * 0.2, '#fff', line)
  ball(ctx, { x: head.x - 0.03 * s, y: head.y + 0.13 * s }, s * 0.14, '#ffb3c5', line)
  ctx.fillStyle = INK
  disc(ctx, head.x - 0.08 * s, head.y + 0.12 * s, s * 0.022)
  ctx.fill()
  disc(ctx, head.x + 0.03 * s, head.y + 0.12 * s, s * 0.022)
  ctx.fill()
  for (const way of [-1, 1]) {
    ball(ctx, { x: head.x + way * 0.085 * s, y: head.y - 0.06 * s }, s * 0.062, '#fff', line * 0.7)
    ctx.fillStyle = INK
    disc(ctx, head.x + way * 0.075 * s, head.y - 0.045 * s, s * 0.026)
    ctx.fill()
  }
  ctx.restore()
}

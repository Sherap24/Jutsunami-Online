// A floppy cartoon body. Points joined by sticks, stepped at a fixed rate, so
// the same seed gives the same tumble. One unit of size is the head's height.
export const STEP = 1000 / 120
const H = STEP / 1000
const GRAVITY = 24

export type Point = { x: number; y: number; px: number; py: number; r: number }
type Stick = [from: number, to: number, length: number, min?: boolean]
export type Room = { left: number; right: number; top: number; bottom: number }
export type Bump = { x: number; y: number; speed: number; side: 'floor' | 'wall' | 'roof' }

export const HEAD = 0
export const NECK = 1
export const HIP = 2
// Elbow, hand, elbow, hand, knee, foot, knee, foot.
export const LIMBS = 3
export const SCARF = 11
export const TAIL = 16
const layout: [x: number, y: number, r: number][] = [
  [0, -1.62, 0.42],
  [0, -1.16, 0.16],
  [0, -0.66, 0.2],
  [-0.3, -1, 0.09],
  [-0.52, -0.8, 0.12],
  [0.3, -1, 0.09],
  [0.52, -0.8, 0.12],
  [-0.14, -0.38, 0.1],
  [-0.18, -0.1, 0.12],
  [0.14, -0.38, 0.1],
  [0.18, -0.1, 0.12],
  ...Array.from({ length: 5 }, (_, i): [number, number, number] => [0.15 * (i + 1), -1.16, 0.04]),
  ...Array.from({ length: 4 }, (_, i): [number, number, number] => [-0.17 * (i + 1), -0.6, 0.08]),
]
const sticks: Stick[] = [
  [HEAD, NECK, 0.46],
  [NECK, HIP, 0.5],
  // Keeps the head from folding into the chest.
  [HEAD, HIP, 0.78, true],
  [NECK, 3, 0.32],
  [3, 4, 0.3],
  [NECK, 5, 0.32],
  [5, 6, 0.3],
  [HIP, 7, 0.32],
  [7, 8, 0.3],
  [HIP, 9, 0.32],
  [9, 10, 0.3],
  [NECK, 11, 0.15],
  [11, 12, 0.15],
  [12, 13, 0.15],
  [13, 14, 0.15],
  [14, 15, 0.15],
  [HIP, 16, 0.18],
  [16, 17, 0.17],
  [17, 18, 0.17],
  [18, 19, 0.17],
]

export class Doll {
  points: Point[]
  /** Share of speed kept after hitting a wall or the floor. */
  bounce = 0.6
  weight = 1
  bumps: Bump[] = []
  private quiet = 0
  private time = 0

  constructor(
    x: number,
    floor: number,
    readonly size: number,
    private random: () => number,
  ) {
    this.points = layout.map(([dx, dy, r]) => {
      const at = { x: x + dx * size, y: floor + dy * size }
      return { ...at, px: at.x, py: at.y, r: r * size }
    })
  }

  get middle() {
    const [, neck, hip] = this.points
    return { x: (neck.x + hip.x) / 2, y: (neck.y + hip.y) / 2 }
  }
  /** Zero when the head is straight above the neck. */
  get lean() {
    const [head, neck] = this.points
    return Math.atan2(head.y - neck.y, head.x - neck.x) + Math.PI / 2
  }
  /** Speed of the hips in sizes per second. */
  get speed() {
    const { x, y, px, py } = this.points[HIP]
    return Math.hypot(x - px, y - py) / H / this.size
  }

  /** Replace the velocity. Units are sizes and radians per second. */
  launch(vx: number, vy: number, spin = 0, wild = 3) {
    const { x, y } = this.middle
    for (const p of this.points) {
      const jolt = () => (this.random() - 0.5) * wild * this.size
      p.px = p.x - (vx * this.size - spin * (p.y - y) + jolt()) * H
      p.py = p.y - (vy * this.size + spin * (p.x - x) + jolt()) * H
    }
    this.quiet = this.time + 0.09
  }

  step(room: Room) {
    this.time += H
    const { points, size } = this
    const flail = Math.min(1, this.speed / 5) * 26 * size * H * H
    points.forEach((p, i) => {
      const vx = (p.x - p.px) * 0.998
      const vy = (p.y - p.py) * 0.998
      p.px = p.x
      p.py = p.y
      p.x += vx
      p.y += vy + GRAVITY * this.weight * size * H * H
      // Arms and legs windmill while the body is moving.
      if (i >= LIMBS && i < SCARF) {
        p.x += Math.sin(this.time * 31 + i * 2.1) * flail
        p.y += Math.cos(this.time * 27 + i * 1.7) * flail
      }
    })
    this.collide(room)
    for (let pass = 0; pass < 8; pass++) {
      for (const [from, to, length, min] of sticks) {
        const a = points[from]
        const b = points[to]
        const dx = b.x - a.x
        const dy = b.y - a.y
        const gap = Math.hypot(dx, dy) || 1e-6
        if (min && gap > length * size) continue
        const pull = (gap - length * size) / gap
        // Cloth and fur follow the body and never drag it.
        const share = to >= SCARF ? 0.08 : 0.5
        a.x += dx * pull * share
        a.y += dy * pull * share
        b.x -= dx * pull * (1 - share)
        b.y -= dy * pull * (1 - share)
      }
      for (const p of points) {
        p.x = Math.min(room.right - p.r, Math.max(room.left + p.r, p.x))
        p.y = Math.min(room.bottom - p.r, Math.max(room.top + p.r, p.y))
      }
    }
  }

  private collide(room: Room) {
    this.points.forEach((p, i) => {
      const vx = p.x - p.px
      const vy = p.y - p.py
      const wall = p.x < room.left + p.r ? 1 : p.x > room.right - p.r ? -1 : 0
      const flat = p.y < room.top + p.r ? 1 : p.y > room.bottom - p.r ? -1 : 0
      if (!wall && !flat) return
      const into = wall ? -vx * wall : -vy * flat
      if (i <= HIP && into / H / this.size > 5 && this.time > this.quiet) {
        this.quiet = this.time + 0.09
        // A body bounce turns every joint around, or the limbs soak it up.
        for (const q of this.points) {
          const sx = q.x - q.px
          const sy = q.y - q.py
          if (wall) q.px = q.x - wall * Math.max(Math.abs(sx), into * 0.6) * this.bounce
          else q.py = q.y - flat * Math.max(Math.abs(sy), into * 0.6) * this.bounce
        }
        this.bumps.push({
          x: wall ? (wall > 0 ? room.left : room.right) : p.x,
          y: flat ? (flat > 0 ? room.top : room.bottom) : p.y,
          speed: into / H / this.size,
          side: wall ? 'wall' : flat < 0 ? 'floor' : 'roof',
        })
      } else if (wall) p.px = p.x + vx * 0.3
      else {
        p.py = p.y + vy * 0.3
        // Friction, so a body on the floor comes to rest.
        p.px = p.x - vx * 0.86
      }
    })
  }
}

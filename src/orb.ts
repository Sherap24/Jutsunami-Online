import type { Frame } from './vision/gate'

type Size = { width: number; height: number }
export type PalmPoint = NonNullable<Frame['palm']>
export type OrbStatus = 'idle' | 'charging' | 'full' | 'thrown'

const CHARGE_MS = 1600
const DROPOUT_MS = 250
const UNSURE_MS = 600
const FADE_MS = 700
const FIST_MS = 120
const THROW_AT = 0.5
const LEAD_MS = 80
export const BURST_MS = 850

/** Share of the remaining distance to cover in dt. Equal at any frame rate. */
export const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau)

/** Map an unmirrored camera point onto the mirrored, letterboxed preview.
 * The box is the element that holds the video with object-fit: contain. */
export function place(palm: PalmPoint, video: Size, box: Size): PalmPoint {
  const source = video.width > 0 && video.height > 0 ? video : box
  const scale = Math.min(box.width / source.width, box.height / source.height)
  const width = source.width * scale
  const height = source.height * scale
  return {
    x: (box.width - width) / 2 + (1 - palm.x) * width,
    y: (box.height - height) / 2 + palm.y * height,
    size: palm.size * height,
  }
}

/** Turns tracking at up to 20 Hz into an orb that can be drawn at any rate.
 * Times are performance.now() in ms. Positions stay in camera coordinates. */
export class Orb {
  charge = 0
  throws = 0
  at: PalmPoint = { x: 0.5, y: 0.5, size: 0.2 }
  burst?: { at: PalmPoint; since: number; power: number }
  private target?: PalmPoint
  private velocity = { x: 0, y: 0 }
  private open = false
  private seenAt = -Infinity
  private openAt = -Infinity
  private fist?: { since: number; last: number }
  private last?: number

  /** Accept one tracking result. Returns true when it throws the orb. */
  observe(frame: Pick<Frame, 'candidate' | 'activated' | 'palm'>, now: number): boolean {
    const { palm, candidate } = frame
    if (palm) {
      const gap = now - this.seenAt
      if (this.target && gap > 0 && gap <= DROPOUT_MS) {
        // Smooth the speed too, so landmark noise is not extrapolated.
        const k = ease(gap, 60)
        this.velocity.x += ((palm.x - this.target.x) / gap - this.velocity.x) * k
        this.velocity.y += ((palm.y - this.target.y) / gap - this.velocity.y) * k
      } else if (gap > 0) this.velocity = { x: 0, y: 0 }
      if (this.charge < 0.02) this.at = { ...palm }
      this.target = { ...palm }
      this.seenAt = now
    }
    this.open = candidate === 'palm' && !!palm
    if (this.open) this.openAt = now

    if (candidate !== 'fist') this.fist = undefined
    else if (this.fist && now - this.fist.last <= DROPOUT_MS) this.fist.last = now
    else this.fist = { since: now, last: now }
    const thrown =
      frame.activated === 'fist' || (this.fist && this.fist.last - this.fist.since >= FIST_MS)
    if (!thrown || this.charge < THROW_AT) return false
    this.burst = { at: { ...this.at }, since: now, power: this.charge }
    this.charge = 0
    this.throws++
    // Only a palm seen after the throw may start another orb.
    this.open = false
    this.openAt = -Infinity
    return true
  }

  /** Advance to now. Reports the moments that need a sound. */
  step(now: number, calm = false): 'start' | 'full' | undefined {
    const dt = Math.min(DROPOUT_MS, Math.max(0, now - (this.last ?? now)))
    this.last = now
    if (this.burst && now - this.burst.since >= BURST_MS) this.burst = undefined
    if (this.target) {
      const lead = calm ? 0 : Math.min(LEAD_MS, Math.max(0, now - this.seenAt))
      const k = ease(dt, calm ? 180 : 55)
      this.at.x += (this.target.x + this.velocity.x * lead - this.at.x) * k
      this.at.y += (this.target.y + this.velocity.y * lead - this.at.y) * k
      this.at.size += (this.target.size - this.at.size) * ease(dt, 160)
    }
    const before = this.charge
    if (this.open && now - this.openAt <= DROPOUT_MS) {
      this.charge = Math.min(1, before + dt / CHARGE_MS)
      if (before === 0 && this.charge > 0) return 'start'
      if (before < 1 && this.charge === 1) return 'full'
    } else if (!this.held(now)) this.charge = Math.max(0, before - dt / FADE_MS)
  }

  /** A short dropout or an unclear hand keeps the charge without adding to it. */
  private held(now: number) {
    return now - this.seenAt <= DROPOUT_MS && now - this.openAt <= UNSURE_MS
  }

  status(now: number): OrbStatus {
    if (this.charge > 0 && this.held(now)) return this.charge === 1 ? 'full' : 'charging'
    return this.burst ? 'thrown' : 'idle'
  }
}

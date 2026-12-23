import type { Sign } from '../../shared'
import { evaluate, motionPalm, type Palm, type Hand, type Pose } from './evidence'

export type Frame = {
  hands: number
  candidate: Sign | null
  activated: Sign | null
  progress: number
  hint: string
  error?: string
}

type Peak = { left: Palm; right: Palm; side: number; at: number }
type Stage = 'start' | 'swap' | 'return'

/** Time is the capture timestamp in ms. One gate per camera session. */
export class TemporalGate {
  private lastAt = -Infinity
  private globalUntil = -Infinity
  private cooldown = new Map<Sign, number>()
  private hold?: { pose: Pose; since: number; count: number }
  private peak?: Peak
  private stage: Stage = 'start'
  private side = 0
  private separation = 0
  private lastPair = -Infinity
  // The first stable palm calibrates motion for this session. Clamp the
  // threshold so distant hands cannot turn small tracking jitter into swaps.
  private span?: number

  update(hands: Hand[], at: number, aspect = 1, world: Hand[] = []): Frame {
    const frame: Frame = {
      hands: hands.length,
      candidate: null,
      activated: null,
      progress: 0,
      hint: 'Show your whole hand in frame',
    }
    if (!Number.isFinite(at) || at <= this.lastAt) return frame
    if (at - this.lastAt > 260) {
      this.resetMotion()
      this.hold = undefined
    }
    this.lastAt = at
    if (hands.length === 2) {
      this.hold = undefined
      const [a, b] = hands.map((hand, i) => motionPalm(hand, aspect, world[i]))
      if (a && b) {
        if (!a.open || !b.open || Math.abs(a.x - b.x) < 0.12) {
          this.resetMotion()
          frame.hint = !a.open || !b.open ? 'Open both hands, palms up' : 'Keep your hands apart'
          return frame
        }
        if (!this.side && at - this.lastPair > 260) this.resetMotion()
        this.lastPair = at
        this.alternate(frame, at, a.x < b.x ? a : b, a.x < b.x ? b : a)
        return frame
      }
    }
    // Missing observations can bridge a transition but never count as a
    // peak. Require fresh paired samples to confirm the next height.
    if (this.peak && at - this.lastPair <= 180) {
      this.side = 0
      frame.progress = this.stage === 'swap' ? 1 / 3 : 2 / 3
      frame.hint = 'Keep both hands in view'
      return frame
    }
    this.resetMotion()
    const a = hands.length === 1 ? evaluate(hands[0], aspect) : null
    if (!a?.pose) {
      this.hold = undefined
      if (hands.length === 2) frame.hint = 'Bring both hands into view'
      else if (a) frame.hint = 'Try a palm, fist or peace sign'
      return frame
    }
    frame.candidate = a.pose
    if (at < (this.cooldown.get(a.pose) ?? 0)) {
      frame.hint = 'Sign detected'
      frame.progress = 1
      this.hold = undefined
      return frame
    }
    frame.hint = 'Hold steady'
    if (this.hold?.pose !== a.pose) this.hold = { pose: a.pose, since: at, count: 0 }
    this.hold.count++
    frame.progress = Math.min(1, this.hold.count / 3, (at - this.hold.since) / 200)
    if (frame.progress === 1) {
      this.activate(frame, a.pose, at)
      if (frame.activated === 'palm') this.span ??= Math.max(0.08, Math.min(0.11, 1.05 * a.scale))
      if (frame.activated) this.hold = undefined
    }
    return frame
  }

  private resetMotion() {
    this.stage = 'start'
    this.peak = undefined
    this.side = 0
  }

  private alternate(frame: Frame, at: number, left: Palm, right: Palm) {
    if (
      this.peak &&
      (at - this.peak.at > 1600 ||
        Math.abs(this.peak.left.x - left.x) > 0.14 ||
        Math.abs(this.peak.right.x - right.x) > 0.14)
    )
      this.resetMotion()
    frame.candidate = '67'
    const difference = right.y - left.y
    const span = this.span ?? 0.1
    const separation = Math.abs(difference)
    const side = separation < span * 0.72 ? 0 : Math.sign(difference)
    // Either of two adjacent samples must reach full separation. Its
    // neighbor can be partway through the swap, even at low frame rates.
    if (side && this.side === side && Math.max(this.separation, separation) >= span) {
      if (!this.peak) {
        this.peak = { left, right, side, at }
        this.stage = 'swap'
      } else if (side === this.peak.side) {
        // Follow the peak beyond the first threshold crossing. A player
        // often starts with one hand much higher than the other.
        if (Math.abs(difference) > Math.abs(this.peak.right.y - this.peak.left.y)) {
          this.peak = { left, right, side, at: this.peak.at }
        }
      } else if (
        side !== this.peak.side &&
        at - this.peak.at >= 100 &&
        (right.y - this.peak.right.y) * side >= span * 0.72 &&
        (this.peak.left.y - left.y) * side >= span * 0.72
      ) {
        // Both hands must travel in opposite directions on each swap.
        if (this.stage === 'return') {
          this.activate(frame, '67', at)
          this.resetMotion()
          return
        }
        this.peak = { left, right, side, at }
        this.stage = 'return'
      }
    }
    this.side = side
    this.separation = separation
    frame.progress = this.stage === 'start' ? 0 : this.stage === 'swap' ? 1 / 3 : 2 / 3
    frame.hint =
      this.stage === 'start'
        ? 'Palms up • Raise one, lower the other'
        : this.stage === 'swap'
          ? 'Swap heights'
          : 'Swap back!'
  }

  private activate(frame: Frame, sign: Sign, at: number) {
    frame.progress = 1
    frame.hint = 'Sign detected'
    if (at < this.globalUntil || at < (this.cooldown.get(sign) ?? 0)) return
    this.cooldown.set(sign, at + 900)
    this.globalUntil = at + 240
    frame.activated = sign
  }
}

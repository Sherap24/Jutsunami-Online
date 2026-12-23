import type { Sign } from '../../shared'
import { evaluate, type Evidence, type Hand, type Pose } from './evidence'

export type Frame = {
  hands: number
  candidate: Sign | null
  activated: Sign | null
  progress: number
  hint: string
  error?: string
}

type Peak = { left: Evidence; right: Evidence; side: number; at: number }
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
  // The first stable palm calibrates motion for this session. Clamp the
  // threshold so distant hands cannot turn small tracking jitter into swaps.
  private span?: number

  update(hands: Hand[], at: number, aspect = 1): Frame {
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
    const [a, b] = hands.map((hand) => evaluate(hand, aspect))
    if (
      hands.length === 2 &&
      a?.pose === 'palm' &&
      b?.pose === 'palm' &&
      Math.abs(a.x - b.x) >= 0.14
    ) {
      this.hold = undefined
      this.alternate(frame, at, a.x < b.x ? a : b, a.x < b.x ? b : a)
      return frame
    }
    this.resetMotion()
    if (hands.length !== 1 || !a?.pose) {
      this.hold = undefined
      if (hands.length === 2) frame.hint = 'For 67, open both palms and keep them apart'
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
      if (frame.activated === 'palm') this.span ??= Math.max(0.08, Math.min(0.13, 1.15 * a.scale))
      if (frame.activated) this.hold = undefined
    }
    return frame
  }

  private resetMotion() {
    this.stage = 'start'
    this.peak = undefined
    this.side = 0
  }

  private alternate(frame: Frame, at: number, left: Evidence, right: Evidence) {
    if (
      this.peak &&
      (at - this.peak.at > 1300 ||
        Math.abs(this.peak.left.x - left.x) > 0.14 ||
        Math.abs(this.peak.right.x - right.x) > 0.14)
    )
      this.resetMotion()
    frame.candidate = '67'
    const difference = right.y - left.y
    const span = this.span ?? 0.1
    const side = Math.abs(difference) < span ? 0 : Math.sign(difference)
    // Require two consecutive samples for each high/low arrangement.
    if (side && this.side === side) {
      if (!this.peak) {
        this.peak = { left, right, side, at }
        this.stage = 'swap'
      } else if (
        side !== this.peak.side &&
        at - this.peak.at >= 120 &&
        (right.y - this.peak.right.y) * side >= span * 0.85 &&
        (this.peak.left.y - left.y) * side >= span * 0.85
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
    frame.progress = this.stage === 'start' ? 0 : this.stage === 'swap' ? 1 / 3 : 2 / 3
    frame.hint =
      this.stage === 'start'
        ? 'Lift one palm and lower the other'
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

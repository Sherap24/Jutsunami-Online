import { Swaps } from './swap'
import type { Sign } from '../../shared'
import type { Light } from './help'
import { evaluate, motionPalm, poseWrists, type Body, type Hand, type Pose } from './evidence'

export type Frame = {
  hands: number
  candidate: Sign | null
  activated: Sign | null
  progress: number
  hint: string
  wrists?: boolean
  /** Unmirrored image position of the only usable hand. Size is the palm length
   * relative to the frame height. Present only for tracking 'palm'. */
  palm?: { x: number; y: number; size: number }
  /** Every hand found, as unmirrored image positions, to draw on this device only. */
  outline?: { aspect: number; hands: { x: number; y: number }[][] }
  light?: Light
  /** Tracking is too slow on this device to follow signs well. */
  slow?: boolean
  error?: string
}

type Hold = { pose: Pose; since: number; lastMatch: number; count: number; missing: boolean }
const holdProgress = (hold: Hold) =>
  Math.min(1, hold.count / 3, (hold.lastMatch - hold.since) / 200)

/** Time is the capture timestamp in ms. One gate per camera session. */
export class TemporalGate {
  private turn?: string
  private lastAt = -Infinity
  private globalUntil = -Infinity
  private cooldown = new Map<Sign, number>()
  private hold?: Hold
  private swaps = new Swaps()

  update(
    hands: Hand[],
    at: number,
    aspect = 1,
    world: Hand[] = [],
    body?: Body,
    turn?: string,
  ): Frame {
    const frame: Frame = {
      hands: hands.length,
      candidate: null,
      activated: null,
      progress: 0,
      hint: 'Show your whole hand in frame',
    }
    if (!Number.isFinite(at) || at <= this.lastAt) return frame
    const newTurn = turn !== undefined && turn !== this.turn
    if (newTurn) {
      this.turn = turn
      this.globalUntil = -Infinity
      this.cooldown.clear()
    }
    if (newTurn || at - this.lastAt > 260) {
      this.swaps.reset()
      this.hold = undefined
    }
    this.lastAt = at
    const single = hands.length === 1 ? evaluate(hands[0], aspect) : null
    const palms = hands.map((hand, i) => motionPalm(hand, aspect, world[i]))
    const closed = palms.some((p) => p && !p.open)
    // A clearly held one-hand sign must still work as the accessible alternative.
    const fromBody =
      !closed && single?.pose !== 'peace' && single?.pose !== 'fist' && body && poseWrists(body)
    const [left, right] = fromBody || palms
    if (left && right) {
      this.hold = undefined
      if (closed || Math.abs(left.x - right.x) < 0.12) {
        this.swaps.reset()
        frame.hint = closed ? 'Open both hands, palms up' : 'Keep your hands apart'
        return frame
      }
      frame.wrists = !!fromBody
      frame.candidate = '67'
      this.swaps.observe(left, right, at)
      frame.progress = this.swaps.progress
      if (frame.progress >= 1) {
        this.activate(frame, '67', at)
        this.swaps.reset()
      } else
        frame.hint =
          frame.progress === 0
            ? 'Palms up • Raise one, lower the other'
            : frame.progress < 0.5
              ? 'Swap heights'
              : 'Swap back!'
      return frame
    }
    if (!closed && this.swaps.missing(at)) {
      frame.candidate = '67'
      frame.progress = this.swaps.progress
      frame.hint = 'Keep both hands in view'
      return frame
    }
    if (closed) this.swaps.reset()
    // Only a reported absence gets grace. Do not count missing frames or
    // extend the deadline until the same hand sign is actually observed.
    if (this.hold && (this.hold.missing || hands.length === 0)) {
      if (at - this.hold.lastMatch > 120) this.hold = undefined
      else if (hands.length === 0) {
        this.hold.missing = true
        frame.progress = holdProgress(this.hold)
        frame.hint = 'Hold steady'
        return frame
      }
    }
    if (!single?.pose) {
      this.hold = undefined
      if (hands.length === 2) frame.hint = 'Bring both hands into view'
      else if (single) frame.hint = 'Try a palm, fist or peace sign'
      return frame
    }
    frame.candidate = single.pose
    if (at < (this.cooldown.get(single.pose) ?? 0)) {
      frame.hint = 'Sign detected'
      frame.progress = 1
      this.hold = undefined
      return frame
    }
    frame.hint = 'Hold steady'
    if (this.hold?.pose !== single.pose)
      this.hold = { pose: single.pose, since: at, lastMatch: at, count: 0, missing: false }
    this.hold.lastMatch = at
    this.hold.missing = false
    this.hold.count++
    frame.progress = holdProgress(this.hold)
    if (frame.progress === 1) {
      this.activate(frame, single.pose, at)
      if (frame.activated === 'palm') this.swaps.calibrate(single.scale)
      if (frame.activated) this.hold = undefined
    }
    return frame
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

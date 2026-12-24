import type { Palm } from './evidence'

type Pair = { left: Palm; right: Palm; gap: number; at: number }
type Peak = Pair & { direction: number }

// Evidence only. TemporalGate owns activation and all cooldowns.
export class Swaps {
  private previous?: Pair
  private peak?: Peak
  private count = 0
  private travel = 0.03
  private calibrated = false

  calibrate(scale: number) {
    if (this.calibrated) return
    this.calibrated = true
    this.travel = Math.max(0.025, Math.min(0.04, scale * 0.38))
  }

  reset() {
    this.previous = undefined
    this.peak = undefined
    this.count = 0
  }

  get progress() {
    return this.peak ? (this.count + 1) / 3 : 0
  }

  missing(at: number) {
    if (!this.previous || at - this.previous.at > 180) this.reset()
    return this.progress > 0
  }

  observe(a: Palm, b: Palm, at: number) {
    const [left, right] = a.x < b.x ? [a, b] : [b, a]
    const gap = right.y - left.y
    if (
      (this.previous && at - this.previous.at > 260) ||
      (this.peak &&
        (at - this.peak.at > 1600 ||
          Math.abs(this.peak.left.x - left.x) > 0.14 ||
          Math.abs(this.peak.right.x - right.x) > 0.14))
    )
      this.reset()

    const current = { left, right, gap, at }
    const prior = this.previous
    this.previous = current
    if (!prior) return

    // A near-level neighbour can corroborate a short peak. Keep the
    // stronger sample so a fast wave doesn't need to pause at the top.
    const strongest = Math.abs(prior.gap) > Math.abs(gap) ? prior : current
    const direction = Math.sign(strongest.gap)
    const supported =
      Math.abs(strongest.gap) >= 0.04 && Math.min(gap * direction, prior.gap * direction) >= 0.012
    if (!this.peak) {
      if (supported) this.peak = { ...strongest, direction }
      return
    }

    const peak = this.peak
    if ((gap - peak.gap) * peak.direction > 0) {
      this.peak = { ...current, direction: peak.direction, at: peak.at }
      return
    }

    // A consistently higher resting arm can prevent a literal crossing.
    // In that case require a larger opposed swing confirmed on both frames.
    const next = -peak.direction
    const crossed = supported && direction === next
    const target = crossed ? strongest : current
    if (target.at - peak.at < 80) return
    const moved = (p: Pair, minimum: number) =>
      (p.right.y - peak.right.y) * next >= minimum && (peak.left.y - p.left.y) * next >= minimum
    if (crossed) {
      // Each hand contributes at least 18% of the swap so noise from a
      // resting hand cannot complete a large one-arm wave.
      const swing = (target.gap - peak.gap) * next
      if (swing < 0.09 || !moved(target, Math.max(this.travel, swing * 0.18))) return
    } else if (
      Math.abs(prior.gap) < 0.01 ||
      Math.abs(gap) < 0.01 ||
      !moved(prior, 0.05) ||
      !moved(current, 0.075)
    )
      return

    this.peak = { ...target, direction: next }
    this.count++
  }
}

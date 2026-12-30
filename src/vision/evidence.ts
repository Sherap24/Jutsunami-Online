import type { Sign } from '../../shared'

/** Normalized MediaPipe coordinates. Depth uses the same scale as x. */
export type Point = { x: number; y: number; z: number }
export type Hand = readonly Point[]
export type Evidence = { scale: number; x: number; y: number; pose: Sign | null }

const ramp = (value: number, low: number, high: number) =>
  Math.min(1, Math.max(0, (value - low) / (high - low)))

/** Score one hand. As in the Python recognizer, scores measure rule fit only. */
export function evaluate(hand: Hand, aspect: number): Evidence | null {
  if (
    !(aspect > 0) ||
    !Number.isFinite(aspect) ||
    hand.length !== 21 ||
    !hand.every(
      ({ x, y, z }) =>
        Number.isFinite(x) &&
        Number.isFinite(y) &&
        Number.isFinite(z) &&
        x >= -0.02 &&
        x <= 1.02 &&
        y >= -0.02 &&
        y <= 1.02,
    )
  )
    return null

  function distance(a: number, b: number) {
    return Math.hypot(
      (hand[a].x - hand[b].x) * aspect,
      hand[a].y - hand[b].y,
      (hand[a].z - hand[b].z) * aspect,
    )
  }
  const palm = distance(0, 9)
  if (palm < 0.045 || distance(5, 17) < 0.035) return null

  // The ratio of chord length to articulated length drops when a finger
  // folds. Wrist reach helps reject fingers curled back towards the palm.
  function extension(base: number) {
    const tip = base + 3
    const length = distance(base, base + 1) + distance(base + 1, base + 2) + distance(base + 2, tip)
    if (length < 0.15 * palm) return NaN
    const straight = ramp(distance(base, tip) / length, 0.72, 0.97)
    const reach = ramp(distance(0, tip) / palm, 1.02, 1.6)
    return 0.58 * straight + 0.42 * reach
  }
  const [index, middle, ring, pinky] = [5, 9, 13, 17].map(extension)
  // Require all four fingers to agree, with a little tolerance for noisy tips.
  function fit(...parts: number[]) {
    return 0.75 * Math.min(...parts) + 0.25 * (parts.reduce((a, b) => a + b, 0) / parts.length)
  }
  const scores: [Sign, number][] = [
    ['palm', fit(index, middle, ring, pinky)],
    ['peace', fit(index, middle, 1 - ring, 1 - pinky)],
    ['fist', fit(1 - index, 1 - middle, 1 - ring, 1 - pinky)],
  ]
  scores.sort((a, b) => b[1] - a[1])
  const [best, score] = scores[0]
  return {
    scale: palm,
    pose: score >= 0.72 && score - scores[1][1] >= 0.08 ? best : null,
    x: (hand[0].x + hand[9].x) / 2,
    y: (hand[0].y + hand[9].y) / 2,
  }
}

/** One point to draw at, or nothing unless exactly one hand is usable. */
export function palmPoint(hands: readonly Hand[], aspect: number) {
  const usable = hands.map((hand) => evaluate(hand, aspect)).filter((hand) => hand !== null)
  if (usable.length !== 1) return undefined
  const [{ x, y, scale }] = usable
  return { x, y, size: scale }
}

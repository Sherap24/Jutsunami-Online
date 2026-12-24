import type { Sign } from '../../shared'

/** Normalized MediaPipe coordinates. Depth uses the same scale as x. */
export type Point = { x: number; y: number; z: number }
export type Hand = readonly Point[]
export type Pose = Exclude<Sign, '67'>
export type Evidence = { scale: number; x: number; y: number; pose: Pose | null }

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
  const scores: [Pose, number][] = [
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

export type Palm = { x: number; y: number; open: boolean }

/**
 * A cupped hand seen edge-on has very little projected wrist-to-knuckle
 * length. Use 3D finger bend independently of static pose classification.
 * Use image coordinates only for motion; world coordinates are hand-local.
 */
export function motionPalm(hand: Hand, aspect: number, world?: Hand): Palm | null {
  if (hand.length !== 21 || !Number.isFinite(aspect) || aspect <= 0) return null
  const points = world?.length === 21 ? world : hand
  const factor = points === hand ? aspect : 1
  const distance = (i: number, j: number) => {
    const a = points[i],
      b = points[j]
    return Math.hypot((a.x - b.x) * factor, a.y - b.y, (a.z - b.z) * factor)
  }
  const base = [0, 5, 9, 13, 17].map((i) => hand[i])
  if (
    base.some((p) => !Number.isFinite(p.x + p.y + p.z) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1)
  )
    return null
  const spread = Math.hypot((hand[5].x - hand[17].x) * aspect, hand[5].y - hand[17].y)
  const reach = Math.hypot((hand[0].x - hand[9].x) * aspect, hand[0].y - hand[9].y)
  if (Math.max(spread, reach) < 0.034) return null
  const width = distance(5, 17)
  if (!Number.isFinite(width) || width < 0.002) return null
  let extended = 0
  for (const i of [5, 9, 13, 17]) {
    const arc = distance(i, i + 1) + distance(i + 1, i + 2) + distance(i + 2, i + 3)
    // Allow a relaxed bend and a poorly localized little finger. Reject
    // folded fingers using the chord, even if tips point at the camera.
    if (
      arc > 0.24 * width &&
      distance(i, i + 3) > 0.74 * arc &&
      distance(0, i + 3) > 0.85 * distance(0, i)
    )
      extended++
  }
  // Both models report the wrist. Use the same anchor through a dropout.
  return { x: hand[0].x, y: hand[0].y, open: extended >= 2 }
}

export type Body = readonly (Point & { visibility?: number })[]

/** Pose estimates wrists even when the palm is edge-on. It cannot reliably
 * classify fingers. Only request this evidence during a Six Seven prompt. */
export function poseWrists(body: Body): [Palm, Palm] | null {
  if (body.length !== 33) return null
  for (const index of [11, 12, 13, 14, 15, 16]) {
    const p = body[index]
    if (
      !p ||
      !Number.isFinite(p.x + p.y) ||
      !((p.visibility ?? 0) >= 0.55) ||
      p.x < 0 ||
      p.x > 1 ||
      p.y < 0 ||
      p.y > 1
    )
      return null
  }
  const [ls, rs, le, re, lw, rw] = body.slice(11, 17)
  // Reject hanging arms, crossed wrists and head-level reaches.
  if (
    (ls.x - rs.x) * (lw.x - rw.x) <= 0 ||
    lw.y > le.y + 0.055 ||
    rw.y > re.y + 0.055 ||
    lw.y < ls.y - 0.35 ||
    rw.y < rs.y - 0.35
  )
    return null
  return [
    { x: lw.x, y: lw.y, open: true },
    { x: rw.x, y: rw.y, open: true },
  ]
}

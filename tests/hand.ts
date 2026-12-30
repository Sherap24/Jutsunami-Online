import type { Point } from '../src/vision/evidence'
// Same joint chains and offsets as src/jutsunami/synthetic.py::make_hand.
// These test geometry and timing, not detector quality or real hands.
export function hand(fingers = 4, x = 0.5, y = 0.5, scale = 0.12, mirror = 1): Point[] {
  const point = (dx: number, dy: number) => ({
    x: x + mirror * dx * scale,
    y: y + dy * scale,
    z: 0,
  })
  const points = [point(0, 0.55)]
  for (const [i, offset] of [-0.58, -0.35, -0.1, 0.18, 0.44].entries()) {
    const direction = offset > 0 ? -1 : 1
    points.push(point(offset, 0))
    if (i > 0 && i <= fingers) {
      points.push(point(offset, -0.3), point(offset, -0.62), point(offset, -0.96))
    } else {
      points.push(
        point(offset, -0.18),
        point(offset + 0.22 * direction, -0.03),
        point(offset + 0.2 * direction, 0.2),
      )
    }
  }
  return points
}

export type Shape = {
  /** Index to little finger: 0 is straight, 1 is folded into the palm. */
  curl: readonly number[]
  /** Palm centre, as a fraction of the image. */
  x: number
  y: number
  /** Wrist to middle knuckle, as a fraction of image height. */
  size: number
  /** Radians. */
  yaw?: number
  pitch?: number
  roll?: number
  mirror?: number
}

// Offsets and bone lengths relative to the wrist to middle knuckle distance.
// Rounded adult proportions chosen by hand, not fitted to recordings.
const fingers = [
  { x: -0.27, y: 0.96, bones: [0.41, 0.25, 0.2], fan: -0.1 },
  { x: 0, y: 1, bones: [0.45, 0.28, 0.21], fan: 0 },
  { x: 0.23, y: 0.94, bones: [0.42, 0.27, 0.21], fan: 0.09 },
  { x: 0.43, y: 0.82, bones: [0.33, 0.2, 0.18], fan: 0.2 },
]

/** A jointed 3D hand with continuous finger curl, unlike the on/off hand() above.
 * Returns image landmarks for the given aspect ratio. */
export function jointed(shape: Shape, aspect: number): Point[] {
  const { curl, x, y, size, yaw = 0, pitch = 0, roll = 0, mirror = 1 } = shape
  const local: Point[] = [
    { x: 0, y: 0, z: 0 },
    { x: -0.25, y: 0.2, z: -0.05 },
    { x: -0.42, y: 0.45, z: -0.08 },
    { x: -0.52, y: 0.7, z: -0.1 },
    { x: -0.58, y: 0.9, z: -0.1 },
  ]
  fingers.forEach((finger, i) => {
    let point = { x: finger.x, y: finger.y, z: 0 }
    let bend = 0
    local.push(point)
    finger.bones.forEach((length, joint) => {
      bend += curl[i] * [1.31, 1.75, 1.13][joint]
      const up = length * Math.cos(bend)
      point = {
        x: point.x + up * Math.sin(finger.fan),
        y: point.y + up * Math.cos(finger.fan),
        z: point.z - length * Math.sin(bend),
      }
      local.push(point)
    })
  })
  const turned = local.map((p) => {
    const px = p.x * mirror
    const py = 0.5 - p.y
    const x1 = px * Math.cos(yaw) + p.z * Math.sin(yaw)
    const z1 = p.z * Math.cos(yaw) - px * Math.sin(yaw)
    const y2 = py * Math.cos(pitch) - z1 * Math.sin(pitch)
    const z2 = py * Math.sin(pitch) + z1 * Math.cos(pitch)
    return {
      x: x1 * Math.cos(roll) - y2 * Math.sin(roll),
      y: x1 * Math.sin(roll) + y2 * Math.cos(roll),
      z: z2,
    }
  })
  return turned.map((p) => ({
    x: x + (p.x * size) / aspect,
    y: y + p.y * size,
    z: (p.z * size) / aspect,
  }))
}

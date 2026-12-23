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

// Foreshortened palms: fingers point toward the camera, pinky curled.
// Screen-space hand height is small, but finger depth is still present.
export function upturned(x: number, y: number, side = 1) {
  return hand(3, x, y, 0.105, side).map((p) => ({
    x: p.x,
    y: y + (p.y - y) * 0.18,
    z: (p.y - y) * 0.55,
  }))
}

// Synthetic MediaPipe Pose observations, independent of finger landmarks.
export function arms(left: number, right: number) {
  const pose = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }))
  const point = (x: number, y: number) => ({ x, y, z: 0, visibility: 0.95 })
  pose[11] = point(0.66, 0.35)
  pose[12] = point(0.34, 0.35)
  pose[13] = point(0.7, 0.72)
  pose[14] = point(0.3, 0.72)
  pose[15] = point(0.74, right)
  pose[16] = point(0.26, left)
  return pose
}

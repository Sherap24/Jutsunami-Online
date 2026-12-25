/** What a player can do about a camera that would not start. */
export function cameraProblem(error: { name: string; message: string }) {
  switch (error.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Camera blocked. Allow camera access in site settings, then try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera found. Connect a webcam, then try again.'
    // The browser may see the camera while another program holds it.
    case 'NotReadableError':
    case 'AbortError':
      return 'Camera busy or not responding. Close other apps and tabs that use it, such as Zoom, Discord or OBS, then try again.'
    default:
      return error.message
  }
}

export type Light = 'dark' | 'backlit'
export const lightTips: Record<Light, string> = {
  dark: 'Too dark to see your hands. Face a lamp or window',
  backlit: 'Bright light behind you. Turn to face it',
}

export const sample = { width: 32, height: 24 }
/** Judge a tiny RGBA copy of the picture. These limits only choose a tip to show.
 * They never affect which signs count, and are untested in real rooms. */
export function readLight(pixels: ArrayLike<number>): Light | undefined {
  const { width, height } = sample
  let total = 0
  let middle = 0
  let middleCount = 0
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const luma = 0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2]
      total += luma
      // Where a player sits: the middle third, below the top quarter.
      if (x >= width / 3 && x < (2 * width) / 3 && y >= height / 4) {
        middle += luma
        middleCount++
      }
    }
  const around = (total - middle) / (width * height - middleCount)
  if (total / (width * height) < 45) return 'dark'
  if (middle / middleCount < 70 && around > middle / middleCount + 90) return 'backlit'
}

/** Report a light problem only once it lasts for three checks. */
export class LightMeter {
  private last?: Light
  private count = 0
  private next = -Infinity
  /** `read` runs at most twice a second. */
  update(at: number, read: () => Light | undefined) {
    if (at >= this.next) {
      this.next = at + 500
      const light = read()
      this.count = light === this.last ? this.count + 1 : 1
      this.last = light
    }
    return this.count >= 3 ? this.last : undefined
  }
}

/** Notice when hand tracking takes too long per picture to follow a sign. */
export class Pace {
  private average?: number
  private count = 0
  add(ms: number) {
    // The first pictures are slow on every device.
    if (++this.count <= 10) return false
    this.average = this.average === undefined ? ms : this.average * 0.9 + ms * 0.1
    return this.average > 180
  }
}

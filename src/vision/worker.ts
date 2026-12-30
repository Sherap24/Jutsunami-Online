import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { palmPoint } from './evidence'
import { TemporalGate, type Frame } from './gate'
import { paths } from './assets'
import { LightMeter, readLight, sample } from './help'

export type Output = { ready: true } | { error: string } | { frame: Frame; turn?: string }
export type Tracking = 'hands' | 'palm'
type Capture = {
  bitmap: ImageBitmap
  at: number
  tracking: Tracking
  outline: boolean
  turn?: string
}

async function run() {
  const files = await FilesetResolver.forVisionTasks(
    new URL(paths.wasm, self.location.origin).href,
    true,
  )
  const model = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: paths.hand, delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  })
  const gate = new TemporalGate()
  const meter = new LightMeter()
  const small = new OffscreenCanvas(sample.width, sample.height).getContext('2d', {
    willReadFrequently: true,
  })
  function light(bitmap: ImageBitmap) {
    if (!small) return
    small.drawImage(bitmap, 0, 0, sample.width, sample.height)
    return readLight(small.getImageData(0, 0, sample.width, sample.height).data)
  }
  self.onmessage = ({ data }: MessageEvent<Capture>) => {
    const { bitmap, at, tracking, outline, turn } = data
    try {
      const { landmarks } = model.detectForVideo(bitmap, at)
      // Camera images never leave this worker. The page gets hand points only to draw
      // the outline and the Rasengan orb. Nothing here may be stored or sent anywhere.
      const frame = gate.update(landmarks, at, bitmap.width / bitmap.height, turn)
      frame.light = meter.update(at, () => light(bitmap))
      if (outline && landmarks.length)
        frame.outline = {
          aspect: bitmap.width / bitmap.height,
          hands: landmarks.map((hand) => hand.map(({ x, y }) => ({ x, y }))),
        }
      if (tracking === 'palm') frame.palm = palmPoint(landmarks, bitmap.width / bitmap.height)
      self.postMessage({ frame, turn } satisfies Output)
    } finally {
      bitmap.close()
    }
  }
  self.postMessage({ ready: true } satisfies Output)
}

run().catch(() =>
  self.postMessage({
    error: 'Hand tracking failed to load. Check your connection and try again.',
  } satisfies Output),
)

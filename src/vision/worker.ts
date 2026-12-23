import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'
import { TemporalGate, type Frame } from './gate'

export type Output = { ready: true } | { error: string } | { frame: Frame }
type Capture = { bitmap: ImageBitmap; at: number }

async function run() {
  const files = await FilesetResolver.forVisionTasks(
    new URL('/vision/wasm', self.location.origin).href,
    true,
  )
  const model = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: '/vision/hand_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.55,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  })
  const gate = new TemporalGate()
  self.onmessage = ({ data }: MessageEvent<Capture>) => {
    const { bitmap, at } = data
    try {
      const { landmarks, worldLandmarks } = model.detectForVideo(bitmap, at)
      // Neither camera images nor landmark arrays leave this inference pipeline.
      const frame = gate.update(landmarks, at, bitmap.width / bitmap.height, worldLandmarks)
      self.postMessage({ frame } satisfies Output)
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

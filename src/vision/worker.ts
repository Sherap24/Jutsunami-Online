import { FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision'
import { palmPoint } from './evidence'
import { TemporalGate, type Frame } from './gate'
import { paths } from './assets'
import { LightMeter, readLight, sample } from './help'

export type Output = { ready: true } | { error: string } | { frame: Frame; turn?: string }
export type Tracking = 'hands' | 'warm' | 'motion' | 'palm'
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
  // Prepare wrist fallback ahead of a Six Seven prompt. Keep the hand
  // model running during loading and on devices that cannot load both.
  let pose: PoseLandmarker | undefined
  let requested = false
  function preparePose() {
    requested = true
    // MediaPipe clears the factory after creating the hand model. A distinct
    // module URL makes the browser execute the loader again for pose, while
    // both tasks still use the same cached WASM binary.
    const poseFiles = { ...files, wasmLoaderPath: files.wasmLoaderPath + '?pose' }
    void PoseLandmarker.createFromOptions(poseFiles, {
      baseOptions: { modelAssetPath: paths.pose, delegate: 'CPU' },
      runningMode: 'VIDEO',
      numPoses: 1,
      outputSegmentationMasks: false,
    })
      .then((result) => {
        pose = result
      })
      .catch(() => {
        console.warn('Wrist fallback unavailable. Using hand tracking.')
      })
  }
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
    if (!requested && (tracking === 'warm' || tracking === 'motion')) preparePose()
    try {
      const { landmarks, worldLandmarks } = model.detectForVideo(bitmap, at)
      let body
      if (tracking === 'motion' && pose && landmarks.length < 2) {
        try {
          body = pose.detectForVideo(bitmap, at).landmarks[0]
        } catch {
          pose.close()
          pose = undefined
        }
      }
      // Camera images never leave this worker. The page gets hand points only to draw
      // the outline and the Rasengan orb. Nothing here may be stored or sent anywhere.
      const frame = gate.update(
        landmarks,
        at,
        bitmap.width / bitmap.height,
        worldLandmarks,
        body,
        turn,
      )
      frame.light = meter.update(at, () => light(bitmap))
      if (outline && landmarks.length)
        frame.outline = {
          aspect: bitmap.width / bitmap.height,
          hands: landmarks.map((hand) => hand.map(({ x, y }) => ({ x, y }))),
        }
      if (tracking === 'palm') frame.palm = palmPoint(landmarks, bitmap.width / bitmap.height)
      if (tracking === 'motion' && pose && !frame.candidate && !frame.hands)
        frame.hint = 'Show shoulders, elbows and both hands'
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

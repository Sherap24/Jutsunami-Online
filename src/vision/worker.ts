import { FilesetResolver, HandLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision'
import { palmPoint } from './evidence'
import { TemporalGate, type Frame } from './gate'

export type Output = { ready: true } | { error: string } | { frame: Frame; turn?: string }
export type Tracking = 'hands' | 'warm' | 'motion' | 'palm'
type Capture = { bitmap: ImageBitmap; at: number; tracking: Tracking; turn?: string }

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
      baseOptions: { modelAssetPath: '/vision/pose_landmarker_lite.task', delegate: 'CPU' },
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
  self.onmessage = ({ data }: MessageEvent<Capture>) => {
    const { bitmap, at, tracking, turn } = data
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
      // Neither camera images nor landmark arrays leave this inference pipeline.
      // The Rasengan drill alone also gets one palm point, for local drawing only.
      const frame = gate.update(
        landmarks,
        at,
        bitmap.width / bitmap.height,
        worldLandmarks,
        body,
        turn,
      )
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

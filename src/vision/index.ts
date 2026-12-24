import type { Frame } from './gate'
import type { Output, Tracking } from './worker'
export type { Tracking } from './worker'
export type { Frame } from './gate'

/** A camera session belongs to its caller. Abort on exit or before retrying. */
export async function startCamera(
  video: HTMLVideoElement,
  onFrame: (frame: Frame) => void,
  signal: AbortSignal,
  tracking: () => Tracking,
  battleTurn: () => string | undefined,
): Promise<void> {
  signal.throwIfAborted()
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Camera access needs HTTPS or localhost and a supported browser.')
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  })
  let worker: Worker | undefined
  let animation = 0
  let timeout = 0
  let closed = false

  function stop() {
    closed = true
    signal.removeEventListener('abort', cancel)
    window.clearTimeout(timeout)
    cancelAnimationFrame(animation)
    worker?.terminate()
    stream.getTracks().forEach((track) => track.stop())
    if (video.srcObject === stream) video.srcObject = null
  }

  let rejectStart: ((error: Error) => void) | undefined
  function cancel() {
    stop()
    rejectStart?.(new DOMException('Camera closed', 'AbortError'))
  }
  function fail(message: string) {
    if (closed) return
    stop()
    if (rejectStart) rejectStart(new Error(message))
    else
      onFrame({
        hands: 0,
        candidate: null,
        activated: null,
        progress: 0,
        hint: message,
        error: message,
      })
  }

  let previousTime = -1
  let lastSent = -Infinity
  async function capture(at: number) {
    if (closed) return
    if (video.readyState < 2 || previousTime === video.currentTime || at - lastSent < 50) {
      animation = requestAnimationFrame(capture)
      return
    }
    lastSent = at
    previousTime = video.currentTime
    const turn = battleTurn()
    try {
      const bitmap = await createImageBitmap(video)
      if (closed) bitmap.close()
      else worker?.postMessage({ bitmap, at, turn, tracking: tracking() }, [bitmap])
    } catch {
      fail('Could not read video. Restart your camera.')
    }
  }

  try {
    // Users may leave setup while the browser permission prompt is open.
    signal.throwIfAborted()
    signal.addEventListener('abort', cancel)
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    await video.play()
    signal.throwIfAborted()

    await new Promise<void>((resolve, reject) => {
      rejectStart = reject
      const track = stream.getVideoTracks()[0]
      const disconnected = () => fail('Camera disconnected. Reconnect and try again.')
      if (track.readyState === 'ended') return disconnected()
      track.addEventListener('ended', disconnected, { once: true })
      timeout = window.setTimeout(() => fail('Hand tracking timed out. Try again.'), 30000)
      worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      worker.onerror = () =>
        fail('Hand tracking stopped. Try an updated browser with WebGL enabled.')
      worker.onmessage = ({ data }: MessageEvent<Output>) => {
        if (closed) return
        if ('error' in data) return fail(data.error)
        if ('ready' in data) {
          window.clearTimeout(timeout)
          rejectStart = undefined
          resolve()
        } else if (data.turn === battleTurn()) {
          // Ignore a countdown frame still in flight when the battle began.
          onFrame(data.frame)
        }
        // Wait for inference before the next capture. No queue of stale frames.
        if (!closed) animation = requestAnimationFrame(capture)
      }
    })
  } catch (error) {
    stop()
    throw error
  }
}

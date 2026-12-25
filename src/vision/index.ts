import type { Frame } from './gate'
import { Pace } from './help'
import type { Output, Tracking } from './worker'
export type { Tracking } from './worker'
export type { Frame } from './gate'

const openStream = () =>
  navigator.mediaDevices.getUserMedia({
    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    audio: false,
  })

/** A camera session belongs to its caller. Abort on exit or before retrying. */
export async function startCamera(
  video: HTMLVideoElement,
  onFrame: (frame: Frame) => void,
  signal: AbortSignal,
  tracking: () => Tracking,
  outline: () => boolean,
  battleTurn: () => string | undefined,
  onLoading: (stage: 'loading' | 'downloading') => void,
  onTrack: (track: MediaStreamTrack | null) => void,
): Promise<void> {
  signal.throwIfAborted()
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      isSecureContext
        ? 'This browser can’t use your camera. Open this page in Chrome, Edge, Firefox or Safari.'
        : 'Camera access needs HTTPS or localhost and a supported browser.',
    )
  }
  let stream = await openStream()
  let worker: Worker | undefined
  let animation = 0
  let timer = 0
  let closed = false
  let recovery: 'play' | 'opening' | 'firstFrame' | undefined
  let workerReady = false
  let videoSince = performance.now()
  let workerSince: number | undefined
  let acceptFrame = false
  let observed = video.currentTime
  let previousTime = -1
  let lastSent = -Infinity
  const pace = new Pace()

  function release() {
    const track = stream.getVideoTracks()[0]
    track.removeEventListener('ended', disconnected)
    track.removeEventListener('mute', recover)
    stream.getTracks().forEach((t) => t.stop())
    if (video.srcObject === stream) video.srcObject = null
    onTrack(null)
  }
  function stop() {
    if (closed) return
    closed = true
    signal.removeEventListener('abort', stop)
    document.removeEventListener('visibilitychange', visibility)
    window.clearInterval(timer)
    cancelAnimationFrame(animation)
    worker?.terminate()
    release()
  }
  function fail(message: string) {
    if (closed) return
    stop()
    onFrame({
      hands: 0,
      candidate: null,
      activated: null,
      progress: 0,
      hint: message,
      error: message,
    })
  }
  function disconnected() {
    fail('Camera disconnected. Reconnect and try again.')
  }
  function attach() {
    const track = stream.getVideoTracks()[0]
    if (track.readyState === 'ended') return disconnected()
    track.addEventListener('ended', disconnected)
    track.addEventListener('mute', recover)
    video.srcObject = stream
    onTrack(track)
    previousTime = -1
    observed = video.currentTime
    play()
  }
  function play() {
    const source = stream
    void video.play().catch(() => {
      if (closed || document.hidden || stream !== source || video.srcObject !== source) return
      if (recovery === 'firstFrame') disconnected()
      else void reopen()
    })
  }
  function recover() {
    if (closed || document.hidden || recovery) return
    recovery = 'play'
    acceptFrame = false
    onLoading(workerReady ? 'loading' : 'downloading')
    videoSince = performance.now()
    observed = video.currentTime
    play()
  }
  async function reopen() {
    if (closed || recovery === 'opening' || recovery === 'firstFrame') return
    recovery = 'opening'
    videoSince = performance.now()
    release()
    try {
      const next = await openStream()
      if (closed) return next.getTracks().forEach((t) => t.stop())
      stream = next
      recovery = 'firstFrame'
      videoSince = performance.now()
      attach()
    } catch {
      disconnected()
    }
  }
  function visibility() {
    // A reply from before suspension must not activate a sign on return.
    acceptFrame = false
    if (document.hidden) return
    videoSince = performance.now()
    if (workerSince !== undefined) workerSince = videoSince
    observed = video.currentTime
    if (video.srcObject && (video.paused || stream.getVideoTracks()[0].muted)) {
      if (recovery) play()
      else recover()
    }
  }
  // Inspect playback independently of inference. A slow pose model intentionally
  // blocks capture while the video itself continues to advance.
  function check() {
    if (document.hidden || closed) return
    const now = performance.now()
    const workerTimeout = workerReady ? 5_000 : 60_000
    if (workerSince !== undefined && now - workerSince >= workerTimeout)
      return fail('Hand tracking timed out. Try again.')
    const elapsed = now - videoSince
    if (recovery === 'opening') {
      if (elapsed >= 15_000) disconnected()
      return
    }
    if (
      video.readyState >= 2 &&
      !video.paused &&
      !stream.getVideoTracks()[0].muted &&
      observed !== video.currentTime
    ) {
      observed = video.currentTime
      videoSince = now
      recovery = undefined
      return
    }
    if (recovery === 'play' && elapsed >= 500) void reopen()
    else if (recovery === 'firstFrame' && elapsed >= 3_000) disconnected()
    else if (!recovery && elapsed >= 2000) recover()
  }

  async function capture(at: number) {
    if (closed) return
    if (
      document.hidden ||
      recovery ||
      video.readyState < 2 ||
      previousTime === video.currentTime ||
      at - lastSent < 50
    ) {
      animation = requestAnimationFrame(capture)
      return
    }
    lastSent = at
    previousTime = video.currentTime
    const turn = battleTurn()
    const source = stream
    try {
      const bitmap = await createImageBitmap(video)
      if (closed || document.hidden || recovery || stream !== source) {
        bitmap.close()
        if (!closed) animation = requestAnimationFrame(capture)
        return
      }
      acceptFrame = true
      workerSince = performance.now()
      worker?.postMessage({ bitmap, at, turn, tracking: tracking(), outline: outline() }, [bitmap])
    } catch {
      if (!closed && (document.hidden || recovery || source !== stream))
        animation = requestAnimationFrame(capture)
      else fail('Could not read video. Restart your camera.')
    }
  }

  try {
    signal.throwIfAborted()
    signal.addEventListener('abort', stop)
    document.addEventListener('visibilitychange', visibility)
    video.muted = true
    video.playsInline = true
    attach()
    if (closed) return
    timer = window.setInterval(check, 100)
    workerSince = performance.now()
    onLoading('downloading')
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    worker.onerror = () => fail('Hand tracking stopped. Try an updated browser with WebGL enabled.')
    worker.onmessage = ({ data }: MessageEvent<Output>) => {
      if (closed) return
      const slow =
        'frame' in data && workerSince !== undefined && pace.add(performance.now() - workerSince)
      workerSince = undefined
      if ('error' in data) return fail(data.error)
      if ('ready' in data) {
        workerReady = true
        onLoading('loading')
      }
      if ('frame' in data && acceptFrame && data.turn === battleTurn())
        onFrame({ ...data.frame, slow })
      // Wait for inference before the next capture. No queue of stale frames.
      if (!closed) animation = requestAnimationFrame(capture)
    }
  } catch (error) {
    stop()
    throw error
  }
}

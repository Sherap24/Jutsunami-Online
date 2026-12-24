import { useEffect, useRef, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Sign } from '../shared'
import type { Frame } from './vision'
import { orbCharge, orbFull, orbThrow } from './audio'
import { Orb, place, type OrbStatus } from './orb'
import { OrbArt } from './orbArt'
import './rasengan.css'

const messages: Record<OrbStatus, string> = {
  idle: 'Open your palm',
  charging: 'Charging',
  full: 'Full power! Make a fist to throw',
  thrown: 'Nice throw!',
}
const advice: Record<OrbStatus, string> = {
  idle: 'Face one open hand to the camera and hold it there.',
  charging: 'Keep your palm open. Past the mark, a fist throws it early.',
  full: 'Move it around. It stays in your hand until you close your fist.',
  thrown: 'Open your palm to charge another one.',
}

export function Rasengan({
  frame,
  video,
  reduced,
  paused,
  cast,
}: {
  frame?: Frame
  video: RefObject<HTMLVideoElement | null>
  reduced: boolean
  paused: boolean
  /** Dev sim input. A key press stands for a sign held at the centre. */
  cast: RefObject<(sign: Sign) => void>
}) {
  const orb = useRef<Orb>(null)
  orb.current ??= new Orb()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [view, setView] = useState({ status: 'idle' as OrbStatus, percent: 0, throws: 0 })

  // Only a new frame counts. Closing a dialog must not replay the last one.
  useEffect(() => {
    if (frame && !paused && orb.current!.observe(frame, performance.now())) orbThrow()
  }, [frame])

  // Tracking arrives at up to 20 Hz. Draw at the display's own rate.
  useEffect(() => {
    if (paused) return
    const model = orb.current!
    const surface = canvas.current!
    const ctx = surface.getContext('2d')!
    const box = { width: 0, height: 0 }
    const resize = () => {
      const ratio = Math.min(2, devicePixelRatio || 1)
      box.width = surface.clientWidth
      box.height = surface.clientHeight
      surface.width = Math.round(box.width * ratio)
      surface.height = Math.round(box.height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    }
    resize()
    const sizes = new ResizeObserver(resize)
    sizes.observe(surface)
    const art = new OrbArt(ctx, box.width < 420 ? 26 : 44)
    let held: Sign | undefined
    cast.current = (sign) => (held = sign)
    let request = 0
    let last = performance.now()

    function tick() {
      request = requestAnimationFrame(tick)
      const now = performance.now()
      if (held) {
        const palm = { x: 0.5, y: 0.5, size: 0.2 }
        if (model.observe({ candidate: held, activated: held, palm }, now)) orbThrow()
      }
      const moment = model.step(now, reduced)
      if (moment === 'start') orbCharge()
      if (moment === 'full') orbFull()
      const source = { width: video.current!.videoWidth, height: video.current!.videoHeight }
      const { burst, charge, throws } = model
      ctx.clearRect(0, 0, box.width, box.height)
      const at = place(model.at, source, box)
      art.draw({
        dt: now - last,
        now,
        height: box.height,
        orb: at,
        charge,
        burst: burst && { ...burst, at: place(burst.at, source, box) },
        calm: reduced,
      })
      last = now
      surface.dataset.x = (at.x / box.width).toFixed(3)
      const status = model.status(now)
      const percent = Math.floor(charge * 20) * 5
      setView((old) =>
        old.status === status && old.percent === percent && old.throws === throws
          ? old
          : { status, percent, throws },
      )
    }
    function visibility() {
      cancelAnimationFrame(request)
      last = performance.now()
      if (!document.hidden) request = requestAnimationFrame(tick)
    }
    document.addEventListener('visibilitychange', visibility)
    visibility()
    return () => {
      cancelAnimationFrame(request)
      document.removeEventListener('visibilitychange', visibility)
      sizes.disconnect()
      cast.current = () => {}
    }
  }, [paused, reduced, video, cast])

  const { status, percent, throws } = view
  return (
    <section className="practice center rasengan" data-status={status}>
      <div className="eyebrow">Rasengan • Solo practice</div>
      <h2 role="status">{messages[status]}</h2>
      <div
        className="charge"
        role="progressbar"
        aria-label="Orb charge"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <i style={{ transform: 'scaleX(' + percent / 100 + ')' }} />
      </div>
      <p>{advice[status]}</p>
      <div className="throws">
        Throws <b data-testid="throws">{throws}</b>
      </div>
      {video.current?.parentElement &&
        createPortal(
          <canvas ref={canvas} className="orbCanvas" aria-hidden data-testid="orb" />,
          video.current.parentElement,
        )}
    </section>
  )
}

import { useEffect, useRef } from 'react'
import type { Seat } from '../shared'
import { HEAD } from './doll'
import { Mayhem, type Move } from './mayhem'
import { loadHeads, paint } from './mayhemArt'
import { play } from './audio'
import './mayhem.css'

/** Explosions and a flying body, drawn over the stage for as long as a hit lasts. */
export function MayhemStage({
  move,
  target,
  ko,
  seed,
}: {
  move: Move
  target: Seat
  ko: boolean
  seed: string
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const surface = canvas.current!
    const ctx = surface.getContext('2d')
    if (!ctx) return
    void loadHeads().catch(() => {})
    // A friend on live video is thrown around as a whole picture. The picture
    // itself is never drawn on, so their face stays visible.
    const panel = surface.closest('.stage')?.querySelector<HTMLElement>('.hitstop > .picture')
    const release = () => {
      if (!panel) return
      panel.style.transform = ''
      panel.parentElement?.style.removeProperty('z-index')
    }
    // The browser keeps the time, so pausing the page's animations pauses this.
    const clock = surface.animate(null, { duration: 60_000 })
    let scene: Mayhem
    let live = false
    const resize = () => {
      const width = surface.clientWidth
      const height = surface.clientHeight
      if (!width || !height) return
      // Large screens draw fewer pixels. Hand tracking needs the time more.
      const ratio = Math.min(2, devicePixelRatio || 1, Math.sqrt(2.2e6 / (width * height)))
      surface.width = Math.round(width * ratio)
      surface.height = Math.round(height * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      live = false
      scene = new Mayhem({ width, height, move, target, ko, seed, noise: (n) => live && play(n) })
      scene.advance(Number(clock.currentTime))
      live = move !== 'Aftermath'
      place()
    }
    const place = () => {
      paint(ctx, scene, !!panel)
      surface.dataset.bodies = scene.doll ? '1' : '0'
      if (!panel) return
      if (!scene.doll) {
        release()
        return
      }
      // In front of the scenery, so a friend's face is easy to follow.
      panel.parentElement!.style.zIndex = '1'
      const box = panel.parentElement!.getBoundingClientRect()
      const stage = surface.getBoundingClientRect()
      const head = scene.doll.points[HEAD]
      const at = scene.place(head.x, head.y)
      const grown = scene.size * 1.7 * scene.zoom
      const scale = grown / Math.max(panel.offsetWidth, panel.offsetHeight)
      const x = at.x + stage.left - box.left - panel.offsetLeft - panel.offsetWidth / 2
      const y = at.y + stage.top - box.top - panel.offsetTop - panel.offsetHeight / 2
      panel.style.transform = `translate(${x}px, ${y}px) rotate(${scene.doll.lean}rad) scale(${scale})`
    }
    resize()
    const sizes = new ResizeObserver(() => {
      if (
        surface.clientWidth !== scene?.options.width ||
        surface.clientHeight !== scene.options.height
      )
        resize()
    })
    sizes.observe(surface)
    let request = requestAnimationFrame(function tick() {
      // Reduced motion can be switched on halfway through.
      if (surface.closest('.reduced')) {
        ctx.clearRect(0, 0, surface.width, surface.height)
        release()
        return
      }
      if (scene) {
        scene.advance(Number(clock.currentTime))
        place()
        if (scene.still && move === 'Aftermath') return
      }
      request = requestAnimationFrame(tick)
    })
    return () => {
      cancelAnimationFrame(request)
      sizes.disconnect()
      clock.cancel()
      release()
    }
  }, [move, target, ko, seed])
  return (
    <canvas
      ref={canvas}
      className={'mayhem' + (move === 'Aftermath' ? ' aftermath' : '')}
      aria-hidden
    />
  )
}

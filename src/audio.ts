// Tiny oscillator envelopes. Audio is unlocked only by interaction.
let ctx: AudioContext | undefined
let master: GainNode
export function sound(enabled: boolean) {
  if (!window.AudioContext) return
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.connect(ctx.destination)
  }
  master.gain.value = enabled ? 0.19 : 0
  void ctx.resume()
}
function tone(start: number, end: number, delay = 0, length = 0.15, type: OscillatorType = 'sine') {
  if (!ctx) return
  const o = ctx.createOscillator(),
    g = ctx.createGain(),
    t = ctx.currentTime + delay
  o.type = type
  o.frequency.setValueAtTime(start, t)
  o.frequency.exponentialRampToValueAtTime(end, t + length)
  g.gain.setValueAtTime(0.001, t)
  g.gain.exponentialRampToValueAtTime(0.7, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.001, t + length)
  o.connect(g).connect(master)
  o.start(t)
  o.stop(t + length)
}
export function chime(n = 0) {
  tone(440 * 2 ** (n / 5), 880 * 2 ** (n / 5))
}
export function impact(numbers: boolean) {
  tone(100, 1200, 0, 0.74, 'triangle')
  if (numbers) for (let i = 0; i < 3; i++) tone(500 + i * 120, 170, 0.27 * i, 0.23)
  tone(190, 26, 0.84, 0.65, 'sawtooth')
  tone(95, 25, 0.85, 1)
}
export function fanfare(win: boolean) {
  ;(win ? [523, 659, 784, 1047] : [440, 330, 220]).forEach((v, i) =>
    tone(v, v, 0.14 * i, 0.5, 'triangle'),
  )
}

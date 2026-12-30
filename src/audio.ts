import type { AttackName } from '../shared'
import type { Noise } from './mayhem'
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
// The Rasengan drill. A rising hum, a bright arrival, then a falling rush.
export function orbCharge() {
  tone(92, 370, 0, 1.6, 'triangle')
  tone(139, 740, 0.35, 1.25)
}
export function orbFull() {
  tone(880, 1320, 0, 0.22)
  tone(1320, 1760, 0.09, 0.32)
}
export function orbThrow() {
  tone(1250, 70, 0, 0.45, 'triangle')
  tone(170, 28, 0.06, 0.7, 'sawtooth')
}
let hiss: AudioBuffer | undefined
/** Filtered noise that falls away. The body of every explosion. */
function rumble(cutoff: number, length: number, volume: number) {
  if (!ctx) return
  if (!hiss) {
    hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const samples = hiss.getChannelData(0)
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1
  }
  const source = ctx.createBufferSource(),
    filter = ctx.createBiquadFilter(),
    g = ctx.createGain(),
    t = ctx.currentTime
  source.buffer = hiss
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(cutoff, t)
  filter.frequency.exponentialRampToValueAtTime(60, t + length)
  g.gain.setValueAtTime(volume, t)
  g.gain.exponentialRampToValueAtTime(0.001, t + length)
  source.connect(filter).connect(g).connect(master)
  source.start(t)
  source.stop(t + length)
}
/** Sounds for whatever the flying body runs into. */
export function play(noise: Noise) {
  if (noise === 'boom') rumble(1500, 0.4, 1)
  else if (noise === 'bigBoom') {
    rumble(2600, 0.85, 1.5)
    tone(120, 24, 0, 0.7)
  } else if (noise === 'bonk') tone(310, 120, 0, 0.12, 'triangle')
  else if (noise === 'boing') {
    tone(150, 620, 0, 0.13, 'triangle')
    tone(620, 210, 0.12, 0.2, 'triangle')
  } else if (noise === 'moo') {
    tone(118, 172, 0, 0.16, 'sawtooth')
    tone(172, 92, 0.15, 0.4, 'sawtooth')
  } else if (noise === 'zap') tone(2100, 160, 0, 0.17, 'square')
  else if (noise === 'splat') rumble(900, 0.13, 0.9)
  else {
    rumble(7000, 0.3, 1)
    for (const n of [2400, 3100, 1900]) tone(n, n * 0.8, 0.02, 0.22)
  }
}
export function impact(name: AttackName) {
  if (name === 'Alien Pickup') {
    // A little theremin, scanner pulse and a rejection buzzer.
    for (let i = 0; i < 4; i++) tone(360 + 110 * i, 660 + 110 * i, 0.13 * i, 0.22)
    tone(95, 470, 0.55, 0.51, 'triangle')
    tone(123, 54, 1.04, 0.42, 'sawtooth')
    tone(71, 30, 1.05, 0.4)
    return
  }
  if (name === 'Touch Grass') {
    for (let i = 0; i < 6; i++) tone(170 + 65 * i, 650 + i * 95, 0.12 * i, 0.16, 'triangle')
    tone(133, 43, 0.84, 0.38)
    for (const t of [1.08, 1.22, 1.64]) tone(1450, 2260, t, 0.12)
    return
  }
  if (name === 'Talent Show') {
    tone(140, 93, 0.17, 0.25, 'sawtooth')
    tone(118, 76, 0.55, 0.25, 'sawtooth')
    tone(113, 30, 0.84, 0.28)
    ;[523, 659, 784, 1047].forEach((n, i) => tone(n, n, 1 + 0.09 * i, 0.48, 'triangle'))
    return
  }
  const numbers = name === 'Six Seven'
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

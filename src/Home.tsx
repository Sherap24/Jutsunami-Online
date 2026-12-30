import { ArrowRight, Bot, CircleHelp, Crosshair, Play, Swords, ShieldCheck } from 'lucide-react'
import { videoSupported } from './video'
import { useEffect, useState } from 'react'
import { Sequence } from './signs'

import { Streaks } from './Streaks'
import { Attack } from './Combat'
import { chime } from './audio'
import { cutaways, type Sign } from '../shared'

export function Logo() {
  return (
    <h1 className="logo" aria-label="Jutsunami Online">
      <svg aria-hidden viewBox="0 0 580 182">
        <defs>
          <pattern id="grit" width="137" height="73" patternUnits="userSpaceOnUse">
            <rect width="137" height="73" fill="#fff7e6" />
            {Array.from({ length: 51 }, (_, i) => (
              <path
                key={i}
                d={
                  'M' +
                  ((i * 31) % 137) +
                  ' ' +
                  ((i * i * 11) % 73) +
                  'l' +
                  (1 + (i % 5)) +
                  ' -2 -2 2z'
                }
                fill="#181420"
                opacity={0.3 + (i % 4) * 0.17}
              />
            ))}
          </pattern>
        </defs>
        <text
          x="6"
          y="157"
          fontSize="187"
          textLength="558"
          lengthAdjust="spacingAndGlyphs"
          stroke="#090811"
          strokeWidth="15"
          fill="#0a0912"
        >
          Jutsunami
        </text>
        <text
          x="8"
          y="145"
          fontSize="187"
          textLength="558"
          lengthAdjust="spacingAndGlyphs"
          fill="url(#grit)"
        >
          Jutsunami
        </text>
        <path d="M35 132l130-33-84 18m212-12 155-35-109 28M450 150l129-43-105 39" fill="#0f0e15" />
      </svg>
      <span>Online</span>
    </h1>
  )
}
export function Home({
  start,
  help,
  demo,
}: {
  start: (kind: 'friend' | 'bot' | 'practice' | 'rasengan' | 'trial') => void
  help: () => void
  demo: () => void
}) {
  return (
    <main className="home">
      <div className="poster" aria-hidden>
        <div className="sun" />
        <div className="rays" />
        <img className="hero" src="/ember.webp" alt="" />
        <div className="sweep" />
        <Streaks />
      </div>
      <section className="menu">
        <Logo />
        <p>
          Throw hand signs. <strong>Destroy your friends.</strong>
        </p>
        <div className="actions">
          <button className="cta" onClick={() => start('friend')}>
            <Swords />
            Play a friend
            <ArrowRight />
          </button>
          <div className="pairOfActions">
            <button className="cta alt" onClick={() => start('bot')}>
              <Bot />
              Fight a bot
            </button>
            <button className="cta alt" onClick={() => start('practice')}>
              <Crosshair />
              Practice
            </button>
          </div>
          <div className="quick">
            <b>New</b>
            <button onClick={() => start('rasengan')}>Rasengan</button>
            <button onClick={() => start('trial')}>Time trial</button>
          </div>
          <button className="link" onClick={help}>
            <CircleHelp />
            How to play
          </button>
          <small className="free">Free • No ads • No account</small>
        </div>
      </section>
      <footer>
        <div className="notes">
          <span>
            <ShieldCheck />
            {videoSupported
              ? 'Only friends you invite can see you'
              : 'Your camera stays on your device'}
          </span>
          <small className="credit">
            Built by{' '}
            <a href="https://www.asahilamasherpa.com" target="_blank" rel="noopener">
              Asahi Lama Sherpa
            </a>{' '}
            •{' '}
            <a href="https://github.com/Sherap24/Jutsunami-Online" target="_blank" rel="noopener">
              Code
            </a>
          </small>
        </div>
        <button className="demoBtn" aria-label="Watch demo" onClick={demo}>
          <Play fill="currentColor" />
          Watch demo
        </button>
      </footer>
    </main>
  )
}

export function Tutorial() {
  const [step, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((v) => (v + 1) % 6), 800)
    return () => clearInterval(t)
  }, [])
  return (
    <>
      <h2>How to play</h2>
      <div className="mini">
        <img src="/ember.webp" alt="" />
        <b key={step} className={step > 2 ? 'burst' : ''}>
          {step === 0
            ? 'Ready?'
            : step < 3
              ? step + ' / 3'
              : step === 3
                ? 'Aura overload!'
                : '−34 HP'}
        </b>
        <img className={step >= 4 ? 'hurt' : ''} src="/frost.webp" alt="" />
      </div>
      <Sequence combo={['palm', 'fist', 'peace']} index={step} />
      <ol>
        <li>Allow your webcam, show a palm and share your private link.</li>
        <li>Ready up. Hold each sign in order with one hand. First to finish lands the hit.</li>
        <li>
          For Six Seven, face your palms up and swap their heights twice. First to zero HP loses!
        </li>
      </ol>
    </>
  )
}

// Spectator-only example. No room, camera or sign input.
const reel = [...cutaways, 'Six Seven', 'Aura Overload'] as const
const examples: Sign[][] = [
  ['palm', 'fist', 'peace'],
  ['peace', 'palm', 'fist'],
  ['fist', 'peace', 'palm'],
  ['fist', '67'],
  ['palm', 'fist', 'peace', 'palm'],
]

export function Demo() {
  const [scene, setScene] = useState(0)
  const [step, setStep] = useState(0)
  // A different tumble each time a move comes around.
  const [take, setTake] = useState(0)
  const combo = examples[scene]
  const hit = step === combo.length
  const reverse = scene % 2 === 1
  const pose = (seat: number) =>
    !hit
      ? ''
      : reverse === (seat === 1)
        ? 'casting'
        : 'hitstop' + (reel[scene] === 'Alien Pickup' ? ' lifted' : '')
  function show(i: number) {
    setStep(0)
    setTake((n) => n + 1)
    setScene(i)
  }
  useEffect(() => {
    if (!hit) chime(step)
    const id = setTimeout(
      () => (hit ? show((scene + 1) % reel.length) : setStep(step + 1)),
      hit ? 2500 : combo[step] === '67' ? 1200 : 520,
    )
    return () => clearTimeout(id)
  }, [step, scene, hit, combo])
  return (
    <>
      <h2>Duel demo</h2>
      <div className="reelNav">
        {reel.map((name, i) => (
          <button key={name} aria-pressed={scene === i} onClick={() => show(i)}>
            {name}
          </button>
        ))}
      </div>
      <div className={'mini reel' + (hit ? ' struck' : '')}>
        <img className={pose(0)} src="/ember.webp" alt="" />
        <img className={pose(1)} src="/frost.webp" alt="" />
        {hit && (
          <Attack
            damage={reel[scene] === 'Six Seven' ? 50 : 34}
            name={reel[scene]}
            reverse={reverse}
            seed={'demo' + take}
            ko={false}
          />
        )}
      </div>
      <Sequence combo={combo} index={step} />
      <p>
        {reverse ? 'Tiger' : 'Fox'} finishes first and lands {reel[scene]}!
      </p>
    </>
  )
}

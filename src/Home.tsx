import { ArrowRight, CircleHelp, Crosshair, Play, Swords, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Sequence } from './signs'

export function Streaks() {
  return (
    <div aria-hidden className="streaks">
      {Array.from({ length: 65 }, (_, i) => (
        <i
          key={i}
          style={{
            top: ((i * 73) % 100) + '%',
            left: ((i * 47) % 100) + '%',
            width: (i % 6) + 2 + 'px',
            animationDelay: -i * 0.34 + 's',
            animationDuration: 4 + (i % 6) + 's',
          }}
        />
      ))}
    </div>
  )
}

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
  start: (solo: boolean) => void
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
          <button className="cta" onClick={() => start(false)}>
            <Swords />
            Play a friend
            <ArrowRight />
          </button>
          <button className="cta alt" onClick={() => start(true)}>
            <Crosshair />
            Practice
          </button>
          <button className="link" onClick={help}>
            <CircleHelp />
            How to play
          </button>
        </div>
      </section>
      <footer>
        <span>
          <ShieldCheck />
          Your camera stays on your device
        </span>
        <button className="demoBtn" onClick={demo}>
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
        <li>For Six Seven, swap the heights of two open palms twice. First to zero HP loses!</li>
      </ol>
    </>
  )
}

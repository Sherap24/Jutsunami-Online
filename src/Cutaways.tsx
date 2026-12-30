import type { Cutaway } from '../shared'
import { MayhemStage } from './MayhemStage'
import './cutaways.css'

// The art is decorative. The hit and the punch line stay readable even
// when animation and sound are disabled.
function FlyingSaucer() {
  return (
    <svg
      className="saucer"
      aria-hidden
      viewBox="0 0 340 176"
      stroke="#100b25"
      strokeWidth="6"
      strokeLinejoin="round"
    >
      <ellipse cx="170" cy="123" rx="144" ry="46" fill="#6047ba" />
      <path d="M44 127Q162 189 298 126L285 149Q170 196 53 148Z" fill="#301968" stroke="none" />
      <ellipse cx="170" cy="155" rx="64" ry="15" fill="#9dffd1" />
      <ellipse cx="170" cy="114" rx="162" ry="36" fill="#b69afa" />
      <path
        d="M13 111Q166 162 327 111M48 99Q180 55 291 99"
        stroke="#fff2db"
        fill="none"
        strokeWidth="5"
      />
      <path d="M69 103C75 -21 261 -21 271 103Q175 138 69 103Z" fill="#75ece9" />
      <path d="M82 98Q108 30 209 31Q264 50 263 104Q164 136 82 98" fill="#4372b5" stroke="none" />
      <path d="M137 115L144 99C57 17 283 12 199 99L207 115" fill="#adfb50" />
      <path
        d="M133 68Q154 70 160 88Q137 91 133 68M204 68Q183 70 179 88Q200 91 204 68"
        fill="#100b25"
      />
      <path d="M164 101h12" strokeLinecap="round" />
      <path
        d="M100 62Q119 27 165 23"
        stroke="#fff"
        strokeLinecap="round"
        strokeWidth="12"
        fill="none"
      />
      {[37, 69, 100, 240, 271, 303].map((x, i) => (
        <circle
          key={x}
          cx={x}
          cy={112 + Math.min(i, 5 - i) * 6}
          r="7"
          fill="#ffed54"
          strokeWidth="4"
        />
      ))}
    </svg>
  )
}
function Alien() {
  return (
    <>
      <div className="nightSky" />
      <div className="tractor" />
      <FlyingSaucer />
      <div className="verdict">
        <span>Earth specimen</span>
        <em>Returned</em>
        <span>No intelligent life</span>
      </div>
    </>
  )
}

function Meadow() {
  return (
    <>
      <div className="natureLight" />
      <svg className="meadow" viewBox="0 0 800 180" preserveAspectRatio="none" aria-hidden>
        {['#0c6750', '#6ac537', '#1c923b', '#c7ee49'].map((fill, row) => (
          <g key={fill} fill={fill} stroke="#0b332a" strokeWidth="2" className={'grass row' + row}>
            {Array.from({ length: 45 }, (_, i) => {
              const x = i * 19 + row * 3
              const bend = ((31 * i + row * 11) % 70) - 35
              const height = 60 + ((i * 47 + row * 17) % 94) - row * 14
              return (
                <path
                  key={i}
                  d={`M${x - 16} 190q10 -${height * 0.6} ${bend + 10} -${height} Q${x + bend + 25} ${200 - height * 0.6} ${x + 16} 190Z`}
                />
              )
            })}
          </g>
        ))}
      </svg>
      {[9, 29, 64, 87].map((x, i) => (
        <svg
          key={x}
          className="daisy"
          style={{
            left: x + '%',
            bottom: 9 + (i % 2) * 8 + '%',
            animationDelay: 0.53 + i * 0.08 + 's',
          }}
          viewBox="0 0 64 88"
          aria-hidden
        >
          <path
            stroke="#134930"
            strokeWidth="5"
            fill="#a7f245"
            d="M32 28v60m0-6Q1 76 5 56q20 0 27 26m0-9q0-29 29-24Q54 68 32 73"
          />
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <ellipse
              key={a}
              cx="32"
              cy="17"
              rx="11"
              ry="15"
              fill="#fffbea"
              stroke="#161626"
              strokeWidth="3"
              transform={'rotate(' + a + ' 32 32)'}
            />
          ))}
          <circle cx="32" cy="32" r="12" fill="#ffd439" stroke="#161626" strokeWidth="3" />
        </svg>
      ))}
      <div className="wild">
        <span>Wildlife cam</span>
        <em>
          A gamer
          <br />
          outside
        </em>
        <span>9 years indoors</span>
      </div>
    </>
  )
}

function Talent() {
  return (
    <>
      <div className="studio" />
      <div className="scoreTitle">The judges have spoken</div>
      <div className="judges">
        {['Judge 1', 'Judge 2', 'Mom ♥'].map((title, i) => (
          <div className="paddle" key={title}>
            <em>{i === 2 ? '10' : '0'}</em>
            <span>{title}</span>
          </div>
        ))}
      </div>
    </>
  )
}

const shows = { 'Alien Pickup': Alien, 'Touch Grass': Meadow, 'Talent Show': Talent }
export function CutawayScene({
  name,
  damage,
  reverse,
  ko,
  seed,
}: {
  seed: string
  name: Cutaway
  damage: number
  reverse: boolean
  ko: boolean
}) {
  const Show = shows[name]
  return (
    <div
      className={'fx cut' + (reverse ? ' targetLeft' : '') + (ko ? ' ko' : '')}
      aria-label={name}
    >
      <Show />
      <MayhemStage move={name} target={reverse ? 0 : 1} ko={ko} seed={seed} />
      <div className="loss">
        {ko && <span>K.O. </span>}−{damage}
      </div>
    </div>
  )
}

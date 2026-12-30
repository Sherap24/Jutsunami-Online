import { useEffect, useState, useRef, type RefObject } from 'react'
import type { Match, Mode, Seat, Fighter, Sign } from '../shared'
import { CutawayScene } from './Cutaways'
import { MayhemStage } from './MayhemStage'
import { Streaks } from './Streaks'
import { impact, chime, fanfare } from './audio'
import {
  Check,
  Copy,
  Download,
  RotateCcw,
  UserPlus,
  Crown,
  Share2,
  Video,
  VideoOff,
} from 'lucide-react'
import { invite } from './client'
import { levels, type Level } from './bot'
import { videoSupported, type Rival, type VideoStatus } from './video'
import { alternative, cutaways, modes } from '../shared'
import { Sequence, tips, labels } from './signs'

const faces = ['/ember.webp', '/frost.webp']
const seats = [0, 1] as const
type Props = { match: Match; seat: Seat }
export type Call = {
  status: VideoStatus
  own?: MediaStream
  rival?: Rival
  toggle: () => void
  retry: () => void
}

type PictureProps = { own?: boolean; label: string; won?: boolean }
function Picture({ stream, ...props }: PictureProps & { stream: Rival }) {
  return stream instanceof MediaStream ? (
    <VideoPicture stream={stream} {...props} />
  ) : (
    <CanvasPicture canvas={stream} {...props} />
  )
}
/** Pictures from the backup route. The canvas moves between screens with its last picture. */
function CanvasPicture({ canvas, label, won }: PictureProps & { canvas: HTMLCanvasElement }) {
  const frame = useRef<HTMLDivElement>(null)
  useEffect(() => {
    frame.current!.append(canvas)
  }, [canvas])
  const tall = canvas.height > canvas.width
  return (
    <div className={'picture' + (tall ? ' tall' : '') + (won ? ' won' : '')}>
      <div className="canvas" role="img" aria-label={label} ref={frame} />
      <b className="live">Live</b>
    </div>
  )
}
function VideoPicture({ stream, own, label, won }: PictureProps & { stream: MediaStream }) {
  const video = useRef<HTMLVideoElement>(null)
  const track = stream.getVideoTracks()[0]
  const [paused, setPaused] = useState(track.muted)
  // Phones held upright send a tall picture.
  const [tall, setTall] = useState(false)
  useEffect(() => {
    const element = video.current!
    element.srcObject = stream
    void element.play().catch(() => {})
    return () => {
      element.srcObject = null
    }
  }, [stream])
  useEffect(() => {
    const update = () => {
      setPaused(track.muted)
      // Phones can pause the picture while the page is in the background.
      if (!track.muted && !document.hidden) void video.current?.play().catch(() => {})
    }
    update()
    document.addEventListener('visibilitychange', update)
    track.addEventListener('mute', update)
    track.addEventListener('unmute', update)
    return () => {
      track.removeEventListener('mute', update)
      track.removeEventListener('unmute', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [track])
  return (
    <div className={'picture' + (own ? ' own' : '') + (tall ? ' tall' : '') + (won ? ' won' : '')}>
      <video
        ref={video}
        aria-label={label}
        autoPlay
        muted
        playsInline
        onResize={({ currentTarget: v }) => setTall(v.videoHeight > v.videoWidth)}
      />
      {paused && <span>Camera paused</span>}
      {!own && !paused && <b className="live">Live</b>}
    </div>
  )
}
/** The rival's video when it is live, otherwise their character. */
function Face({ match, i, seat, call }: Props & { i: Seat; call: Call }) {
  const name = match.players[i]?.name
  if (i === seat || !call.rival || call.status !== 'live') return <img src={faces[i]} alt="" />
  return <Picture stream={call.rival} label={name + ' on live video'} />
}
function VideoPanel({ match, seat, call }: Props & { call: Call }) {
  if (!videoSupported) return null
  const rival = match.players[1 - seat]
  const name = rival?.name ?? 'your friend'
  const on = call.status !== 'off'
  const about = {
    off: rival?.video
      ? name + ' wants to play on video. You will see each other. No sound.'
      : 'You see each other only after you both turn it on. No sound.',
    waiting: rival
      ? name + ' has video off. You will see each other when they turn it on.'
      : 'Your video is on. Anyone who opens your link can join and see you.',
    connecting: 'Connecting video…',
    live: name + ' can see you.',
    failed: 'Video could not connect. The duel still works.',
  }[call.status]
  return (
    <div className="videoPanel">
      {call.status === 'failed' ? (
        <button onClick={call.retry}>
          <RotateCcw /> Try video again
        </button>
      ) : (
        <button aria-pressed={on} onClick={call.toggle}>
          {on ? <VideoOff /> : <Video />}
          {on ? 'Turn off video' : 'Turn on live video'}
        </button>
      )}
      <small role="status">{about}</small>
    </div>
  )
}

function Invite({ room }: { room: string }) {
  const input = useRef<HTMLInputElement>(null)
  const [label, set] = useState('Copy link')
  async function share() {
    try {
      await navigator.share({ url: invite(room) })
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      input.current?.select()
      set('Select & copy')
    }
  }
  async function copy() {
    input.current?.select()
    try {
      await navigator.clipboard.writeText(invite(room))
      set('Copied!')
    } catch {
      set('Select & copy')
    }
    setTimeout(() => set('Copy link'), 2000)
  }
  return (
    <div className="invite">
      <input
        readOnly
        ref={input}
        aria-label="Invite link"
        onClick={(e) => e.currentTarget.select()}
        value={invite(room)}
      />
      <button onClick={copy}>
        {label === 'Copied!' ? <Check /> : <Copy />}
        {label}
      </button>
      {typeof navigator.share === 'function' && (
        <button onClick={share}>
          <Share2 /> Share
        </button>
      )}
    </div>
  )
}
const modeInfo = {
  next: { name: 'One at a time', about: 'The next sign appears after you land the last one.' },
  memory: { name: 'Memory', about: 'Study the combo in the countdown. Then it disappears.' },
}
type PickMode = { setMode: (mode: Mode) => void }
function ModePicker({ match, seat, setMode }: Props & PickMode) {
  const current = match.mode ?? 'next'
  return (
    <div className="modes">
      {seat === 0 ? (
        <div role="group" aria-label="Combo mode">
          {modes.map((m) => (
            <button key={m} aria-pressed={m === current} onClick={() => setMode(m)}>
              {modeInfo[m].name}
            </button>
          ))}
        </div>
      ) : (
        <b>Mode • {modeInfo[current].name}</b>
      )}
      <small>{modeInfo[current].about}</small>
    </div>
  )
}
type Bot = { level: Level; change: (level: Level) => void }
function LevelPicker({ level, change }: Bot) {
  return (
    <div className="modes">
      <div role="group" aria-label="Bot difficulty">
        {levels.map((l) => (
          <button key={l} aria-pressed={l === level} onClick={() => change(l)}>
            {l[0].toUpperCase() + l.slice(1)}
          </button>
        ))}
      </div>
      <small>The bot plays by the same rules. It runs on your device.</small>
    </div>
  )
}
export function Lobby({
  match,
  seat,
  ready,
  setMode,
  cameraReady,
  call,
  bot,
}: Props & PickMode & { cameraReady: boolean; ready: () => void; call: Call; bot?: Bot }) {
  const me = match.players[seat]!
  return (
    <section className="lobby center">
      <div className="eyebrow">{bot ? 'Bot duel' : 'Private room • ' + match.room}</div>
      <h2>Battle lobby</h2>
      <div className="roster">
        {seats.map((i) => {
          const p = match.players[i]
          return (
            <div key={i} className={'slot p' + i + (!p ? ' empty' : '')}>
              {i === seat && call.own && call.status !== 'off' ? (
                <Picture stream={call.own} own label="Your camera" />
              ) : (
                <Face match={match} seat={seat} i={i} call={call} />
              )}
              <div>
                <h3>{p?.name ?? 'Waiting…'}</h3>
                <small>
                  {i === seat ? 'You • ' : ''}
                  {!p
                    ? 'Invite a friend'
                    : !p.online
                      ? 'Reconnecting…'
                      : p.ready
                        ? '✓ Ready'
                        : 'Not ready'}
                </small>
              </div>
            </div>
          )
        })}
        <b className="vs">VS</b>
      </div>
      {bot ? <LevelPicker {...bot} /> : <Invite room={match.room} />}
      <div className="options">
        {!bot && <VideoPanel match={match} seat={seat} call={call} />}
        <ModePicker match={match} seat={seat} setMode={setMode} />
      </div>
      <button disabled={!cameraReady} onClick={ready} className={'cta' + (me.ready ? ' alt' : '')}>
        {me.ready ? 'Cancel ready' : 'Ready up'} <Check />
      </button>
    </section>
  )
}

function Health({
  player: p,
  i,
  me,
  max,
  count,
}: {
  player: Fighter
  i: Seat
  me: boolean
  max: number
  count: number
}) {
  return (
    <div className={'hp p' + i}>
      <div>
        <b>
          {p.name}
          {me && ' • YOU'}
        </b>
        <span data-testid={'hp-' + i}>{p.hp} HP</span>
      </div>
      <div className="meter">
        <div style={{ width: (100 * p.hp) / max + '%' }} />
      </div>
      <div className="progress">
        {Array.from({ length: count }, (_, j) => (
          <i key={j} className={p.progress > j ? 'lit' : ''} />
        ))}
      </div>
    </div>
  )
}
export function Attack({
  name,
  damage,
  ko,
  reverse,
  seed,
}: {
  name: Match['attack']
  damage: number
  ko: boolean
  reverse: boolean
  /** Both players share it, so they see the same tumble. */
  seed: string
}) {
  const numbers = name === 'Six Seven'
  useEffect(() => impact(name), [name])
  if (name !== 'Aura Overload' && name !== 'Six Seven')
    return <CutawayScene name={name} damage={damage} reverse={reverse} ko={ko} seed={seed} />
  return (
    <div className={'fx ' + (reverse ? 'reverse' : '') + (ko ? ' ko' : '')} aria-label={name}>
      <div className="trail" />
      {numbers ? (
        <>
          <span className="six">6</span>
          <span className="seven">7</span>
        </>
      ) : (
        <div className="orb" />
      )}
      <MayhemStage move={name} target={reverse ? 0 : 1} ko={ko} seed={seed} />
      <div className="hit">
        <b>−{damage}</b>
      </div>
      <strong>{ko ? 'K.O.!' : name + '!'}</strong>
    </div>
  )
}

function Clock({
  until,
  offset,
  paused,
  bot,
}: {
  until: number
  offset: number
  paused: boolean
  bot: boolean
}) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => set(Date.now()), 80)
    return () => clearInterval(t)
  }, [])
  const n = Math.max(1, Math.ceil((until - now - offset) / 1000))
  useEffect(() => {
    if (!paused) chime(4 - n)
  }, [n, paused])
  return (
    <div className={'clock' + (paused ? ' waiting' : '')} key={paused && bot ? 'paused' : n}>
      {!paused ? n : bot ? 'Paused' : 'Waiting for reconnect • ' + n + 's'}
    </div>
  )
}
// A forgotten sign must not stall the duel, so it returns after a short wait.
const FORGOTTEN = 6000
function useForgotten(step: string, active: boolean) {
  const [forgotten, set] = useState('')
  useEffect(() => {
    if (!active) return
    const t = setTimeout(() => set(step), FORGOTTEN)
    return () => clearTimeout(t)
  }, [step, active])
  return active && forgotten === step
}
/** A quick hop for each sign that lands, so progress shows on the fighter too. */
function useJab(fighters: RefObject<(HTMLElement | null)[]>, seat: Seat, progress: number) {
  useEffect(() => {
    const fighter = fighters.current[seat]
    if (!progress || !fighter || fighter.closest('.reduced')) return
    const ahead = seat ? -1 : 1
    const hop = fighter.animate(
      [
        { transform: 'none' },
        { transform: 'translate(0, 3%) scale(1.09, 0.88)', offset: 0.25 },
        {
          transform: `translate(${ahead * 5}%, -7%) rotate(${ahead * 7}deg) scale(0.94, 1.1)`,
          offset: 0.55,
        },
        { transform: 'none' },
      ],
      { duration: 300, easing: 'ease-out' },
    )
    return () => hop.cancel()
  }, [fighters, seat, progress])
}
export function Arena({
  match: m,
  seat,
  offset,
  call,
  bot,
}: Props & { offset: number; call: Call; bot: boolean }) {
  const me = m.players[seat]!,
    attack = m.phase === 'attack',
    index = me.progress
  const next = m.sequence[index]
  const ko = attack && m.players.some((p) => p?.hp === 0)
  const memory = m.mode === 'memory'
  const recall = memory && m.phase === 'battle'
  const forgotten = useForgotten([m.turn, index, me.alt].join(), recall)
  const live = call.status === 'live' && !!call.rival
  // Both people meet before the first round. Then the rival gets the space.
  const faceOff = live && !!call.own && m.phase === 'countdown' && m.round === 1
  const show = attack || (memory && !recall) ? 'all' : recall && !forgotten ? 'done' : 'next'
  useEffect(() => {
    if (index > 0) chime(index)
  }, [index])
  const fighters = useRef<(HTMLElement | null)[]>([])
  useJab(fighters, 0, m.players[0]!.progress)
  useJab(fighters, 1, m.players[1]!.progress)
  return (
    <section className={'arena ' + (attack ? 'striking' : '') + (ko ? ' final' : '')}>
      <div className="hud">
        {seats.map((i) => (
          <Health
            key={i}
            player={m.players[i]!}
            i={i}
            max={m.maxHp}
            count={m.sequence.length}
            me={seat === i}
          />
        ))}
        <b className="round">Round {m.round}</b>
      </div>
      <div className={'stage' + (faceOff ? ' faceOff' : live ? ' facing' : '')}>
        {seats.map((i) => (
          <div
            key={i}
            ref={(element) => {
              fighters.current[i] = element
            }}
            className={
              'fighter p' +
              i +
              (!attack
                ? m.phase === 'countdown'
                  ? ' entering'
                  : ''
                : m.winner === i
                  ? ' casting'
                  : ' hitstop' + (m.attack === 'Alien Pickup' ? ' lifted' : ''))
            }
          >
            {faceOff && i === seat ? (
              <Picture stream={call.own!} own label="Your camera" />
            ) : (
              <Face match={m} seat={seat} i={i} call={call} />
            )}
          </div>
        ))}
        {attack ? (
          <Attack
            key={m.turn}
            name={m.attack}
            damage={m.damage}
            seed={m.turn}
            ko={ko}
            reverse={m.winner === 1}
          />
        ) : m.phase === 'battle' ? (
          <div className="go" key={m.turn}>
            Fight!
          </div>
        ) : (
          <Clock bot={bot} offset={offset} paused={m.phase === 'paused'} until={m.until} />
        )}
      </div>
      <div className="prompts">
        <div className="eyebrow">
          {attack ? m.attack : 'Combo'} • {index}/{m.sequence.length}
        </div>
        <Sequence combo={m.sequence} index={index} show={show} />
        <div className="hint">
          {attack
            ? m.winner === seat
              ? 'Direct hit!'
              : 'Ouch!'
            : show === 'done'
              ? 'Make the next sign from memory'
              : show === 'all'
                ? 'Memorize the combo!'
                : next === '67'
                  ? swapHint(me.alt ?? 0)
                  : tips[next]}
        </div>
      </div>
    </section>
  )
}

export function swapHint(alt: number) {
  return (
    'Palms up • Swap twice or ' +
    alternative
      .slice(alt)
      .map((s) => labels[s])
      .join(' → ')
  )
}
function seconds(n: number | null) {
  return n === null ? '—' : (n / 1000).toFixed(2) + ' s'
}
async function saveCard(m: Match) {
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 630
  const c = canvas.getContext('2d')!,
    win = m.winner!,
    p = m.players[win]!
  c.fillStyle = '#10101a'
  c.fillRect(0, 0, 1200, 630)
  c.fillStyle = win ? '#55efff' : '#ff5728'
  c.beginPath()
  c.arc(960, 380, 345, 0, 7)
  c.fill()
  const img = new Image()
  img.src = faces[win]
  await img.decode()
  c.drawImage(img, 615, 45, 620, 620)
  c.font = '62px Bangers'
  c.fillText('Jutsunami Online', 60, 100)
  c.fillStyle = '#fff6e8'
  c.font = '124px Bangers'
  c.fillText('Victory!', 60, 253)
  c.font = '800 74px Barlow'
  c.fillText(p.name, 60, 350, 520)
  c.font = '700 36px Barlow'
  c.fillText('vs ' + m.players[1 - win]!.name, 60, 414, 510)
  c.fillText(m.round + ' rounds   /   ' + p.hits + ' hits', 60, 517)
  c.fillText('Fastest combo   ' + seconds(p.fastest), 60, 571)
  const a = document.createElement('a')
  a.href = canvas.toDataURL()
  a.download = 'jutsunami.png'
  a.click()
}

export function Results({
  match: m,
  seat,
  rematch,
  setMode,
  cameraReady,
  again,
  call,
  bot,
}: Props &
  PickMode & {
    bot?: Bot
    call: Call
    cameraReady: boolean
    rematch: () => void
    again: () => void
  }) {
  const win = m.winner!,
    p = m.players[win]!,
    me = m.players[seat]!,
    other = m.players[1 - seat]!
  useEffect(() => fanfare(win === seat), [win, seat])
  return (
    <section className="results center">
      {win === seat && <Streaks />}
      <MayhemStage move="Aftermath" target={win ? 0 : 1} ko={false} seed={m.room + m.round} />
      <div className="eyebrow">
        <Crown /> {m.round} rounds • {p.hp} HP left
      </div>
      <h2>{win === seat ? 'Victory!' : 'Defeat!'}</h2>
      <div className="finish">
        {call.status === 'live' && call.rival ? (
          <>
            {call.own && <Picture stream={call.own} own label="Your camera" won={win === seat} />}
            <Picture stream={call.rival} label={other.name + ' on live video'} won={win !== seat} />
          </>
        ) : (
          <img src={faces[win]} alt="" />
        )}
      </div>
      <h3 data-testid="winner">{p.name} wins!</h3>
      <p>{win === seat ? 'Those hands are a public menace.' : 'Your training arc starts now.'}</p>
      <div className="stats">
        {seats.map((i) => (
          <div key={i}>
            <b>{i === seat ? 'You' : 'Rival'}</b> {m.players[i]!.hits}{' '}
            {m.players[i]!.hits === 1 ? 'hit' : 'hits'} • Fastest combo{' '}
            {seconds(m.players[i]!.fastest)}
          </div>
        ))}
      </div>
      <div className="options">
        {bot && <LevelPicker {...bot} />}
        <ModePicker match={m} seat={seat} setMode={setMode} />
        {!bot && <VideoPanel match={m} seat={seat} call={call} />}
      </div>
      <button className="cta" disabled={!cameraReady} onClick={rematch}>
        <RotateCcw />
        {me.rematch ? 'Cancel rematch' : other.rematch ? 'Accept rematch' : 'Rematch'}
      </button>
      {!other.online ? (
        <small>Waiting for opponent to reconnect</small>
      ) : (
        me.rematch && <small>Waiting for opponent</small>
      )}
      <div className="row">
        <button className="link" onClick={() => saveCard(m)}>
          <Download />
          Save card
        </button>
        <button className="link" onClick={again}>
          <UserPlus />
          {bot ? 'Play a friend' : 'Invite another friend'}
        </button>
      </div>
    </section>
  )
}

export function Practice({
  combo,
  index,
  round,
  alt,
  drill67,
}: {
  combo: Sign[]
  index: number
  round: number
  alt: number
  drill67: boolean
}) {
  const done = index === combo.length
  useEffect(() => {
    if (index) chime(index)
  }, [index])
  return (
    <section className="practice center">
      <div className="eyebrow">
        {drill67 ? 'Six Seven • Try' : 'Solo practice • Combo'} {round}
      </div>
      <h2>{done ? 'Nailed it!' : drill67 ? 'Palms up!' : 'Match the signs'}</h2>
      <Sequence combo={combo} index={index} />
      <p>
        {done ? 'Next combo incoming…' : combo[index] === '67' ? swapHint(alt) : tips[combo[index]]}
      </p>
      {done && (
        <Attack
          name={
            combo.includes('67')
              ? 'Six Seven'
              : round % 5 === 4
                ? 'Aura Overload'
                : cutaways[(round - 1) % cutaways.length]
          }
          damage={combo.includes('67') ? 50 : 34}
          ko={false}
          reverse={false}
          seed={'practice' + round}
        />
      )}
    </section>
  )
}

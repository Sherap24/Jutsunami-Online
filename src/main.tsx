import '@fontsource/bangers/latin-400.css'
import '@fontsource/barlow/latin-500.css'
import '@fontsource/barlow/latin-700.css'
import '@fontsource/barlow/latin-800.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/anton/latin-400.css'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Settings2,
  Volume2,
  VolumeX,
  X,
  Wifi,
  ShieldCheck,
  CircleHelp,
  VideoOff,
} from 'lucide-react'
import { type Sign, signs, alternative } from '../shared'
import { Home, Tutorial, Demo } from './Home'
import { DrillTabs, type Drill } from './DrillTabs'
import { Trial, useTrial } from './Trial'
import { Arena, Practice, Lobby, Results, type Call } from './Combat'
import { Rasengan } from './Rasengan'
import { videoSupported } from './video'
import { Duel, initial, tokenFor } from './client'
import { askRoom, refusal } from './limit'
import { type Level } from './bot'
import { HandOutline } from './HandOutline'
import { Hand, labels, tips } from './signs'
import { chime, sound } from './audio'
import { startCamera, type Frame, type Tracking } from './vision'
import { preloadVision } from './vision/assets'
import { cameraProblem, lightTips } from './vision/help'
import './style.css'
import './battle.css'

const params = new URLSearchParams(location.search)
const invitation = params.get('room')?.trim().toUpperCase() || ''
// A link for visitors without a webcam or a friend. An invitation comes first.
const demoLink = !invitation && params.has('demo')
if (import.meta.env.DEV && params.has('sim')) sessionStorage.setItem('sim', params.get('sim')!)
const sim = import.meta.env.DEV && sessionStorage.getItem('sim') === '1'
const drills: Sign[][] = [
  ['palm', 'fist', 'peace'],
  ['peace', 'palm', 'fist'],
  ['palm', '67'],
  ['fist', 'peace', 'palm', 'fist'],
  ['peace', '67'],
]
const sixOnly: Sign[] = ['67']
type Mode = 'home' | 'setup' | 'online' | 'practice'
const media = matchMedia('(prefers-reduced-motion: reduce)')

function InviteCheck({
  room,
  confirm,
  fightBot,
}: {
  room: string
  confirm: (room: string) => void
  fightBot: () => void
}) {
  const [attempt, setAttempt] = useState(0)
  const [failure, setFailure] = useState<{ title: string; message: string; limit?: boolean }>()
  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 7000)
    let active = true
    async function check() {
      try {
        const response = await askRoom(room, controller.signal)
        const refused = await refusal(response.clone())
        if (refused) {
          if (active)
            setFailure({
              title: refused.limit ? 'Friend duels are full today' : 'Game server busy',
              ...refused,
            })
          return
        }
        const data = await response.json()
        if (!active) return
        if (response.status === 200 && data?.available === true) return confirm(room)
        if (response.status === 404 || response.status === 409) {
          const event = data?.events?.[0]
          setFailure({
            title: response.status === 409 ? 'Room full' : 'Room unavailable',
            message:
              event?.type === 'error' && typeof event.message === 'string'
                ? event.message
                : 'Ask your friend for a new invite.',
          })
          return
        }
        throw new Error()
      } catch {
        if (active)
          setFailure({
            title: 'Can’t check invite',
            message: 'Check your connection and try again.',
          })
      } finally {
        window.clearTimeout(timer)
      }
    }
    void check()
    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [room, confirm, attempt])
  return (
    <section className="center">
      <div className="eyebrow">Private duel</div>
      <h2 role="status">{failure?.title ?? 'Checking invite…'}</h2>
      {failure && (
        <>
          <p role="alert">{failure.message}</p>
          <button
            className="cta"
            onClick={() => {
              setFailure(undefined)
              setAttempt((n) => n + 1)
            }}
          >
            Try again
          </button>
          {failure.limit && (
            <button className="cta alt" onClick={fightBot}>
              Fight a bot
            </button>
          )}
        </>
      )}
    </section>
  )
}

function App() {
  const [mode, setMode] = useState<Mode>(invitation ? 'setup' : 'home')
  const [room, setRoom] = useState(invitation)
  const [confirmedRoom, setConfirmedRoom] = useState('')
  const [name, setName] = useState(sessionStorage.getItem('player') ?? '')
  const [connection, setConnection] = useState(initial)
  const { match, seat, status, rtt, error, offset } = connection
  const [solo, setSolo] = useState(false)
  const [level, setLevel] = useState<Level>()
  const [modal, setModal] = useState<'help' | 'settings' | 'demo' | null>(demoLink ? 'demo' : null)
  const [mute, setMute] = useState(localStorage.getItem('mute') === 'true')
  const [reduced, setReduced] = useState(localStorage.getItem('motion') === 'true' || media.matches)
  const [shake, setShake] = useState(localStorage.getItem('shake') !== 'false')
  const [outline, setOutline] = useState(localStorage.getItem('outline') !== 'false')
  const [share, setShare] = useState(localStorage.getItem('video') !== 'false')
  const [hidden, setHidden] = useState(document.hidden)
  const [camera, setCamera] = useState<'off' | 'loading' | 'downloading' | 'ready' | 'failed'>(
    sim ? 'ready' : 'off',
  )
  const [problem, setProblem] = useState('')
  const [frame, setFrame] = useState<Frame>()
  const [own, setOwn] = useState<MediaStream>()
  const [calibrated, calibrate] = useState(sim)
  const [lesson, setLesson] = useState<Sign>('palm')
  const [learned, setLearned] = useState<Sign[]>([])
  const [round, setRound] = useState(0)
  const [index, setIndex] = useState(0)
  const [alt, setAlt] = useState(0)
  const [drill, setDrill] = useState<Drill>('combos')
  const drill67 = solo && drill === '67'
  const rasengan = mode === 'practice' && drill === 'rasengan'
  const onTrial = mode === 'practice' && drill === 'trial'
  const trial = useTrial(onTrial, camera !== 'ready' ? 'camera' : modal ? 'menu' : undefined)
  const combo: Sign[] = drill67 ? sixOnly : drills[round % drills.length]
  const tracking = useRef<Tracking>('hands')
  const outlined = useRef(outline)
  outlined.current = outline && !rasengan
  const video = useRef<HTMLVideoElement>(null)
  const session = useRef<AbortController | null>(null)
  const duel = useRef<Duel | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const activate = useRef((_: Sign) => {})
  const cast = useRef((_: Sign) => {})
  const resume = Boolean(room && tokenFor(room))
  const inRoom = mode === 'online'
  const setup = mode === 'setup'
  const checkingInvite =
    (import.meta.env.VITE_ROOM_HTTP === '1' || import.meta.env.MODE === 'cloudflare') &&
    setup &&
    !!room &&
    !resume &&
    confirmedRoom !== room
  useEffect(() => {
    if (setup && !checkingInvite && !sim) preloadVision()
  }, [setup, checkingInvite])
  const ended = error || match?.phase === 'left'
  useEffect(() => {
    if (ended) session.current?.abort()
  }, [ended])
  const vote =
    match?.phase === 'lobby' ? 'ready' : match?.phase === 'results' ? 'rematch' : undefined
  const voted = vote && match?.players[seat]?.[vote]
  useEffect(() => {
    if (camera === 'failed' && vote && voted) duel.current?.send({ type: vote, value: false })
  }, [camera, vote, voted])
  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  const away = !!modal || hidden || camera !== 'ready'
  useEffect(() => duel.current?.pause(away), [away])
  function close() {
    // Reloading or sharing the page afterwards gives the normal home screen.
    if (modal === 'demo' && demoLink) history.replaceState(null, '', '/')
    setModal(null)
  }
  useEffect(() => {
    if (modal) dialog.current?.showModal()
    else dialog.current?.close()
  }, [modal])
  useEffect(() => {
    if (mode !== 'practice' || index !== combo.length) return
    const timer = setTimeout(() => {
      setIndex(0)
      setRound((n) => n + 1)
    }, 2400)
    return () => clearTimeout(timer)
  }, [mode, index, combo])
  activate.current = (sign) => {
    if (modal || ended) return
    if (setup) {
      if (sign === 'palm') calibrate(true)
      if (!learned.includes(sign)) {
        chime()
        setLearned([...learned, sign])
      }
    } else if (rasengan) {
      if (sim) cast.current(sign)
    } else if (onTrial) {
      trial.play(sign)
    } else if (mode === 'practice') {
      const fallback = combo[index] === '67' && sign === alternative[alt]
      if (fallback && alt + 1 < alternative.length) {
        setAlt(alt + 1)
        chime(alt + 1)
      } else if (sign === combo[index] || fallback) {
        setAlt(0)
        setIndex(index + 1)
      }
    } else if (inRoom) duel.current?.play(sign)
  }
  useEffect(() => {
    if (!import.meta.env.DEV || !sim) return
    function press(e: KeyboardEvent) {
      const sign = signs[Number(e.key) - 1]
      if (sign && !e.repeat && !(e.target instanceof HTMLInputElement)) activate.current(sign)
    }
    window.addEventListener('keydown', press)
    return () => window.removeEventListener('keydown', press)
  }, [])
  function fail(message: string) {
    setProblem(message)
    calibrate(false)
    setCamera('failed')
    setFrame(undefined)
  }
  async function enable() {
    if (checkingInvite) return
    session.current?.abort()
    const controller = (session.current = new AbortController())
    setCamera('loading')
    try {
      await startCamera(
        video.current!,
        (f) => {
          if (f.error) return fail(f.error)
          setCamera('ready')
          setFrame(f)
          if (f.activated) activate.current(f.activated)
        },
        controller.signal,
        () => tracking.current,
        () => outlined.current,
        () => trial.turn() ?? duel.current?.battleTurn,
        setCamera,
        (track) => {
          setOwn(track ? new MediaStream([track]) : undefined)
          duel.current?.video.setTrack(track, video.current!)
        },
      )
    } catch (e) {
      if (controller.signal.aborted) return
      fail(cameraProblem(e as Error))
    }
  }
  function shareVideo(value: boolean) {
    localStorage.setItem('video', String(value))
    setShare(value)
    duel.current?.video.want(value)
  }
  function changeLevel(next: Level) {
    setLevel(next)
    duel.current?.setLevel(next)
  }
  // Keep the camera running while the player sets up a duel with a friend.
  function inviteFriend() {
    duel.current?.stop()
    duel.current = null
    setLevel(undefined)
    setMode('setup')
  }
  function home() {
    duel.current?.stop()
    duel.current = null
    session.current?.abort()
    setMode('home')
    setLevel(undefined)
    setRoom('')
    setFrame(undefined)
    setConnection(initial)
    setLearned([])
    calibrate(sim)
    setCamera(sim ? 'ready' : 'off')
    setLesson('palm')
    setDrill('combos')
    setAlt(0)
    setRound(0)
    setIndex(0)
    history.replaceState(null, '', '/')
  }
  function fightBot() {
    home()
    setSolo(false)
    setLevel('medium')
    setMode('setup')
  }
  function enter(code: string) {
    sound(!mute)
    if (solo) {
      setMode('practice')
      return
    }
    if (!level) sessionStorage.setItem('player', name.trim())
    duel.current?.stop()
    setConnection(initial)
    duel.current = new Duel(name.trim() || 'Player', code, setConnection, level)
    duel.current.video.setTrack(own?.getVideoTracks()[0] ?? null, video.current!)
    if (videoSupported && share && !level && !sim) duel.current.video.want(true)
    setMode('online')
  }
  function toggle() {
    localStorage.setItem('mute', String(!mute))
    setMute(!mute)
    sound(mute)
    if (mute) chime()
  }
  const expected = onTrial
    ? trial.expected
    : mode === 'practice'
      ? rasengan
        ? undefined
        : combo[index]
      : match?.phase === 'battle'
        ? match.sequence[match.players[seat]!.progress]
        : undefined
  const guide = expected === '67' || (setup && lesson === '67' && calibrated)
  tracking.current = rasengan
    ? 'palm'
    : guide
      ? 'motion'
      : (setup && lesson === '67') ||
          onTrial ||
          (mode === 'practice' && combo.includes('67')) ||
          match?.sequence.includes('67')
        ? 'warm'
        : 'hands'
  // Camera feedback must not give away a sign the player has to remember.
  const recall = match?.mode === 'memory' && match.phase === 'battle'
  const sharing = connection.video !== 'off'
  // Say why nothing is being recognized, if the cause is known.
  const trouble =
    !frame || frame.candidate
      ? undefined
      : frame.light && !frame.hands
        ? lightTips[frame.light]
        : frame.slow
          ? 'Tracking is slow. Close other tabs and apps' + (sharing ? ' or turn off video' : '')
          : undefined
  const signHint = recall
    ? frame?.candidate === expected
      ? frame?.hint
      : 'What comes next?'
    : guide && frame && frame.hands === 1 && !frame.candidate
      ? 'Show both hands, palms up'
      : expected && frame?.candidate && expected !== frame.candidate && expected !== '67'
        ? 'Try ' + labels[expected].toLowerCase() + ' next'
        : frame?.hint
  const hint = trouble ?? signHint
  const call: Call = {
    status: connection.video,
    own,
    rival: connection.rival,
    toggle: () => shareVideo(!sharing),
    retry: () => duel.current?.video.retry(),
  }
  const faceToFace = videoSupported && !solo && !level
  const onlineBattle = inRoom && match && !['lobby', 'results', 'left'].includes(match.phase)
  const showCamera =
    mode !== 'home' &&
    !checkingInvite &&
    !ended &&
    (setup ||
      mode === 'practice' ||
      onlineBattle ||
      camera === 'failed' ||
      camera === 'downloading')
  return (
    <div
      className={
        'app ' +
        mode +
        '-screen' +
        (reduced ? ' reduced' : '') +
        (shake && !reduced ? ' shake' : '')
      }
      data-phase={match?.phase}
    >
      <header>
        {mode === 'home' ? (
          <div className="brand">
            <img src="/star.svg" alt="" />
            Hand sign duels
          </div>
        ) : (
          <button className="link back" onClick={home}>
            <ArrowLeft />
            {inRoom && !level ? 'Leave room' : 'Back'}
          </button>
        )}
        <div className="tools">
          {inRoom && !ended && !sim && !showCamera && camera === 'ready' && (
            <span
              className="camActive"
              title="Local camera active"
              aria-label="Local camera active"
            >
              <Camera />
            </span>
          )}
          {inRoom && !ended && sharing && (
            <button
              className="icon sharing"
              aria-label="Stop sharing video"
              title="Stop sharing video"
              onClick={call.toggle}
            >
              <VideoOff />
            </button>
          )}
          {inRoom && !ended && !level && (
            <span className="status">
              <Wifi />
              {status === 'Online' ? rtt + ' ms' : status}
            </span>
          )}
          {mode !== 'home' && (
            <button className="icon" aria-label="How to play" onClick={() => setModal('help')}>
              <CircleHelp />
            </button>
          )}
          <button
            className="icon"
            aria-label={mute ? 'Enable sound' : 'Mute sound'}
            onClick={toggle}
          >
            {mute ? <VolumeX /> : <Volume2 />}
          </button>
          <button className="icon" aria-label="Settings" onClick={() => setModal('settings')}>
            <Settings2 />
          </button>
        </div>
      </header>
      {mode === 'home' && (
        <Home
          start={(kind) => {
            setSolo(kind !== 'friend' && kind !== 'bot')
            if (kind === 'rasengan' || kind === 'trial') setDrill(kind)
            setLevel(kind === 'bot' ? 'medium' : undefined)
            setMode('setup')
            sound(!mute)
          }}
          help={() => setModal('help')}
          demo={() => {
            sound(!mute)
            setModal('demo')
          }}
        />
      )}
      <div className={setup ? 'setupGrid' : mode === 'practice' ? 'drillGrid' : 'liveGrid'}>
        {checkingInvite && (
          <InviteCheck room={room} confirm={setConfirmedRoom} fightBot={fightBot} />
        )}
        <section
          className={
            'camera' + (showCamera ? '' : ' hidden') + (camera === 'failed' ? ' failed' : '')
          }
        >
          <div className="feed">
            <video ref={video} muted playsInline />
            <div className="brackets" />
            {camera === 'ready' && (
              <HandOutline outline={frame?.outline} found={!!frame?.candidate} />
            )}
            {camera === 'off' && (
              <div className="camInfo">
                <Camera />
                <p>Frame your shoulders and hands</p>
              </div>
            )}
            {camera === 'downloading' && <div className="camInfo">Downloading hand tracking…</div>}
            {camera === 'loading' && <div className="camInfo">Starting camera…</div>}
            {sim && (
              <div className="camInfo">
                {!recall && (
                  <Hand sign={match?.sequence[match.players[seat]?.progress ?? 0] ?? lesson} />
                )}
                <small>Dev input • 1 2 3 4</small>
              </div>
            )}
            {camera === 'ready' && !sim && (
              <div className="track" data-testid="tracking">
                <i />
                {frame?.wrists ? 'Wrist tracking' : (frame?.hands ?? 0) + ' hands'} •{' '}
                {frame?.candidate ? labels[frame.candidate] : 'Scanning'}
              </div>
            )}
            {guide && !recall && camera === 'ready' && (
              <div className="beats" aria-label="Six Seven motion">
                <b className={frame?.progress && frame.candidate === '67' ? 'lit' : ''}>Start</b>
                <b className={frame?.candidate === '67' && frame.progress >= 2 / 3 ? 'lit' : ''}>
                  Swap
                </b>
                <b className={frame?.activated === '67' ? 'lit' : ''}>Back</b>
              </div>
            )}
            {frame && <div className="scan" style={{ width: frame.progress * 100 + '%' }} />}
          </div>
          {camera === 'failed' && <p role="alert">{problem}</p>}
          {!checkingInvite && (camera === 'off' || camera === 'failed') && (
            <button className="cta" onClick={enable}>
              <Camera />
              {camera === 'failed' ? 'Try again' : 'Enable camera'}
            </button>
          )}
          {camera === 'ready' && !sim && <p className="feedback">{hint ?? 'Show one open palm'}</p>}
          {setup && (
            <small className="privacy">
              <ShieldCheck />
              {faceToFace && share
                ? 'Only the player in your room sees your video. No sound. Never recorded.'
                : 'Video stays on your device. No microphone needed.'}
            </small>
          )}
        </section>
        {setup && !checkingInvite && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              enter(room)
            }}
          >
            <div className="eyebrow">
              {solo
                ? 'Practice mode'
                : level
                  ? 'Bot duel'
                  : room
                    ? 'Room • ' + room
                    : 'Private duel'}
            </div>
            <h2>Camera check</h2>
            {solo && <DrillTabs drill={drill} choose={setDrill} />}
            {!solo && !level && !resume && (
              <label>
                Player name
                <input
                  aria-label="Player name"
                  maxLength={16}
                  required
                  placeholder="Pick a nickname"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
            )}
            <p>
              {!calibrated
                ? 'Hold up one open palm to calibrate. Use either hand.'
                : resume
                  ? 'Rejoin soon. You have up to 10 minutes in the lobby or 45 seconds after the countdown starts.'
                  : 'Calibrated! Try any sign or jump in.'}
            </p>
            <div className="lessons">
              {signs.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={s === lesson ? 'chosen' : ''}
                  aria-pressed={s === lesson}
                  onClick={() => {
                    setLesson(s)
                    if (!drill67 && drill !== 'combos') return
                    setDrill(s === '67' ? '67' : 'combos')
                  }}
                >
                  <Hand sign={s} />
                  {labels[s]}
                  {learned.includes(s) && <CheckCircle2 />}
                </button>
              ))}
            </div>
            <p className="tip">{tips[lesson]}</p>
            {faceToFace && (
              <label className="shareVideo">
                <input
                  type="checkbox"
                  role="switch"
                  checked={share}
                  onChange={(e) => shareVideo(e.target.checked)}
                />
                <span>
                  <b>Play face to face</b>
                  {!share
                    ? 'You will both see characters instead.'
                    : room
                      ? 'Your friend will see you when you join.'
                      : 'Your friend will see you. So will anyone else who joins with your link.'}
                </span>
              </label>
            )}
            <button
              className="cta"
              disabled={
                camera !== 'ready' || !calibrated || (!solo && !level && !resume && !name.trim())
              }
            >
              {solo
                ? {
                    combos: 'Start practice',
                    67: 'Practice Six Seven',
                    rasengan: 'Start Rasengan',
                    trial: 'Open time trial',
                  }[drill]
                : level
                  ? 'Meet the bot'
                  : resume
                    ? 'Resume duel'
                    : room
                      ? 'Join room'
                      : 'Create room'}
            </button>
          </form>
        )}
        {mode === 'practice' && (
          <div className="drillPane">
            <DrillTabs
              drill={drill}
              choose={(next) => {
                setDrill(next)
                setIndex(0)
                setAlt(0)
                setRound(0)
              }}
            />
            {(drill === 'combos' || drill === '67') && (
              <Practice combo={combo} index={index} round={round + 1} alt={alt} drill67={drill67} />
            )}
            {drill === 'rasengan' && (
              <Rasengan
                frame={frame}
                video={video}
                reduced={reduced}
                paused={!!modal}
                cast={cast}
              />
            )}
            {drill === 'trial' && <Trial trial={trial} />}
          </div>
        )}
        {inRoom &&
          (ended ? (
            <section className="center">
              <h2>Duel closed</h2>
              <p role="alert">
                {error ||
                  (level
                    ? 'The bot got tired of waiting.'
                    : 'Your friend left or the room expired.')}
              </p>
              {connection.limit && (
                <button className="cta" onClick={fightBot}>
                  Fight a bot
                </button>
              )}
              <button className={connection.limit ? 'cta alt' : 'cta'} onClick={home}>
                Back to menu
              </button>
            </section>
          ) : !match ? (
            <h2 className="center">{status}</h2>
          ) : match.phase === 'lobby' ? (
            <Lobby
              match={match}
              seat={seat}
              cameraReady={camera === 'ready'}
              bot={level && { level, change: changeLevel }}
              call={call}
              setMode={(value) => duel.current?.send({ type: 'mode', value })}
              ready={() =>
                duel.current?.send({ type: 'ready', value: !match.players[seat]?.ready })
              }
            />
          ) : match.phase === 'results' ? (
            <Results
              match={match}
              seat={seat}
              cameraReady={camera === 'ready'}
              bot={level && { level, change: changeLevel }}
              call={call}
              setMode={(value) => duel.current?.send({ type: 'mode', value })}
              rematch={() =>
                duel.current?.send({ type: 'rematch', value: !match.players[seat]?.rematch })
              }
              again={() => {
                if (level) return inviteFriend()
                setRoom('')
                enter('')
              }}
            />
          ) : (
            <Arena match={match} seat={seat} offset={offset} call={call} bot={!!level} />
          ))}
      </div>
      <dialog
        ref={dialog}
        onCancel={close}
        onClick={(e) => {
          // A demo opened from a link stays silent until the first click.
          if (modal === 'demo') sound(!mute)
          if (e.target === dialog.current) close()
        }}
      >
        <section>
          <button className="icon close" aria-label="Close" onClick={close}>
            <X />
          </button>
          {modal === 'demo' ? (
            <Demo />
          ) : modal === 'help' ? (
            <Tutorial />
          ) : (
            <>
              <h2>Settings</h2>
              <label>
                Sound effects
                <input type="checkbox" checked={!mute} onChange={toggle} />
              </label>
              <label>
                Reduce motion
                <input
                  type="checkbox"
                  checked={reduced}
                  onChange={() => {
                    localStorage.setItem('motion', String(!reduced))
                    setReduced(!reduced)
                  }}
                />
              </label>
              <label>
                Show hand outline
                <input
                  type="checkbox"
                  checked={outline}
                  onChange={() => {
                    localStorage.setItem('outline', String(!outline))
                    setOutline(!outline)
                  }}
                />
              </label>
              <label>
                Screen shake
                <input
                  type="checkbox"
                  checked={!reduced && shake}
                  disabled={reduced}
                  onChange={() => {
                    localStorage.setItem('shake', String(!shake))
                    setShake(!shake)
                  }}
                />
              </label>
            </>
          )}
          <button className="cta" onClick={close}>
            {modal === 'help' ? 'Got it' : 'Done'}
          </button>
          {modal === 'settings' && (
            <small className="buildId">
              Build {import.meta.env.BUILD_ID}
              {sharing && <> • Video {duel.current?.video.report}</>}
            </small>
          )}
        </section>
      </dialog>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)

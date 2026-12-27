import { useEffect, useRef, useState } from 'react'
import { RotateCcw, Timer, X } from 'lucide-react'
import type { Sign } from '../shared'
import { chime, fanfare } from './audio'
import { swapHint } from './Combat'
import { Sequence, labels, tips } from './signs'
import {
  advance,
  begin,
  chain,
  fastest,
  finish,
  readBests,
  routes,
  saveBests,
  seconds,
  splits,
  verdict,
  type Result,
  type Run,
} from './trialRules'
import './trial.css'

const reasons = {
  hidden: 'The page was hidden.',
  camera: 'The camera stopped.',
  menu: 'You opened a menu.',
}
type Reason = keyof typeof reasons
type State =
  | { phase: 'idle'; cancelled?: Reason }
  | { phase: 'count'; n: number }
  | { phase: 'running'; run: Run }
  | { phase: 'done'; result: Result }
const store = () => localStorage

export function useTrial(active: boolean, blocked: 'camera' | 'menu' | undefined) {
  const [state, setState] = useState<State>({ phase: 'idle' })
  const [bests, setBests] = useState(() => readBests(store))
  const [saved, setSaved] = useState(true)
  // Camera frames arrive between renders, so the ref is the source of truth.
  const live = useRef(state)
  const timer = useRef<number>(undefined)
  function set(next: State) {
    live.current = next
    setState(next)
  }
  function quit(cancelled?: Reason) {
    clearTimeout(timer.current)
    set({ phase: 'idle', cancelled })
  }
  function cancel(reason: Reason) {
    const { phase } = live.current
    if (phase === 'count' || phase === 'running') quit(reason)
  }
  function count(n: number) {
    chime(4 - n)
    if (!n) return set({ phase: 'running', run: begin(performance.now()) })
    set({ phase: 'count', n })
    timer.current = window.setTimeout(() => count(n - 1), 1000)
  }
  useEffect(() => {
    if (blocked) cancel(blocked)
  }, [blocked])
  useEffect(() => {
    if (!active) return
    const visibility = () => {
      if (document.hidden) cancel('hidden')
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      quit()
    }
  }, [active])
  return {
    state,
    bests,
    saved,
    blocked,
    expected: state.phase === 'running' ? chain[state.run.player.progress] : undefined,
    turn: () => (live.current.phase === 'running' ? live.current.run.turn : undefined),
    start() {
      clearTimeout(timer.current)
      if (!blocked) count(3)
    },
    quit: () => quit(),
    play(sign: Sign) {
      if (live.current.phase !== 'running') return
      const { run } = live.current
      const next = advance(run, sign, performance.now())
      if (next === run) return
      const known = fastest(bests, readBests(store))
      const result = finish(next, known)
      if (!result) {
        chime(next.player.progress + (next.player.alt ?? 0))
        return set({ phase: 'running', run: next })
      }
      set({ phase: 'done', result })
      const updated = result.best ? { ...known, [result.route]: result.time } : known
      setBests(updated)
      if (result.best) {
        fanfare(true)
        setSaved(saveBests(store, updated))
      } else chime(chain.length)
    },
  }
}

// Ticks alone, so the rest of the app does not render with the clock.
function Stopwatch({ start }: { start: number }) {
  const [now, set] = useState(() => performance.now())
  useEffect(() => {
    const timer = setInterval(() => set(performance.now()), 50)
    return () => clearInterval(timer)
  }, [])
  return seconds(Math.max(0, now - start))
}

export function Trial({ trial }: { trial: ReturnType<typeof useTrial> }) {
  const { state, bests } = trial
  const main = useRef<HTMLButtonElement>(null)
  const { phase } = state
  const run = phase === 'running' ? state.run : undefined
  const result = phase === 'done' ? state.result : undefined
  const cancelled = phase === 'idle' && state.cancelled
  const index = result ? chain.length : (run?.player.progress ?? 0)
  const times = result?.splits ?? splits(run?.marks ?? [])
  const next = chain[index]
  const title = result
    ? result.best
      ? 'New best!'
      : 'Finished!'
    : run
      ? 'Go!'
      : phase === 'count'
        ? 'Get ready'
        : cancelled
          ? 'Run cancelled'
          : 'Beat the clock'
  const detail = result
    ? verdict(result)
    : cancelled
      ? reasons[cancelled] + ' That run wasn’t saved.'
      : run
        ? next === '67'
          ? swapHint(run.player.alt ?? 0)
          : tips[next]
        : phase === 'count'
          ? 'Hold your first sign. It counts from Go.'
          : 'Make all six signs in order. The clock starts on Go.'
  // Announce each step, never the ticking clock.
  const announcement = result
    ? `${title} ${seconds(result.time)} seconds. ${detail}`
    : run
      ? (index ? '' : 'Go! ') + labels[next]
      : phase === 'count' || cancelled
        ? title + '. ' + detail
        : ''
  return (
    <section className="practice trial center" data-trial={phase}>
      <div className="eyebrow">Time trial • {chain.length} signs</div>
      <h2>{title}</h2>
      <div className={'trialClock ' + phase} role="timer" aria-label="Time">
        {phase === 'count' ? (
          <span key={state.n}>{state.n}</span>
        ) : (
          <>
            {run ? <Stopwatch key={run.turn} start={run.start} /> : seconds(result?.time ?? 0)}
            <small>s</small>
          </>
        )}
      </div>
      <Sequence combo={chain} index={index} />
      <ol className="splits" aria-label="Seconds per sign">
        {chain.map((sign, i) => (
          <li
            key={i} // Later signs stay hidden, for screen readers too.
            aria-label={
              times[i] ? labels[sign] + ' ' + seconds(times[i]) : `Sign ${i + 1} not done`
            }
          >
            {times[i] ? seconds(times[i]) : '–'}
          </li>
        ))}
      </ol>
      <p>{detail}</p>
      <p role="status" className="srOnly">
        {announcement}
      </p>
      <div className="trialControls">
        <button
          ref={main}
          className="cta"
          disabled={trial.blocked === 'camera'}
          onClick={trial.start}
        >
          {phase === 'idle' ? <Timer /> : <RotateCcw />}
          {phase === 'idle' ? 'Start' : 'Restart'}
        </button>
        {phase !== 'idle' && (
          <button
            className="cta alt"
            onClick={() => {
              trial.quit()
              main.current?.focus()
            }}
          >
            <X />
            Quit
          </button>
        )}
      </div>
      <dl className="bests">
        {routes.map((route) => (
          <div key={route} className={result?.best && result.route === route ? 'fresh' : ''}>
            <dt>{route === 'two' ? 'Two-hand' : 'One-hand'} best</dt>
            <dd data-testid={'best-' + route}>
              {bests[route] ? seconds(bests[route]) + ' s' : '—'}
            </dd>
          </div>
        ))}
      </dl>
      <small className="savedNote">
        {trial.saved
          ? 'Saved on this device only'
          : 'Couldn’t save. Kept until you close this page'}
      </small>
    </section>
  )
}

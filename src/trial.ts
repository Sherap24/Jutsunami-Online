import { advanceSign, type Fighter, type Sign } from '../shared'

// Repeats sit three signs apart, clear of the 900 ms same-sign cooldown. Palm
// comes last before Six Seven so neither route opens on a sign just used.
export const chain: Sign[] = ['fist', 'palm', 'peace', 'fist', 'palm', '67']

export const routes = ['two', 'one'] as const
export type Route = (typeof routes)[number]
export type Bests = Partial<Record<Route, number>> // milliseconds
export type Run = Readonly<{
  turn: string
  start: number // performance.now() at Go
  player: Pick<Fighter, 'progress' | 'alt'>
  marks: number[] // elapsed milliseconds as each chain sign completed
  route?: Route // set once, on the final sign
}>
export type Result = {
  time: number
  route: Route
  splits: number[]
  previous?: number
  best: boolean
}

let runs = 0
/** The vision gate drops holds and cooldowns when it sees a turn id it does not know. */
export const begin = (start: number): Run => ({
  turn: 'trial-' + ++runs,
  start,
  player: { progress: 0 },
  marks: [],
})

// Keep exactly the precision on screen, so splits and differences always add up.
const hundredths = (ms: number) => Math.max(10, Math.round(ms / 10) * 10)

/** Returns the same run when the sign does not count. */
export function advance(run: Run, sign: Sign, now: number): Run {
  const player = { ...run.player }
  if (run.route || !advanceSign(chain, player, sign)) return run
  if (player.progress === run.player.progress) return { ...run, player }
  const marks = [...run.marks, hundredths(now - run.start)]
  if (player.progress < chain.length) return { ...run, player, marks }
  return { ...run, player, marks, route: sign === '67' ? 'two' : 'one' }
}

export const splits = (marks: number[]) => marks.map((mark, i) => mark - (marks[i - 1] ?? 0))

export function finish(run: Run, bests: Bests): Result | undefined {
  if (!run.route) return
  const time = run.marks.at(-1)!
  const previous = bests[run.route]
  return {
    time,
    route: run.route,
    splits: splits(run.marks),
    previous,
    best: previous === undefined || time < previous,
  }
}

export const seconds = (ms: number) => (ms / 1000).toFixed(2)

export function verdict({ time, previous, route }: Result) {
  if (previous === undefined) return `First ${route}-hand time set.`
  if (time === previous) return 'You matched your best exactly.'
  return time < previous
    ? `${seconds(previous - time)} s faster than your old best.`
    : `${seconds(time - previous)} s behind your best.`
}

// A different chain is a different race, so it gets its own record.
export const storageKey = 'trial-best:' + chain.join('-')
type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Pass a getter: merely reading window.localStorage can throw when it is blocked. */
export function readBests(store: () => Store): Bests {
  const bests: Bests = {}
  try {
    const saved = JSON.parse(store().getItem(storageKey) ?? '{}')
    for (const route of routes) {
      const time = saved?.[route]
      if (Number.isFinite(time) && time > 0) bests[route] = time
    }
  } catch {
    // Blocked or damaged storage counts as no record.
  }
  return bests
}
export function saveBests(store: () => Store, bests: Bests) {
  try {
    store().setItem(storageKey, JSON.stringify(bests))
    return true
  } catch {
    return false
  }
}
/** Another tab may have saved a faster time, or storage may have failed here. */
export function fastest(a: Bests, b: Bests): Bests {
  const bests: Bests = {}
  for (const route of routes) {
    const time = Math.min(a[route] ?? Infinity, b[route] ?? Infinity)
    if (time !== Infinity) bests[route] = time
  }
  return bests
}

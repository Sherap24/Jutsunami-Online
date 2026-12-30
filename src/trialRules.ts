import { advanceSign, type Sign } from '../shared'

// Repeats sit three signs apart, clear of the 900 ms same-sign cooldown.
export const chain: Sign[] = ['fist', 'palm', 'peace', 'fist', 'palm', 'peace']

export type Run = Readonly<{
  turn: string
  start: number // performance.now() at Go
  progress: number
  marks: number[] // elapsed milliseconds as each chain sign completed
}>
export type Result = {
  time: number
  splits: number[]
  previous?: number
  best: boolean
}

let runs = 0
/** The vision gate drops holds and cooldowns when it sees a turn id it does not know. */
export const begin = (start: number): Run => ({
  turn: 'trial-' + ++runs,
  start,
  progress: 0,
  marks: [],
})

// Keep exactly the precision on screen, so splits and differences always add up.
const hundredths = (ms: number) => Math.max(10, Math.round(ms / 10) * 10)

/** Returns the same run when the sign does not count. */
export function advance(run: Run, sign: Sign, now: number): Run {
  const player = { progress: run.progress }
  if (!advanceSign(chain, player, sign)) return run
  return { ...run, ...player, marks: [...run.marks, hundredths(now - run.start)] }
}

export const splits = (marks: number[]) => marks.map((mark, i) => mark - (marks[i - 1] ?? 0))

export function finish(run: Run, previous?: number): Result | undefined {
  if (run.progress < chain.length) return
  const time = run.marks.at(-1)!
  return {
    time,
    splits: splits(run.marks),
    previous,
    best: previous === undefined || time < previous,
  }
}

export const seconds = (ms: number) => (ms / 1000).toFixed(2)

export function verdict({ time, previous }: Result) {
  if (previous === undefined) return 'First time set.'
  if (time === previous) return 'You matched your best exactly.'
  return time < previous
    ? `${seconds(previous - time)} s faster than your old best.`
    : `${seconds(time - previous)} s behind your best.`
}

// A different chain is a different race, so it gets its own record.
export const storageKey = 'trial-best:' + chain.join('-')
type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Pass a getter: merely reading window.localStorage can throw when it is blocked. */
export function readBest(store: () => Store): number | undefined {
  try {
    const time = JSON.parse(store().getItem(storageKey) ?? 'null')
    if (Number.isFinite(time) && time > 0) return time
  } catch {
    // Blocked or damaged storage counts as no record.
  }
}
export function saveBest(store: () => Store, best: number) {
  try {
    store().setItem(storageKey, JSON.stringify(best))
    return true
  } catch {
    return false
  }
}
/** Another tab may have saved a faster time, or storage may have failed here. */
export function fastest(a?: number, b?: number) {
  const time = Math.min(a ?? Infinity, b ?? Infinity)
  return time === Infinity ? undefined : time
}

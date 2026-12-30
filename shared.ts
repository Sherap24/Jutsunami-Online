export const signs = ['palm', 'fist', 'peace', '67'] as const
export type Sign = (typeof signs)[number]
export const alternative: Sign[] = ['peace', 'fist', 'peace']
export const cutaways = ['Alien Pickup', 'Touch Grass', 'Talent Show'] as const
export type Cutaway = (typeof cutaways)[number]
export type AttackName = Cutaway | 'Aura Overload' | 'Six Seven'
export type Seat = 0 | 1
// Next reveals one sign at a time. Memory shows the combo only during the countdown.
export const modes = ['next', 'memory'] as const
export type Mode = (typeof modes)[number]
export type Fighter = {
  name: string
  online: boolean
  ready: boolean
  hp: number
  progress: number
  alt?: number
  hits: number
  fastest: number | null // milliseconds
  rematch: boolean
  video?: boolean // agreed to share live video
}
export type Match = {
  room: string
  phase: 'lobby' | 'countdown' | 'battle' | 'attack' | 'results' | 'paused' | 'left'
  players: [Fighter | null, Fighter | null]
  maxHp: number
  mode?: Mode // rooms saved by an older release have none, which means next
  round: number
  turn: string // unique per countdown, invalidate on pause
  sequence: Sign[]
  attack: AttackName
  until: number // epoch ms deadline, 0 if none
  winner: Seat | null // attacker during attack, victor during results
  damage: number // last hit
}
// Connection details for live video. The server passes them on and never stores them.
export type Signal = {
  id: string // one connection attempt
  backup?: boolean // this player cannot see the other directly
  description?: { type: 'offer' | 'answer'; sdp: string }
  candidates?: { candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null }[]
}
// Fits a video offer. Everything else a player sends is far smaller.
export const maxMessage = 16 * 1024
export type ClientEvent =
  | { type: 'create'; name: string }
  | { type: 'join'; name: string; room: string; token?: string }
  | { type: 'resume'; room: string; token: string }
  | { type: 'ready' | 'rematch'; value: boolean }
  | { type: 'mode'; value: Mode }
  | { type: 'video'; value: boolean }
  | { type: 'signal'; data: Signal }
  | { type: 'sign'; turn: string; index: number; signs: Sign[] }
  | { type: 'leave' }
  | { type: 'ping'; at?: number }
export type ServerEvent =
  | { type: 'welcome'; room: string; seat: Seat; token: string }
  | { type: 'state'; state: Match; now: number }
  | { type: 'error'; message: string; limit?: true } // limit: closed until 00:00 UTC
  | { type: 'signal'; data: Signal }
  | { type: 'pong'; at: number; now: number }
  | { type: 'pong'; at?: undefined }

// The longest turn is four inputs, including the one-handed Six Seven route.
export function readSigns(
  event: Record<string, unknown>,
): { index: number; signs: Sign[] } | undefined {
  // Also accept single inputs from older clients and the smoke script.
  const batch = event.signs === undefined ? [event.sign] : event.signs
  if (
    typeof event.index === 'number' &&
    Number.isInteger(event.index) &&
    event.index >= 0 &&
    typeof event.turn === 'string' &&
    Array.isArray(batch) &&
    batch.length > 0 &&
    event.index + batch.length <= 4 &&
    batch.every((s) => signs.includes(s))
  )
    return { index: event.index, signs: batch }
}

export const signIndex = (player: Fighter) => player.progress + (player.alt ?? 0)

// Only advance input progress. The server alone commits the hit.
export function advanceSign(
  sequence: Sign[],
  player: Pick<Fighter, 'progress' | 'alt'>,
  sign: Sign,
) {
  const expected = sequence[player.progress]
  if (sign !== expected) {
    const alt = player.alt ?? 0
    if (expected !== '67' || sign !== alternative[alt]) return false
    // The last alternative input advances progress instead of counting twice.
    if (alt + 1 < alternative.length) {
      player.alt = alt + 1
      return true
    }
  }
  player.progress++
  return true
}

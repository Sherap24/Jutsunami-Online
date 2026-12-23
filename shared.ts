export const signs = ['palm', 'fist', 'peace', '67'] as const
export type Sign = (typeof signs)[number]
export const alternative: Sign[] = ['peace', 'fist', 'peace']
export const cutaways = ['Alien Pickup', 'Touch Grass', 'Talent Show'] as const
export type Cutaway = (typeof cutaways)[number]
export type AttackName = Cutaway | 'Aura Overload' | 'Six Seven'
export type Seat = 0 | 1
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
}
export type Match = {
  room: string
  phase: 'lobby' | 'countdown' | 'battle' | 'attack' | 'results' | 'paused' | 'left'
  players: [Fighter | null, Fighter | null]
  maxHp: number
  round: number
  turn: string // unique per countdown, invalidate on pause
  sequence: Sign[]
  attack: AttackName
  until: number // epoch ms deadline, 0 if none
  winner: Seat | null // attacker during attack, victor during results
  damage: number // last hit
}
export type ClientEvent =
  | { type: 'create'; name: string }
  | { type: 'join'; name: string; room: string }
  | { type: 'resume'; room: string; token: string }
  | { type: 'ready' | 'rematch'; value: boolean }
  | { type: 'sign'; turn: string; index: number; sign: Sign }
  | { type: 'leave' }
  | { type: 'ping'; at: number }
export type ServerEvent =
  | { type: 'welcome'; room: string; seat: Seat; token: string }
  | { type: 'state'; state: Match; now: number }
  | { type: 'error'; message: string }
  | { type: 'pong'; at: number; now: number }

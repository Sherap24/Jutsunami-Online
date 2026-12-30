/**
 * Shares out the free plan's daily allowance, so no single network can use it up.
 *
 * A room pays one unit for each storage row it writes and a fifth for each message.
 * It takes units in blocks from the network that created it. The free plan allows
 * 100,000 rows a day, so one network can use at most about 15% of them.
 */
export const block = 50
export const blocksPerNetwork = 300
/**
 * Backup video for the whole day. Cloudflare counts 20 pictures as one request on
 * paid plans but does not say so for the free plan. These limits stay within half
 * of the daily 100,000 requests even if every picture counts as one.
 */
export const lease = { ms: 120_000, pictures: 2000 }
export const leasesPerDay = 25
export const leasesPerNetwork = 6

type Store = { get<T>(key: string): T | undefined; put(key: string, value: unknown): void }
type Day = {
  day: number
  salt: string
  leases: number
  networks: Record<string, { blocks: number; leases: number }>
}

/** One home or phone usually holds a whole /64 of IPv6 addresses. */
export function network(ip: string) {
  if (!ip.includes(':')) return ip
  const [head, tail] = ip.split('::').map((part) => part.split(':').filter(Boolean))
  const groups = tail
    ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail]
    : head
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':')
}

export class Allowance {
  constructor(private store: Store) {}

  /** A name for a network that cannot be traced back after the day's salt is gone. */
  async name(address: string, now: number) {
    const { salt } = this.today(now)
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + address))
    return Array.from(new Uint8Array(hash, 0, 8), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  takeBlock(name: string, now: number) {
    const day = this.today(now)
    const used = (day.networks[name] ??= { blocks: 0, leases: 0 })
    if (used.blocks >= blocksPerNetwork) return false
    used.blocks++
    this.store.put('day', day)
    return true
  }
  takeLease(name: string, now: number) {
    const day = this.today(now)
    const used = (day.networks[name] ??= { blocks: 0, leases: 0 })
    if (day.leases >= leasesPerDay || used.leases >= leasesPerNetwork) return false
    day.leases++
    used.leases++
    this.store.put('day', day)
    return true
  }
  // The free allowance resets at 00:00 UTC. Yesterday's names and salt go with it.
  private today(now: number): Day {
    const day = Math.floor(now / 86_400_000)
    const saved = this.store.get<Day>('day')
    if (saved?.day === day) return saved
    const fresh = { day, salt: crypto.randomUUID(), leases: 0, networks: {} }
    this.store.put('day', fresh)
    return fresh
  }
}

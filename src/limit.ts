/** Why the game server refused, in words for the player. */
export type Refusal = { message: string; limit: boolean }

/** The free hosting plan starts again at 00:00 UTC. Say when that is here. */
export function untilReset(message: string, now = Date.now()) {
  const reset = new Date((Math.floor(now / 86_400_000) + 1) * 86_400_000)
  const time = reset.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return message + ' They’re back at ' + time + '. You can still fight a bot.'
}

/** Reads a failed answer from /api/duel. */
export async function refusal(response: Response): Promise<Refusal | undefined> {
  if (response.status !== 429 && response.status !== 503) return
  const data = await response.json().catch(() => null)
  const event = data?.events?.[0]
  if (typeof event?.message === 'string')
    return {
      message: event.limit ? untilReset(event.message) : event.message,
      limit: !!event.limit,
    }
  // Cloudflare answers by itself, without our JSON, once the day's requests are gone.
  if (response.status === 429)
    return { message: untilReset('Friend duels have reached today’s limit.'), limit: true }
}

export const askRoom = (room: string, signal?: AbortSignal) =>
  fetch('/api/duel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: { type: 'check', room } }),
    signal,
    cache: 'no-store',
  })

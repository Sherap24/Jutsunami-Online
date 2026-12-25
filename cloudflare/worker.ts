import { DurableObject } from 'cloudflare:workers'
import { isRoomCode, roomCode } from '../server/rooms'
import { lightPing, lightPong, RoomHost, type Attachment } from './room'

interface Env {
  ROOMS: DurableObjectNamespace<DuelRoom>
  CREATES: RateLimit
  // Optional secrets. Without them, video works only where players can connect directly.
  TURN_KEY_ID?: string
  TURN_KEY_API_TOKEN?: string
}

const failure = (message: string, status: number) =>
  Response.json({ events: [{ type: 'error', message }] }, { status })

const HOUR = 3_600_000

export class DuelRoom extends DurableObject<Env> {
  private host: RoomHost
  private relay?: { at: number; servers: Promise<unknown> }
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // The runtime answers these without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(lightPing, lightPong))
    this.host = new RoomHost(
      ctx as unknown as ConstructorParameters<typeof RoomHost>[0],
      Date.now(),
    )
  }
  status() {
    return this.host.status(Date.now())
  }
  // Relay traffic is billed to the owner, so only seated players get credentials.
  async iceServers(token: unknown) {
    if (!this.host.seated(token)) return null
    const now = Date.now()
    if (!this.relay || now - this.relay.at > HOUR)
      this.relay = { at: now, servers: relayServers(this.env) }
    const servers = await this.relay.servers
    // Try again for the next request instead of remembering a failure.
    if (!servers) this.relay = undefined
    return JSON.stringify(servers ?? [])
  }
  fetch(request: Request) {
    const url = new URL(request.url)
    if (this.ctx.getWebSockets().length >= 8) return new Response('Room is busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({
      code: url.searchParams.get('room')!,
      create: url.searchParams.has('create'),
    } satisfies Attachment)
    return new Response(null, { status: 101, webSocket: client })
  }
  webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    this.host.message(socket, data, Date.now())
  }
  webSocketClose(socket: WebSocket) {
    this.host.closed(socket, Date.now())
    // Without this reply, the browser waits ten seconds before it reconnects.
    socket.close()
  }
  webSocketError(socket: WebSocket) {
    this.host.closed(socket, Date.now())
  }
  alarm() {
    this.host.alarm(Date.now())
  }
}

async function relayServers(env: Env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return
  try {
    const response = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: 4 * 3600 }),
        signal: AbortSignal.timeout(3000),
      },
    )
    if (!response.ok) throw new Error('status ' + response.status)
    return (await response.json<{ iceServers: unknown }>()).iceServers
  } catch (error) {
    console.error('Video relay unavailable:', error)
  }
}

// A browser cannot read a refused upgrade, so tell the player over a short-lived socket.
function refuse(message: string) {
  const { 0: client, 1: server } = new WebSocketPair()
  server.accept()
  server.send(JSON.stringify({ type: 'error', message }))
  server.close(1000)
  return new Response(null, { status: 101, webSocket: client })
}

async function connect(request: Request, env: Env, url: URL) {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('Expected a WebSocket', { status: 426 })
  if (request.headers.get('origin') !== url.origin)
    return new Response('Open this game directly.', { status: 403 })
  const room = url.searchParams.get('room')
  if (room !== null) {
    if (!isRoomCode(room)) return refuse('Room not found or expired.')
    return env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(
      new Request(url.origin + '/ws?room=' + room, request),
    )
  }
  const key = request.headers.get('cf-connecting-ip') ?? 'shared'
  if (!(await env.CREATES.limit({ key })).success)
    return refuse('Too many new rooms. Try again in a minute.')
  const code = roomCode(10)
  try {
    return await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(
      new Request(url.origin + '/ws?create&room=' + code, request),
    )
  } catch {
    return refuse('The game server is busy. Please try again later.')
  }
}

// The page asks whether an invite works before it asks for the camera.
async function check(request: Request, env: Env) {
  const input = await request
    .json<{ event?: { type?: string; room?: unknown } }>()
    .catch(() => null)
  const room = input?.event?.room
  if (input?.event?.type !== 'check') return failure('Unknown room command.', 400)
  const status = isRoomCode(room)
    ? await env.ROOMS.get(env.ROOMS.idFromName(room)).status()
    : 'missing'
  if (status === 'missing') return failure('Room not found or expired.', 404)
  if (status === 'full') return failure('This room is full.', 409)
  return Response.json({ available: true })
}

async function ice(request: Request, env: Env) {
  const input = await request.json<{ room?: unknown; token?: unknown }>().catch(() => null)
  const servers = isRoomCode(input?.room)
    ? await env.ROOMS.get(env.ROOMS.idFromName(input.room)).iceServers(input.token)
    : null
  if (servers === null) return failure('Join the room first.', 403)
  return Response.json({ iceServers: JSON.parse(servers) })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/ws') return connect(request, env, url)
    const answer = { '/api/duel': check, '/api/ice': ice }[url.pathname]
    if (answer && request.method === 'POST') {
      const response = await answer(request, env)
      response.headers.set('Cache-Control', 'no-store')
      return response
    }
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

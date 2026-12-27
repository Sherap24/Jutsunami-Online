import { DurableObject } from 'cloudflare:workers'
import { isRoomCode, roomCode } from '../server/rooms'
import { FaceHost, grantLease, type Socket as FaceSocket } from './face'
import { lightPing, lightPong, relayServers, RoomHost, type Attachment, type Relay } from './room'

interface Env extends Relay {
  ROOMS: DurableObjectNamespace<DuelRoom>
  FACES: DurableObjectNamespace<FaceRelay>
  LEASES: DurableObjectNamespace<VideoLeases>
  CREATES: RateLimit
}

const failure = (message: string, status: number) =>
  Response.json({ events: [{ type: 'error', message }] }, { status })

export class DuelRoom extends DurableObject<Env> {
  private host: RoomHost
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
  // Both players must have agreed to video before either gets the relay password.
  iceServers(token: unknown) {
    return this.host.agreed(token) ? JSON.stringify(relayServers(this.env)) : null
  }
  videoSeat(token: string) {
    return this.host.videoSeat(token)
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

/** The backup video route for one duel, apart from the room so pictures never delay signs. */
export class FaceRelay extends DurableObject<Env> {
  private host?: FaceHost
  fetch(request: Request) {
    if (this.ctx.getWebSockets().length >= 6) return new Response('Busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    // The room name travels with the socket, because this object may be unloaded.
    this.ctx.acceptWebSocket(server, [new URL(request.url).searchParams.get('room')!])
    return new Response(null, { status: 101, webSocket: client })
  }
  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    const [room] = this.ctx.getTags(socket)
    this.host ??= new FaceHost(
      () => this.ctx.getWebSockets() as unknown as FaceSocket[],
      async (token) => this.env.ROOMS.get(this.env.ROOMS.idFromName(room)).videoSeat(String(token)),
      async () => this.env.LEASES.get(this.env.LEASES.idFromName('all')).grant(),
    )
    await this.host.message(socket as unknown as FaceSocket, data, Date.now())
  }
  webSocketClose(socket: WebSocket) {
    this.host?.closed(socket as unknown as FaceSocket)
    socket.close()
  }
}
export class VideoLeases extends DurableObject<Env> {
  grant() {
    return grantLease(this.ctx.storage.kv, Date.now())
  }
}

async function face(request: Request, env: Env, url: URL) {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('Expected a WebSocket', { status: 426 })
  const room = url.searchParams.get('room')
  if (request.headers.get('origin') !== url.origin || !isRoomCode(room))
    return new Response('Open this game directly.', { status: 403 })
  const key = 'face:' + (request.headers.get('cf-connecting-ip') ?? 'shared')
  if (!(await env.CREATES.limit({ key })).success) return new Response('Busy', { status: 429 })
  return env.FACES.get(env.FACES.idFromName(room)).fetch(request)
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
  if (servers === null) return failure('Both players need video on first.', 403)
  return Response.json({ iceServers: JSON.parse(servers) })
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/ws') return connect(request, env, url)
    if (url.pathname === '/face') return face(request, env, url)
    const answer = { '/api/duel': check, '/api/ice': ice }[url.pathname]
    if (answer && request.method === 'POST') {
      const response = await answer(request, env)
      response.headers.set('Cache-Control', 'no-store')
      return response
    }
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

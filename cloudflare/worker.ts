import { DurableObject } from 'cloudflare:workers'
import { isRoomCode, roomCode } from '../server/rooms'
import type { ServerEvent } from '../shared'
import { Allowance, network } from './allowance'
import { FaceHost, type Socket as FaceSocket } from './face'
import {
  lightPing,
  lightPong,
  networkLimit,
  relayServers,
  RoomHost,
  type Attachment,
  type Relay,
} from './room'

interface Env extends Relay {
  ROOMS: DurableObjectNamespace<DuelRoom>
  FACES: DurableObjectNamespace<FaceRelay>
  LEASES: DurableObjectNamespace<VideoLeases>
  CREATES: RateLimit
  CALLS: RateLimit
  BACKUP_VIDEO?: string
}

const failure = (message: string, status: number, limit?: true) =>
  Response.json({ events: [{ type: 'error', message, limit }] }, { status })

const allowance = (env: Env) => env.LEASES.get(env.LEASES.idFromName('all'))
const address = (request: Request) => network(request.headers.get('cf-connecting-ip') ?? 'shared')
const allowed = async (limiter: RateLimit, key: string) => (await limiter.limit({ key })).success

const outOfDuels = 'Friend duels have reached today’s limit.'
/** Cloudflare names the free tier when its daily allowance is gone. */
function spent(error: unknown) {
  console.error(error)
  return /free tier|daily|quota/i.test(String(error))
}

/** Make space for a player by closing a connection that never took a seat. */
function crowded(ctx: DurableObjectState, limit: number) {
  // 1012 lets a player who was only slow try again.
  const sockets = ctx.getWebSockets()
  if (sockets.length < limit) return false
  const idle = sockets.find((socket) => socket.deserializeAttachment()?.seat === undefined)
  idle?.close(1012)
  return !idle
}

export class DuelRoom extends DurableObject<Env> {
  private host: RoomHost
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // The runtime answers these without waking the room.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(lightPing, lightPong))
    this.host = new RoomHost(
      ctx as unknown as ConstructorParameters<typeof RoomHost>[0],
      Date.now(),
      (payer) => allowance(env).block(payer),
    )
  }
  payer() {
    return this.host.account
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
    if (crowded(this.ctx, 8)) return new Response('Room is busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({
      code: url.searchParams.get('room')!,
      create: url.searchParams.has('create'),
      payer: url.searchParams.get('payer') ?? undefined,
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
    if (crowded(this.ctx, 6)) return new Response('Busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    // The room name travels with the socket, because this object may be unloaded.
    this.ctx.acceptWebSocket(server, [new URL(request.url).searchParams.get('room')!])
    return new Response(null, { status: 101, webSocket: client })
  }
  async webSocketMessage(socket: WebSocket, data: string | ArrayBuffer) {
    const [room] = this.ctx.getTags(socket)
    const duel = this.env.ROOMS.get(this.env.ROOMS.idFromName(room))
    this.host ??= new FaceHost(
      () => this.ctx.getWebSockets() as unknown as FaceSocket[],
      async (token) => duel.videoSeat(String(token)),
      async () => allowance(this.env).lease((await duel.payer()) ?? 'unknown'),
    )
    await this.host.message(socket as unknown as FaceSocket, data, Date.now())
  }
  webSocketClose(socket: WebSocket) {
    this.host?.closed(socket as unknown as FaceSocket)
    socket.close()
  }
}
/** One object for the whole site. Its name predates its wider job of sharing out the day. */
export class VideoLeases extends DurableObject<Env> {
  private day = new Allowance(this.ctx.storage.kv)
  /** The name a new room pays under, or null if this network has used its share. */
  async open(address: string) {
    const name = await this.day.name(address, Date.now())
    return this.day.takeBlock(name, Date.now()) ? name : null
  }
  block(payer: string) {
    return this.day.takeBlock(payer, Date.now())
  }
  lease(payer: string) {
    return this.day.takeLease(payer, Date.now())
  }
}

async function face(request: Request, env: Env, url: URL) {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('Expected a WebSocket', { status: 426 })
  const room = url.searchParams.get('room')
  if (request.headers.get('origin') !== url.origin || !isRoomCode(room))
    return new Response('Open this game directly.', { status: 403 })
  if (env.BACKUP_VIDEO === 'off') return hangUp()
  if (!(await allowed(env.CREATES, 'face:' + address(request))))
    return new Response('Busy', { status: 429 })
  return env.FACES.get(env.FACES.idFromName(room)).fetch(request)
}

// A browser cannot read a refused upgrade, so answer over a short-lived socket.
function hangUp(event?: ServerEvent) {
  const { 0: client, 1: server } = new WebSocketPair()
  server.accept()
  if (event) server.send(JSON.stringify(event))
  server.close(event ? 1000 : 1013)
  return new Response(null, { status: 101, webSocket: client })
}
const refuse = (message: string, limit?: true) => hangUp({ type: 'error', message, limit })

async function connect(request: Request, env: Env, url: URL) {
  if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket')
    return new Response('Expected a WebSocket', { status: 426 })
  if (request.headers.get('origin') !== url.origin)
    return new Response('Open this game directly.', { status: 403 })
  const room = url.searchParams.get('room')
  if (room !== null) {
    if (!isRoomCode(room)) return refuse('Room not found or expired.')
    // The browser retries both of these by itself.
    if (!(await allowed(env.CALLS, address(request)))) return new Response('Busy', { status: 429 })
    try {
      return await env.ROOMS.get(env.ROOMS.idFromName(room)).fetch(
        new Request(url.origin + '/ws?room=' + room, request),
      )
    } catch (error) {
      return spent(error) ? refuse(outOfDuels, true) : new Response('Busy', { status: 503 })
    }
  }
  if (!(await allowed(env.CREATES, address(request))))
    return refuse('Too many new rooms. Try again in a minute.')
  const code = roomCode(10)
  try {
    const payer = await allowance(env).open(address(request))
    if (!payer) return hangUp(networkLimit)
    return await env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(
      new Request(url.origin + '/ws?create&room=' + code + '&payer=' + payer, request),
    )
  } catch (error) {
    return spent(error)
      ? refuse(outOfDuels, true)
      : refuse('The game server is busy. Please try again later.')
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
      if (request.headers.get('origin') !== url.origin)
        return failure('Open this game directly.', 403)
      if (!(await allowed(env.CALLS, address(request))))
        return failure('Too many tries. Wait a minute, then try again.', 429)
      const response = await answer(request, env).catch((error) =>
        spent(error)
          ? failure(outOfDuels, 503, true)
          : failure('The game server is busy. Please try again later.', 503),
      )
      response.headers.set('Cache-Control', 'no-store')
      return response
    }
    return new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>

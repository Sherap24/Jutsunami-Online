import type { ClientEvent, Match, Seat, Signal } from '../shared'

// The Sites edition has no direct line between players to set up a call.
export const videoSupported =
  import.meta.env.VITE_ROOM_HTTP !== '1' && typeof RTCPeerConnection === 'function'

/** Off until this player agrees, then waiting until the rival does too. */
export type VideoStatus = 'off' | 'waiting' | 'connecting' | 'live' | 'failed'

const direct: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }]
const PATIENCE = 15_000
const ATTEMPTS = 3

/**
 * One silent video call with the rival, running only while both players agree.
 * The host always makes the offer. Every attempt has its own ID, so late
 * messages from an earlier attempt are ignored.
 */
export class LiveVideo {
  private wanted = false
  private seat: Seat = 0
  private track: MediaStreamTrack | null = null
  private pc?: RTCPeerConnection
  private sender?: RTCRtpSender
  private id = ''
  private running = false
  private attempts = 0
  private timer?: number
  private queue = Promise.resolve()
  private servers?: Promise<RTCIceServer[]>

  constructor(
    private send: (event: ClientEvent) => void,
    private update: (status: VideoStatus, rival?: MediaStream) => void,
    private credentials: () => { room: string; token: string } | undefined,
  ) {}

  want(value: boolean) {
    this.wanted = value
    // Stop sending pictures now, without waiting for the server.
    if (!value) this.hangUp()
    this.update(value ? 'waiting' : 'off')
    this.send({ type: 'video', value })
  }
  /** The server forgets consent when a connection drops. */
  welcome() {
    if (this.wanted) this.send({ type: 'video', value: true })
  }
  /** Camera recovery replaces the track. The call continues with the new one. */
  setTrack(track: MediaStreamTrack | null) {
    this.track = track
    void this.sender?.replaceTrack(track).catch(() => {})
  }
  sync(match: Match, seat: Seat) {
    this.seat = seat
    const agreed =
      this.wanted && match.phase !== 'left' && match.players.every((p) => p?.online && p.video)
    if (agreed === this.running) return
    this.hangUp()
    this.running = agreed
    if (agreed) this.start()
    else this.update(this.wanted ? 'waiting' : 'off')
  }
  signal({ id, description, candidates }: Signal) {
    if (!this.running) return
    if (this.seat === 1 && description?.type === 'offer') {
      this.drop()
      this.id = id
      this.update('connecting')
      this.watch()
      this.run(id, () => this.answer(id, description))
    } else if (id === this.id && description?.type === 'answer' && this.seat === 0) {
      this.run(id, () => this.pc?.setRemoteDescription(description))
    }
    if (candidates)
      this.run(id, async () => {
        for (const candidate of candidates) await this.pc?.addIceCandidate(candidate)
      })
  }
  close() {
    this.wanted = false
    this.hangUp()
    this.update('off')
  }

  private hangUp() {
    this.running = false
    this.attempts = 0
    this.drop()
  }
  private drop() {
    clearTimeout(this.timer)
    this.id = ''
    this.sender = undefined
    this.pc?.close()
    this.pc = undefined
  }
  private start() {
    this.drop()
    this.update('connecting')
    this.watch()
    if (this.seat === 1) return
    const id = (this.id = crypto.randomUUID())
    this.run(id, () => this.offer(id))
  }
  private watch() {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.retry(), PATIENCE)
  }
  private retry() {
    if (!this.running) return
    if (++this.attempts < ATTEMPTS) return this.start()
    this.drop()
    this.update('failed')
  }
  /** Steps run in order, and only while their attempt is the current one. */
  private run(id: string, step: () => Promise<unknown> | undefined) {
    this.queue = this.queue.then(async () => {
      if (id !== this.id) return
      try {
        await step()
      } catch {
        // The timer retries if this attempt never connects.
      }
    })
  }
  private async offer(id: string) {
    const pc = await this.connect(id)
    if (!pc) return
    this.sender = pc.addTransceiver(this.track ?? 'video', { direction: 'sendrecv' }).sender
    await pc.setLocalDescription()
    this.describe(id, pc)
  }
  private async answer(id: string, description: RTCSessionDescriptionInit) {
    const pc = await this.connect(id)
    if (!pc) return
    await pc.setRemoteDescription(description)
    const [transceiver] = pc.getTransceivers()
    if (id !== this.id || !transceiver) return
    transceiver.direction = 'sendrecv'
    this.sender = transceiver.sender
    await this.sender.replaceTrack(this.track)
    await pc.setLocalDescription()
    this.describe(id, pc)
  }
  private describe(id: string, pc: RTCPeerConnection) {
    if (id !== this.id || !pc.localDescription) return
    const { type, sdp } = pc.localDescription
    this.send({ type: 'signal', data: { id, description: { type: type as 'offer', sdp } } })
  }
  private async connect(id: string) {
    this.servers ??= this.iceServers()
    const iceServers = await this.servers
    if (id !== this.id) return
    const pc = (this.pc = new RTCPeerConnection({ iceServers }))
    // Group routes found together, so a burst stays under the message limit.
    let found: RTCIceCandidateInit[] = []
    pc.onicecandidate = ({ candidate }) => {
      if (!candidate) return
      if (!found.length)
        window.setTimeout(() => {
          if (id === this.id) this.send({ type: 'signal', data: { id, candidates: found } })
          found = []
        }, 150)
      found.push(candidate.toJSON())
    }
    let rival: MediaStream | undefined
    pc.ontrack = ({ track }) => {
      rival = new MediaStream([track])
    }
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return
      if (pc.connectionState === 'connected') {
        clearTimeout(this.timer)
        this.attempts = 0
        void this.limit()
        this.update('live', rival)
      } else if (pc.connectionState === 'disconnected') {
        // Often recovers by itself. The timer covers when it does not.
        this.update('connecting', rival)
        this.watch()
      } else if (pc.connectionState === 'failed') this.retry()
    }
    return pc
  }
  // Hand tracking needs the phone more than the picture does.
  private async limit() {
    const sender = this.sender
    if (!sender) return
    const parameters = sender.getParameters()
    if (!parameters.encodings?.length) return
    Object.assign(parameters.encodings[0], { maxBitrate: 600_000, maxFramerate: 20 })
    await sender.setParameters(parameters).catch(() => {})
  }
  private async iceServers() {
    try {
      const response = await fetch('/api/ice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.credentials()),
        signal: AbortSignal.timeout(4000),
      })
      const { iceServers } = await response.json()
      if (response.ok && iceServers.length) return iceServers as RTCIceServer[]
    } catch {
      // Local servers have no relay.
    }
    // Ask again next time, in case the relay was only briefly unavailable.
    this.servers = undefined
    return direct
  }
}

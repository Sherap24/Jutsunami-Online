import { Backup } from './backup'
import type { ClientEvent, Match, Seat, Signal } from '../shared'

// The Sites edition has no direct line between players to set up a call.
export const videoSupported =
  import.meta.env.VITE_ROOM_HTTP !== '1' && typeof RTCPeerConnection === 'function'

/** Off until this player agrees, then waiting until the rival does too. */
export type VideoStatus = 'off' | 'waiting' | 'connecting' | 'live' | 'failed'

const direct: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }]
const PATIENCE = 15_000
const ATTEMPTS = 3
// Only the Cloudflare edition has a backup route. It starts if a direct call takes this long.
const BACKUP = 4000
const backupSupported = import.meta.env.MODE === 'cloudflare'
/** The rival's picture: a direct call, or a canvas fed by the backup route. */
export type Rival = MediaStream | HTMLCanvasElement

/**
 * One silent video call with the rival, running only while both players agree.
 * The host always makes the offer. Every attempt has its own ID, so late
 * messages from an earlier attempt are ignored. If either player cannot see the
 * other, both also send pictures over the backup route until the call works.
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
  private camera?: HTMLVideoElement
  private direct?: MediaStream // set once pictures arrive
  private blocked = false // an attempt failed, so do not wait for the next one
  private needsBackup = false
  private rivalNeedsBackup = false
  private backup?: Backup
  private backupPicture?: HTMLCanvasElement
  private refused = false
  private gaveUp = false
  private backupTimer?: number
  private routes = new Set<string>()
  private servers?: Promise<RTCIceServer[]>

  constructor(
    private send: (event: ClientEvent) => void,
    private update: (status: VideoStatus, rival?: Rival) => void,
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
  setTrack(track: MediaStreamTrack | null, camera?: HTMLVideoElement) {
    this.track = track
    this.camera = camera
    void this.sender?.replaceTrack(track).catch(() => {})
  }
  /** Withdraw and give consent again, which restarts both players. */
  retry() {
    this.refused = false
    this.want(false)
    this.want(true)
  }
  /** For bug reports. Holds no addresses. */
  get report() {
    const route = this.direct ? 'direct' : this.backupPicture ? 'backup' : 'none'
    const found = [...this.routes].sort().join('+') || 'none'
    return [route, 'found ' + found, this.pc?.iceConnectionState ?? 'no call'].join(' • ')
  }
  sync(match: Match, seat: Seat) {
    this.seat = seat
    const agreed =
      this.wanted && match.phase !== 'left' && match.players.every((p) => p?.online && p.video)
    if (agreed === this.running) return
    this.hangUp()
    this.running = agreed
    this.refused = false
    if (agreed) this.start()
    else this.show()
  }
  signal({ id, description, candidates, backup }: Signal) {
    if (!this.running) return
    if (typeof backup === 'boolean') {
      this.rivalNeedsBackup = backup
      return this.route()
    }
    if (this.seat === 1 && description?.type === 'offer') {
      this.drop()
      this.id = id
      this.gaveUp = false
      this.show()
      this.watch()
      this.run(id, () => this.answer(id, description))
    } else if (id === this.id && description?.type === 'answer' && this.seat === 0) {
      this.run(id, () => this.pc?.setRemoteDescription(description))
    }
    if (candidates)
      this.run(id, async () => {
        // One route a browser cannot use must not lose the others.
        for (const candidate of candidates)
          await this.pc?.addIceCandidate(candidate).catch(() => {})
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
    this.gaveUp = false
    this.needsBackup = this.rivalNeedsBackup = false
    this.drop()
    clearTimeout(this.backupTimer)
    this.route()
  }
  /** Open or close the backup route, whichever the two players need now. */
  private route() {
    const seat = this.credentials()
    const open =
      backupSupported &&
      this.running &&
      !this.refused &&
      (this.needsBackup || this.rivalNeedsBackup)
    if (open && !this.backup && seat)
      this.backup = new Backup(
        seat,
        () => (this.track?.readyState === 'live' ? this.camera : undefined),
        (picture) => {
          this.backupPicture = picture
          this.show()
        },
        () => {
          this.refused = true
          this.route()
          this.show()
        },
      )
    else if (!open && this.backup) {
      this.backup.close()
      this.backup = undefined
      this.backupPicture = undefined
    }
  }
  private need(value: boolean) {
    clearTimeout(this.backupTimer)
    if (this.needsBackup === value) return
    this.needsBackup = value
    this.send({ type: 'signal', data: { id: '', backup: value } })
    this.route()
  }
  private show() {
    if (!this.running) return this.update(this.wanted ? 'waiting' : 'off')
    const rival = this.direct ?? this.backupPicture
    if (rival) this.update('live', rival)
    else this.update(this.gaveUp && !this.backup ? 'failed' : 'connecting')
  }
  private drop() {
    clearTimeout(this.timer)
    this.id = ''
    this.direct = undefined
    // A closed call can leave its last step unfinished forever.
    this.queue = Promise.resolve()
    this.sender = undefined
    this.pc?.close()
    this.pc = undefined
  }
  private start() {
    this.drop()
    this.show()
    this.watch()
    if (this.seat === 1) return
    const id = (this.id = crypto.randomUUID())
    this.run(id, () => this.offer(id))
  }
  private watch() {
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => this.again(), PATIENCE)
    clearTimeout(this.backupTimer)
    this.backupTimer = window.setTimeout(() => this.need(true), this.blocked ? 0 : BACKUP)
  }
  private again() {
    if (!this.running) return
    this.blocked = true
    if (++this.attempts < ATTEMPTS) return this.start()
    this.drop()
    this.gaveUp = true
    this.show()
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
      if (candidate.type) this.routes.add(candidate.type)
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
        void this.confirm(pc, () => rival)
      } else if (pc.connectionState === 'disconnected') {
        // Often recovers by itself. The timers cover when it does not.
        this.direct = undefined
        this.show()
        this.watch()
      } else if (pc.connectionState === 'failed') this.again()
    }
    return pc
  }
  /** A call can connect without pictures. Count it as working once one arrives. */
  private async confirm(pc: RTCPeerConnection, rival: () => MediaStream | undefined) {
    while (pc === this.pc && pc.connectionState === 'connected') {
      const stats = await pc.getStats().catch(() => undefined)
      let pictures = 0
      stats?.forEach((entry) => {
        if (entry.type === 'inbound-rtp')
          pictures += entry.framesDecoded || entry.framesReceived || 0
      })
      const stream = rival()
      if (pictures && stream && pc === this.pc) {
        this.direct = stream
        this.blocked = false
        this.need(false)
        return this.show()
      }
      await new Promise((done) => setTimeout(done, 300))
    }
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
      if (response.ok && iceServers.length) return [...direct, ...iceServers]
    } catch {
      // Local servers have no relay.
    }
    // Ask again next time, in case the relay was only briefly unavailable.
    this.servers = undefined
    return direct
  }
}

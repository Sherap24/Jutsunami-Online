const perSecond = 8
const longSide = 240
// About one second of pictures may be on the way before the sender waits.
const maxBehind = 8

/**
 * Sends small pictures through the game's own server when a direct call is blocked.
 * Each message starts with two counters: the last picture sent, and the last one
 * received. The sender uses them to skip pictures on a slow connection.
 */
export class Backup {
  private ws!: WebSocket
  private timer: number
  private retry?: number
  private closed = false
  private ready = false
  private losses = 0
  private sent = 0
  private confirmed = 0
  private received = 0
  private lastSend = 0
  private lastPicture = 0
  private encoding = false
  private decoding = false
  private outgoing = document.createElement('canvas')
  private incoming = document.createElement('canvas')

  constructor(
    private seat: { room: string; token: string },
    private camera: () => HTMLVideoElement | undefined,
    /** A picture arrived, or none has for a while. */
    private onPicture: (canvas: HTMLCanvasElement | undefined) => void,
    private onRefused: () => void,
  ) {
    this.connect()
    this.timer = window.setInterval(() => this.tick(), 1000 / perSecond)
  }
  close() {
    this.closed = true
    clearInterval(this.timer)
    clearTimeout(this.retry)
    this.ws.close()
  }

  private connect() {
    const ws = (this.ws = new WebSocket(
      (location.protocol === 'https:' ? 'wss://' : 'ws://') +
        location.host +
        '/face?room=' +
        this.seat.room,
    ))
    ws.binaryType = 'arraybuffer'
    ws.onopen = () => ws.send(this.seat.token)
    ws.onmessage = ({ data }) => {
      if (data === 'ready') this.ready = true
      else if (!this.closed && data instanceof ArrayBuffer) void this.show(new Uint8Array(data))
    }
    ws.onclose = ({ code }) => {
      this.ready = false
      if (this.closed) return
      if (code === 1008 || code === 1013 || ++this.losses > 5) {
        this.close()
        return this.onRefused()
      }
      this.retry = window.setTimeout(() => this.connect(), 1000)
    }
  }
  private tick() {
    const now = performance.now()
    if (this.lastPicture && now - this.lastPicture > 4000) {
      this.lastPicture = 0
      this.onPicture(undefined)
    }
    if (!this.ready || document.hidden) return
    const camera = this.camera()
    const behind = (this.sent - this.confirmed) & 255
    if (
      camera &&
      camera.readyState >= 2 &&
      camera.videoWidth &&
      behind < maxBehind &&
      this.ws.bufferedAmount < 16_384
    ) {
      if (!this.encoding) this.capture(camera)
    } else if (now - this.lastSend > 1000 && !this.ws.bufferedAmount) this.send()
  }
  private capture(camera: HTMLVideoElement) {
    const { videoWidth: width, videoHeight: height } = camera
    const scale = longSide / Math.max(width, height)
    const canvas = this.outgoing
    if (
      canvas.width !== Math.round(width * scale) ||
      canvas.height !== Math.round(height * scale)
    ) {
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
    }
    canvas.getContext('2d')!.drawImage(camera, 0, 0, canvas.width, canvas.height)
    this.encoding = true
    canvas.toBlob(
      async (blob) => {
        const picture = await blob?.arrayBuffer().catch(() => undefined)
        this.encoding = false
        if (!picture || this.closed) return
        this.sent = (this.sent + 1) & 255
        this.send(new Uint8Array(picture))
      },
      'image/jpeg',
      0.5,
    )
  }
  private send(picture = new Uint8Array()) {
    if (!this.ready || this.ws.readyState !== WebSocket.OPEN) return
    const message = new Uint8Array(picture.length + 2)
    message[0] = this.sent
    message[1] = this.received
    message.set(picture, 2)
    this.ws.send(message)
    this.lastSend = performance.now()
  }
  private async show(message: Uint8Array<ArrayBuffer>) {
    this.received = message[0]
    this.confirmed = message[1]
    // Skip a picture that arrives while another is being drawn.
    if (message.length <= 2 || this.decoding) return
    this.decoding = true
    try {
      const picture = await createImageBitmap(
        new Blob([message.subarray(2)], { type: 'image/jpeg' }),
      )
      const canvas = this.incoming
      if (canvas.width !== picture.width || canvas.height !== picture.height) {
        canvas.width = picture.width
        canvas.height = picture.height
      }
      canvas.getContext('2d')!.drawImage(picture, 0, 0)
      picture.close()
      if (this.closed) return
      this.losses = 0
      const first = !this.lastPicture
      this.lastPicture = performance.now()
      if (first) this.onPicture(canvas)
    } catch {
      // A damaged picture is replaced by the next one.
    } finally {
      this.decoding = false
    }
  }
}

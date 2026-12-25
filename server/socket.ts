import type { Server } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { Rooms } from './rooms'
import { maxMessage, type ServerEvent } from '../shared'

export function attachSocket(server: Server) {
  const rooms = new Rooms(Number(process.env.START_HP ?? 100))
  const sockets = new WebSocketServer({ noServer: true, maxPayload: maxMessage })
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== '/ws') {
      // Vite owns its HMR upgrades. Do not leave unknown protocols hanging.
      if (!req.url?.startsWith('/vite-hmr')) socket.destroy()
      return
    }
    const origin = req.headers.origin
    if (
      !origin ||
      !URL.canParse(origin) ||
      new URL(origin).host !== req.headers.host ||
      sockets.clients.size >= 2200
    ) {
      socket.destroy()
      return
    }
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req))
  })

  // Discard half-open connections even if the browser never sends close.
  const silent = new Set<WebSocket>()
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (silent.has(ws)) ws.terminate()
      else if (ws.readyState === WebSocket.OPEN) {
        silent.add(ws)
        ws.ping()
      }
    }
  }, 10_000)
  const timer = setInterval(() => rooms.tick(Date.now()), 50)
  server.once('close', () => {
    clearInterval(heartbeat)
    clearInterval(timer)
    sockets.close()
  })

  sockets.on('connection', (ws) => {
    const send = (event: ServerEvent) => {
      if (ws.bufferedAmount > 64 * 1024) return ws.terminate()
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event))
    }
    let windowStart = Date.now()
    let count = 0
    ws.on('pong', () => silent.delete(ws))
    ws.on('error', () => ws.terminate())
    ws.on('close', () => {
      silent.delete(ws)
      rooms.disconnect(send, Date.now())
    })
    ws.on('message', (data, binary) => {
      const now = Date.now()
      if (now - windowStart >= 1000) {
        windowStart = now
        count = 0
      }
      if (binary || ++count > 30) return ws.close(1008)
      let message: unknown
      try {
        message = JSON.parse(data.toString())
      } catch {
        return ws.close(1007)
      }
      rooms.receive(send, message, now)
    })
  })
}

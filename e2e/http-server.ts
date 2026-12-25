// HTTP_DELAY_MS=400 npm run test:http adds 400 ms round trip to each duel request.
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { createServer } from 'vite'
import worker from '../server/edge'
import { createEdgeDb } from '../tests/edge-db'

const port = Number(process.env.PORT ?? 4175)
const origin = 'http://127.0.0.1:' + port
const rtt = Number(process.env.HTTP_DELAY_MS ?? 0)
if (!Number.isSafeInteger(rtt) || rtt < 0 || rtt > 2_147_483_647)
  throw new Error('HTTP_DELAY_MS must be a non-negative 32-bit integer')

const server = await createServer({
  server: { host: '127.0.0.1', port, strictPort: true },
  cacheDir: 'node_modules/.vite-http',
  define: { 'import.meta.env.VITE_ROOM_HTTP': JSON.stringify('1') },
  plugins: [
    {
      name: 'local-duel-worker',
      configureServer(vite) {
        const { DB, data } = createEdgeDb()
        vite.httpServer!.once('close', () => data.close())
        vite.middlewares.use(async (req, res, next) => {
          try {
            const url = new URL(req.url!, origin)
            const duel = url.pathname === '/api/duel'
            if (!duel && url.pathname !== '/health') return next()

            const headers = new Headers()
            for (let i = 0; i < req.rawHeaders.length; i += 2)
              headers.append(req.rawHeaders[i], req.rawHeaders[i + 1])
            const request = new Request(url, {
              method: req.method,
              headers,
              ...(req.method === 'GET' || req.method === 'HEAD'
                ? {}
                : { body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: 'half' }),
            })
            const outbound = Math.floor(rtt / 2)
            if (duel && outbound) await delay(outbound)
            const response = await worker.fetch(request, { DB })
            if (duel && rtt) await delay(rtt - outbound)
            res.writeHead(response.status, Object.fromEntries(response.headers))
            res.end(Buffer.from(await response.arrayBuffer()))
          } catch (error) {
            next(error)
          }
        })
      },
    },
  ],
})
await server.listen()
console.log('HTTP duel test server at', origin, 'with', rtt, 'ms added round trip')

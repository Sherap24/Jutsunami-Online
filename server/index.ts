import { createServer } from 'node:http'
import { attachSocket } from './socket'
import sirv from 'sirv'
import { cacheControl } from './cache'

const dev = process.argv.includes('--dev')
const server = createServer()
const serve = dev
  ? (
      await (
        await import('vite')
      ).createServer({
        server: { middlewareMode: true, hmr: { server, path: '/vite-hmr' } },
      })
    ).middlewares
  : sirv('dist', {
      etag: true,
      setHeaders: (res, path) => res.setHeader('Cache-Control', cacheControl(path)),
    })

server.on('request', (req, res) => {
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=()')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.url === '/health') return res.end('ok')
  serve(req, res)
})
attachSocket(server)
const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? (dev ? '127.0.0.1' : '0.0.0.0')
server.listen(port, host, () => console.log('Jutsunami listening on http://' + host + ':' + port))

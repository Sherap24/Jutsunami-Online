import { build } from 'esbuild'
import { build as vite } from 'vite'
import { cp, mkdir } from 'node:fs/promises'
process.env.VITE_ROOM_HTTP = '1'
await vite({ build: { outDir: 'dist/client' } })
await mkdir('dist/server', { recursive: true })
await build({
  entryPoints: ['server/edge.ts'],
  platform: 'browser',
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/server/index.js',
})
await cp('drizzle', 'dist/drizzle', { recursive: true })
await mkdir('dist/.openai', { recursive: true })
await cp('.openai/hosting.json', 'dist/.openai/hosting.json')

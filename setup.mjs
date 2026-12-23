// Bootstrap local assets so player devices never contact a third-party CDN.
import http from 'node:http'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
const path = 'public/vision'
const file = path + '/hand_landmarker.task'
const valid = (data) =>
  createHash('sha256').update(data).digest('hex') ===
  'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1'
await mkdir(path, { recursive: true })
await cp('node_modules/@mediapipe/tasks-vision/wasm', path + '/wasm', { recursive: true })
if (!valid(await readFile(file).catch(() => ''))) {
  http.setGlobalProxyFromEnv?.()
  const response = await fetch(
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
  )
  if (!response.ok) throw Error('Hand model download failed: ' + response.status)
  const data = Buffer.from(await response.arrayBuffer())
  if (!valid(data)) throw Error('Unexpected hand model checksum')
  await writeFile(file, data)
}

// Ship dependency notices alongside the browser bundle.
for (const pkg of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource/barlow',
  '@fontsource/barlow-condensed',
  '@fontsource/anton',
  '@fontsource/bangers',
]) {
  await cp('node_modules/' + pkg + '/LICENSE', 'public/licenses/' + pkg.split('/').pop() + '.txt')
}

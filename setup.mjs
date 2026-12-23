// Bootstrap local assets so player devices never contact a third-party CDN.
import http from 'node:http'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
const path = 'public/vision'
await mkdir(path, { recursive: true })
await cp('node_modules/@mediapipe/tasks-vision/wasm', path + '/wasm', { recursive: true })

async function prepareModel(task, model, checksum) {
  const file = path + '/' + model + '.task'
  const valid = (data) => createHash('sha256').update(data).digest('hex') === checksum
  if (valid(await readFile(file).catch(() => ''))) return
  http.setGlobalProxyFromEnv?.()
  const response = await fetch(
    `https://storage.googleapis.com/mediapipe-models/${task}/${model}/float16/1/${model}.task`,
  )
  if (!response.ok) throw Error(model + ' download failed: ' + response.status)
  const data = Buffer.from(await response.arrayBuffer())
  if (!valid(data)) throw Error('Unexpected model checksum for ' + model)
  await writeFile(file, data)
}

await prepareModel(
  'hand_landmarker',
  'hand_landmarker',
  'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
)
await prepareModel(
  'pose_landmarker',
  'pose_landmarker_lite',
  '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
)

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

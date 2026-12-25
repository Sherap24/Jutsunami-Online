// Bootstrap local assets so player devices never contact a third-party CDN.
import http from 'node:http'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { models, visionPaths } from './vision-assets.mjs'

await mkdir('public/vision', { recursive: true })
const current = Object.values(visionPaths).map((path) => path.split('/')[2])
for (const entry of await readdir('public/vision'))
  if (!current.includes(entry)) await rm('public/vision/' + entry, { recursive: true })

// The worker always asks for the module build. The other variants are never requested.
for (const type of ['js', 'wasm']) {
  const file = '/vision_wasm_module_internal.' + type
  await cp('node_modules/@mediapipe/tasks-vision/wasm' + file, 'public' + visionPaths.wasm + file)
}

async function prepareModel({ task, name, checksum }, path) {
  const file = 'public' + path
  const valid = (data) => createHash('sha256').update(data).digest('hex') === checksum
  if (valid(await readFile(file).catch(() => ''))) return
  http.setGlobalProxyFromEnv?.()
  const response = await fetch(
    `https://storage.googleapis.com/mediapipe-models/${task}/${name}/float16/1/${name}.task`,
  )
  if (!response.ok) throw Error(name + ' download failed: ' + response.status)
  const data = Buffer.from(await response.arrayBuffer())
  if (!valid(data)) throw Error('Unexpected model checksum for ' + name)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, data)
}

await prepareModel(models.hand, visionPaths.hand)
await prepareModel(models.pose, visionPaths.pose)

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

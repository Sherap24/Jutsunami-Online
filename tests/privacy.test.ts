import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

// Upgrading @mediapipe/tasks-vision is a privacy decision, not routine upkeep.
// The 1.x releases send usage metrics to Google and ask developers to obtain
// consent from players. The app promises that video and tracking stay local.
// Before changing this version, read the package's privacy notice, inspect its
// network requests and update what the app tells players.
const pinned = '0.10.35'
const root = new URL('../', import.meta.url)
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'))

test('MediaPipe stays on the reviewed version without a usage logging endpoint', () => {
  const name = '@mediapipe/tasks-vision'
  const folder = new URL('node_modules/' + name + '/', root)
  assert.equal(json('package.json').dependencies[name], pinned)
  assert.equal(json('package-lock.json').packages['node_modules/' + name].version, pinned)
  assert.equal(json('node_modules/' + name + '/package.json').version, pinned)

  const files = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter((file) =>
    /\.(js|mjs|cjs|wasm)$/.test(file),
  )
  for (const type of ['.mjs', '.js', '.wasm']) assert.ok(files.some((file) => file.endsWith(type)))
  for (const file of files) {
    const data = readFileSync(new URL(file, folder))
    // Plain "googleapis.com" also appears in harmless protobuf type names.
    for (const endpoint of ['odml.pa.googleapis.com', 'googleapis.com/v1/log'])
      assert.equal(data.includes(endpoint), false, file + ' contains ' + endpoint)
  }
})

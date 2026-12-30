// Versioned folders let browsers keep these large files without asking again.
// A new package version or model checksum changes the URL, so nothing goes stale.
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(
  readFileSync(new URL('./node_modules/@mediapipe/tasks-vision/package.json', import.meta.url)),
)

export const models = {
  hand: {
    task: 'hand_landmarker',
    name: 'hand_landmarker',
    checksum: 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1',
  },
}

const modelPath = ({ name, checksum }) => `/vision/${name}-${checksum.slice(0, 8)}/${name}.task`

export const visionPaths = {
  wasm: `/vision/wasm-${version}`,
  hand: modelPath(models.hand),
}

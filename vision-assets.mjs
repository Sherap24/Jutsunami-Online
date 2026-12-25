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
  pose: {
    task: 'pose_landmarker',
    name: 'pose_landmarker_lite',
    checksum: '59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a',
  },
}

const modelPath = ({ name, checksum }) => `/vision/${name}-${checksum.slice(0, 8)}/${name}.task`

export const visionPaths = {
  wasm: `/vision/wasm-${version}`,
  hand: modelPath(models.hand),
  pose: modelPath(models.pose),
}

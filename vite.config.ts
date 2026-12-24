import { execFileSync } from 'node:child_process'
import { defineConfig } from 'vite'
import { visionPaths } from './vision-assets.mjs'

function buildId() {
  const id = process.env.BUILD_ID?.trim()
  if (id) return id.slice(0, 12)
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return 'dev'
  }
}

export default defineConfig({
  worker: { format: 'es' },
  define: {
    'import.meta.env.BUILD_ID': JSON.stringify(buildId()),
    'import.meta.env.VISION_PATHS': JSON.stringify(visionPaths),
  },
})

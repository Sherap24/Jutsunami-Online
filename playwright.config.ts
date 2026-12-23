import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 8_000 },
  use: {
    baseURL,
    viewport: { width: 1440, height: 900 },
    launchOptions: {
      executablePath: existsSync('/usr/bin/chromium') ? '/usr/bin/chromium' : undefined,
      // Never request a physical webcam, even during the explicit permission test.
      args: ['--use-fake-device-for-media-stream', '--enable-unsafe-swiftshader'],
    },
  },
  webServer: {
    command: 'npm run dev',
    env: { HOST: '127.0.0.1', PORT: '4173', START_HP: '100' },
    url: baseURL + '/health',
    timeout: 120_000,
  },
})

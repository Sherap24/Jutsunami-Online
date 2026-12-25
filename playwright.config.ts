import { defineConfig } from '@playwright/test'
import { existsSync } from 'node:fs'

const baseURL = 'http://127.0.0.1:4173'

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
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
  workers: 1,
  webServer: [
    {
      command: 'npm run test:http',
      env: { PORT: '4175', HTTP_DELAY_MS: '0' },
      url: 'http://127.0.0.1:4175/health',
    },
    {
      command: 'npm run dev',
      env: { HOST: '127.0.0.1', PORT: '4173', START_HP: '100' },
      url: baseURL + '/health',
      timeout: 120_000,
    },
    {
      command: 'npm start',
      env: { HOST: '127.0.0.1', PORT: '4174', START_HP: '100' },
      url: 'http://127.0.0.1:4174/health',
    },
    {
      command: 'npx wrangler dev -c cloudflare/wrangler.jsonc --ip 127.0.0.1 --port 4176',
      env: { WRANGLER_SEND_METRICS: 'false' },
      url: 'http://127.0.0.1:4176',
      timeout: 120_000,
    },
  ],
})

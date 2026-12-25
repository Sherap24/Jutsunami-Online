import { expect, test, type Page } from '@playwright/test'
import { hand } from '../tests/hand'
import { button, fakeTracking, sign, winRound } from './players'

const mobile = { width: 390, height: 844 }
const production = 'http://127.0.0.1:4174'

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const [size, viewport] of [
    ['phone', mobile],
    ['desktop', { width: 1440, height: 900 }],
  ] as const) {
    await page.setViewportSize(viewport)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    expect(overflow, name + ' must fit horizontally').toBeLessThanOrEqual(1)
    await page.screenshot({ path: test.info().outputPath(`${name}-${size}.png`), fullPage: true })
  }
}
async function meetBot(page: Page) {
  await button(page, /fight a bot/i).click()
  await button(page, /enable camera/i).click()
  await expect(page.getByText(/calibrated!/i)).toBeVisible()
  await button(page, /meet the bot/i).click()
}

test('a full bot duel, pause and rematch without contacting a server', async ({ page }) => {
  const errors: string[] = []
  const rooms: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('websocket', (socket) => rooms.push(socket.url()))
  page.on('request', (request) => {
    if (request.url().includes('/api/')) rooms.push(request.url())
  })
  await fakeTracking(page)
  await page.goto(production)
  await capture(page, 'home')
  await meetBot(page)
  await expect(page.getByText('✓ Ready')).toBeVisible()
  await expect(page.getByLabel('Invite link')).toHaveCount(0)
  await expect(button(page, /live video/i)).toHaveCount(0)
  await button(page, /^easy$/i).click()
  await capture(page, 'lobby')
  await button(page, /ready up/i).click()
  await expect(page.locator('[data-phase=battle]')).toBeVisible()

  await button(page, /how to play/i).click()
  await expect(page.locator('[data-phase=paused]')).toBeVisible()
  await button(page, /got it/i).click()
  await expect(page.locator('[data-phase=countdown]')).toBeVisible()
  for (const hp of ['66 HP', '32 HP']) {
    await winRound(page)
    await expect(page.getByTestId('hp-1')).toHaveText(hp)
  }
  await winRound(page)
  await expect(page.getByTestId('winner')).toHaveText('Player wins!')
  await capture(page, 'results')
  await button(page, /^rematch$/i).click()
  await expect(page.getByTestId('hp-1')).toHaveText('100 HP')
  await expect(page.locator('[data-phase=battle]')).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  expect(rooms).toEqual([])

  // Leaving drops the duel. A friend duel still works in the same tab.
  await button(page, /back/i).click()
  await button(page, /play a friend/i).click()
  await expect(page.getByLabel('Player name')).toHaveValue('')
  expect(errors).toEqual([])
})

test('the bot lands hits on a player who does not sign', async ({ page }) => {
  await fakeTracking(page)
  await page.goto(production)
  await meetBot(page)
  await button(page, /^hard$/i).click()
  await button(page, /ready up/i).click()
  await expect(page.getByTestId('hp-0')).toHaveText('66 HP', { timeout: 15_000 })
  await sign(page, 'palm')
  await expect(page.getByTestId('winner')).toHaveText('Bot wins!', { timeout: 30_000 })
  await button(page, /play a friend/i).click()
  await expect(page.getByLabel('Player name')).toBeVisible()
  await page.getByLabel('Player name').fill('Zora')
  await button(page, /create room/i).click()
  await expect(page.getByLabel('Invite link')).toBeVisible()
})

test('camera help names a busy camera, dark rooms and slow tracking', async ({ page }) => {
  await page.context().grantPermissions(['camera'])
  // One frame per picture, with whatever the test last asked for.
  await page.route('**/assets/worker-*.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `let extra = {}, wait = 0
        new BroadcastChannel('frames').onmessage = (e) => { ({ wait = 0, ...extra } = e.data) }
        self.onmessage = ({ data }) => {
          data.bitmap.close()
          const frame = { hands: 0, candidate: null, activated: null, progress: 0,
            hint: 'Show your whole hand in frame', ...extra }
          if (!data.outline) delete frame.outline
          setTimeout(() => self.postMessage({ frame, turn: data.turn }), wait)
        }
        self.postMessage({ ready: true })`,
    }),
  )
  const report = (frame: object) =>
    page.evaluate((value) => new BroadcastChannel('frames').postMessage(value), frame)
  await page.addInitScript(() => {
    const media = navigator.mediaDevices
    const open = media.getUserMedia.bind(media)
    let first = true
    media.getUserMedia = async (options) => {
      if (!first) return open(options)
      first = false
      throw new DOMException('Could not start video source', 'NotReadableError')
    }
  })
  await page.goto(production)
  await button(page, /^practice$/i).click()
  await button(page, /enable camera/i).click()
  await expect(page.getByRole('alert')).toContainText('Zoom, Discord or OBS')
  await capture(page, 'busy')
  await button(page, /try again/i).click()
  const feedback = page.locator('.feedback')
  await expect(feedback).toHaveText('Show your whole hand in frame')
  await report({ light: 'dark' })
  await expect(feedback).toHaveText(/too dark/i)

  // Light cannot be the problem while a hand is found.
  const palm = hand()
  await report({ light: 'dark', hands: 1, outline: { aspect: 4 / 3, hands: [palm] } })
  await expect(feedback).toHaveText('Show your whole hand in frame')
  const outline = page.getByTestId('outline')
  await expect(outline.locator('path')).toHaveCount(1)
  await capture(page, 'outline')
  await button(page, /settings/i).click()
  await page.getByLabel('Show hand outline').uncheck()
  await expect(outline).toHaveCount(0)
  await button(page, /^done$/i).click()

  await report({ wait: 300 })
  await expect(feedback).toHaveText(/tracking is slow/i, { timeout: 20_000 })
})

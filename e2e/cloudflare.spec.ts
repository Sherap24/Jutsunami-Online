import { expect, test, type Page } from '@playwright/test'

// The Cloudflare edition on its local runtime. The game, socket, room and storage
// are real. Only hand tracking is replaced, by a worker that reports chosen signs.
test.use({ baseURL: 'http://127.0.0.1:4176' })

const button = (page: Page, name: RegExp) => page.getByRole('button', { name })

async function fakeTracking(page: Page) {
  await page.context().grantPermissions(['camera'])
  await page.route('**/assets/worker-*.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `let next = 'palm'
        new BroadcastChannel('signs').onmessage = (e) => { next = e.data }
        self.onmessage = ({ data }) => {
          data.bitmap.close()
          const frame = { hands: 1, candidate: next, activated: next, progress: 1, hint: '' }
          next = null
          self.postMessage({ frame, turn: data.turn })
        }
        self.postMessage({ ready: true })`,
    }),
  )
}
async function sign(page: Page, name: string) {
  await page.evaluate((value) => {
    const channel = new BroadcastChannel('signs')
    channel.postMessage(value)
    channel.close()
  }, name)
}
async function prepare(page: Page, name: string) {
  await page.getByLabel('Player name').fill(name)
  await button(page, /enable camera/i).click()
  await expect(page.getByText(/calibrated!/i)).toBeVisible()
}
async function winRound(page: Page) {
  await expect(page.locator('[data-phase=battle]')).toBeVisible()
  // Each sign appears only once the one before it lands.
  const total = await page.locator('.sequence > *').count()
  for (let step = 0; step < total; step++) {
    const current = page.locator('.sequence > *').nth(step).and(page.locator('[data-sign]'))
    await expect(current).toBeVisible()
    await sign(page, (await current.getAttribute('data-sign'))!)
  }
  await expect(page.locator('[data-phase=attack]')).toBeVisible()
}

test('two players finish a match, survive a reload and rematch on Cloudflare', async ({
  page,
  browser,
}) => {
  const rival = await (await browser.newContext()).newPage()
  for (const player of [page, rival]) await fakeTracking(player)
  await page.goto('/')
  await button(page, /play a friend/i).click()
  await prepare(page, 'Fox')
  await button(page, /create room/i).click()
  const invite = await page.getByLabel('Invite link').inputValue()
  await rival.goto(invite)
  await prepare(rival, 'Tiger')
  await button(rival, /join room/i).click()

  const late = await browser.newPage()
  await late.goto(invite)
  await expect(late.getByText('Room full')).toBeVisible()
  await late.goto('/?room=AAAAAAAAAA')
  await expect(late.getByText('Room unavailable')).toBeVisible()
  await late.close()

  for (const player of [page, rival]) await button(player, /ready up/i).click()
  await winRound(page)
  await expect(rival.getByTestId('hp-1')).toHaveText('66 HP')

  // A reload mid-match pauses the duel, then returns the same seat and score.
  await rival.reload()
  await expect(page.locator('[data-phase=paused]')).toBeVisible()
  await button(rival, /enable camera/i).click()
  await button(rival, /resume duel/i).click()
  await expect(rival.getByTestId('hp-1')).toHaveText('66 HP')

  for (let round = 2; round <= 3; round++) await winRound(page)
  for (const player of [page, rival])
    await expect(player.getByTestId('winner')).toContainText('Fox')
  for (const player of [page, rival]) await button(player, /rematch/i).click()
  await expect(rival.locator('[data-phase=battle]')).toBeVisible()
  await expect(rival.getByTestId('hp-1')).toHaveText('100 HP')
  await button(rival, /leave room/i).click()
  await expect(page.getByRole('alert')).toContainText('left')
  await rival.context().close()
})

import { expect, type Page } from '@playwright/test'

// Only hand tracking is replaced, by a worker that reports chosen signs.
export const button = (page: Page, name: RegExp) => page.getByRole('button', { name })

export async function fakeTracking(page: Page) {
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
export async function sign(page: Page, name: string) {
  await page.evaluate((value) => {
    const channel = new BroadcastChannel('signs')
    channel.postMessage(value)
    channel.close()
  }, name)
}
export async function prepare(page: Page, name: string) {
  await page.getByLabel('Player name').fill(name)
  await button(page, /enable camera/i).click()
  await expect(page.getByText(/calibrated!/i)).toBeVisible()
}
export async function winRound(page: Page) {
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

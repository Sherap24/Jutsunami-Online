import { expect, test, type Page } from '@playwright/test'
import { hand, upturned } from '../tests/hand'

const mobile = { width: 390, height: 844 }
const button = (page: Page, name: RegExp) => page.getByRole('button', { name })
const phase = (page: Page, name: string) =>
  expect(page.locator(`[data-trial=${name}]`)).toBeVisible()

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  for (const [size, viewport] of [
    ['phone', mobile],
    ['desktop', { width: 1440, height: 900 }],
  ] as const) {
    await page.setViewportSize(viewport)
    const overflow = await page.evaluate(() => {
      const chips = [...document.querySelectorAll('.trial .sequence > div')]
      return {
        page: document.documentElement.scrollWidth - innerWidth,
        chips: Math.max(...chips.map((chip) => chip.scrollWidth - chip.clientWidth)),
      }
    })
    expect(overflow.page, name + ' must fit horizontally').toBeLessThanOrEqual(1)
    expect(overflow.chips, name + ' chips must hold their labels').toBeLessThanOrEqual(1)
    await page.screenshot({
      path: test.info().outputPath(`trial-${name}-${size}.png`),
      fullPage: true,
    })
  }
}

test('time trial keeps a best per route and cancels interrupted runs', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  async function open() {
    await page.goto('/?sim=1')
    await button(page, /^practice$/i).click()
    await button(page, /start practice/i).click()
    await button(page, /^time trial$/i).click()
    await phase(page, 'idle')
  }
  const done = page.locator('.trial .sequence .done')
  const two = page.getByTestId('best-two')
  const one = page.getByTestId('best-one')
  const press = async (keys: string) => {
    for (const key of keys) await page.keyboard.press(key)
  }
  await open()
  await expect(two).toHaveText('—')
  await expect(page.getByText('Saved on this device only')).toBeVisible()
  await capture(page, 'start')

  await button(page, /^start$/i).click()
  await phase(page, 'count')
  await press('21324')
  await expect(done).toHaveCount(0)
  await phase(page, 'running')
  await expect(done).toHaveCount(0)
  // Only the current sign is named anywhere in the drill.
  await expect(page.locator('.trial .sequence [data-sign]')).toHaveCount(1)
  await expect(page.locator('.trial .splits [aria-label*="Six Seven"]')).toHaveCount(0)
  await press('1') // Wrong sign.
  await expect(done).toHaveCount(0)
  await press('213')
  await expect(done).toHaveCount(3)
  await capture(page, 'running')
  await page.waitForTimeout(1200) // Leave clear room for a faster run below.
  await press('214')
  await phase(page, 'done')
  await expect(page.getByRole('heading', { name: 'New best!' })).toBeVisible()
  await expect(two).toHaveText(/^\d+\.\d\d s$/)
  await expect(one).toHaveText('—')
  await capture(page, 'finished')
  const slow = await two.textContent()

  // The one-handed finish takes three more inputs and has a separate record.
  await button(page, /^restart$/i).click()
  await phase(page, 'running')
  await press('2132132')
  await expect(done).toHaveCount(5)
  await expect(page.locator('.trial')).toContainText('Swap twice or Peace')
  await press('3')
  await phase(page, 'done')
  await expect(one).toHaveText(/^\d+\.\d\d s$/)
  await expect(two).toHaveText(slow!)

  await open()
  await expect(two).toHaveText(slow!)
  await expect(one).not.toHaveText('—')
  await button(page, /^start$/i).click()
  await phase(page, 'running')
  await press('213214')
  await phase(page, 'done')
  await expect(page.getByText(/faster than your old best/).first()).toBeVisible()
  const fast = await two.textContent()
  expect(parseFloat(fast!)).toBeLessThan(parseFloat(slow!))

  await button(page, /^restart$/i).click()
  await phase(page, 'running')
  await page.waitForTimeout(parseFloat(fast!) * 1000 + 100)
  await press('213214')
  await phase(page, 'done')
  await expect(page.getByRole('heading', { name: 'Finished!' })).toBeVisible()
  await expect(page.getByText(/behind your best/).first()).toBeVisible()
  await expect(two).toHaveText(fast!)

  await button(page, /^restart$/i).click()
  await phase(page, 'running')
  await press('21')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Reflect.deleteProperty(document, 'hidden')
  })
  await phase(page, 'idle')
  await expect(page.getByRole('heading', { name: 'Run cancelled' })).toBeVisible()
  await press('3214')
  await phase(page, 'idle')
  await expect(two).toHaveText(fast!)

  await button(page, /^start$/i).click()
  await phase(page, 'count')
  await button(page, /^quit$/i).click()
  await expect(button(page, /^start$/i)).toBeFocused()
  await page.waitForTimeout(3300) // The abandoned countdown must not fire.
  await phase(page, 'idle')
  expect(errors).toEqual([])
})

test('a hand held through the countdown counts just after Go on the real gate', async ({
  page,
}) => {
  await page.context().grantPermissions(['camera'])
  await page.route('**/*mediapipe_tasks-vision.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `let landmarks=[${JSON.stringify(hand())}];
        new BroadcastChannel('fixtures').onmessage=e=>{landmarks=e.data}
        export const FilesetResolver={forVisionTasks:()=>({})};
        export const PoseLandmarker={createFromOptions:async()=>({detectForVideo:()=>({landmarks:[]})})};
        export const HandLandmarker={createFromOptions:async()=>({detectForVideo:()=>({landmarks})})}`,
    }),
  )
  const show = (...hands: ReturnType<typeof hand>[]) =>
    page.evaluate((data) => {
      const channel = new BroadcastChannel('fixtures')
      channel.postMessage(data)
      channel.close()
    }, hands)
  await page.goto('/')
  await button(page, /^practice$/i).click()
  await button(page, /enable camera/i).click()
  await expect(page.getByText(/calibrated!/i)).toBeVisible()
  await button(page, /start practice/i).click()
  await button(page, /^time trial$/i).click()
  await show()
  // Twice in one camera session: every run needs its own turn id.
  for (const start of [/^start$/i, /^restart$/i]) {
    await button(page, start).click()
    await expect(page.locator('.trialClock.count')).toHaveText('1')
    // The gate accepts this sign before Go, so its cooldown would outlast Go
    // by about half a second if the run did not reset it.
    const elapsed = await page.evaluate(
      (fist) =>
        new Promise<number>((resolve) => {
          const channel = new BroadcastChannel('fixtures')
          setTimeout(() => channel.postMessage([fist]), 350)
          const trial = document.querySelector<HTMLElement>('.trial')!
          let go: number | undefined
          const observer = new MutationObserver(() => {
            if (trial.dataset.trial !== 'running') return
            go ??= performance.now()
            if (!trial.querySelector('.sequence .done')) return
            observer.disconnect()
            channel.close()
            resolve(performance.now() - go)
          })
          observer.observe(trial, { subtree: true, attributes: true, childList: true })
        }),
      hand(0),
    )
    expect.soft(elapsed).toBeLessThanOrEqual(450)
    await expect(page.locator('.trial .sequence .done')).toHaveCount(1)
  }
  for (const fingers of [4, 2, 0, 4]) {
    const sign = { 4: 'palm', 2: 'peace', 0: 'fist' }[fingers]!
    await expect(page.getByTestId('prompt')).toHaveAttribute('data-sign', sign)
    await show(hand(fingers))
  }
  await expect(page.getByTestId('prompt')).toHaveAttribute('data-sign', '67')
  const swap = (dy: number) => show(upturned(0.26, 0.5 + dy), upturned(0.74, 0.5 - dy, -1))
  await swap(0.14)
  await expect(page.getByText('Swap heights', { exact: true })).toBeVisible()
  await swap(-0.14)
  await expect(page.getByText('Swap back!')).toBeVisible()
  await swap(0.14)
  await phase(page, 'done')
  await expect(page.getByTestId('best-two')).toHaveText(/^\d+\.\d\d s$/)

  // A lost camera ends the run without touching the record.
  const best = await page.getByTestId('best-two').textContent()
  await button(page, /^restart$/i).click()
  await phase(page, 'running')
  await page.locator('video').evaluate((v: HTMLVideoElement) => {
    ;(v.srcObject as MediaStream).getVideoTracks()[0].dispatchEvent(new Event('ended'))
  })
  await expect(page.getByRole('heading', { name: 'Run cancelled' })).toBeVisible()
  await expect(button(page, /^start$/i)).toBeDisabled()
  await expect(button(page, /try again/i)).toBeVisible()
  await expect(page.getByTestId('best-two')).toHaveText(best!)
})

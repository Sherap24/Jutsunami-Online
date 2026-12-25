import { expect, test, type Page } from '@playwright/test'
import { hand } from '../tests/hand'

const button = (page: Page, name: RegExp) => page.getByRole('button', { name })

// Same detector-only replacement as duel.spec.ts. The real worker, gate and
// page run. This checks wiring and timing, not detection of real hands.
async function syntheticHands(page: Page) {
  await page.route('**/*mediapipe_tasks-vision.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `let landmarks=[${JSON.stringify(hand())}];
          new BroadcastChannel('fixtures').onmessage=e=>{landmarks=e.data}
          export const FilesetResolver={forVisionTasks:()=>({})};
          export const PoseLandmarker={createFromOptions:async()=>{throw Error('unused')}};
          export const HandLandmarker={createFromOptions:async()=>({
            detectForVideo:()=>({landmarks})
          })}`,
    }),
  )
}
const show = (page: Page, ...hands: ReturnType<typeof hand>[]) =>
  page.evaluate((data) => {
    const channel = new BroadcastChannel('fixtures')
    channel.postMessage(data)
    channel.close()
  }, hands)
const big = (fingers: number, x = 0.5) => hand(fingers, x, 0.55, 0.3)

async function capture(page: Page, name: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(overflow, name + ' must fit horizontally').toBeLessThanOrEqual(1)
  await page.screenshot({ path: test.info().outputPath(name + '.png') })
}

for (const [label, viewport, reduced] of [
  ['desktop', { width: 1440, height: 900 }, false],
  ['phone', { width: 390, height: 844 }, false],
  ['reduced', { width: 390, height: 844 }, true],
] as const)
  test(
    'Rasengan charges, follows the mirrored hand, survives dropout and throws: ' + label,
    async ({ page, context }) => {
      const errors: string[] = []
      const sent: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('websocket', (socket) => {
        if (socket.url().endsWith('/ws')) sent.push(socket.url())
      })
      await page.setViewportSize(viewport)
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
      await context.grantPermissions(['camera'])
      await syntheticHands(page)
      await page.goto('/')
      await button(page, /^practice$/i).click()
      await button(page, /enable camera/i).click()
      await expect(page.getByText(/calibrated!/i)).toBeVisible()
      await show(page)
      await button(page, /start practice/i).click()
      await button(page, /^rasengan$/i).click()
      const status = page.getByRole('status')
      const meter = page.getByRole('progressbar', { name: 'Orb charge' })
      const orb = page.getByTestId('orb')
      const charge = async () => Number(await meter.getAttribute('aria-valuenow'))
      const side = async () => Number(await orb.getAttribute('data-x'))
      // Alpha of the drawn orb at a mirrored horizontal position.
      const lit = (x: number) =>
        orb.evaluate((element, x) => {
          const canvas = element as HTMLCanvasElement
          const y = Math.round(canvas.height * 0.63)
          const data = canvas
            .getContext('2d')!
            .getImageData(Math.round(canvas.width * x), y, 1, 1).data
          return data[3]
        }, x)
      await expect(status).toHaveText('Open your palm')

      await show(page, big(4, 0.3))
      await expect(status).toHaveText('Charging')
      await capture(page, label + '-charging')
      await expect(status).toHaveText('Full power! Make a fist to throw')
      expect(await charge()).toBe(100)
      // The preview is mirrored, so a hand at the image's left shows on the right.
      expect(await side()).toBeGreaterThan(0.6)
      expect(await lit(0.7)).toBeGreaterThan(200)
      expect(await lit(0.12)).toBe(0)
      await show(page, big(4, 0.7))
      await expect.poll(side).toBeLessThan(0.4)
      await expect.poll(() => lit(0.3)).toBeGreaterThan(200)
      await capture(page, label + '-full')

      // Losing the hand for good fades the orb. A returning palm recharges it.
      await show(page)
      await expect(status).toHaveText('Open your palm')
      await expect.poll(charge).toBe(0)
      await expect.poll(() => lit(0.3)).toBe(0)
      await expect(page.getByTestId('throws')).toHaveText('0')
      await show(page, big(4))
      await expect(status).toHaveText('Full power! Make a fist to throw')

      // A dropout well within 250 ms must not lose any charge.
      const lowest = await meter.evaluate(
        (element, palm) =>
          new Promise<number>((resolve) => {
            let low = 100
            const observer = new MutationObserver(() => {
              low = Math.min(low, Number(element.getAttribute('aria-valuenow')))
            })
            observer.observe(element, { attributes: true })
            const channel = new BroadcastChannel('fixtures')
            channel.postMessage([])
            setTimeout(() => channel.postMessage([palm]), 100)
            setTimeout(() => {
              observer.disconnect()
              channel.close()
              resolve(low)
            }, 600)
          }),
        big(4),
      )
      expect(lowest).toBe(100)

      await show(page, big(0))
      await expect(page.getByTestId('throws')).toHaveText('1')
      await expect(status).toHaveText('Nice throw!')
      await capture(page, label + '-throw')
      await expect(status).toHaveText('Open your palm')
      await show(page, big(4))
      await expect(status).toHaveText('Full power! Make a fist to throw')
      await show(page, big(0))
      await expect(page.getByTestId('throws')).toHaveText('2')

      await button(page, /^combos$/i).click()
      await expect(orb).toHaveCount(0)
      await expect(page.getByTestId('prompt')).toBeVisible()
      expect(errors).toEqual([])
      expect(sent).toEqual([])
    },
  )

test('Rasengan works with developer keys and without a camera', async ({ page }) => {
  await page.goto('/?sim=1')
  await button(page, /^practice$/i).click()
  await button(page, /start practice/i).click()
  await button(page, /^rasengan$/i).click()
  await page.keyboard.press('1')
  await expect(page.getByRole('status')).toHaveText('Full power! Make a fist to throw')
  await page.keyboard.press('2')
  await expect(page.getByTestId('throws')).toHaveText('1')
})

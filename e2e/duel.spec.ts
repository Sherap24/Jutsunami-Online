import { expect, test, type Page } from '@playwright/test'
import type { Match } from '../shared'

const mobile = { width: 390, height: 844 }
const button = (page: Page, name: RegExp) => page.getByRole('button', { name })

async function capture(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(overflow, name + ' must fit horizontally').toBeLessThanOrEqual(1)
  await page.screenshot({ path: test.info().outputPath(name + '.png'), fullPage: true })
}

test('camera permission denial, retry and local MediaPipe startup on fake video', async ({
  page,
  context,
}) => {
  await context.grantPermissions([])
  await page.goto('/')
  await capture(page, 'home')
  await button(page, /play a friend/i).click()
  await capture(page, 'setup')
  await button(page, /enable camera/i).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await context.grantPermissions(['camera'])
  await button(page, /try again/i).click()
  await expect(page.getByTestId('tracking')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  const tracks = await page
    .locator('video')
    .evaluate((v) =>
      ((v as HTMLVideoElement).srcObject as MediaStream).getTracks().map((t) => t.kind),
    )
  expect(tracks).toEqual(['video'])
})

test('two independent players resume, trade hits, agree on a KO and rematch', async ({
  page: host,
  browser,
}) => {
  const guest = await browser.newPage({ viewport: mobile, isMobile: true, hasTouch: true })
  const both = (check: (page: Page) => Promise<unknown>) => Promise.all([check(host), check(guest)])
  const phase = (next: Match['phase']) =>
    both((page) => expect(page.locator('[data-phase="' + next + '"]')).toBeVisible())
  const health = (a: number, b: number) =>
    both(async (page) => {
      await expect(page.getByTestId('hp-0')).toHaveText(a + ' HP')
      await expect(page.getByTestId('hp-1')).toHaveText(b + ' HP')
    })
  const errors: string[] = []
  for (const page of [host, guest]) page.on('pageerror', (error) => errors.push(error.message))

  await host.goto('/?sim=1')
  await guest.goto(new URL('/', host.url()).href)
  await capture(guest, 'home-mobile')
  await button(host, /play a friend/i).click()
  await host.getByLabel('Player name').fill('Zora')
  await button(host, /create room/i).click()
  const invite = new URL(await host.getByLabel('Invite link').inputValue())
  expect([...invite.searchParams.keys()]).toEqual(['room'])
  invite.searchParams.set('sim', '1')
  await guest.goto(invite.href)
  await guest.getByLabel('Player name').fill('Quinn')
  await capture(guest, 'setup-mobile')
  await button(guest, /join room/i).click()
  await phase('lobby')
  await capture(host, 'lobby')
  await capture(guest, 'lobby-mobile')
  await both((page) => button(page, /ready up/i).click())
  await phase('countdown')
  await phase('battle')
  await health(100, 100)
  await capture(host, 'battle')
  await capture(guest, 'battle-mobile')

  // Follow only the visible prompts. No mocked sockets, timers, HP, or match state.
  const keys = { palm: '1', fist: '2', peace: '3', '67': '4' }
  async function hit(attacker: Page, steps: number) {
    const prompt = attacker.getByTestId('prompt')
    const readCombo = (page: Page) =>
      page
        .locator('.sequence [data-sign]')
        .evaluateAll((els) => els.map((el) => el.getAttribute('data-sign')))
    const combo = await readCombo(host)
    expect(combo).toHaveLength(steps)
    expect(await readCombo(guest)).toEqual(combo)
    for (const sign of combo) {
      if (!sign || !(sign in keys)) throw new Error('Unknown prompt')
      await expect(prompt).toHaveAttribute('data-sign', sign)
      await attacker.keyboard.press(keys[sign as keyof typeof keys])
    }
    await phase('attack')
  }
  await hit(host, 3)
  await health(100, 66)
  await phase('battle')
  await guest.reload()
  await expect(host.locator('[data-phase="paused"]')).toBeVisible()
  await button(guest, /resume duel/i).click()
  await phase('battle')
  await health(100, 66)
  await hit(guest, 3)
  await health(66, 66)
  await phase('battle')
  await hit(host, 2)
  await health(66, 16)
  await phase('battle')
  await hit(host, 4)
  await health(66, 0)
  await phase('results')
  await both((page) => expect(page.getByTestId('winner')).toContainText(/Zora/i))
  await capture(host, 'results')
  await capture(guest, 'results-mobile')
  await button(host, /rematch/i).click()
  await phase('results')
  await button(guest, /rematch/i).click()
  await phase('countdown')
  await phase('battle')
  await health(100, 100)
  expect(errors).toEqual([])
  await guest.close()
})

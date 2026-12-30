import { expect, test, type Page } from '@playwright/test'
import { button, fakeTracking, prepare, winRound } from './players'

type Kept = { sockets: WebSocket[]; calls: RTCPeerConnection[] }
declare global {
  var kept: Kept
}

async function track(page: Page, upright = false) {
  await fakeTracking(page)
  if (upright)
    await page.addInitScript(() => {
      // Chromium's fake camera is always wide. A phone held upright is tall.
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas')
        canvas.width = 480
        canvas.height = 640
        const c = canvas.getContext('2d')!
        let n = 0
        const draw = () => {
          c.fillStyle = '#446'
          c.fillRect(0, 0, 480, 640)
          c.fillStyle = '#fc9'
          c.beginPath()
          c.arc(240, 240, 110 + (n++ % 20), 0, 7)
          c.fill()
        }
        draw()
        setInterval(draw, 50)
        return canvas.captureStream(20)
      }
    })
  await page.addInitScript(() => {
    window.kept = { sockets: [], calls: [] }
    const Socket = window.WebSocket
    window.WebSocket = class extends Socket {
      constructor(url: string | URL) {
        super(url)
        window.kept.sockets.push(this)
      }
    }
    const Call = window.RTCPeerConnection
    window.RTCPeerConnection = class extends Call {
      constructor(config?: RTCConfiguration) {
        super(config)
        window.kept.calls.push(this)
      }
    }
  })
}
const picture = (page: Page, name: string) =>
  page.getByLabel(name + ' on live video', { exact: true })

// A picture counts only if new frames keep arriving from the rival.
async function live(page: Page, name: string) {
  const video = picture(page, name)
  await expect(video).toBeVisible({ timeout: 15_000 })
  const frames = () =>
    video.evaluate((v: HTMLVideoElement) => v.getVideoPlaybackQuality().totalVideoFrames)
  await expect.poll(frames).toBeGreaterThan(0)
  const before = await frames()
  await expect.poll(frames).toBeGreaterThan(before + 5)
}

for (const [name, port] of [
  ['Node', 4174],
  ['Cloudflare', 4176],
] as const)
  test('friends see each other only while both agree on ' + name, async ({ page, browser }) => {
    const origin = 'http://127.0.0.1:' + port
    const rival = await (
      await browser.newContext({ viewport: { width: 390, height: 844 } })
    ).newPage()
    await track(page)
    await track(rival, true)
    const shot = async (label: string) => {
      for (const [who, player] of Object.entries({ desktop: page, phone: rival }))
        await player.screenshot({ path: test.info().outputPath(label + '-' + who + '.png') })
    }
    await page.goto(origin)
    await button(page, /play a friend/i).click()
    await prepare(page, 'Fox')
    await button(page, /create room/i).click()
    await rival.goto(await page.getByLabel('Invite link').inputValue())
    await prepare(rival, 'Tiger')
    const face = (player: Page) => player.getByRole('switch', { name: /face to face/i })
    await expect(face(rival)).toBeChecked()
    await shot('invite')
    await face(rival).uncheck()
    await button(rival, /join room/i).click()

    // One yes is not enough, and connects nothing.
    await expect(page.getByText(/Tiger has video off/)).toBeVisible()
    await expect(rival.getByText(/Fox wants to play on video/)).toBeVisible()
    await expect(picture(rival, 'Fox')).toHaveCount(0)
    for (const player of [page, rival])
      expect(await player.evaluate(() => window.kept.calls.length)).toBe(0)

    await button(rival, /turn on live video/i).click()
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
    await shot('lobby')

    for (const player of [page, rival]) await button(player, /ready up/i).click()
    await expect(page.locator('.faceOff video')).toHaveCount(2)
    await expect(rival.locator('.faceOff video')).toHaveCount(2)
    await shot('faceoff')
    await expect(page.locator('[data-phase=battle]')).toBeVisible()
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
    await shot('battle')
    await winRound(page)
    // The hit throws the whole picture around. It stays live and comes back.
    const thrown = page.locator('.hitstop > .picture')
    await expect(thrown).toHaveAttribute('style', /rotate/)
    await expect(picture(page, 'Tiger')).toBeVisible()
    await shot('attack')
    await expect(page.locator('[data-phase=battle]')).toBeVisible()
    await expect(page.locator('.stage .picture[style*=rotate]')).toHaveCount(0)

    // A dropped game connection asks for video again by itself.
    await rival.evaluate(() => window.kept.sockets.at(-1)!.close())
    await expect(picture(page, 'Tiger')).toHaveCount(0)
    await expect(page.locator('[data-phase=battle]')).toBeVisible({ timeout: 15_000 })
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])

    // A camera that restarts keeps sending through the same call.
    const calls = await rival.evaluate(() => window.kept.calls.length)
    const restarted = await rival.evaluate(async () => {
      const video = document.querySelector<HTMLVideoElement>('.camera video')!
      const old = (video.srcObject as MediaStream).getVideoTracks()[0]
      Object.defineProperty(old, 'muted', { value: true })
      old.dispatchEvent(new Event('mute'))
      for (let i = 0; i < 100; i++) {
        await new Promise((done) => setTimeout(done, 100))
        const now = (video.srcObject as MediaStream | null)?.getVideoTracks()[0]
        if (now && now !== old && old.readyState === 'ended') return true
      }
    })
    expect(restarted).toBe(true)
    await live(page, 'Tiger')
    expect(await rival.evaluate(() => window.kept.calls.length)).toBe(calls)

    // Either player can stop at once, during the duel.
    await button(rival, /stop sharing video/i).click()
    expect(
      await rival.evaluate(() => window.kept.calls.every((c) => c.connectionState === 'closed')),
    ).toBe(true)
    for (const [player, other] of [
      [page, 'Tiger'],
      [rival, 'Fox'],
    ] as const)
      await expect(picture(player, other)).toHaveCount(0)

    for (let round = 2; round <= 3; round++) await winRound(page)
    await expect(page.getByTestId('winner')).toBeVisible()
    await button(rival, /turn on live video/i).click()
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
    await shot('results')

    // A reload waits for the player to resume, then keeps their last choice.
    const resume = async () => {
      await rival.reload()
      await button(rival, /enable camera/i).click()
      await expect(rival.getByText('Rejoin soon.', { exact: false })).toBeVisible()
    }
    await resume()
    await expect(picture(page, 'Tiger')).toHaveCount(0)
    await button(rival, /resume duel/i).click()
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
    await button(rival, /stop sharing video/i).click()
    await resume()
    await expect(face(rival)).not.toBeChecked()
    await button(rival, /resume duel/i).click()
    await expect(button(rival, /turn on live video/i)).toBeVisible()
    await expect(page.getByText(/Tiger has video off/)).toBeVisible()
    await rival.context().close()
  })

test('a blocked network uses the backup route, then a direct call takes over', async ({
  page,
  browser,
}) => {
  const rival = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage()
  await track(page)
  await track(rival, true)
  // Relay-only calls with no relay have no route at all, like two networks that block each other.
  for (const player of [page, rival])
    await player.addInitScript(() => {
      const Call = window.RTCPeerConnection
      Object.assign(window, { blocked: true })
      window.RTCPeerConnection = class extends Call {
        constructor(config?: RTCConfiguration) {
          const { blocked } = window as unknown as { blocked: boolean }
          super(blocked ? { ...config, iceTransportPolicy: 'relay' } : config)
        }
      }
    })
  await page.goto('http://127.0.0.1:4176')
  await button(page, /play a friend/i).click()
  await prepare(page, 'Fox')
  await button(page, /create room/i).click()
  await rival.goto(await page.getByLabel('Invite link').inputValue())
  await prepare(rival, 'Tiger')
  await button(rival, /join room/i).click()

  // Read the drawn pixels, so a canvas that never changes does not count.
  const drawn = (player: Page, name: string) =>
    picture(player, name)
      .locator('canvas')
      .evaluate((c: HTMLCanvasElement) => c.toDataURL('image/jpeg'))
  const moving = async (player: Page, name: string) => {
    await expect(picture(player, name)).toBeVisible({ timeout: 12_000 })
    const before = await drawn(player, name)
    await expect.poll(() => drawn(player, name)).not.toBe(before)
  }
  await Promise.all([moving(page, 'Tiger'), moving(rival, 'Fox')])
  for (const [who, player] of Object.entries({ desktop: page, phone: rival }))
    await player.screenshot({ path: test.info().outputPath('lobby-' + who + '.png') })
  for (const player of [page, rival]) await button(player, /ready up/i).click()
  await expect(page.locator('[data-phase=battle]')).toBeVisible()
  await Promise.all([moving(page, 'Tiger'), moving(rival, 'Fox')])
  for (const [who, player] of Object.entries({ desktop: page, phone: rival }))
    await player.screenshot({ path: test.info().outputPath('battle-' + who + '.png') })
  await button(page, /settings/i).click()
  await expect(page.getByText(/Video backup/)).toBeVisible()
  await button(page, /^done$/i).click()

  // The next attempt can connect directly, so both leave the backup route.
  for (const player of [page, rival])
    await player.evaluate(() => Object.assign(window, { blocked: false }))
  await Promise.all([
    expect(page.locator('video[aria-label="Tiger on live video"]')).toBeVisible({
      timeout: 25_000,
    }),
    expect(rival.locator('video[aria-label="Fox on live video"]')).toBeVisible({ timeout: 25_000 }),
  ])
  await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
  const faces = (player: Page) =>
    player.evaluate(
      () => window.kept.sockets.filter((s) => s.url.includes('/face') && s.readyState <= 1).length,
    )
  for (const player of [page, rival]) await expect.poll(() => faces(player)).toBe(0)
  await winRound(page)

  // Turning video off stops the backup route at once too.
  await button(rival, /stop sharing video/i).click()
  await expect(picture(page, 'Tiger')).toHaveCount(0)
  await rival.context().close()
})

test('Rasengan and time trial open from the home screen on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await fakeTracking(page)
  for (const [drill, start, title] of [
    [/^rasengan$/i, /start rasengan/i, 'Rasengan • Solo practice'],
    [/^time trial$/i, /open time trial/i, /Time trial • \d+ signs/],
  ] as const) {
    await page.goto('http://127.0.0.1:4174')
    await expect(button(page, drill)).toBeInViewport({ ratio: 1 })
    await page.screenshot({ path: test.info().outputPath('home.png') })
    await button(page, drill).click()
    await expect(button(page, drill)).toHaveAttribute('aria-pressed', 'true')
    await button(page, /enable camera/i).click()
    await expect(page.getByText(/calibrated!/i)).toBeVisible()
    await page.screenshot({ path: test.info().outputPath('setup.png'), fullPage: true })
    await button(page, start).click()
    await expect(page.getByText(title)).toBeVisible()
  }
})

import { expect, test, type Page } from '@playwright/test'
import { button, fakeTracking, prepare, winRound } from './players'

type Kept = { sockets: WebSocket[]; calls: RTCPeerConnection[] }
declare global {
  var kept: Kept
}

async function track(page: Page) {
  await fakeTracking(page)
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
    for (const player of [page, rival]) await track(player)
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
    await button(rival, /join room/i).click()

    // One yes is not enough, and connects nothing.
    await button(page, /turn on live video/i).click()
    await expect(page.getByText('Waiting for Tiger to turn on video.')).toBeVisible()
    await expect(rival.getByText(/Fox wants to play on video/)).toBeVisible()
    await expect(picture(rival, 'Fox')).toHaveCount(0)
    for (const player of [page, rival])
      expect(await player.evaluate(() => window.kept.calls.length)).toBe(0)

    await button(rival, /turn on live video/i).click()
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
    await shot('lobby')

    for (const player of [page, rival]) await button(player, /ready up/i).click()
    await expect(page.locator('[data-phase=battle]')).toBeVisible()
    await Promise.all([live(page, 'Tiger'), live(rival, 'Fox')])
    await shot('battle')
    await winRound(page)
    await shot('attack')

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

    // A reload must never share the camera without asking again.
    await rival.reload()
    await button(rival, /enable camera/i).click()
    await button(rival, /resume duel/i).click()
    await expect(button(rival, /turn on live video/i)).toBeVisible()
    await expect(page.getByText('Waiting for Tiger to turn on video.')).toBeVisible()
    await rival.context().close()
  })

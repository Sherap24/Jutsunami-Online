import { expect, test, type Page } from '@playwright/test'
import { arms, hand, upturned } from '../tests/hand'
import { cutaways, signs, type Match, type Sign } from '../shared'

const mobile = { width: 390, height: 844 }
const button = (page: Page, name: RegExp) => page.getByRole('button', { name })
async function signAt(page: Page, step: number) {
  const slot = page.locator('.sequence > div').nth(step)
  await expect(slot).toHaveAttribute('data-sign', /./)
  return (await slot.getAttribute('data-sign')) as Sign
}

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
  await page.goto('http://127.0.0.1:4174/?sim=1')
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
  await page.getByLabel('Player name').fill('Player')
  await page.keyboard.press('1')
  await expect(button(page, /create room/i)).toBeDisabled()
  const stream = await page
    .locator('video')
    .evaluateHandle((v) => (v as HTMLVideoElement).srcObject as MediaStream)
  await button(page, /back/i).click()
  expect(await stream.evaluate((s) => s.active)).toBe(false)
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
    // Only the current sign is in the page. The next one appears after it lands.
    for (const page of [host, guest]) {
      await expect(page.locator('.sequence > div')).toHaveCount(steps)
      await expect(page.locator('.sequence [data-sign]')).toHaveCount(1)
    }
    expect(await signAt(host, 0)).toBe(await signAt(guest, 0))
    for (let step = 0; step < steps; step++) {
      const sign = await signAt(attacker, step)
      await expect(attacker.locator('.sequence [data-sign]')).toHaveCount(step + 1)
      await attacker.keyboard.press(keys[sign])
    }
    await phase('attack')
    const [first, second] = await Promise.all(
      [host, guest].map((page) => page.locator('.stage .fx').getAttribute('aria-label')),
    )
    expect(first).toBeTruthy()
    expect(second).toEqual(first)
    return first!
  }
  const opener = await hit(host, 3)
  expect(cutaways).toContain(opener)
  await attackFrame(host, 'opening-hit', 1500)
  await health(100, 66)
  await phase('battle')
  await guest.reload()
  await expect(host.locator('[data-phase="paused"]')).toBeVisible()
  await button(guest, /resume duel/i).click()
  await phase('battle')
  await health(100, 66)
  const reply = await hit(guest, 3)
  expect(cutaways).toContain(reply)
  expect(reply).not.toEqual(opener)
  await attackFrame(guest, 'reply-mobile', 1500)
  await health(66, 66)
  await phase('battle')
  expect(await hit(host, 2)).toBe('Six Seven')
  await attackFrame(host, 'six-seven', 560)
  await health(66, 16)
  await phase('battle')
  expect(await hit(host, 4)).toBe('Aura Overload')
  await attackFrame(host, 'aura', 1190)
  await health(66, 0)
  await phase('results')
  await both((page) => expect(page.getByTestId('winner')).toContainText(/Zora/i))
  await capture(host, 'results')
  await capture(guest, 'results-mobile')
  const download = host.waitForEvent('download')
  await button(host, /save card/i).click()
  const card = await download
  expect(card.suggestedFilename()).toBe('jutsunami.png')
  await card.saveAs(test.info().outputPath('card.png'))
  await button(host, /rematch/i).click()
  await phase('results')
  await button(guest, /rematch/i).click()
  await phase('countdown')
  await phase('battle')
  await health(100, 100)
  await both((page) => expect(page.locator('.prompts .eyebrow')).not.toContainText(opener))
  expect(errors).toEqual([])
  await guest.close()
})

test('synthetic palm landmarks unlock setup and invalid room releases camera', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['camera'])
  await syntheticHands(page)
  const sent: string[] = []
  page.on('websocket', (socket) => {
    if (/\/ws(\?|$)/.test(socket.url())) socket.on('framesent', (e) => sent.push(String(e.payload)))
  })
  await page.goto('/?room=NOTAROOM')
  await page.getByLabel('Player name').fill('Tester')
  await button(page, /enable camera/i).click()
  await expect(button(page, /join room/i)).toBeEnabled()
  await expect(page.getByTestId('outline').locator('path')).toHaveCount(1)
  const stream = await page
    .locator('video')
    .evaluateHandle((v) => (v as HTMLVideoElement).srcObject as MediaStream)
  await button(page, /join room/i).click()
  await expect(page.getByRole('alert')).toContainText('expired')
  await expect.poll(() => stream.evaluate((s) => s.active)).toBe(false)
  expect(sent.map((s) => JSON.parse(s)).filter((m) => m.type !== 'ping')).toEqual([
    { type: 'join', room: 'NOTAROOM', name: 'Tester', token: expect.any(String) },
  ])
})
test('practice, accessibility controls, and one-handed Six Seven', async ({ page }) => {
  await page.goto('/?sim=1')
  await button(page, /watch demo/i).click()
  await expect(page.locator('dialog .fx')).toBeVisible()
  await button(page, /done/i).click()
  await button(page, /mute sound/i).click()
  await button(page, /settings/i).click()
  await page.getByLabel('Reduce motion').check()
  await expect(page.getByLabel('Screen shake')).toBeDisabled()
  await button(page, /done/i).click()
  await page.reload()
  await expect(button(page, /enable sound/i)).toBeVisible()
  await expect(page.locator('.app')).toHaveClass(/reduced/)
  await button(page, /practice/i).click()
  await button(page, /start practice/i).click()
  await capture(page, 'practice')
  await button(page, /^six seven$/i).click()
  await expect(page.getByTestId('prompt')).toHaveAttribute('data-sign', '67')
  await page.keyboard.press('4')
  await expect(page.getByText('Nailed it!')).toBeVisible()
  await expect(page.getByTestId('prompt')).toHaveAttribute('data-sign', '67')
  await button(page, /^combos$/i).click()
  for (const combo of ['123', '312', '1323']) {
    for (const key of combo) await page.keyboard.press(key)
    await expect(page.getByText('Nailed it!')).toBeVisible()
    await expect(page.getByText('Nailed it!')).toBeHidden()
  }
})

test('a hit swaps the portrait for a flying body, unless motion is reduced', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/?demo=1')
  const flying = page.locator('dialog .mayhem[data-bodies="1"]')
  const portrait = page.locator('dialog img.hitstop')
  const see = () => portrait.evaluate((image) => Number(getComputedStyle(image).opacity))
  await expect(flying).toBeVisible()
  await expect.poll(see).toBe(0)

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.reload()
  await page.goto('http://127.0.0.1:4174/?demo=1')
  await expect(portrait).toBeVisible()
  await expect(page.locator('dialog .mayhem')).toBeHidden()
  expect(await see()).toBe(1)
  await expect(page.locator('dialog .loss')).toHaveText('−34')
})

test('a demo link plays without a camera, then leaves the normal home screen', async ({ page }) => {
  await page.setViewportSize(mobile)
  await page.goto('http://127.0.0.1:4174/?demo=1')
  await expect(page.getByRole('heading', { name: 'Duel demo' })).toBeVisible()
  await expect(page.locator('dialog .fx')).toBeVisible()
  expect(await page.locator('video').evaluate((v) => (v as HTMLVideoElement).srcObject)).toBeNull()
  await button(page, /done/i).click()
  await expect(page.locator('dialog')).toBeHidden()
  await expect(page.getByRole('link', { name: 'Asahi Lama Sherpa' })).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  await page.reload()
  await expect(button(page, /play a friend/i)).toBeVisible()
  await expect(page.locator('dialog')).toBeHidden()

  await page.goto('http://127.0.0.1:4174/?demo=1&room=ABC123')
  await expect(page.getByText('Room • ABC123')).toBeVisible()
  await expect(page.locator('dialog')).toBeHidden()
})

test('watch all three comedy attacks on a phone without camera access', async ({ page }) => {
  await page.setViewportSize(mobile)
  await page.goto('http://127.0.0.1:4174/')
  await button(page, /watch demo/i).click()
  const punchlines = {
    'Alien Pickup': 'No intelligent life',
    'Talent Show': 'Mom ♥',
    'Touch Grass': '9 years indoors',
  }
  for (const name of cutaways) {
    await page.getByRole('button', { name, exact: true }).click()
    const scene = page.locator('dialog .cut[aria-label="' + name + '"]')
    await expect(scene).toContainText(punchlines[name])
    await expect(scene.locator('.loss')).toHaveText('−34')
    await attackFrame(page, name.toLowerCase().replace(' ', '-'), 1500)
    const inside = await scene.evaluate((el) => {
      const box = el.getBoundingClientRect()
      return Array.from(el.querySelectorAll('span, em, .loss')).every((child) => {
        const r = child.getBoundingClientRect()
        return (
          r.left >= box.left && r.right <= box.right && r.top >= box.top && r.bottom <= box.bottom
        )
      })
    })
    expect(inside, name + ' punchline should fit').toBe(true)
  }
  expect(await page.locator('video').evaluate((v) => (v as HTMLVideoElement).srcObject)).toBeNull()
  await button(page, /done/i).click()
  await expect(page.locator('dialog')).toBeHidden()
})

async function syntheticHands(page: Page) {
  // Only the detector module is replaced. Run the real worker, gate and setup.
  await page.route('**/*mediapipe_tasks-vision.js*', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `let landmarks=[${JSON.stringify(hand())}];
          const poses=new BroadcastChannel('fixtures')
          let body=[]
          poses.onmessage=e=>{
            landmarks=Array.isArray(e.data)?e.data:[]
            body=e.data.arms?[e.data.arms]:[]
          }
          export const FilesetResolver={forVisionTasks:()=>({})};
          export const PoseLandmarker={createFromOptions:async()=>({detectForVideo:()=>({landmarks:body})})};
          export const HandLandmarker={createFromOptions:async()=>({
            detectForVideo:()=>({landmarks})
          })}`,
    }),
  )
}

// Freeze only the visual effect for deterministic screenshots. The authority
// and all gameplay clocks run uninterrupted on the real server.
async function attackFrame(page: Page, name: string, time: number) {
  await page.locator('.fx').evaluate((element, ms) => {
    const animations = element.getAnimations({ subtree: true })
    if (!animations.length) throw Error('Missing attack animation')
    for (const animation of animations) {
      animation.pause()
      animation.currentTime = ms
    }
  }, time)
  await capture(page, name)
}

test('synthetic landmarks drive both workers through a full duel, including the two-hand KO', async ({
  page,
  browser,
}) => {
  const rival = await browser.newPage()
  const frames: string[] = []
  page.on('websocket', (socket) => {
    if (/\/ws(\?|$)/.test(socket.url()))
      socket.on('framesent', (e) => frames.push(String(e.payload)))
  })
  async function pose(target: Page, ...hands: ReturnType<typeof hand>[]) {
    await target.evaluate((data) => {
      const channel = new BroadcastChannel('fixtures')
      channel.postMessage(data)
      channel.close()
    }, hands)
  }
  for (const player of [page, rival]) {
    await player.context().grantPermissions(['camera'])
    await syntheticHands(player)
    await player.goto(player === page ? '/' : await page.getByLabel('Invite link').inputValue())
    if (player === page) await button(page, /play a friend/i).click()
    await player.getByLabel('Player name').fill(player === page ? 'Fox' : 'Tiger')
    await button(player, /enable camera/i).click()
    await expect(player.getByText(/calibrated!/i)).toBeVisible()
    await pose(player)
    await button(player, /create room|join room/i).click()
    await button(player, /ready up/i).click()
  }
  for (const round of [1, 2, 3]) {
    await expect(page.locator('[data-phase=battle]')).toBeVisible()
    const steps = await page.locator('.sequence > div').count()
    for (let step = 0; step < steps; step++) {
      const sign = await signAt(page, step)
      if (sign === '67') {
        const swap = (dy: number) =>
          pose(page, upturned(0.26, 0.5 + dy), upturned(0.74, 0.5 - dy, -1))
        await swap(0.14)
        await expect(page.getByText('Swap heights', { exact: true })).toBeVisible()
        await swap(-0.14)
        await expect(page.getByText('Swap back!')).toBeVisible()
        await swap(0.14)
      } else await pose(page, hand(sign === 'palm' ? 4 : sign === 'peace' ? 2 : 0))
    }
    await expect(page.locator('[data-phase=attack]')).toBeVisible()
    await pose(page)
  }
  for (const player of [page, rival])
    await expect(player.getByTestId('winner')).toContainText('Fox')
  const sent = frames.map((f) => JSON.parse(f)).filter((e) => e.type === 'sign')
  expect(sent.at(-1).signs.at(-1)).toBe('67')
  for (const event of sent)
    expect(Object.keys(event).sort()).toEqual(['index', 'signs', 'turn', 'type'])
  await button(rival, /leave room/i).click()
  await expect(page.getByRole('alert')).toContainText('left')
  await expect
    .poll(() => page.locator('video').evaluate((v) => (v as HTMLVideoElement).srcObject))
    .toBeNull()
  await rival.close()
})

test('Six Seven drill completes from pose wrists after hand tracking is lost', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['camera'])
  await syntheticHands(page)
  await page.goto('/')
  await button(page, /^practice$/i).click()
  await button(page, /enable camera/i).click()
  await expect(page.getByText(/calibrated!/i)).toBeVisible()
  await page
    .locator('.lessons')
    .getByRole('button', { name: /^six seven$/i })
    .click()
  await button(page, /practice six seven/i).click()
  async function move(d: number) {
    await page.evaluate(
      (arms) => {
        const channel = new BroadcastChannel('fixtures')
        channel.postMessage({ arms })
        channel.close()
      },
      arms(0.5 + d, 0.5 - d),
    )
  }
  await move(0.036)
  await expect(page.getByTestId('tracking')).toContainText('Wrist tracking')
  await expect(page.getByText('Swap heights', { exact: true })).toBeVisible()
  await move(-0.036)
  await expect(page.getByText('Swap back!')).toBeVisible()
  await move(0.036)
  await expect(page.getByText('Nailed it!')).toBeVisible()
})

test('production worker runs both real models locally on a blank frame', async ({ page }) => {
  const scripts: string[] = []
  page.on('worker', (w) => scripts.push(w.url()))
  await page.context().grantPermissions(['camera'])
  await page.goto('http://127.0.0.1:4174/')
  await button(page, /^practice$/i).click()
  await button(page, /enable camera/i).click()
  await expect(page.getByTestId('tracking')).toBeVisible({ timeout: 30000 })
  // Use the same built worker in isolation to request motion mode without
  // bypassing camera calibration in the app or faking landmark results.
  await button(page, /back/i).click()
  const workerURL = scripts.find((url) => url.includes('/assets/worker-'))
  expect(workerURL).toBeDefined()
  const result = await page.evaluate(async (url) => {
    const worker = new Worker(url, { type: 'module' })
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 480
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.terminate()
        reject(Error('Wrist fallback failed to start'))
      }, 30000)
      worker.onerror = (e) => reject(Error(e.message))
      worker.onmessage = async ({ data }) => {
        if (data.error || data.frame?.activated) reject(Error('Unexpected result from blank frame'))
        if (data.frame?.hint === 'Show shoulders, elbows and both hands') {
          worker.terminate()
          clearTimeout(timer)
          resolve('both models ran')
          return
        }
        const bitmap = await createImageBitmap(canvas)
        worker.postMessage({ bitmap, at: performance.now(), tracking: 'motion' }, [bitmap])
      }
    })
  }, workerURL!)
  expect(result).toBe('both models ran')
})

test('held countdown sign registers once within 400 ms in rounds one and two', async ({
  page,
  browser,
}) => {
  const guest = await browser.newPage()
  const firstSteps: string[] = []
  page.on('websocket', (socket) => {
    if (/\/ws(\?|$)/.test(socket.url()))
      socket.on('framesent', ({ payload }) => {
        const event = JSON.parse(String(payload))
        if (event.type === 'sign' && event.index === 0) firstSteps.push(event.turn)
      })
  })
  await page.context().grantPermissions(['camera'])
  await syntheticHands(page)
  await page.goto('/')
  await button(page, /play a friend/i).click()
  await page.getByLabel('Player name').fill('Host')
  await button(page, /enable camera/i).click()
  await expect(page.getByText(/calibrated!/i)).toBeVisible()
  const show = async (fingers?: number) =>
    page.evaluate(
      (data) => {
        const channel = new BroadcastChannel('fixtures')
        channel.postMessage(data)
        channel.close()
      },
      fingers === undefined ? [] : [hand(fingers)],
    )
  await show()
  await button(page, /create room/i).click()
  await guest.goto((await page.getByLabel('Invite link').inputValue()) + '&sim=1')
  await guest.getByLabel('Player name').fill('Guest')
  await button(guest, /join room/i).click()
  await button(page, /ready up/i).click()
  await button(guest, /ready up/i).click()
  for (const round of [1, 2]) {
    await page.waitForFunction(
      () => document.querySelector('[data-phase=countdown] .clock')?.textContent === '1',
    )
    // Measure on the client clock, independent of Playwright polling latency.
    const elapsed = await page.evaluate(
      (poses) =>
        new Promise<number>((resolve) => {
          const app = document.querySelector('.app') as HTMLElement
          const channel = new BroadcastChannel('fixtures')
          const first = app.querySelector<HTMLElement>('.sequence .current')!.dataset
            .sign as keyof typeof poses
          const timer = setTimeout(() => channel.postMessage([poses[first]]), 350)
          let start: number | undefined
          const observer = new MutationObserver(() => {
            if (app.dataset.phase !== 'battle') return
            start ??= performance.now()
            if (!app.querySelector('.sequence .done')) return
            observer.disconnect()
            clearTimeout(timer)
            channel.close()
            resolve(performance.now() - start)
          })
          observer.observe(app, { subtree: true, attributes: true, childList: true })
        }),
      { palm: hand(), fist: hand(0), peace: hand(2) },
    )
    expect.soft(elapsed).toBeLessThanOrEqual(400)
    await expect(guest.locator('.hp.p0 .lit')).toHaveCount(1)
    expect(firstSteps).toHaveLength(round)
    if (round === 1) {
      await show(0)
      await expect(page.getByTestId('prompt')).toHaveAttribute('data-sign', 'peace')
      await show(2)
      await expect(page.locator('[data-phase=attack]')).toBeVisible()
      await show()
    }
  }
  expect(new Set(firstSteps).size).toBe(2)
  await guest.close()
})

test('invite offers native sharing when supported and keeps copy after cancellation', async ({
  page,
}) => {
  await page.setViewportSize(mobile)
  await page.addInitScript(() => {
    if (sessionStorage.getItem('disableShare')) {
      Object.defineProperty(navigator, 'share', { value: undefined })
      return
    }
    Object.defineProperty(navigator, 'share', {
      value: async (data: ShareData) => {
        document.body.dataset.shared = data.url
        throw new DOMException('Cancelled', 'AbortError')
      },
    })
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/?sim=1')
  await button(page, /play a friend/i).click()
  await page.getByLabel('Player name').fill('Host')
  await button(page, /create room/i).click()
  const link = await page.getByLabel('Invite link').inputValue()
  await expect(button(page, /^share$/i)).toBeVisible()
  await button(page, /^share$/i).click()
  await expect(page.locator('body')).toHaveAttribute('data-shared', link)
  await expect(button(page, /copy link/i)).toBeVisible()
  expect(errors).toEqual([])
  await page.evaluate(() => sessionStorage.setItem('disableShare', 'true'))
  await page.reload()
  await expect(page.getByText(/10 minutes.*45 seconds/)).toBeVisible()
  await button(page, /resume duel/i).click()
  await expect(button(page, /copy link/i)).toBeVisible()
  await expect(button(page, /^share$/i)).toHaveCount(0)
})

test.describe('camera recovery', () => {
  async function setup(page: Page) {
    await page.context().grantPermissions(['camera'])
    await syntheticHands(page)
    await page.goto('/')
    const tracks = await page.evaluateHandle(() => {
      const tracks: MediaStreamTrack[] = []
      const media = navigator.mediaDevices
      const open = media.getUserMedia.bind(media)
      media.getUserMedia = async (options) => {
        const stream = await open(options)
        tracks.push(...stream.getTracks())
        return stream
      }
      return tracks
    })
    await button(page, /play a friend/i).click()
    await page.getByLabel('Player name').fill('Fox')
    await button(page, /enable camera/i).click()
    await expect(page.getByText(/calibrated!/i)).toBeVisible()
    return tracks
  }

  test('slow hand model download can take seven seconds', async ({ page, context }) => {
    await context.grantPermissions(['camera'])
    await context.route('**/hand_landmarker.task', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 7000))
      await route.continue()
    })
    await page.goto('/')
    await button(page, /play a friend/i).click()
    const download = page.waitForRequest('**/hand_landmarker.task')
    await button(page, /enable camera/i).click()
    await download
    await expect.soft(page.getByText(/downloading hand tracking/i)).toBeVisible({ timeout: 2000 })
    await expect(page.getByTestId('tracking')).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('alert')).toHaveCount(0)
    await button(page, /back/i).click()
  })

  async function delayReopen(page: Page, delay: number | null) {
    await page.evaluate((ms) => {
      const media = navigator.mediaDevices
      const open = media.getUserMedia.bind(media)
      media.getUserMedia = async (options) => {
        await new Promise<void>((resolve) => {
          if (ms === null) window.addEventListener('grant-camera', () => resolve(), { once: true })
          else setTimeout(resolve, ms)
        })
        return open(options)
      }
      const video = document.querySelector('video')!
      video.pause()
      const play = video.play.bind(video)
      video.play = async () => {
        video.play = play
        throw new Error('stalled')
      }
      const stream = video.srcObject as MediaStream
      stream.getVideoTracks()[0].dispatchEvent(new Event('mute'))
    }, delay)
  }

  test('slow camera reopen keeps calibration after 2.5 seconds', async ({ page }) => {
    const tracks = await setup(page)
    await delayReopen(page, 2500)
    await expect
      .poll(() => tracks.evaluate((t) => t.map((x) => x.readyState)), { timeout: 6000 })
      .toEqual(['ended', 'live'])
    await expect(button(page, /create room/i)).toBeEnabled()
    await button(page, /back/i).click()
    expect(await tracks.evaluate((t) => t.every((x) => x.readyState === 'ended'))).toBe(true)
  })

  test('pending camera reopen times out after 15 seconds and releases a late stream', async ({
    page,
  }) => {
    const tracks = await setup(page)
    const start = Date.now()
    await delayReopen(page, null)
    await expect(button(page, /try again/i)).toBeVisible({ timeout: 17000 })
    expect(Date.now() - start).toBeGreaterThanOrEqual(15000)
    expect(await tracks.evaluate((t) => t.map((x) => x.readyState))).toEqual(['ended'])
    await page.evaluate(() => window.dispatchEvent(new Event('grant-camera')))
    await expect
      .poll(() => tracks.evaluate((t) => t.map((x) => x.readyState)))
      .toEqual(['ended', 'ended'])
    await expect(button(page, /try again/i)).toBeVisible()
  })

  test('paused video resumes and a muted stream can reopen without losing calibration', async ({
    page,
  }) => {
    const tracks = await setup(page)
    const video = page.locator('video')
    const before = await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      return v.currentTime
    })
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 4500 })
      .toBeGreaterThan(before + 0.1)
    expect(await tracks.evaluate((t) => t.length)).toBe(1)
    await video.evaluate((v: HTMLVideoElement) => {
      v.pause()
      const play = v.play.bind(v)
      v.play = () => {
        v.play = play
        return Promise.reject(new Error('stalled'))
      }
      ;(v.srcObject as MediaStream).getVideoTracks()[0].dispatchEvent(new Event('mute'))
    })
    await expect
      .poll(() => tracks.evaluate((t) => t.map((x) => x.readyState)))
      .toEqual(['ended', 'live'])
    await expect(button(page, /create room/i)).toBeEnabled()
    await button(page, /back/i).click()
    expect(await tracks.evaluate((t) => t.every((x) => x.readyState === 'ended'))).toBe(true)
  })

  test('sharing while hidden preserves the vote and resumes paused video on return', async ({
    page,
  }) => {
    const tracks = await setup(page)
    await button(page, /create room/i).click()
    await button(page, /ready up/i).click()
    await expect(button(page, /cancel ready/i)).toBeVisible()
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      const video = document.querySelector('video')!
      video.pause()
      const stream = video.srcObject as MediaStream
      stream.getVideoTracks()[0].dispatchEvent(new Event('mute'))
    })
    // Stay hidden past both deadlines.
    await page.waitForTimeout(5200)
    await expect(page.locator('.camera video')).toHaveJSProperty('paused', true)
    await expect(button(page, /cancel ready/i)).toBeEnabled()
    await page.evaluate(() => {
      Reflect.deleteProperty(document, 'hidden')
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await expect(page.locator('.camera video')).toHaveJSProperty('paused', false, { timeout: 1500 })
    await expect(button(page, /cancel ready/i)).toBeEnabled()
    expect(await tracks.evaluate((t) => t.map((x) => x.readyState))).toEqual(['live'])
    await button(page, /leave room/i).click()
    expect(await tracks.evaluate((t) => t[0].readyState)).toBe('ended')
  })

  test('a frozen stream that cannot restart offers retry within five seconds', async ({ page }) => {
    const tracks = await setup(page)
    await page.evaluate(() => {
      const v = document.querySelector('video')!
      v.pause()
      v.play = async () => {}
      navigator.mediaDevices.getUserMedia = async () => {
        throw new Error('busy')
      }
    })
    await expect(button(page, /try again/i)).toBeVisible({ timeout: 5000 })
    expect(await tracks.evaluate((t) => t[0].readyState)).toBe('ended')
  })

  test('a silent worker has a separate five-second deadline', async ({ page }) => {
    const tracks = await setup(page)
    await page.evaluate(() => {
      Worker.prototype.postMessage = ({ bitmap }) => bitmap.close()
    })
    await expect(button(page, /try again/i)).toBeVisible({ timeout: 6500 })
    await expect(page.getByRole('alert')).toContainText('tracking timed out')
    expect(await tracks.evaluate((t) => t.map((x) => x.readyState))).toEqual(['ended'])
  })

  test('camera failure withdraws votes and retry preserves the match seat', async ({
    page,
    browser,
  }) => {
    const tracks = await setup(page)
    await button(page, /create room/i).click()
    const invite = await page.getByLabel('Invite link').inputValue()
    const guest = await browser.newPage()
    await guest.goto(invite + '&sim=1')
    await guest.getByLabel('Player name').fill('Tiger')
    await button(guest, /join room/i).click()
    const fail = async () => {
      await tracks.evaluate((t) => t.at(-1)!.dispatchEvent(new Event('ended')))
      await expect(button(page, /try again/i)).toBeVisible()
    }
    await button(page, /ready up/i).click()
    await expect(guest.locator('.slot.p0')).toContainText('✓ Ready')
    await fail()
    await expect(button(page, /ready up/i)).toBeDisabled({ timeout: 2000 })
    await expect(guest.locator('.slot.p0')).toContainText('Not ready')
    await button(page, /try again/i).click()
    await button(page, /ready up/i).click()
    await button(guest, /ready up/i).click()
    await expect(page.locator('[data-phase=battle]')).toBeVisible()
    await fail()
    await button(page, /try again/i).click()
    await expect(page.getByTestId('tracking')).toBeVisible()
    await expect(page.locator('[data-phase=battle]')).toBeVisible()
    await expect(page.locator('.hp.p0')).toContainText('Fox • YOU')
    expect(page.url()).toBe(invite)
    for (let round = 1; round <= 3; round++) {
      await expect(guest.locator('[data-phase=battle]')).toBeVisible()
      const steps = await guest.locator('.sequence > div').count()
      for (let step = 0; step < steps; step++)
        await guest.keyboard.press(String(signs.indexOf(await signAt(guest, step)) + 1))
      await expect(guest.locator('[data-phase=attack]')).toBeVisible()
    }
    await button(page, /rematch/i).click()
    await expect(button(guest, /accept rematch/i)).toBeVisible()
    await fail()
    await expect(button(page, /rematch/i)).toBeDisabled()
    await expect(button(guest, /^rematch$/i)).toBeVisible()
    await button(page, /try again/i).click()
    await expect(button(page, /rematch/i)).toBeEnabled()
    await button(page, /leave room/i).click()
    expect(await tracks.evaluate((t) => t.every((x) => x.readyState === 'ended'))).toBe(true)
    await guest.close()
  })
})

test('production Settings shows the build ID', async ({ page }) => {
  await page.goto('http://127.0.0.1:4174/')
  await button(page, /settings/i).click()
  const id = page.locator('dialog .buildId')
  await expect(id).toHaveText(/^Build .{1,12}$/, { useInnerText: true })
  if (process.env.BUILD_ID?.trim())
    await expect(id).toHaveText('Build ' + process.env.BUILD_ID.trim().slice(0, 12))
})

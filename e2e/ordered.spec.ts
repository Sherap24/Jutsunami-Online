import { expect, test, type Page } from '@playwright/test'
import { setTimeout as wait } from 'node:timers/promises'
import { alternative, signs, type Sign } from '../shared'

for (const transport of ['ws', 'http']) {
  for (const rtt of [400, 0, 200, 800]) {
    test(`ordered ${transport} ${rtt}ms`, async ({ page, browser }) => {
      const http = transport === 'http'
      let sent = 0
      let failed = false
      let round = 1
      let attempt = 0
      const jitter = () => (rtt ? (++sent % 2 ? 35 : -35) : 0)
      if (http) {
        await page.route('**/api/duel', async (route) => {
          const event = route.request().postDataJSON().event
          if (event.type !== 'sign' && event.type !== 'poll') return route.continue()
          const sign = event.type === 'sign'
          const n = sign ? ++attempt : 0
          // Drop an early step at 200 ms to exercise input while reconnecting.
          // Otherwise lose the final step so recovery must work without more input.
          if (round === 3 && n === (rtt === 200 ? 2 : 4)) {
            failed = true
            return route.abort()
          }
          // Force an older request to arrive after its successor.
          await wait(rtt / 2 + jitter() + (round === 2 && n === 1 ? 550 : 0))
          const response = await route.fetch()
          await wait(rtt / 2)
          await route.fulfill({ response })
        })
      } else {
        await page.routeWebSocket(/\/ws(\?|$)/, (socket) => {
          const server = socket.connectToServer()
          server.onMessage((message) => {
            const event = JSON.parse(String(message))
            const delay = event.type === 'state' ? rtt / 2 + jitter() : 0
            setTimeout(() => socket.send(message), delay)
          })
          socket.onMessage((message) => {
            if (JSON.parse(String(message)).type !== 'sign') return server.send(message)
            setTimeout(() => server.send(message), rtt / 2)
          })
        })
      }
      const guest = await browser.newPage()
      const click = (p: Page, name: RegExp) => p.getByRole('button', { name }).click()
      await page.goto(http ? 'http://127.0.0.1:4175/?sim=1' : '/?sim=1')
      await click(page, /play a friend/i)
      await page.getByLabel('Player name').fill('Host')
      await click(page, /create room/i)
      await guest.goto((await page.getByLabel('Invite link').inputValue()) + '&sim=1')
      await guest.getByLabel('Player name').fill('Guest')
      await click(guest, /join room/i)
      await Promise.all([page, guest].map((p) => click(p, /ready up/i)))
      for (round = 1; round <= 3; round++) {
        attempt = 0
        for (const p of [page, guest]) await expect(p.locator('[data-phase=battle]')).toBeVisible()
        const slots = page.locator('.sequence > div')
        const steps = await slots.count()
        const start = Date.now()
        let i = 0
        for (let step = 0; step < steps; step++) {
          // Each sign is revealed locally, without waiting for the server.
          await expect(slots.nth(step)).toHaveAttribute('data-sign', /./, { timeout: 180 })
          const next = (await slots.nth(step).getAttribute('data-sign')) as Sign
          for (const sign of next === '67' ? alternative : [next]) {
            if (i) await wait(Math.max(0, start + i * 300 - Date.now()))
            await page.keyboard.press(String(signs.indexOf(sign) + 1))
            if (i++ === 0 && rtt >= 400)
              await expect.soft(page.locator('.sequence .done')).toHaveCount(1, { timeout: 180 })
          }
        }
        for (const p of [guest, page]) {
          await expect(p.getByTestId('hp-1')).toHaveText(['', '66 HP', '32 HP', '0 HP'][round], {
            timeout: 3200,
          })
          await expect(p.getByTestId('hp-0')).toHaveText('100 HP')
        }
      }
      if (http) expect(failed).toBe(true)
      for (const p of [page, guest]) {
        await expect(p.getByTestId('winner')).toHaveText('Host wins!')
        await expect(p.locator('.stats')).toContainText('3 hits')
      }
      if (http) await page.unrouteAll({ behavior: 'wait' })
      await guest.close()
    })
  }
}

test('HTTP sign survives a 14 second dropout without closing the duel', async ({
  page,
  browser,
}) => {
  let until = 0
  let attempts = 0
  let delivered = 0
  await page.route('**/api/duel', (route) => {
    const sign = route.request().postDataJSON().event.type === 'sign'
    if (sign && !until) until = Date.now() + 14000
    if (Date.now() < until) {
      if (sign) attempts++
      return route.abort()
    }
    if (sign) delivered++
    return route.continue()
  })
  const guest = await browser.newPage()
  await page.goto('http://127.0.0.1:4175/?sim=1')
  await page.getByRole('button', { name: /play a friend/i }).click()
  await page.getByLabel('Player name').fill('Host')
  await page.getByRole('button', { name: /create room/i }).click()
  const invite = await page.getByLabel('Invite link').inputValue()
  const joined = Date.now()
  await guest.goto(invite + '&sim=1')
  await guest.getByLabel('Player name').fill('Guest')
  await guest.getByRole('button', { name: /join room/i }).click()
  for (const p of [page, guest]) await p.getByRole('button', { name: /ready up/i }).click()
  await expect(page.locator('[data-phase=battle]')).toBeVisible()
  // Start immediately after a persisted heartbeat so the seat stays inside its 18s window.
  await wait(Math.max(0, joined + 5100 - Date.now()))
  await page.waitForResponse(
    (res) => res.url().endsWith('/api/duel') && res.request().postDataJSON().event.type === 'poll',
  )
  await page.keyboard.press('1')
  await expect(page.locator('.status')).toHaveText('Reconnecting…')
  await expect(guest.locator('.hp.p0 .lit')).toHaveCount(1, { timeout: 18000 })
  expect(attempts).toBeGreaterThan(10)
  expect(delivered).toBe(1)
  await expect(page.getByTestId('prompt')).toHaveAttribute('data-sign', 'fist')
  await page.keyboard.press('2')
  await page.keyboard.press('3')
  for (const p of [page, guest]) await expect(p.getByTestId('hp-1')).toHaveText('66 HP')
  await guest.close()
})

import { expect, test, type Page } from '@playwright/test'
import { button, fakeTracking, prepare, winRound } from './players'

// The Cloudflare edition on its local runtime. The game, socket, room and storage
// are real.
test.use({ baseURL: 'http://127.0.0.1:4176' })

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

  // The relay password goes only to seated players who both have video on.
  for (const player of [page, rival]) await expect(player.getByText(/can see you\.$/)).toBeVisible()
  const relay = (player: Page, token?: string) =>
    player.evaluate(async (guess) => {
      const room = new URLSearchParams(location.search).get('room')
      const response = await fetch('/api/ice', {
        method: 'POST',
        body: JSON.stringify({ room, token: guess ?? sessionStorage.getItem('seat:' + room) }),
      })
      return { status: response.status, body: await response.json() }
    }, token)
  for (const player of [page, rival])
    expect(await relay(player)).toEqual({ status: 200, body: { iceServers: [] } })
  expect((await relay(page, crypto.randomUUID())).status).toBe(403)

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

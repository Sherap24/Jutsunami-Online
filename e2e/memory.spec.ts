import { expect, test, type Page } from '@playwright/test'
import { signs, type Sign } from '../shared'

for (const [transport, origin] of [
  ['ws', 'http://127.0.0.1:4173'],
  ['http', 'http://127.0.0.1:4175'],
]) {
  test(`memory mode hides the combo over ${transport}`, async ({ page: host, browser }) => {
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const both = [host, guest]
    const click = (p: Page, name: RegExp) => p.getByRole('button', { name }).click()
    const visible = (p: Page) => p.locator('.sequence [data-sign]')
    await host.goto(origin + '/?sim=1')
    await click(host, /play a friend/i)
    await host.getByLabel('Player name').fill('Host')
    await click(host, /create room/i)
    await guest.goto((await host.getByLabel('Invite link').inputValue()) + '&sim=1')
    await guest.getByLabel('Player name').fill('Guest')
    await click(guest, /join room/i)

    // Changing the mode withdraws a vote made for the old one. Only the host chooses.
    await expect(guest.getByText('Mode • One at a time')).toBeVisible()
    await expect(guest.getByRole('button', { name: /^memory$/i })).toHaveCount(0)
    await click(guest, /ready up/i)
    await expect(host.locator('.slot.p1')).toContainText('✓ Ready')
    await click(host, /^memory$/i)
    await expect(guest.getByText('Mode • Memory')).toBeVisible()
    await expect(guest.getByRole('button', { name: /^ready up/i })).toBeVisible()
    await host.screenshot({ path: test.info().outputPath('lobby.png') })
    await guest.screenshot({ path: test.info().outputPath('lobby-mobile.png') })
    for (const p of both) await click(p, /ready up/i)

    const combos: Sign[][] = []
    for (let round = 1; round <= 2; round++) {
      await expect(host.locator('[data-phase=countdown]')).toBeVisible()
      await expect(host.locator('.sequence .secret')).toHaveCount(0)
      const combo = (await visible(host).evaluateAll((els) =>
        els.map((el) => el.getAttribute('data-sign')),
      )) as Sign[]
      combos.push(combo)
      for (const p of both) await expect(p.locator('[data-phase=battle]')).toBeVisible()
      for (const p of both) await expect(visible(p)).toHaveCount(0)
      await expect(host.locator('.prompts')).not.toContainText(/palm|fist|peace|six/i)
      if (round === 1) {
        await host.screenshot({ path: test.info().outputPath('battle.png') })
        await guest.screenshot({ path: test.info().outputPath('battle-mobile.png') })
        // A forgotten sign comes back, then the following one is hidden again.
        await expect(visible(host)).toHaveCount(1, { timeout: 7500 })
        await expect(host.getByTestId('prompt')).toHaveAttribute('data-sign', combo[0])
      }
      for (const [i, sign] of combo.entries()) {
        await host.keyboard.press(String(signs.indexOf(sign) + 1))
        if (i < combo.length - 1) await expect(visible(host)).toHaveCount(i + 1)
      }
      for (const p of both)
        await expect(p.getByTestId('hp-1')).toHaveText(round === 1 ? '66 HP' : '32 HP')
      // The player who lost the race gets to see the answer.
      await expect(visible(guest)).toHaveCount(combo.length)
    }
    expect(combos[1]).not.toEqual(combos[0])
    await guest.close()
  })
}

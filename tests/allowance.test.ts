import test from 'node:test'
import assert from 'node:assert/strict'
import {
  Allowance,
  block,
  blocksPerNetwork,
  lease,
  leasesPerDay,
  leasesPerNetwork,
  network,
} from '../cloudflare/allowance'
import { refusal, untilReset } from '../src/limit'

const midnight = 86_400_000 * 20_000
function day() {
  const store = new Map<string, unknown>()
  const allowance = new Allowance({
    get: <T>(key: string) => structuredClone(store.get(key)) as T | undefined,
    put: (key, value) => void store.set(key, structuredClone(value)),
  })
  return { store, allowance }
}

test('one network can use only its share of the day, and others still play', () => {
  const { allowance } = day()
  for (let i = 0; i < blocksPerNetwork; i++) assert.equal(allowance.takeBlock('a', midnight), true)
  assert.equal(allowance.takeBlock('a', midnight + 86_399_999), false)
  assert.equal(allowance.takeBlock('b', midnight + 86_399_999), true)
  assert.equal(allowance.takeBlock('a', midnight + 86_400_000), true)
  assert.ok(block * blocksPerNetwork <= 15_000)
})

test('backup video stays within half of the free requests even if every picture counts', () => {
  const { allowance } = day()
  for (let i = 0; i < leasesPerNetwork; i++) assert.equal(allowance.takeLease('a', midnight), true)
  assert.equal(allowance.takeLease('a', midnight), false)
  for (let i = leasesPerNetwork; i < leasesPerDay; i++)
    assert.equal(allowance.takeLease('n' + i, midnight), true)
  assert.equal(allowance.takeLease('late', midnight), false)
  assert.equal(allowance.takeLease('late', midnight + 86_400_000), true)
  assert.ok(leasesPerDay * lease.pictures <= 50_000)
})

test('addresses are never stored, and names change every day', async () => {
  const { allowance, store } = day()
  const name = await allowance.name('203.0.113.7', midnight)
  assert.equal(await allowance.name('203.0.113.7', midnight + 5), name)
  allowance.takeBlock(name, midnight)
  assert.ok(!JSON.stringify([...store]).includes('203.0.113'))
  assert.notEqual(await allowance.name('203.0.113.7', midnight + 86_400_000), name)
})

test('an IPv6 home counts as one network', () => {
  assert.equal(network('203.0.113.7'), '203.0.113.7')
  const home = network('2001:db8:0:12::1')
  assert.equal(network('2001:0db8:0000:0012:aaaa:bbbb:cccc:dddd'), home)
  assert.notEqual(network('2001:db8:0:13::1'), home)
  assert.equal(network('2001:db8::1'), '2001:db8:0:0')
})

test('a player learns that the day is used up, from us or from Cloudflare', async () => {
  const limited = Response.json(
    { events: [{ type: 'error', message: 'Full.', limit: true }] },
    { status: 503 },
  )
  assert.equal((await refusal(limited))?.limit, true)
  assert.equal((await refusal(new Response('error code: 1027', { status: 429 })))?.limit, true)
  const busy = Response.json({ events: [{ type: 'error', message: 'Slow.' }] }, { status: 429 })
  assert.deepEqual(await refusal(busy), { message: 'Slow.', limit: false })
  assert.equal(await refusal(Response.json({}, { status: 404 })), undefined)
  assert.match(untilReset('Full.', midnight), /^Full\. They’re back at .+ fight a bot\.$/)
})

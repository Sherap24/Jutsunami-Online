import test from 'node:test'
import assert from 'node:assert/strict'
import { FaceHost, type Seated } from '../cloudflare/face'
import { lease } from '../cloudflare/allowance'

class Wire {
  seated: Seated | null = null
  heard: (string | ArrayBuffer)[] = []
  code?: number
  send(message: string | ArrayBuffer) {
    this.heard.push(message)
  }
  close(code?: number) {
    this.code ??= code
  }
  serializeAttachment(value: Seated) {
    this.seated = value
  }
  deserializeAttachment() {
    return this.seated
  }
}
function route(leases = Infinity) {
  const wires: Wire[] = []
  let granted = 0
  const host = new FaceHost(
    () => wires.filter((w) => w.code === undefined),
    async (token) => ({ host: 0, guest: 1 })[String(token)] ?? null,
    async () => granted < leases && !!++granted,
  )
  const open = () => {
    const wire = new Wire()
    wires.push(wire)
    return wire
  }
  const join = async (token: string) => {
    const wire = open()
    await host.message(wire, token, 0)
    return wire
  }
  return { host, open, join, granted: () => granted }
}
const picture = (size = 6000) => new ArrayBuffer(size)

test('pictures reach only the other seated player', async () => {
  const { host, open, join } = route()
  const stranger = open()
  const a = await join('host')
  const b = await join('guest')
  const sent = picture()
  await host.message(a, sent, 0)
  assert.deepEqual(b.heard, ['ready', sent])
  assert.deepEqual(a.heard, ['ready'])
  assert.deepEqual(stranger.heard, [])
  await host.message(stranger, picture(), 0)
  assert.equal(stranger.code, 1008)
  assert.equal((await join('guess')).code, 1008)
  const again = await join('guest')
  assert.equal(b.code, 1008)
  await host.message(a, sent, 0)
  assert.deepEqual(again.heard, ['ready', sent])
})

test('large, fast or unexpected messages close the route', async () => {
  const { host, join } = route()
  const big = await join('host')
  await host.message(big, picture(17_000), 0)
  assert.equal(big.code, 1008)
  const fast = await join('host')
  for (let i = 0; i < 21; i++) await host.message(fast, picture(), 0)
  assert.equal(fast.code, 1008)
  const empty = await join('host')
  await host.message(empty, picture(0), 5000)
  assert.equal(empty.code, 1008)
  const text = await join('host')
  await host.message(text, 'hello', 5000)
  assert.equal(text.code, 1008)
})

test('a lease ends by time or by pictures, and a refusal closes both players', async () => {
  const { host, join, granted } = route(2)
  const a = await join('host')
  const b = await join('guest')
  // Pictures that arrive together share one request for a lease.
  await Promise.all([host.message(a, picture(), 0), host.message(b, picture(), 0)])
  assert.equal(granted(), 1)
  await host.message(a, picture(), lease.ms - 1)
  assert.equal(granted(), 1)
  await host.message(a, picture(), lease.ms)
  assert.equal(granted(), 2)
  for (let i = 1; i < lease.pictures; i++)
    await host.message(i % 2 ? a : b, picture(), lease.ms + i * 55)
  assert.equal(a.code, undefined)
  await host.message(a, picture(), lease.ms * 2 - 1)
  assert.deepEqual([a.code, b.code], [1013, 1013])
})

// Creates and closes a real room, because the page loads even when duels are down.
const site = process.argv[2] ?? 'https://jutsunami.playa.workers.dev'

function duel() {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(site.replace(/^http/, 'ws') + '/ws', {
      headers: { Origin: site },
    })
    const timer = setTimeout(() => reject(new Error('No answer in 15 seconds')), 15_000)
    const finish = (settle, value) => {
      clearTimeout(timer)
      settle(value)
      socket.close()
    }
    socket.onopen = () => socket.send(JSON.stringify({ type: 'create', name: 'Check' }))
    socket.onerror = () => finish(reject, new Error('Could not connect to the game server'))
    socket.onmessage = ({ data }) => {
      const event = JSON.parse(data)
      if (event.type === 'error') finish(reject, new Error(event.message))
      if (event.type !== 'welcome') return
      socket.send(JSON.stringify({ type: 'leave' }))
      finish(resolve)
    }
  })
}

let problem
for (let attempt = 1; attempt <= 3; attempt++) {
  try {
    const page = await fetch(site, { signal: AbortSignal.timeout(15_000) })
    if (!page.ok) throw new Error('The page answered ' + page.status)
    await duel()
    console.log('Page and friend duels work.')
    process.exit(0)
  } catch (error) {
    problem = error.message
    console.log('Attempt ' + attempt + ': ' + problem)
    if (attempt < 3) await new Promise((done) => setTimeout(done, 20_000))
  }
}
console.error(problem)
process.exit(1)

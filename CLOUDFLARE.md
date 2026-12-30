# Cloudflare edition

A second way to host the same game, on your own Cloudflare account. Each duel gets its own small server (a Durable Object) and players stay connected to it by WebSocket, so nothing polls and there is no shared 100-room limit. The Sites edition is unaffected.

## Launch

You need a free Cloudflare account. From the repository root, with Node 24:

```sh
npm ci
npx wrangler login
npm run deploy:cloudflare
```

The last command prints the address, such as `https://jutsunami.<your-subdomain>.workers.dev`. Invites use whatever address the game is opened on. To try it locally without an account, run `npm run dev:cloudflare`.

Stay on the **Workers Free** plan and Cloudflare stops serving at the daily limit instead of charging. Limits reset at 00:00 UTC.

## What the free plan fits

Counted by `tests/cloudflare.test.ts` for one three-round match with a lobby and results screen, using Cloudflare's [published limits](https://developers.cloudflare.com/durable-objects/platform/pricing/) (December 2026):

| Per day                 | Free limit | One match | Matches     |
| ----------------------- | ---------- | --------- | ----------- |
| Storage rows written    | 100,000    | 25        | about 4,000 |
| Durable Object requests | 100,000    | 10.5      | about 9,500 |

Rooms where nobody joins, long waits and reconnects use some of the same allowance, so expect fewer. The page, art and hand-tracking files are static files, which are free and do not count as requests. Check real usage in the Cloudflare dashboard after launch.

### Sharing the day out

One player must not be able to use up the day for everyone. `cloudflare/allowance.ts` counts what each network uses. IPv6 homes count as one network.

- A room pays for its storage rows and messages in blocks of 50 units, from the network that created it. One network gets 300 blocks a day, about 15% of the free rows. A room that cannot get another block closes and says so.
- Joins, invite checks and relay requests share a limit of about 30 a minute per network. New rooms and backup video connections have their own limits of about 12 a minute.
- A player who sends more than about 3 messages a second for long is disconnected. Turning video on or off never writes to storage.
- Addresses are not stored. Networks are counted under a name made with a random value that is replaced every day.

**What this cannot stop:** a refused request still counts towards the 100,000 daily Worker requests. A script that sends thousands of requests a minute can still take friend duels down until 00:00 UTC, but cannot cause a bill on Workers Free. Blocking that needs a domain on Cloudflare with a [rate limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) in front of the Worker.

### When the day is used up

Players see when duels return, in their own time, and can fight a bot, which needs no server. `.github/workflows/live.yml` creates a real room every hour. It opens a GitHub issue when that fails and closes it when duels return. Errors also appear in the Worker's logs on the Cloudflare dashboard. Request logs are off, because they would hold invite codes.

On one development machine, 300 matches ran at the same time with every match finishing. That shows the rooms are independent. It does not measure Cloudflare's network.

## When networks block video

Live video first tries to run straight between players. Some networks, often mobile ones, block that. After four seconds the game sends small pictures through this project's own Worker instead (`/face`), while the direct call keeps trying. That route shows about 8 pictures a second at 240 pixels on the long side.

It works on the free plan, which stops at its limits instead of charging:

- Cloudflare counts 20 incoming pictures as one request on paid plans. Its [pricing page](https://developers.cloudflare.com/durable-objects/platform/pricing/) does not say so for the free plan (December 2026), so the limits below assume every picture counts as one.
- Video is handed out in two-minute leases of 2,000 pictures, at most 25 a day across all rooms and 6 for one network. That is about 8 five-minute duels, and at most half of the 100,000 daily requests. When the leases are gone, blocked pairs see characters until 00:00 UTC. Raise `leasesPerDay` in `cloudflare/allowance.ts` only once the counting rule is confirmed.
- To switch it off, set `BACKUP_VIDEO` to `off` in `cloudflare/wrangler.jsonc` and publish.
- Only seated players who both have video on can connect. Oversized or fast senders are closed. Pictures are never stored.
- **Stay on Workers Free.** On a paid plan the same traffic could be charged.
- Cloudflare's terms limit serving video through its CDN on free plans. They do not clearly say whether small pictures over a Worker's WebSocket count. Check with Cloudflare before this grows large.

Settings shows the route in use during a duel: `direct`, `backup` or `none`.

## Optional relay

A TURN relay gives smoother video than the backup route when a direct call is blocked.

**Only use a relay account that has no payment method.** The relay password reaches players' browsers, so someone can copy it and push their own traffic through the relay. With no card on file, the worst result is that the free allowance runs out and relayed video stops.

Do not use Cloudflare's TURN service here. It needs billing, its [spending limits](https://developers.cloudflare.com/billing/manage/spend-management/) cover only Workers and Durable Objects, and [budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) do not stop usage (checked December 2026).

To add a relay, run these and paste each value when asked. Separate several addresses with commas.

```sh
npx wrangler secret put RELAY_URLS -c cloudflare/wrangler.jsonc
npx wrangler secret put RELAY_USERNAME -c cloudflare/wrangler.jsonc
npx wrangler secret put RELAY_PASSWORD -c cloudflare/wrangler.jsonc
```

## How it works

- `cloudflare/worker.ts` accepts `/ws`, checks the page origin, applies the per-network limits and passes the socket to the room named by the invite code. It also answers invite checks.
- `cloudflare/room.ts` runs the shared rules in `server/rooms.ts` for one duel. Cloudflare may unload an idle room while players stay connected, and an idle room costs no running time. The room is therefore saved whenever its phase, players or votes change. Signs made since the last save and video consent are kept on the player's socket, which costs no write.
- `cloudflare/face.ts` is the backup video route, in its own object per duel so pictures never delay signs. One shared object, `VideoLeases`, shares out the day's allowance and video leases.
- Deadlines use one alarm, never a repeating timer, because a timer would keep the room running.
- Browsers ping every 3 seconds. Cloudflare answers most pings without waking the room. Every fifth one compares clocks and lets the room notice a rival that went silent without closing, which can take about 35 seconds.
- A closed room deletes all its storage.

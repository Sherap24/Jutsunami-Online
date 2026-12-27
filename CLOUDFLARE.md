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

On one development machine, 300 matches ran at the same time with every match finishing. That shows the rooms are independent. It does not measure Cloudflare's network.

## Video relay

Live video usually runs straight between players. Some networks, often mobile ones, block that, and those pairs need a TURN relay. Without one, the game says video could not connect and the duel carries on.

**Only use a relay account that has no payment method.** The relay password reaches players' browsers, so someone can copy it and push their own traffic through the relay. With no card on file, the worst result is that the free allowance runs out and relayed video stops.

Do not use Cloudflare's TURN service here. It needs billing, its [spending limits](https://developers.cloudflare.com/billing/manage/spend-management/) cover only Workers and Durable Objects, and [budget alerts](https://developers.cloudflare.com/billing/manage/budget-alerts/) do not stop usage (checked December 2026).

To add a relay, run these and paste each value when asked. Separate several addresses with commas.

```sh
npx wrangler secret put RELAY_URLS -c cloudflare/wrangler.jsonc
npx wrangler secret put RELAY_USERNAME -c cloudflare/wrangler.jsonc
npx wrangler secret put RELAY_PASSWORD -c cloudflare/wrangler.jsonc
```

## How it works

- `cloudflare/worker.ts` accepts `/ws`, checks the page origin, limits each address to about 12 new rooms a minute and passes the socket to the room named by the invite code. It also answers invite checks.
- `cloudflare/room.ts` runs the shared rules in `server/rooms.ts` for one duel. Cloudflare may unload an idle room while players stay connected, and an idle room costs no running time. The room is therefore saved whenever its phase, players or votes change. Signs made since the last save are kept on the player's socket, which costs no write.
- Deadlines use one alarm, never a repeating timer, because a timer would keep the room running.
- Browsers ping every 3 seconds. Cloudflare answers most pings without waking the room. Every fifth one compares clocks and lets the room notice a rival that went silent without closing, which can take about 35 seconds.
- A closed room deletes all its storage.

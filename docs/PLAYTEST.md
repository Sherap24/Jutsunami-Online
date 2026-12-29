# Jutsunami friend playtest

[Open Jutsunami](https://jutsunami.playa.workers.dev/) in a full browser on each device. Anyone with the site link can play without signing in. No changes to your existing domain are needed.

1. The host chooses **Play a friend**, enters a nickname, enables the camera and holds one open palm toward it until calibrated. Choose **Create room** and send the invite privately using **Share** where supported or **Copy link**. Keep the tab open.
2. The guest opens that room link. We check availability before camera setup. Enter a nickname, calibrate, then choose **Join room**. Both players choose **Ready up**.
3. Follow the signs left to right. For Six Seven, hold both palms upward, start with one a little higher, swap their heights and swap back. Small motions work best with both hands apart and in frame. The one-hand alternative is peace, fist, peace.
4. Try a rematch. If you briefly lose the connection, reload in the same tab to recover your seat. After expiry, create a new room.

Use a nickname you are comfortable sharing. Whoever opens a fresh invite first can take the other seat. Keep the link out of public posts. Hand tracking runs in the browser. Without live video, only game data goes to the server. With it, friends see each other directly, or through the server when a network blocks that. Room snapshots include names, seat tokens, progress and timestamps. Explicit leave deletes the room. Expired rows become inaccessible and are reclaimed in batches during new admissions. The host may maintain separate infrastructure logs.

## What protects a match

The rest of this page describes the older [Sites edition](https://jutsunami-online.effervescentfacet8.chatgpt.site/). See [CLOUDFLARE.md](../CLOUDFLARE.md) for the current one.

The Sites build uses one HTTPS origin, a Worker and D1. Each 10-character room has a revision. A conflicting write retries against the newly committed version up to five attempts. The first valid finish committed wins. Simultaneous replies cannot both deduct HP. Different network delays still affect play. A modified client can forge a sign, so use this for friendly games.

Each browser runs one poll at a time with jitter and backoff. During a countdown or attack it sleeps until the deadline. A player who has not voted polls more slowly, because a match needs both votes. Signs go immediately. A guest chooses its own seat token, so repeating a join whose reply was lost returns the same seat. After losing contact, a client keeps trying for at least 70 seconds, longer than the server holds the seat. The server skips unchanged state payloads, persists heartbeats at most once per five seconds per seat, marks a seat offline after 18 seconds since its last saved heartbeat and gives either player 10 minutes to reclaim a lobby seat. From the first countdown through results, each player has 45 seconds after going offline. An idle game expires after 30 minutes.

New rooms are limited to 12 attempts per minute per rotating hashed IP bucket with a shared fallback. The server enforces a 1 KiB request limit and caps admission at 100 active rooms. At capacity only, a new room can replace the longest-silent lobby if everyone in it has been silent for more than 63 seconds. This can shorten the invite window. If no lobby qualifies, new players see “All arenas are busy.” Matches that have started are never replaced. Local SQLite tests cover admission and concurrent replacements. The public service has no measured concurrency guarantee.

## Before promoting it widely

- Budget requests. A simulated session with a one-minute wait, one match and 20 seconds of results takes about 170 requests. Rooms that play nonstop average about 3.2 requests per second each. Run `npm run load -- 25 50 100` to compare changes. It plays that many rooms with the real client and edge code on a virtual clock, with database queries running one at a time. It models queueing only. With 100 rooms, replies stay fast at 1 ms per query and queue heavily at 2 ms (`QUERY_MS=2`), so measure the real query time before raising the 100-room cap.
- [Sites](https://learn.chatgpt.com/docs/sites/usage-and-cost) hosting is free through January 31, 2027. After that, traffic beyond the plan's monthly allowance is charged. Check actual Sites quotas and database usage before raising limits. The [direct Workers plan limits](https://developers.cloudflare.com/workers/platform/limits/) may differ.
- Use a separate test environment. Ramp from 1 to 5, 10, 25 and 50 simultaneous rooms, include reconnects and simultaneous finishes, and track p95 sign acknowledgement, error rates, write retries, timeouts, mismatched HP and room expiry. Stop on divergent outcomes, sustained errors or quota pressure. Reserve capacity for existing players and rate-limit repeated invalid joins and polls at the edge.
- If polling dominates, consider one WebSocket coordinator per room with alarms for deadlines, e.g. [Durable Objects](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/) on a compatible host. Check [limits](https://developers.cloudflare.com/durable-objects/platform/limits/) and [pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) first. The present Sites project uses D1. A separate host or additional binding support would be required. Keep models and art on a CDN and never proxy camera video.
- For a personal domain later, use a dedicated subdomain to isolate the game from the main website. A [Quick Tunnel](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) requires a running local server and has no uptime guarantee. [Render Free](https://render.com/docs/free) can sleep after inactivity, interrupting in-memory sessions. The Sites link avoids both dependencies for this pilot.

## Release and verification

Use Node 24 in the repository root. Run `npm ci`, `npm test` and `npm run e2e` for the local WebSocket edition. Run `npm run build:site` last for Sites. Use a clean build directory for a release. Include the source manifest, dist/client, dist/server, dist/.openai and the drizzle migrations with their journal. Keep the Sites source repository separate from the GitHub development repository. The tracked project ID identifies this game and grants no write access.

For one disposable match on an authorized origin run `node scripts/duel-smoke.mjs https://jutsunami-online.effervescentfacet8.chatgpt.site`. This creates two synthetic seats and checks joining, rejecting an invalid token, simultaneous finishes, KO, rematch and leave. It does not test camera accuracy or run a load test. Before a larger release, test two physical webcams, real phones, background-tab recovery, cold model downloads and cross-region play.

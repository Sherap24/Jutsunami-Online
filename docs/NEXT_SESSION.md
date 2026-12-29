# Continue Jutsunami Online

Work in [Sherap24/Jutsunami-Online](https://github.com/Sherap24/Jutsunami-Online). The browser game lives at the repository root. The original Python project is independent. The first ten commits here preserve the changes to the game from the original sprint through 6341bd3. Their IDs changed when the web directory became the root.

## Start here

Read [AGENTS.md](../AGENTS.md) and [PRODUCT.md](PRODUCT.md). Check git status and the current branch before editing. Use a feature branch for ongoing work. The main chat coordinates the vision, duel and QA roles. The profiles in .codex/agents work without the original chat history.

Use Node 24 and npm. A fresh machine needs network access for npm and two checksum-verified Google models. No API keys or cloud accounts are needed locally.

```sh
npm ci
npm test
npm run dev
```

Visit http://localhost:3000. For a camera-free development duel, open /?sim=1 and open the copied invitation in a second browser profile with &sim=1 appended. Press 1 for palm, 2 for fist, 3 for peace and 4 for Six Seven. Production strips this shortcut. Stop the dev server before release checks.

- Run `npm run e2e` for a production build, type check and the Chromium scenarios on ports 4173 to 4176. Install Chromium with `npx playwright install chromium` if there is no system Chromium.
- Run `npm run build:site` separately in a clean checkout for the hosted edition. Both builds write under dist. For Node production, run `npm run build` before `npm start`.
- [Architecture](../ARCHITECTURE.md) explains the rules. Start with shared.ts and server/rooms.ts for combat, src/main.tsx and src/Combat.tsx for the UI, and src/vision/evidence.ts, swap.ts, gate.ts and worker.ts for recognition.

## Live release

[The game](https://jutsunami.playa.workers.dev/) runs on Cloudflare. [CLOUDFLARE.md](../CLOUDFLARE.md) covers the launch steps, free limits and design. Merging on GitHub does not publish it. Settings in the game shows the build ID, so compare it with main. `npm run dev:cloudflare` runs it locally without an account.

`/?demo=1` opens Watch demo straight away, for visitors without a webcam or a friend. It is meant for links from the portfolio, so keep it working. An invite in the same link takes priority.

## Older Sites edition

[The Sites playtest](https://jutsunami-online.effervescentfacet8.chatgpt.site/) runs on Sites version 3, source ff88e97 in the separate Sites repository. The site allows guests without login. GitHub pushes do not deploy. The local Node server uses in-memory WebSockets. The hosted version uses src/http.ts, server/edge.ts and D1.

For a requested Sites release, open the existing Sites project identified by .openai/hosting.json using the Sites skill and an authorized account. Check current live version and source for intervening edits. Apply reviewed changes to that checkout, retain the project ID, D1 binding and migration journal, then build and publish to the existing audience. See [PLAYTEST.md](PLAYTEST.md) for packaging, load limits and the opt-in live smoke test. No hosting credentials are checked in.

## What to test next

1. Two friends on physical cameras should try Practice → Six Seven, then a complete duel and rematch. Small alternating palms-up movements were sometimes missed. The latest release reduced the crossing requirement to 9% and added a minimum contribution from each wrist. See [synthetic tests and limitations](SIX_SEVEN.md). Check false hits as well as misses and preserve smooth frame rates.
2. Test iOS Safari, Android Chrome, background recovery and high latency. The public service passed a synthetic two-seat match and rematch. The 100-room admission cap is a guardrail. Larger traffic still needs staged load testing.
3. Try live video between two real phones on different networks, with and without the relay in [CLOUDFLARE.md](../CLOUDFLARE.md#video-relay). Watch hand tracking speed and heat while both cameras send. Matching strangers is deliberately not built.
4. Try Practice → Rasengan on physical cameras. Tracking, dropouts and throws have only been checked with synthetic landmarks. Check how well the orb sticks to a moving hand and the frame rate on phones.
5. Fight each bot level on a physical camera and adjust the sign times in `src/bot.ts`. Try a dim room and a bright window behind you, and check that the tips in `src/vision/help.ts` appear only when they should.
6. Preserve the original fox and tiger and the five short comedy attacks. Prioritize competitive 1v1. Synchronized 2v2 is deferred. See [ROADMAP.md](ROADMAP.md) and [verification history](SPRINT_PROGRESS.md).

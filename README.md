# Jutsunami Online

**[Play online](https://jutsunami.playa.workers.dev/)** · [Watch the demo, no webcam needed](https://jutsunami.playa.workers.dev/?demo=1) · [How it works](ARCHITECTURE.md)

[![A duel: the fox lands Alien Pickup, the tiger answers with Touch Grass, then the fox lands Six Seven](docs/media/gameplay.gif)](https://jutsunami.playa.workers.dev/?demo=1)

_Highlights from a two-player match on a local server. Signs came from the development keyboard shortcut, not a camera._

Two players race through the same hand signs on webcam. The first to finish lands the hit. Play a friend by private link, or fight a bot. No accounts, microphone or public chat. Friends see each other on silent live video, which either can turn off. The older Sites edition has no video. Everything here runs separately from the Python desktop demo.

Built by [Asahi Lama Sherpa](https://www.asahilamasherpa.com).

## How it works

```mermaid
flowchart LR
  subgraph browser["Each player's browser"]
    camera[Webcam] --> worker["Web worker<br/>MediaPipe hand tracking"]
    worker --> gate["Sign rules<br/>and hold timing"]
    gate --> ui["React client"]
  end
  ui -- "sign events only" --> room["Room server<br/>turn order, damage, deadlines"]
  room -- "match state" --> ui
  ui <-. "optional silent video<br/>between friends" .-> friend["Friend's browser"]
```

- Hand tracking runs on the player's device. The server receives signs, not camera frames, unless friends share video and their network blocks a direct call.
- The server decides who finished first and how much damage lands. A client cannot set its own score.
- The same room rules run on Cloudflare, with one Durable Object per duel, and on a plain Node server. Bot duels run them inside the page.

Recognition has been tested with synthetic hand data only. There are no accuracy results from real cameras yet.

## Moves

Choose **Watch demo** to preview all five hits without enabling the camera. **Alien Pickup** scans and returns an earthling. **Touch Grass** catches a rare gamer outdoors. In **Talent Show**, one judge loves you unconditionally. Both players see the same two comedy hits in the opening rounds, then Six Seven and Aura Overload if the duel lasts that long. The next rematch opens with the unused gag.

## Project documents

[Architecture](ARCHITECTURE.md) · [Cloudflare hosting](CLOUDFLARE.md) · [Playtest guide](docs/PLAYTEST.md) · [Product](docs/PRODUCT.md) · [Roadmap](docs/ROADMAP.md) · [Current state and next steps](docs/NEXT_SESSION.md) · [Agent instructions](AGENTS.md)

## Run locally

Use Node 24 LTS (minimum 22.12) with npm. From the repository root run these commands.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Development binds to loopback. Dev and build automatically prepare MediaPipe files from npm and fetch the pinned [Google hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) and [Pose Landmarker Lite](https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task) once, checking both SHA-256 digests. A fresh build needs network access. All runtime assets load from the same origin. For a corporate proxy, use current Node 24 with standard HTTPS_PROXY settings.

## Play with a friend

1. Use separate laptops with front-facing webcams. A camera needs a **trusted HTTPS** page or loopback. An ordinary HTTP LAN IP will generally fail. Both browsers must reach one server.
2. For a private two-laptop test without deployment, run the app on laptop A. If A already accepts SSH from B, on B run `ssh -N -L 3000:127.0.0.1:3000 USER@HOST`, replacing USER and HOST with the login and address of A. Keep that terminal open. Each laptop now reaches the same service at `http://localhost:3000`. Close the tunnel afterward with Ctrl+C. Alternatively, use a single trusted HTTPS host accessible to both of you.
3. On A, choose **Play a friend**, enter a nickname, enable the camera, and hold up one open palm until calibrated. Try the other sign tiles, then choose **Create room**. Send **Copy link** privately to B. Keep your tab open.
4. On B, open the link, pick another name, calibrate, then **Join room**. Both choose **Ready up**. After the countdown, make the highlighted sign. The next one appears when it lands. The host can choose **Memory** in the lobby to show the combo only during the countdown. Avoid showing your other hand until Six Seven. Hold each pose until it checks off.
5. Start with an open palm, make a fist, then show a V. First completion scores 34 damage. For Six Seven, face both palms toward the ceiling as if balancing two trays, one high and one low. Swap heights twice in opposite directions. A one-hand alternative is peace → fist → peace. Six Seven scores 50. Damage stops at zero.
6. At the KO, save a scorecard locally or vote **Rematch** on both screens. To change opponents, **Invite another friend** closes the old room. A refresh requires promptly enabling the camera, recalibrating and selecting **Resume duel** in the same tab within 45 seconds.

**Fight a bot.** No friend around? Choose **Fight a bot**, pass the camera check, then pick Easy, Medium or Hard. The bot runs on your device.

**Rasengan.** In Practice, choose the Rasengan tab and hold up one open palm to charge an orb. Make a fist to throw it. This drill is solo only.

**Camera help.** Face soft light, center shoulders and hands, keep fingertips visible, and move away from clutter. To repeat just the motion, select Six Seven at the Practice camera check and choose Practice Six Seven. Watch Start, Swap and Back light up. Keep fingers relaxed. Leave shoulders and elbows in view so the wrist fallback can follow edge-on hands. Look for **Wrist tracking** on the camera preview. See [Six Seven tests and limitations](docs/SIX_SEVEN.md). After denial, allow the camera for the site and retry. If busy, close other camera apps. The outline shows which hands the camera found. Turn it off in Settings. A room keeps local tracking active through lobby and results for quick rematches. Back, Leave room or a terminal room error stops capture.

## Verify

```sh
npm run typecheck
npm test
npx playwright install chromium
npm run e2e
```

The browser suite uses system Chromium at /usr/bin/chromium when available, otherwise Playwright Chromium. It builds the app and runs loopback dev and production servers on 4173 and 4174. Screenshots from automated play use fake players and go into ignored test-results/. The permission test uses a synthetic video device. Several tests replace the detector with synthetic landmarks. These checks cannot establish recognition accuracy.

**Developer shortcut.** On the dev server only, open `/?sim=1` and append `&sim=1` to the room URL in a separate browser context. Use 1 palm, 2 fist, 3 peace and 4 Six Seven. A tab remembers this until `/?sim=0` or tab close. Copied invites omit it. Production strips the shortcut.

## Self-host the Node WebSocket version

```sh
npm ci
npm run build
npm start
```

Keep the working directory at the repository root and include server/, shared.ts, dist/ and runtime npm dependencies. The production process uses tsx. Run one persistent Node instance with a TLS reverse proxy forwarding HTTP and WebSocket upgrades at /ws. Preserve the original Host and Origin. Use a root domain or subdomain, no path prefix. Static-only hosting cannot run battles. A small always-on Node host is sufficient for a pilot. A Render web service with WebSocket support or an existing private machine behind Caddy are options. Check current plan, sleep behavior, egress and TLS before choosing. Do not assume a free tier will stay awake.

| Variable | Default | Purpose |
|---|---|---|
| HOST | 127.0.0.1 dev, 0.0.0.0 production | Listener interface |
| PORT | 3000 | HTTP and WebSocket port |
| START_HP | 100 | Integer starting health, 1 to 1000 |

Pass variables to the server process. No keys, database or paid inference required.

### Release checks

- [ ] Verify npm tests and production build. Review licenses for distribution. setup.mjs ships notices under /licenses. The original illustrated fighters were generated for this game, with procedural effects and synthesized audio.
- [ ] Check /health returns ok, /vision assets load, WASM has application/wasm, and /ws upgrades to 101 over WSS. Allow long-lived sockets and disable proxy buffering. Check camera permission in a top-level tab.
- [ ] Confirm a single instance. Deploy between matches. Restarts lose rooms. Configure proxy abuse limits and avoid logging invite URLs or message bodies.
- [ ] Inspect client network requests. Only same-origin assets and room protocol should appear. A modified client can forge signs. Avoid ranked or prize play.
- [ ] Test an idle wake and a two-device rematch on the intended host before sharing.

### Physical playtest

- [ ] Try recent Chrome/Edge on laptop, Safari on iPhone and Chrome on Android. Check portrait, landscape, rear/front camera choice, denial, retry and device-in-use.
- [ ] Try both hands separately, varying distance, skin tone, backlight and seated framing. Check a fist, palm, peace, deliberate swaps, still palms, common motion, missing hands and casual movement.
- [ ] Check both players see one countdown and the same signs, trade hits, disconnect one device and resume, finish, save the card, and rematch. Test reduced motion and mute. Check camera indicators turn off on exit.
- [ ] With consent, measure missed signs, false activations per minute, time to first hit, median and tail trigger latency, frame rate and voluntary rematches. Do not collect personal media by default. Follow AGENTS.md before reporting accuracy.
- [ ] Before a camera session, run the simulated near misses with `npx tsx --test tests/nearmiss.test.ts`. Set `NEARMISS_MINUTES=60` for a longer run. They print false activations per simulated minute and list movements known to trigger. They are not webcam accuracy, so try those same movements on a real camera.

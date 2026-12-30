# Sprint checkpoints

Earlier hashes refer to the [original online sprint](https://github.com/Sherap24/Jutsunami/tree/6341bd3d80862575f7cecb452e370761db7f04a2). Desktop checks are historical. See [the current handoff](NEXT_SESSION.md) for this standalone project.

- Audited main e0d4b55, both unmerged branches and existing assets. Created codex/jutsunami-online-v1. Python 3.12.14, MediaPipe 0.10.21, pytest 9.2.0: 162 passed. Compilation and Ruff 0.16.10 passed. Includes blank-frame tracking, no physical webcam. Bootstrapped pinned local model download and browser package.

- Server checkpoint. TypeScript passed and all eight server tests passed, including simultaneous finish, replay, reconnect, rematch and real socket transport.

- Vision checkpoint. 17/17 Node tests passed (9 synthetic vision cases) and strict TS passed. Isolated production worker smoke in headless Chromium with fake camera and software WebGL loaded in 1.54 s and processed 47 no-hand frames in the next 3 s. Synthetic two-hand gate alone averaged ~10 µs/update over 100k iterations on Node 24.22.3. Existing effect-covered docs/media/demo.mp4 yielded no activations in a local playback experiment (311 samples, 25 with hands). It shows other moves and is unsuitable for accuracy estimates. Physical testing remains essential.

- Playable client. Production build and 2 Chromium Playwright tests passed (44.6 s total). Independent 1440×900 and 390×844 contexts used dev-only sign keys over real WebSockets, traded four hits, refreshed and resumed, agreed on Zora winning 66–0 and rematched at 100–100. Separate fake-device test denied then granted access, loaded the worker and checked video only. Reviewed home, setup, lobby, fight and results captures. Fixed narrow-screen composition, camera cleanup on closed rooms and build proxy support.

- Release candidate. Added palm-scale calibration, shared one-hand fallback in practice, a standalone duel demo, celebration effects, clearer attack titles and camera feedback. Clean web-only install, model checksum, production build and 18 Node tests (10 vision and 8 multiplayer) passed. npm audit --omit=dev reported zero known vulnerabilities. The build emits non-fatal Lucide “use client” directive warnings.
- Five Playwright checks passed on Chromium 156 with two independent browser contexts. Production denied then granted fake camera access, loaded the real model, ignored dev mode and released the stream on exit. Dev tests covered a complete four-round match, resume, scorecard export, rematch, settings, practice, invalid-room cleanup and a second duel driven by synthetic landmarks in both workers through a Six Seven KO. The latter replaces detector output, preserving temporal gates, client logic and server. No physical-camera claim.
- Rechecked Python after integration (162 passed, compilation and Ruff passed). The production process served HTML, application/wasm and a 100 HP WebSocket room on port 3000. A Cloud preview is owner-only. No public deployment or continuation task.

## 1v1 follow-up

- Decoupled Six Seven from the front-facing static palm test. Added a repeatable drill, animated palm-up cue and three-stage progress feedback. Build, 20 Node tests and two targeted Playwright tests passed, including a synthetic cupped-palm knockout. Physical verification pending.
- Added Alien Pickup, Touch Grass and Talent Show with custom art, synthesized sounds, readable captions and shared server selection. The new Watch demo selector previews all five moves. Kept the fox and tiger, solo drill, rematches, 34/50 damage and local-only video. Synchronized 2v2 stays on the roadmap.
- Production build and type checking passed. Node passed 21 tests. Playwright passed six scenarios including synchronized desktop and mobile hits, a new rematch opener, mobile caption bounds, and a synthetic palm-up knockout. Reviewed screenshots and enlarged phone captions. Python 3.12.14 passed 162 pytest cases, compileall and Ruff. Both WebSocket seats on the updated private server agreed on Touch Grass at 100 HP. Real webcam, actual phones and internet playtests remain outstanding.

## Six Seven detector comparison

- Reviewed other implementations and compared 292f6fa with 67 Duels on identical motion traces. Added a smaller swap threshold, a check for differently positioned arms and a local pose fallback only during the gesture. The one-hand alternative stays available. Node 24 passed 26 tests, including 144 compact, rapid and intermittent regressions. Both real MediaPipe tasks started together on the private preview after fixing module caching.
- Chromium 156 passed all eight scenarios across runs. Five passed initially. After correcting the async detector fixture, loader URL and restarting the test servers with the rebuilt assets, all four targeted checks passed, including the synthetic KO, pose-only drill and both real models on blank input. Type checking, production build and formatting passed. Python 3.12.14 passed 162 tests, compileall and Ruff. No physical camera data was used.

## Main orchestrator and specialist threads

- The main conversation coordinates vision, duel and QA. All three returned read-only handoffs. Project-scoped profiles live under .codex/agents/ and the routing rules are in AGENTS.md. The profiles were checked as TOML and linked from the project instructions. The 26 web tests passed. No gameplay changes.

## Hosted friend playtest and motion follow-up

- Published the owner-approved public link using Sites, with a Worker and D1. Version 3 is live. Checked availability before camera setup, two-seat isolation, replay safety, concurrent finish, match recovery and bounded admission. See [the playtest and scaling notes](PLAYTEST.md).
- Live verification used two disposable seats. The API script completed three rounds, a contested finish, KO, rematch and leave. A second run using the client HttpTransport confirmed invite availability, both ready votes and a synchronized 66–100 score. The published Practice and Play a Friend menus opened in Chrome without login.
- Reduced the Six Seven crossing threshold to 9% and eased calibration and uneven-height requirements. Added a minimum contribution per hand after independent QA caught one-arm noise. All 31 Node tests passed. Both builds and type checks passed. Eight local Chromium scenarios passed, followed by four targeted passes after the final guard. Python passed 162 tests, compileall and Ruff. Physical device accuracy and high-load public capacity remain unverified.

## Standalone repository

Imported the ten game commits into Sherap24/Jutsunami-Online. The game tree at 88f749b matches the original web directory at 6341bd3. Updated development instructions and all three specialist profiles for the new root. Verified a clean Node 24 install and 31 automated tests. See NEXT_SESSION.md for the current release and pending device checks.

## Solo drills and false-trigger checks

- Practice now has tabs. Rasengan charges in an open palm, follows the hand and is thrown with a fist, using original canvas art. Time trial runs a fixed six-sign chain with splits and separate one-hand and two-hand bests saved on the device. Neither changes the duel, the server or the gesture rules.
- `tests/nearmiss.test.ts` measures synthetic false activations per minute at 20 and 10 Hz and caps them at today's level. A loosely closed hand still reads as a fist and an open-hand sweep as a palm. Thresholds are unchanged until physical-camera evidence exists.
- Pinned MediaPipe to 0.10.35 because 1.x sends usage metrics to Google. A production run with a fake camera contacted only localhost.
- Type checking, production build, 80 Node tests and 30 Chromium scenarios passed with synthetic hands. Real hands, phone frame rates and the new sounds remain unverified.

## Hosted load and caching

- Hosted clients now sleep through countdowns and attacks and poll more slowly before voting. In a simulated two-minute session, requests fell from 253 to 171. With 100 rooms playing nonstop, requests fell from 435 to 321 per second. A lost join reply no longer locks a guest out, and clients retry for at least 70 seconds.
- Hand-tracking files moved to versioned folders with one-year caching and start downloading at camera setup. In Chromium against the Node server, a second visit downloaded none of them. The live Sites release already compresses the WASM and answers repeat visits with 304, so the gain there is skipping that check and an earlier start, if Sites applies public/_headers.
- `npm run load` simulates many rooms on a virtual clock. No live load test has been run, so the 100-room cap stays.

## Hidden combos

- Duels and practice reveal one sign at a time. A host-selected Memory mode shows the combo only during the countdown. All 61 Node tests and 31 Chromium scenarios passed after merging the Cloudflare edition, including Memory over WebSocket and HTTP. Untested with physical cameras.

## Cloudflare edition

- Added an optional edition with one Durable Object per duel and WebSockets. Unit tests wipe the room's memory before every event. A browser test plays a match, reload and rematch on Cloudflare's local runtime. On that runtime, 300 simultaneous matches all finished. Not deployed, and real network behaviour is untested.

## Live video

- Invited friends can turn on silent video over WebSocket editions. Both must agree. A Chromium test with fake cameras covers consent, a full match, a dropped connection, a camera restart, stopping mid-duel and a reload, on Node and on Cloudflare's local runtime. The Cloudflare relay, real cameras, Safari and phone load are untested.
- The Cloudflare room now answers a browser's close, which cut a ten-second reconnect wait.

## Fixes for complaints about rival games

- Reviews of rival webcam games mostly report cameras that fail without a reason, dim rooms, lag, and tracking that works only sometimes. Added a hand outline, tips for dark or backlit rooms and slow tracking, and a message for a camera another app is using. Added a bot with three levels, because several rivals offer one and a new player may have nobody to invite.
- 108 Node tests, 42 Chromium scenarios, type checking and all three builds passed. Recognition rules are unchanged. Light limits, the slowness limit and bot speed are guesses until people play with physical cameras.

## Face to face by default

- Live video starts by itself for friends, with a switch at the camera check. Added a face-off before round one, a larger rival on phones and both faces on the results screen. Rasengan and the time trial now open from the home screen and the camera check.
- On December 27, 2026 the live Cloudflare site returned no relay servers, so players on networks that block direct video could not see each other. Real phones remain untested.
- Replaced the Cloudflare TURN integration, which has no spending cap, with settings for any relay that has no card on file. The relay is untested.

## Backup route for blocked video

- On December 27, 2026 the owner reported that video did not work between real devices. The leading cause is a blocked direct call with no relay, which is not proven. Added a capped backup route through the Worker, a Try video again button and a route report in Settings.
- Also fixed two faults: a cancelled call could leave every later attempt stuck, and one unusable network route discarded the others sent with it.
- A Chromium test blocks every direct route and checks that both players still see moving pictures, then that a direct call takes over. Safari, real phones and phone load are untested.

## Ready for portfolio visitors

- `/?demo=1` opens Watch demo without a camera or a friend. Added a page description, a share image and a builder credit. The README opens with a clip recorded using keyboard input. Working notes moved into docs. With the owner’s approval, search engines may now list the page.

## Sharing out the free day

- One connection could use the day's 100,000 storage rows in about an hour by flipping its video switch. Video consent no longer writes to storage, rooms pay from a daily share per network, and joins, checks and relay requests are limited. A script flooding the Worker with requests can still stop friend duels for the day, which needs a domain and an edge rule to prevent.
- Backup video is limited to 25 two-minute leases a day until Cloudflare's counting rule for the free plan is confirmed. It has an off switch.
- Players now learn when the day's limit resets and can go straight to a bot. An hourly GitHub check creates a real room and opens an issue if it fails.

## Six Seven removed

- The owner asked for it to go because the sign still did not work. Removed the move, its drill, its artwork and sound, and the pose model that existed only to track it. Every hit now takes 34 HP. The three comedy attacks rotate and Aura Overload lands every fourth round. The time trial ends in Peace and keeps one best time. A duel saved by the older release swaps the retired sign for a normal combo.
- All 103 Node tests, 45 Chromium scenarios and type checking passed with synthetic hands. Physical cameras remain untested.

## Bodies, blasts and falling cows

- Every hit swaps the portrait for a physics body in `src/doll.ts`. `src/mayhem.ts` scripts what happens to it and `src/mayhemArt.ts` draws it. The turn ID seeds the tumble, so both players see the same kind of chaos with no server change. Damage, sound and health still land at 840 ms.
- With live video, the friend's whole picture is thrown instead of a drawn head. The picture is moved, never drawn on.
- Reduce motion shows the old still scene. Full-screen flashes stay under three a second, checked by a test. Frame rates on real phones are untested.

# Jutsunami Online architecture

**Browser design.** React and Vite render the client. Local MediaPipe Tasks Vision in a worker feeds geometric evidence and temporal decisions. Local builds use Node and ws. The hosted build uses the same game logic in a Worker backed by D1. Only aliases, room/session controls, time sync and discrete sign events cross the socket. No camera frames, recordings, landmarks or microphone. Never trust client-reported damage, clocks or winners. A modified client can still forge individual signs. Use with friends.

## Room contract

The [public friend playtest](docs/PLAYTEST.md) uses ten-character invites. The client checks room availability before camera access. HTTPS requests load one room snapshot and commit by revision. A stale writer retries the latest state. Clients ignore old revisions. Heartbeats and deadlines advance on requests. A new release can reuse existing records.

In the Node version, a six-character random invitation selects one of up to 1,000 ephemeral two-seat rooms. The invite grants the second seat. Only a private random token returned to its owner can recover a seat. Clients use sessionStorage. The socket checks origin host, payload size, rate and heartbeat. Restarting the process drops all rooms.

Both ready votes issue a new turn with a server deadline. The server accepts only the next index, turn and sign during battle. Six Seven also accepts peace, fist, peace. One synchronous transition to attack closes the race and deducts 34 or 50 HP (clamped). Server arrival order breaks ties. RTT can affect fairness. After 2.5 s, show results or start another countdown. Both votes reset the match. Either seat can reconnect for 10 minutes after a lobby disconnect. From the first countdown through results the window is 45 seconds. Interrupted combos restart with a new turn and committed hits stand. Leave or 30 minutes idle closes the room.

WebSockets start the reconnect window on disconnect. The hosted Worker detects a disconnect 18 seconds after the last saved heartbeat. Invite checks and row expiry use the same deadlines as the seats. At 100 active rooms, a new admission may replace the lobby with the oldest last heartbeat across both seats if every occupied seat has been silent for more than 63 seconds. Selection and replacement are one SQLite write. No later phase is eligible.

## Browser caching

The hand-tracking files are about 19 MB. Their folders carry the package version or model checksum, set in vision-assets.mjs, so browsers can keep them for a year without asking again. A new version changes the URL. Built files under /assets work the same way. The page itself is always revalidated. The Node server and the Worker set these headers in server/cache.ts, and public/_headers repeats them for hosts that serve files without running the Worker. Sites serves these files without running the Worker, so only public/_headers could apply there, and that is unconfirmed until a release. The live release of December 2026 already compresses the WASM, making a first visit about 11 MB, and answers repeat visits with a short 304 check.

Opening camera setup starts the download at low priority, unless the browser asks to save data. It stops if the response lacks the one-year header, because the camera would then download the same file again.

## Combo modes

The host picks a mode in the lobby or on the results screen. Changing it withdraws both votes, so nobody starts a mode they did not see. **One at a time** (`next`, the default) shows the current sign and reveals the next one when it lands. **Memory** (`memory`) shows the whole combo during a three-second countdown, then hides it. A player stuck for six seconds sees the current sign again, so a duel cannot stall.

The full sequence still reaches both browsers. Waiting for the server to reveal each sign would add a round trip per sign and favour the faster connection. A modified client can therefore read ahead. The page itself, including labels for screen readers, never contains a hidden sign.

## Live video

Friends can see each other in the lobby, duel and results. `src/video.ts` runs one silent WebRTC call while both players have it turned on. The camera check has a visible switch, on by default, and nothing is sent before a player creates, joins or resumes a room. Either can stop at once. The browser remembers a player's last choice. Round one opens with both faces, then the rival gets the larger picture. The host makes each offer. Three attempts of 15 seconds each run before the game says video failed and offers another try. The duel never waits for video.

- The room keeps only each player's yes or no. It passes connection details between the two players and never saves them.
- Camera recovery replaces the track inside the same call.
- Sending is capped at 600 kbps and 20 frames a second to leave phones room for hand tracking.
- On Cloudflare, either player who sees no picture after four seconds asks for the backup route. Both then also send small JPEG pictures through the server until the direct call works. See [CLOUDFLARE.md](CLOUDFLARE.md#when-networks-block-video).
- Directly connected players can learn each other's IP address. That is acceptable between invited friends, not between strangers.
- The Sites edition polls over HTTP and has no live video.

## Cloudflare edition

The same rules also run as one Durable Object per duel, with WebSockets and no polling. See [CLOUDFLARE.md](CLOUDFLARE.md).

## Attack selection

The room chooses a random starting index into the list of comedy attacks. Rounds one and two take consecutive entries. A rematch advances the starting index by two, so the unused third gag opens the next duel. Resuming a turn keeps the assigned attack. From round three onward, Six Seven and Aura Overload alternate. The server sends the attack name and actual damage to both players. Each browser renders its own 2.5-second effect and synthesized audio. Skipping motion or muting sound has no effect on hit resolution.

## Local perception

Mirrored preview, unmirrored inference. Only one frame in flight at up to 20 Hz. A dedicated worker runs the MediaPipe hand landmarker on up to two hands. Finger extension combines scale-normalized reach with straightness. Sign fit needs 0.72 and a 0.08 margin. Unknown, clipped and ambiguous hands break holds. Require 200 ms and three samples, then 240 ms global and 900 ms per-sign cooldowns. These checks measure rule fit.

`@mediapipe/tasks-vision` is pinned to exactly 0.10.35. The 1.x releases send usage metrics to Google and ask developers to obtain user consent, so upgrading is a privacy decision. `tests/privacy.test.ts` guards the version and the known logging endpoint.

The solo Rasengan drill also asks the worker for one palm point and size when exactly one hand is usable. Only the page's canvas uses it. Nothing about the drill reaches the network. The orb is drawn at the display rate with time-based smoothing over tracking at up to 20 Hz.

The worker also gives the page hand points to draw the outline over the preview, unless Settings turns it off. They exist for one frame and are never stored or sent. Twice a second it checks the brightness of a 32×24 copy of the picture. `src/vision/help.ts` turns that, slow tracking and camera errors into tips. The limits are guesses that only choose a tip. They never affect which signs count.

Six Seven follows wrists ordered by screen position. With two hand detections it checks for at least two unfolded fingers per hand using local 3D joints. During a Six Seven prompt only, if the model loses a hand, a local Pose Landmarker Lite can supply two visible wrists from raised, uncrossed forearms. The fallback cannot verify hidden fingers. A visible fist blocks the motion and the one-hand peace, fist, peace alternative stays available. Pose inference is optional at runtime. A model startup failure leaves hand tracking available.

The swap tracker keeps the stronger of two nearby observations. A 4% vertical gap can establish the higher side. Two opposed changes 80–1600 ms apart are required. Each crossing needs combined travel of 9% of image height and individual movement calibrated to 2.5–4% from the first held palm. Each wrist contributes at least 18% of the total change. A larger opposed swing also works when resting heights differ. Brief missing observations preserve progress for up to 180 ms. Only TemporalGate emits a sign. See [comparison and limitations](docs/SIX_SEVEN.md).

**Bot duels.** `src/bot.ts` runs the server's `Rooms` class inside the page and signs in the second seat, so rules, damage and Memory mode match a friend duel with no server traffic. It pauses whenever the player cannot sign: a menu, a hidden tab or a stopped camera. The interrupted turn restarts. Refreshing ends the duel. The sign times per level are guesses.

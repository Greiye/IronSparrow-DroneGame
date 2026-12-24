# Testing and checks

## Browser tests: `npm test`

`tests/run.cjs` starts a Vite dev server on port 5199. It then runs each `tests/e2e/*.cjs` in turn, in headless Chromium with software GL (SwiftShader). It prints PASS or FAIL for each test and exits non-zero if any test fails.

```bash
npm test                 # everything (about 10–15 minutes on software GL)
npm run test:quick       # the smoke test only
npm test -- roles resume # tests whose file name contains a word
TEST_URL=http://localhost:4173/ npm test   # against a running server, e.g. `vite preview` of a build
```

The tests need Playwright with Chromium installed. To install it: `npm i -D playwright && npx playwright install chromium`.

| Test | Checks |
|---|---|
| `01-smoke` | Desktop and phone: the game starts, the ward fills with machines, loot, vehicles and Sparrows, and no page errors occur |
| `02-roles` | Satchel +2 grenades; Spare cell gives deck recharge ×2; Sapper EMP radius ×1.25 and stun ×1.4; Hood-glass marks; lance marks remember the caller; hand-offs pay |
| `03-counterhex` | Fitting works; a † costs 5 standing; Sealed Tether seals the bird; Quiet Tether skips about half of the traces |
| `04-resume` | The Continue button shows the save, and starting from it restores ward, silver, stats and road |
| `05-runlog` | A ward attempt is recorded; CSV and JSON downloads work |
| `06-gpu-leaks` | Laser sights drawn every frame for 15 s add fewer than 25 geometries |
| `07-shaders` | At most 5 shader programs compile after the loading screen (0 at ship time, desktop and `MOBILE=1`), while every machine kind walks in at once, guns fire, the drone launches and the PiP runs. The game logs each late compile in `__game.lateShaders`; `KEYS=1` prints how each differs from the warmed set and which scene objects use it |
| `08-roads` | The route map draws all 12 nodes with three open (Eyrie's road among them); the pick sets the trials, bounty and ward mode; entering a ward saves the run with the route and the path taken |
| `09-physics-fault` | A poisoned physics world (the state left by a Rapier panic) saves the run, reloads and continues the same ward with the same silver |
| `11-hit-react` | Four rifle hits shove an Ironclad back and flinch its torso; a 60-damage hit staggers it; a Siegebreaker gives far less ground |
| `12-pad-phone` | Phone + stubbed gamepad: auto mode hides touch controls on pad input and restores them on touch; Full layout, hide menu buttons, HUD scale; Connected / Always-show modes; unplugging restores touch; phones get the minimal HUD (no boxes). `SHOT_MIN=path` saves a piloting screenshot |
| `13-bird-orders` | Classic HUD: on foot with a Sparrow parked, the orders box names it and its orders (the default Field HUD leaves the box out); it hides while flying; O and a click toggle Sentry (armed builds). `MOBILE=1` for the phone profile, `SHOT=path` for a screenshot |
| `14-photo` | `t.shot()` returns the game's own photo and debug bundle (ward, mission, camera, render stats; pilot name scrubbed); P, View + Menu on a stub pad (no pause, no Sparrow) and the pause-menu Photo each save `ironsparrow-w<ward>-<stamp>.png` with the bundle inside. Images go to `$SHOTS` (default `test-shots/`, git-ignored) |
| `14-game-clip` | `window.__clock`: a held clock runs no frames, 30 steps of 1/30 s are exactly one game second, `t.gameClip()` grabs one JPEG per game frame and ffmpeg makes an MP4 as long as the game time (not wall time) and a small GIF; releasing hands the loop back to the display |
| `14-clips` | Clips are off by default and copy no frame. On: the ring gives a file that opens on a keyframe, has the scrubbed bundle, and plays with a picture; P saves it next to the photo under the same name; a pause is left out; the Low preset turns it off. |
| `14-clip-recorder` | The recorder alone, at full speed on a plain page: the saved clip plays, has sound, and a flash and a beep made together stay within a quarter second; without WebCodecs the MediaRecorder pair gives a playable clip. |
| `14-repro` | A photo's bundle becomes a `?repro=` link; opening it in a fresh page starts the same ward (seed, size, layout), writ (seed, type, params, time) and spot, with the Sparrow back in the air. The saved run, stash, standing and run log stay as they were, leaving returns to the menu, dropping the photo on the page does the same, and a broken link only shows a message |
| `14-acro` | Acro on a stubbed Mode 2 gamepad: 25° camera uptilt, full right stick rolls at over 300°/s, centred sticks stop the rotation and keep the tilt |
| `15-forgeworks` | Every forge has its four shops; each fallen shop weakens that forge's machines already in the field (hp, sight and aim, plate, shot); new machines get the same; a slain hall leaves nowhere to rearm; the Margrave is never weakened |
| `16-playtest` | Playtest fixes: the very first run opens on Scrying Flight with the step-by-step first-run guide (keyboard words, then gamepad words once the pad is used; field notes wait); the briefing docks left; Resolution targets a pixel height (capped at native); a stubbed gamepad drives the workbench (focus ring, B closes it without crouching); the action wheel has Craft, Sentry and Frequency hop. Logs frames under a 30 FPS cap |
| `17-screen-fx` | Screen interference: an EMP drops the field HUD and snows the edges, then reboots; a low deck cell dims the glass (critical under 8%); witch-static shows NO CARRIER and edge snow; a traced hack and a hijack take the screen over; an intrusion opens the intruder chat with its uplink bar; a frequency hop kills the session. `SHOT=dir` saves stills |

Each test starts from a clean `localStorage`. The first-time hints are marked as seen, so the hint cards stay out of the way.

### Test hooks (in `src/main.js`)

- `window.__game`
- `window.__renderer`
- `window.__phys`
- `window.__input`: set `aimToggle` to hold aim
- `window.__launch()`
- `window.__errLog`

## Machine AI budget

`src/ai/budget.js` caps what the machines' brains may cost. The aim is about a fifth of a frame in a full fight.

| | Phone | Desktop |
|---|---|---|
| Machines in the ward, waves included | 40 | 100 |
| Machines at the start, and refilled to | 30 | 90 |
| AI updates per 30 Hz step | 12 | 30 |
| Average AI time that buys | about 6.5 ms of a 33 ms frame (30 FPS) | about 3.5 ms of a 16.7 ms frame (60 FPS) |

- The game enforces the counts, never the measured time, so replays stay deterministic. `tests/unit/aibudget.test.mjs` checks them.
- Machines a mission places itself (its boss, its guards) arrive even in a full ward. The updates-per-step cap still holds.
- "Raise the limit to 250" grows the desktop budget with the count. Phones don't offer it.
- If a feature makes machines think harder, run `npm run build && npm run bench:ai` and check the time per update (`us/update`) is still about 120–150. If it isn't, lower `updatesPerStep`, and `maxMachines` with it.

Measured Dec 23, 2026, mean ms per step with every machine hunting the player (phone = measured time × 4, an estimate and not a real phone):

| Machines | No cap | With the cap |
|---|---|---|
| 40, phone | 9.3 | 6.2 |
| 100, desktop | 7.8 | 3.3 |

## Physics budget

`src/core/physicsBudget.js` limits rigid-body physics to about a fifth of a frame at worst.

| | Phone | Desktop |
|---|---|---|
| Loose wreckage pieces kept at once | 80 | 160 |
| Most 60 Hz steps in one frame | 2 | 4 |

- `createWorld()` skips Rapier 0.21's soft-body bookkeeping, which walked every collider in the ward after every step. If you upgrade Rapier, `tests/unit/physicsbudget.test.mjs` fails if that walk comes back. If the game ever uses soft bodies, the bookkeeping turns itself back on.
- The ward's loose crates and barrels land behind the loading screen (`SETTLE_STEPS`), not in the first seconds of play.
- Measure with `npm run build && npm run bench:physics`.

Measured Dec 23, 2026, on the medium ward (seed 1337, 35,401 colliders), mean ms per 60 Hz step:

| Situation | Before | After |
|---|---|---|
| Quiet ward, a few seconds in | 4.0 | 0.4 |
| Quiet ward, fully settled | not measured | 0.2 |
| 80 pieces of wreckage tumbling | not measured | 0.6 |
| 160 pieces of wreckage tumbling | not measured | 0.7 |

Multiply by 4 for a rough phone estimate. None of this has been timed on a real phone.

## Soak test

A long unattended run that watches memory, GPU resources and frame hitches: `tools/soak.cjs` (`npm run soak`). It runs for 30–50 minutes, so it isn't part of `npm test`. Serve a build first:

```bash
npm run build && npx vite preview --port 4173
```

Then `MIN=40 npm run soak` (add `MOBILE=1` to emulate a Pixel 7 on the Low preset; `OUT=late.json` names the shader dump). It works like this:

- It plays a built copy of the game.
- It drives the game: it teleports the Falconer, fires, launches and recalls the Sparrow, and crosses a ward every 10 minutes or so.
- It logs these numbers every minute:
  - JS heap
  - scene objects
  - `renderer.info.memory` geometries and textures
  - shader programs
  - draw calls
  - physics bodies
  - errors
- It wraps every subsystem's `update`/`render` method, the renderer and the physics step. When a frame takes over 400 ms, it records the top contributors.
- It records every shader program that compiles after the start, with its cache key and the stack of the render that triggered it. This is how the late-compile bursts were traced to the deprecated PCFSoft shadow type, the warm-up's render state, and the puddle reflections hiding the camera's lights.

Things learned along the way:

- On software GL, most "frame time" is presentation, not JS. Look at named contributors, not totals.
- A cache key that differs only in `outputColorSpace`/`toneMapping` means the program was compiled for the screen but used in a render target. A difference in light counts means something hid or added a light.
- Its "late" list also counts the warm-up after a ward crossing (game time 0–1, behind the loading screen). Count only entries well after `t=1` as real mid-play hitches; likewise the worst frames that are all "other" usually span a loading screen.
- `page.evaluate(() => game.roadTravel(...))` deadlocks: the arrow returns the promise, which waits for the road pick that the next key press would make. Use a block body.

Latest results (current build):

| Run | Length | Errors | Late shader programs in play | Geometries | Notes |
|---|---|---|---|---|---|
| Desktop | 40 wards (hang hunter) | 1 Rapier panic in run 1, none in run 2 | — | flat, 1000–1160 | textures +4 per ward |
| Phone (Pixel 7, Low) | 15 min, 1 crossing | 0 | +17 at ward start, +3 to +8 per crossing, then flat | 860–1220, rises and falls | heap 160–197 MB |

## Run log (balancing data)

Every run is recorded on the device in `localStorage` (`skydrone.runlog`, last 60 runs), with one entry per ward attempt:

- road, bounty multiplier, mission, trials, time of day
- result, seconds taken
- kills, Falconer downs, Sparrows lost, hand-offs
- silver in, out and at the end
- Black Box counts, peak Trace, what the Shepherd learned
- Eyrie standing, average FPS

Each run also stores its side, mode, co-op role, players, lance role, Counter-Hexes, weapons and graphics preset.

To export: Settings → General → Run log → **Export CSV** (one row per ward, ready for a spreadsheet) or **Export JSON**. Nothing leaves the device unless the player sends the file.

## Hang hunter

`tools/hang.cjs` (`npm run hang`, same build server): a soak that crosses a ward every few loops (`EVERY`, default 3). It attaches the Chrome debugger, and if the page stops answering for 2 minutes it pauses the page and prints the JS stack.

It ran 60 wards across two runs:
- Once, after 19 wards, Rapier panicked in the middle of play (`RuntimeError: unreachable` in the physics wasm). After that, every physics call failed ("recursive use of an object … unsafe aliasing"): a frozen game.
- Rapier's wasm memory stayed at 14–20 MB, so it was not memory exhaustion. The panic did not repeat in the second 40-ward run.

The cause (found Dec 16, 2026): code that removed a Rapier body and then used the handle again in the same update. Two paths did it: an enemy killed by its own hard landing (`Enemy.update` read `this.body.translation()` after fall damage), and a drone destroyed by flooding (`Bot.step` kept applying drag and running the loco after `damage()` disposed it). Both now return as soon as the object is dead, and `removeBody` ignores a handle that is already gone. `tests/unit/stale-bodies.test.mjs` reproduces each case and checks the world still steps. The write-up is in [postmortem-20-minute-freeze.md](postmortem-20-minute-freeze.md).

`loopError` and `travel` still recognise the poisoned-world errors as a safety net: they save the run, reload, and continue the same ward. The first fault's message and stack are kept in `window.__physFault` and `sessionStorage['skydrone.physfault']`, and logged as `[physics] world poisoned, reloading: …`.

## Nightly soak

`.github/workflows/soak.yml` builds the game, serves it, runs `npm run soak` for 75 minutes (30 on PRs) and then `npm run hang` for 18 loops with a ward crossing every 3. It runs every night at 3 AM Pacific, on demand (Actions → Nightly soak → Run workflow, with a length in minutes), and on PRs that change the soak tooling. Both tools exit 4 on a physics fault (with the first stack in the log) and 5 if a ward crossing never finishes, and the soak exits 3 if no frames are drawn for about a minute. They click through the between-wards stash screen, keeping the pack as it is. Logs and `late.json` are kept as the `soak-logs` artifact.

A GitHub runner has no GPU, so SwiftShader draws about 1–2 FPS and game time runs at roughly a third of wall time (the first PR run: 30 minutes of wall time, about 10 minutes of play over 2 wards). The 75-minute nightly therefore covers about 20–25 minutes of play. The soak prints `played` (game seconds across wards) in each sample and the total in its `PASS` line.

Still open: GPU textures grow by about 4 per ward crossing. That is small for a 5-ward run, but it adds up when runs are played back to back without reloading the page.

## Photos in tests

`t.shot(page, name, { hud })` takes a photo through the game's own capture path (`window.__photo`) and writes it to `$SHOTS` (default `test-shots/`). It returns `{ file, bundle }`; the bundle is the same JSON a player's photo carries. `node tools/bundle.cjs photo.png` prints the bundle from any saved photo (`--json` for all of it).

`node tools/bundle.cjs photo.png --link http://localhost:5173/` prints a `?repro=` link (`src/core/repro.js`; without an address it uses the live site). It opens the photo's ward with the same writ, standing where the photo was taken. The game does the same with a photo dropped on the title page, and **Copy link to this spot** in the pause menu makes a link without a photo. A repro is off the record: no save, stash, standing or run log. It does not restore where the machines were, how far the writ had got, wrecks, or the design of the Sparrow. Links are read as untrusted input: known fields only, clamped.

## Clips in tests

`t.clip(page, name)` saves the rolling clip so far (the "Rolling clip" option has to be on) through the game's own path (`window.__clip`) to `$SHOTS` and returns `{ file, seconds, codec, audio, stats }`. `stats` has the frames copied, the frames skipped because the encoder was behind, and `ms`, the average main-thread time a copied frame takes. Clips are MP4 (H.264) where the browser can encode it, as Playwright's Chromium 160 can, and WebM elsewhere; CI's have Opus sound. The clip's `comment` tag holds the same debug bundle as the photo.

## Play shots on pull requests

`.github/workflows/play-shots.yml` runs on PRs that touch the game. `tools/play-shots.cjs <url> <dir>` tours one fixed ward (seed 20261223, seeded `Math.random`, pinned settings) and takes an in-game photo (HUD redrawn, bundle embedded) at each moment: `foot`, `flight`, `pip`, `slate`, `night`, `phone-foot`, `phone-flight`. It runs on the live site (before) and on the PR's build (after). `tools/play-shots-report.cjs` turns the two manifests into a PR comment: a before/after table and, from each photo's bundle, draw calls, triangles, shader programs, late compiles and errors. The images go to the `play-shots` branch (`pr-<n>/<sha>/`); the comment is updated in place on each push. Fork PRs get the workflow artifact and the job summary only.

Run it locally against a dev server:

```
node tools/play-shots.cjs http://localhost:5173/ play-shots
```

Frame stats now count every pass of a frame (`renderer.info.autoReset` is off and `frame()` resets it), so a photo's `perf.calls` is the whole frame, not its last pass.

## Game-time clips

A CI runner renders at 1-2 FPS, so a real-time recording is a slideshow. `window.__clock` holds the game loop: `hold()` stops display frames, `step(n, ms)` runs n frames of exactly `ms` game time, `grab({ hud })` steps one frame and returns it as a JPEG (HUD redrawn, footer stamped, like a photo), `release()` hands back to the display. `game.simTime` counts game seconds.

`t.gameClip(page, name, { seconds, fps, hud, during })` records with it and writes `<name>.mp4` and `<name>.gif` (GIFs play inline in a PR comment) to `$SHOTS`. `during(page, i)` runs before frame i; keys pressed there are read by that frame. Needs `ffmpeg` on the PATH; without it the frames are kept and `mp4`/`gif` are null. Play shots records `clip-launch` (launch, climb, fly forward; 4 s at 12 fps) this way for both sides of a PR.

Wall-clock timers (`performance.now()`: toasts, some HUD fades) still run in real time, so they look fast in a game-time clip.

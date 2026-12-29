# Polly's Secret Word: report

State on 2026-12-28. The cabinet manifests pin `ed7ccaf1c79e75e1cef03818fd12d9f02400d8e0`. The commit after `2111dd7` adds the hosting setup (`deploy/`), more tests for the three fixes and a practice memory that survives a reload (§2, "Second pass"). Re-pin when the owner updates the manifests.

## 1. What the game is

Polly's Secret Word (DE "Pollys Geheimwort") is a slow word game for a Matrix room. It is played over days, the way people chat, not in one sitting. The design contract is `docs/GAME.md`.

- The crew lives on a patchwork sky-ship. The ship's parrot, **Polly**, keeps one secret 5-letter word in her beak each day.
- The room shares a jar of **8 crackers** a day. Each member may feed Polly **2** before 18:00 local time. From 18:00 the leftovers go into a bowl and anyone may use them (the evening rule). A player who is alone in the room may use the whole jar at any hour (the solo rule). A member can **pass** an unused cracker to a crewmate.
- Feed Polly a word and she squawks it back letter by letter. **Crisp** (gold feather) means the right letter in the right spot. **Wobbly** (teal curled feather) means the letter is in the word but in another spot. **Swallowed** (grey pebble) means the letter is not in the word. Every mark has its own shape and a screen-reader label, so the game works muted and for colour-blind players. There are no tile rows and no green/yellow/grey.
- A solved word goes into **Polly's Vocabulary Book** as a sticker drawn in code. The crew shares one streak and earns pennants, and every 5 words Polly learns a trick. A day the crew plays and misses makes Polly sulk. A day nobody plays freezes the streak ("Polly napped") instead of breaking it.
- The **practice perch** is private: 6 crackers on a fresh word, with no medals.
- The game is in English and German ("du"). The room language also picks the word list and the keyboard (with Ä Ö Ü in German).
- Who it is for: families, friend groups, kids 10+ and adults with no tech knowledge. Phone portrait first. Layouts are also tuned for 380x700 drawers, 1280x720 (desktop and cabinet) and tablets.
- Platform: the game talks only to the Matrix widget API. Fonts are bundled (fontsource Baloo 2 and Nunito). Polly and the scene are drawn in code (Pixi), and the sound is synthesised in code. There is no CDN and no analytics. State lives in room state (`io.pollys_secret_word.config` and a per-player `.ledger`). Everything that happens goes into timeline events (`guess`, `pass`, `perch`, `hello`, `digest`, `ledger`). The game never sends `m.room.message`. It reports 11 medals and progress through `io.marcade.medal` / `io.marcade.progress`, with `.catch`.
- Layout: `packages/sim` is the pure engine (deterministic; a test pins that it never reads the clock or `Math.random`). `apps/widget` holds the UI, the room layer, i18n, art and audio. `tools/` builds the word lists. The layout follows Sorting Socks.

## 2. What was tested and how

### Game repo

| What | How | Result |
|---|---|---|
| Unit tests | `npm test` (vitest, 17 files: sim day/cap/solo rule, digest, feedback, secret, medals, practice, words, room fold and replay equality across clients; widget i18n, keys, room, state) | 168/168 pass (was 161 before the second pass) |
| Type check | `npm run typecheck` (all workspaces + tools) | ok |
| Widget build | `npm run build -w @polly/widget` (tsc + vite) | ok, `apps/widget/dist` is about 1 MB |
| E2E | there is no scripted e2e suite in this repo (`e2e/` holds only screenshots of the manual Playwright rounds) | n/a |
| Hosting image | `deploy/` staged into a scratch context (`Dockerfile`, `nginx/`, `dist/`), `podman build`, `podman run -p 127.0.0.1:<random>:8080` | `/` 200, `/healthz` 200, SPA fallback 200, missing `/assets/x.js` 404, `/assets/*.js` with `Content-Encoding: br` and `immutable`, `index.html` `no-cache`, CSP header as intended. Headless Chrome on `?mode=local` rendered the game (keyboard, Polly) with no CSP violation. Container stopped and image removed |
| Build from the pinned commit | `marcade-cabinet/tools/build-widget-bundle.sh pollys_secret_word --src <repo>` (clean checkout of `ed7ccaf`, `npm ci`, `npm run build -w @polly/widget`) | ok, `~/.cache/marcade-cabinet-bundles/pollys_secret_word-ed7ccaf1c79e/apps/widget/dist` |
| No foreign requests | grep of the dist for `http(s)://` hosts | only string constants in libraries (babel licence comment, pixijs.com, the matrix.to check in matrix-widget-api, w3.org namespaces). Nothing is fetched |
| Browser play rounds (earlier test round) | Playwright against `?mode=local` with a shared fake clock (`&clock=`), several tabs as crew members, EN and DE, 7 window sizes, reduced motion | screenshots in `e2e/results/` (solo-*, de-*, loss-*, misc-*) |

### The three issues from the test round, now fixed

| Severity | Issue | Fix | Evidence |
|---|---|---|---|
| major | Solo player in daytime gets 2 guesses, then must wait up to about 18 h (`solo-06-no-crackers-daytime.png`) | `83c8614` solo rule: a guess sent with `alone: true` ignores the cap while nobody else has a counted guess or pass that day. The flag travels in the event and in digests, so all clients count the same. GAME.md §3.2 updated. New tests in `packages/sim/test/day.test.ts` | `e2e/results/fix-solo-daytime-4-guesses.png`: 4 guesses in daytime, "Just you here: the whole jar is yours" |
| major | Physical Enter after clicking an on-screen key types that letter again and never feeds (`misc-enter-desktop.png`) | `8d8cb6c`: a mousedown on the screen keyboard no longer leaves focus on a key. Enter on a focused key button feeds (`physicalKey` in `ui/app.ts`) | `e2e/results/fix-enter-desktop.png`: Z, Z clicked, then Enter gives "Five letters, please!" and no third Z |
| major | Practice perch repeats words right away and later only replays solved words | `ed7ccaf`: practice draws a fresh word every round, never a repeat within the session and never a word from the book. Tests in `packages/sim/test/practice.test.ts` | `e2e/results/fix-practice-fresh-word.png` |

### Second pass on the three fixes (this commit)

The three fixes were re-checked in code, and the gaps found were closed:

| Issue | Checked | Added |
|---|---|---|
| Solo rule | sim (`buildDay`, `crackersFor`, `checkGuess`) and UI (`Store.alone()`, `myCrackers()`, the `alone` flag on sent guesses, the "Just you here" status line) all apply it | `apps/widget/test/state.test.ts` "Store: the solo rule": alone in daytime gives 8 crackers and 4 counted guesses all flagged `alone`; a crewmate in the room or unknown membership keeps the cap of 2; once a crewmate joins and feeds, the lone player's earlier guesses stay but the cap is back |
| Enter after a screen-key click | `keyboard.ts` stops a mouse click from leaving focus on a key, and `physicalKey` feeds on Enter while a screen key has focus | The Enter rule moved into `apps/widget/src/ui/keys.ts` (`enterFeeds`, no DOM globals) with `apps/widget/test/keys.test.ts`: it feeds with no focus or a focused screen key, and leaves other focused buttons (dialogs, book) to their own Enter |
| Practice repeats | `practiceWord` draws from the whole answer list (767 DE, 1199 EN), skipping the book, today's secret and recent practice words | The recent-words memory (last 50) was per session and reset on reload. It is now kept per user and room in local storage (`polly.practised.<user>|<room>`, `Store.practised()` / `rememberPractice()`), with a test. GAME.md updated |

### Hosting setup (`deploy/`, this commit)

Ported from Bunkerfunk's `deploy/`: `Dockerfile` (alpine precompress gzip + brotli, then `nginx-unprivileged` on :8080), `nginx/default.conf.template`, Helm chart `helm/pollys-secret-word/` (BuildConfig, ImageStream, Deployment with ImageChange trigger, Service, cert-manager edge-TLS Route), `deploy.sh`, `README.md`, `.gitignore` (`build-context/`). Names: release, image and route `pollys-secret-word`, host `pollys-secret-word.widgets.datanauten.de`, namespace `marcade`, env prefix `POLLY_` (`POLLY_CONNECT_SRC`, `POLLY_FRAME_ANCESTORS`, `NGINX_ENVSUBST_FILTER=^POLLY_`), npm workspace `@polly/widget`. The CSP is strict: `script-src 'self'` with no `'wasm-unsafe-eval'`, because the game ships no WASM (Pixi is imported with `pixi.js/unsafe-eval`). The same token was also dropped from the build's meta CSP in `apps/widget/vite.config.ts`. `connect-src 'self'`. `helm lint` passes, and `helm template` renders the expected names and host offline. Nothing was deployed.

### Cabinet (changes left uncommitted, see §4)

| What | How | Result |
|---|---|---|
| Manifest | `games/pollys_secret_word/game.json` validated with python `jsonschema` (Draft 2020-12) against `docs/specs/game-manifest.schema.json`. The Android copy is byte-identical (`cmp`) | valid |
| Provisioner | `cd provisioner && npm test`, with a new registry assertion (namespace lookup, state types `config` + `ledger`) | 54/54 pass |
| Marcade app APK | `./gradlew :app:assembleFdroidDebug -Pmarcade.app=marcade -Pmarcade.widgetDist.sorting_socks=<socks dist> -Pmarcade.widgetDist.antastic=<antastic dist> -Pmarcade.widgetDist.pollys_secret_word=<pinned bundle dist> -Pmarcade.buildNumber=400` | BUILD SUCCESSFUL. The APK has `assets/marcade_widget/pollys_secret_word/` (20 files) and `res/drawable/ic_marcade_game_pollys_secret_word.xml`. As expected, it warns that bunkerfunk, honk_hilde and bandit_broth have no bundle (they load from the network), because only three dists were passed |
| Lint | `./gradlew :app:lintVitalFdroidRelease` with the same widgetDist flags | BUILD SUCCESSFUL |
| Emulator | `element_test` (emulator-5554, already running). `adb install -r` of the x86_64 APK, then the app opened with monkey | install ok (needed `buildNumber=400`, because another local build with a higher versionCode was installed) |
| Shelf | Arcade tab | Polly's card shows with the new icon: `e2e/results/apk-01-shelf.png` |
| Game home | tap the card | "Polly's Secret Word", tagline, Play / Create group / Find a group: `apk-02-game-home.png` |
| Play | tap Play | the READY/GO splash shows Polly's icon (`apk-03-go-splash.png`), then **createRoom fails on matrix.marcade.app**. 1st try: `429 "Server is unavailable"` (`apk-04-play-createroom-429.png`). 2nd to 4th try over about 5 minutes: `503 "Unable to introspect the access token"` (`apk-05-play-introspect-503.png`). Unauthenticated `/_matrix/client/versions` answers 200, so the access-token check (MAS introspection) on the live homeserver is failing. This is not a game bug. **No round was played inside the APK** |

### Multiplayer test round fixes (2026-12-29)

A multiplayer round on real homeservers (Element Web and next.marcade.app, plain and encrypted rooms, two homeservers) passed the game loop, races, reloads, late joiners and German, but found these game bugs. All are fixed, each with unit tests that fail before the fix. `npm test` 182/182, typecheck and build ok.

| Severity | Issue | Fix |
|---|---|---|
| major | Member list collapsed to the room creator: the hosts return several `m.room.member` events per user, newest first, so the older `invite` undid the `join`. Passes only listed the creator, `alone()` was true in a 4-member room (a guess went out with `alone: true` and skipped the cap of 2), "Just you here" showed in busy rooms | `9ee0e78`: the store applies a state event only if its `origin_server_ts` is not older than the one held for that (type, state key): members, power levels, config, ledgers and display names, in any delivery order (`Store.isStale`, `latestState` in `net/room.ts`). `alone()` is also false once someone else fed today or sent game events lately |
| major | Power levels: the oldest `m.room.power_levels` won, so ledgers went to the timeline and the language setting was hidden from members who may change it | same commit |
| major | Room version 12: the creator (and `additional_creators`) are not in `power_levels.users`, so the creator got `users_default` | `43df6b2`: reads `m.room.create` (new read-only capability `receive.state_event:m.room.create#`, so returning players see one new consent line) and treats v12+ creators as top level |
| minor | The catch-up hello was sent once; an unanswered one (E2EE keys late, nobody online) left a late or new-device player on an empty board | `0e60118`: re-ask while history is missing and someone else is in the room, after 20 s, 40 s, 80 s ... up to 10 min, at most 8 times |
| minor | With the Player's own URL template (`matrix_user_id`, catalog `add_widget_url` without a query) the own user id was empty | `68a00d7`: falls back to `matrix_user_id` / `matrix_display_name` |

Still open from that round, not in this repo: the Player shows the raw room id in the header; Polly's catalog `add_widget_url` has no `widgetId` (the game falls back to `matrix_widget_id`; without either it would start in local mode).

## 3. Open issues

| Severity | Issue | Where |
|---|---|---|
| major (blocker for the APK test) | The live homeserver refuses `createRoom` for the emulator's Marcade account: first 429, then 503 "Unable to introspect the access token". The game room could not be created, so the widget never loaded inside the app, and the round, medals, the `blocked` logcat check and the group test inside the APK are still open. Another session was testing a different game on the same emulator and account at the same time (its own READY/GO splash was seen to hang the same way), so the server, not this game, is the likely cause | matrix.marcade.app / MAS (owner) |
| minor | The Marcade app shows the raw Rust error (`kind=org.matrix.rustcomponents.sdk.ErrorKind$Unknown@...`, status code, body) to players when Play fails. A family player needs "The server is busy, try again in a minute" | `GameHomeActivity.failed()` in marcade-cabinet-android (not this repo) |
| minor | `alone: true` is set by the sender's client. A player could fake it with a modified client and skip the daytime cap until someone else plays that day. This is acceptable for a friendly family game (the engine stops honouring the flag as soon as another member plays), but it is not tamper-proof | `packages/sim` solo rule, GAME.md §3.2 |
| note | `bundle.git` is a TODO value (`https://github.com/yncyrydybyl/pollys_secret_word.git`). That repo does not exist yet, so CI cannot build this game until the owner creates it and pushes `ed7ccaf` | cabinet manifests |
| note | `widgetUrl` `https://pollys-secret-word.widgets.datanauten.de/` is not served yet. The hosting setup now exists (`deploy/`, image checked locally), but the release has not been deployed. The APK serves the game from its assets, but Element Web needs the real host. The origin must never change after release (it is the trust anchor and keys local storage) | `deploy/`, owner step 6 |
| minor | The solo rule counts joined members. A bot or an idle account that has joined the room (common in Element rooms) means nobody is ever "alone", so the daytime cap of 2 applies. The Marcade app's own game rooms have no such member | `Store.alone()` in `apps/widget/src/state.ts` |
| note | The practice memory lives in local storage per device. A player on two devices can meet a word on the second device that they practised on the first | `Store.practised()` |
| note | The two `io.element.widgets.layout` capabilities (maximise in Element Web only) are left out of the manifest on purpose, as in the other cabinet games. The Android host never requests them (`layoutCapable` is false for its client id) | `game.json` capabilities |

## 4. What was not tested

- A full round inside the APK (feed, squawk, solve, medal "NEW MEDAL!", progress, Me tab), the `blocked` list in logcat, a group with a second account, and the challenge or medal chat card. All of these are blocked by the homeserver errors above. Rerun when the server is healthy: Arcade, then Polly's Secret Word, then Play, feed two words, then check logcat with `grep -E "MatrixWidget|Marcade"` for `bundled widget for https://pollys-secret-word...` and an empty `blocked`.
- Element Web / Desktop with a real Synapse (E2EE timing, the layout maximise fallback, power levels at `state_default` 50 outside the cabinet).
- Notifications from the manifest rules (`pass` to me, `guess` by others), because the app only notifies while running and no room existed.
- The single-game APK (`-Pmarcade.game=pollys_secret_word`) and the `localtest` app variant (the id was added to the git-ignored `marcade/apps/localtest/app.json`).
- Real devices, TalkBack, and long-run play over many real days (covered only by the sim's replay tests and the fake clock).

## 5. Cabinet changes (uncommitted, for the owner to review)

`/home/t/projects/marcade/marcade-cabinet`:
- `games/pollys_secret_word/game.json`, `icon.svg` (512 px: Polly's head from `art/svg.ts` with a speech bubble on a sky circle) and `icon.png`
- `docs/specs/game-manifest.md` (a column in the cabinet games table), `docs/build-apks.md` (matrix list), `provisioner/test/rooms.test.ts` (registry test)

`/home/t/projects/marcade/marcade-cabinet-android` (branch `feature/marcade-cabinet-games`):
- `marcade/games/pollys_secret_word/` (`game.json` copy, `icon.svg`, `res/drawable/ic_marcade_game_foreground.xml` drawn by hand from the SVG inside the 66dp safe zone, `res/values/marcade_game_colors.xml` `#FFF8E7`, the 4 mipmap files copied from sorting_socks)
- `marcade/apps/marcade/app.json` (`pollys_secret_word` added to `games`)
- `.github/workflows/marcade-apk.yml` (a single-game matrix entry, the id added to the `marcade` entry, and the env line `GAME_DEPLOY_KEY_POLLYS_SECRET_WORD`)

The same working trees also hold uncommitted changes from other games added in parallel (honk_hilde, bandit_broth). Commit them separately or together, but review them as one set.

## 6. Steps that need the owner

1. Create the GitHub repo `yncyrydybyl/pollys_secret_word` (public is fine; private needs step 2) and push this repo so that commit `ed7ccaf1c79e75e1cef03818fd12d9f02400d8e0` exists there. If the repo name differs, update `bundle.git` in both `game.json` copies.
2. If the repo is private: add a read-only deploy key and the secret `GAME_DEPLOY_KEY_POLLYS_SECRET_WORD` in `marcade-cabinet-android`.
3. Check why matrix.marcade.app answers `429 Server is unavailable` and then `503 Unable to introspect the access token` on `createRoom` (MAS / Synapse health, rate limits). Then rerun the APK round from §4.
4. Review and commit the cabinet changes (§5). Push the Android branch with `git push --no-verify cabinet HEAD:main` and let CI build the matrix. Tag only when releasing.
5. Redeploy the provisioner with `games/pollys_secret_word` (needed for join links, the game space `#pollys_secret_word:marcade.app` and single-game accounts; the Marcade app itself does not need it).
6. Deploy the hosting: `oc login --web https://api.astra.dtn10.de:6443`, then `deploy/deploy.sh` (see `deploy/README.md`). DNS `*.widgets.datanauten.de` already points at the cluster. Add a marcade-store catalog entry if the game should also run in Element Web.

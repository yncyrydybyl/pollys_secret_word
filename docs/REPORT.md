# Polly's Secret Word: report

State on 2026-12-28. Game repo HEAD `ed7ccaf1c79e75e1cef03818fd12d9f02400d8e0` (the commit pinned in the cabinet manifests).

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
| Unit tests | `npm test` (vitest, 16 files: sim day/cap/solo rule, digest, feedback, secret, medals, practice, words, room fold and replay equality across clients; widget i18n, room, state) | 161/161 pass |
| Type check and build | `npm run build` (tsc + vite) | ok, `apps/widget/dist` is about 1 MB |
| Build from the pinned commit | `marcade-cabinet/tools/build-widget-bundle.sh pollys_secret_word --src <repo>` (clean checkout of `ed7ccaf`, `npm ci`, `npm run build -w @polly/widget`) | ok, `~/.cache/marcade-cabinet-bundles/pollys_secret_word-ed7ccaf1c79e/apps/widget/dist` |
| No foreign requests | grep of the dist for `http(s)://` hosts | only string constants in libraries (babel licence comment, pixijs.com, the matrix.to check in matrix-widget-api, w3.org namespaces). Nothing is fetched |
| Browser play rounds (earlier test round) | Playwright against `?mode=local` with a shared fake clock (`&clock=`), several tabs as crew members, EN and DE, 7 window sizes, reduced motion | screenshots in `e2e/results/` (solo-*, de-*, loss-*, misc-*) |

### The three issues from the test round, now fixed

| Severity | Issue | Fix | Evidence |
|---|---|---|---|
| major | Solo player in daytime gets 2 guesses, then must wait up to about 18 h (`solo-06-no-crackers-daytime.png`) | `83c8614` solo rule: a guess sent with `alone: true` ignores the cap while nobody else has a counted guess or pass that day. The flag travels in the event and in digests, so all clients count the same. GAME.md §3.2 updated. New tests in `packages/sim/test/day.test.ts` | `e2e/results/fix-solo-daytime-4-guesses.png`: 4 guesses in daytime, "Just you here: the whole jar is yours" |
| major | Physical Enter after clicking an on-screen key types that letter again and never feeds (`misc-enter-desktop.png`) | `8d8cb6c`: a mousedown on the screen keyboard no longer leaves focus on a key. Enter on a focused key button feeds (`physicalKey` in `ui/app.ts`) | `e2e/results/fix-enter-desktop.png`: Z, Z clicked, then Enter gives "Five letters, please!" and no third Z |
| major | Practice perch repeats words right away and later only replays solved words | `ed7ccaf`: practice draws a fresh word every round, never a repeat within the session and never a word from the book. Tests in `packages/sim/test/practice.test.ts` | `e2e/results/fix-practice-fresh-word.png` |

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

## 3. Open issues

| Severity | Issue | Where |
|---|---|---|
| major (blocker for the APK test) | The live homeserver refuses `createRoom` for the emulator's Marcade account: first 429, then 503 "Unable to introspect the access token". The game room could not be created, so the widget never loaded inside the app, and the round, medals, the `blocked` logcat check and the group test inside the APK are still open. Another session was testing a different game on the same emulator and account at the same time (its own READY/GO splash was seen to hang the same way), so the server, not this game, is the likely cause | matrix.marcade.app / MAS (owner) |
| minor | The Marcade app shows the raw Rust error (`kind=org.matrix.rustcomponents.sdk.ErrorKind$Unknown@...`, status code, body) to players when Play fails. A family player needs "The server is busy, try again in a minute" | `GameHomeActivity.failed()` in marcade-cabinet-android (not this repo) |
| minor | `alone: true` is set by the sender's client. A player could fake it with a modified client and skip the daytime cap until someone else plays that day. This is acceptable for a friendly family game (the engine stops honouring the flag as soon as another member plays), but it is not tamper-proof | `packages/sim` solo rule, GAME.md §3.2 |
| note | `bundle.git` is a TODO value (`https://github.com/yncyrydybyl/pollys_secret_word.git`). That repo does not exist yet, so CI cannot build this game until the owner creates it and pushes `ed7ccaf` | cabinet manifests |
| note | `widgetUrl` `https://pollys-secret-word.widgets.datanauten.de/` is a placeholder origin. The APK serves it from its assets, but Element Web needs real hosting. The origin must never change after release (it is the trust anchor and keys local storage) | cabinet manifests |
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
6. Hosting and DNS for `pollys-secret-word.widgets.datanauten.de`, plus a marcade-store catalog entry if the game should also run in Element Web.

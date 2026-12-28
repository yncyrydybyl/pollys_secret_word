# Polly's Secret Word (DE: "Pollys Geheimwort")

Status: design, v0.1. This file is the contract for the build. When the code and this file disagree, fix one of them in the same commit.

- Game id / cabinet namespace: `pollys_secret_word` (unique; taken are `sorting_socks`, `antastic`, `guest`, `player`, `bunkerfunk`)
- Event namespace: `io.pollys_secret_word.*` (one `EV` map in `apps/widget/src/net/caps.ts`)
- Widget type: `io.pollys_secret_word`
- Workspace scope: `@polly/sim`, `@polly/widget`
- Languages: English and German ("du"). The room's language also picks the word list and the keyboard.
- Players: 1 to 12 per room (families, friend groups, kids 10+, adults with no tech knowledge). Phone portrait first.
- Talks to nothing but the Matrix widget API. All art and all sound are generated in code. No `m.room.message` is ever sent.

---

## 1. Why this concept won (judging)

Two concepts were scored 1-10 on fun for the target players, originality, multiplayer without a server, platform fit (`marcade-cabinet/docs/game-playbook.md`) and buildability.

| | Fun | Originality | Serverless MP | Platform fit | Buildability | Sum |
|---|---|---|---|---|---|---|
| **Polly's Secret Word** (`pollys_secret_word`) | 8 | 6 | 9 | 8 | 7 | **38** |
| Polly Wants a Word (`polly_wants_a_word`) | 8 | 7 | 8 | 6 | 6 | 35 |

- **Both concepts share the same core**: a daily hidden 5-letter word with per-letter position feedback. That mechanic is a genre convention (word-mastermind games go back decades) and nobody owns it, but a plain re-skin of the famous daily word game would break the owner's originality rule. So originality scores are held down on purpose, and the design below is required to keep every part that makes this its own game: a guess pool shared by the whole room with a per-member cap, a mascot who hands out feathers and squawks the word back instead of a tile grid, cracker passing, the evening rule, a group streak with a sulking parrot, and a vocabulary book that teaches Polly tricks. No tile rows, no green/yellow/grey, no copied layout, wording, word list or share format. If a review finds the result looks like the famous game with a parrot pasted on, that is a failed build.
- **Polly's Secret Word wins.** It has the cleaner day model (room time zone in a config state, evening rule at 18:00 local, midnight end), strict deterministic counting of guesses, add-only digests, derived streak/book, and it fits the playbook. Its one platform conflict (posting a share grid with `m.room.message`) is removed below.
- **Polly Wants a Word** loses points on platform fit: it depends on the widget posting emoji lines into the chat (`send.event:m.room.message`), which the cabinet forbids, and it adds a hint system plus a UTC day boundary that rolls over at 01:00/02:00 for German families.

**Grafted from Polly Wants a Word:**

1. **Squawk-back feedback.** Polly repeats your word letter by letter: right letter in the right spot comes out crisp and loud, right letter in the wrong spot comes out wobbly and mangled, a letter not in the word is swallowed with a crumbly "bawk". Each class also has its own shape (gold feather, teal feather with a curl, grey pebble) and a text label, so the game works muted and for colour-blind players.
2. **Crackers.** The shared guesses are crackers Polly eats. A member can **pass** one of their 2 crackers to a crewmate (`pass` event). Passing is the friendly answer to "I have a hunch, give me your cracker!".
3. **Polly's tricks.** Every 5 words in the book Polly learns a cosmetic trick (hat, eyepatch, shanty hum, nickname greeting, ...). This gives the book a visible goal.
4. **"Polly is chewing ..."** pending state and a **soft perch claim** (`perch` event, 20 s) that shows "Mia is thinking at the perch" so two people rarely spend the last cracker at once.
5. **"New word in X h" timer** and a **Practice Perch** for solo play on fresh words.

**Changed on the way in (both concepts):**

- No chat posting. The crew talks in the room's normal chat on their own. The "Crew card" (spoiler-free summary) is shown in the widget with a **Copy** button (clipboard, with a select-all text box fallback) so a player can paste it into the chat themselves. New guesses reach people who are not looking through the manifest's `notifications` rule.
- No hint system (cut for scope and so the streak stays simple).
- **Empty days freeze the streak instead of breaking it** ("Polly napped"). Only a day where the crew guessed and missed breaks the streak. This keeps a days-long chat game friendly and solves the partial-history problem: a day with no known guesses never proves a miss.

---

## 2. Pitch

The crew lives on the **Gull's Luck**, a patchwork sky-ship made of sails, quilts and teapots that drifts above the clouds. The ship's parrot, **Polly**, is grumpy, vain and secretly very sweet. Every day she picks one secret word and keeps it in her beak. She only says it out loud when the crew guesses it.

The whole room shares **8 crackers** a day and every member may feed her **2**. You type a 5-letter word, feed Polly a cracker, and she squawks your word back: crisp where you are right, wobbly where the letter is in the wrong spot, a swallowed "bawk" where the letter is not there at all. Then you go back to the chat and argue it out: "no E! it starts with SH, trust me". Someone else feeds the next cracker an hour later.

Solve it and Polly shouts the word, dances, and the word flies into **Polly's Vocabulary Book** as a sticker drawn in code. The crew keeps one shared streak and the ship gets a pennant. Every 5 words Polly learns a trick. Miss a day and Polly sulks on her perch with ruffled feathers until the crew wins her back.

You open it on your phone, look at the slate, maybe feed a cracker, and go back to chatting. That is the whole game, and that is the point.

---

## 3. Rules

### 3.1 The day

- The room has a **language** (`en` or `de`) and a **time zone** (IANA name, e.g. `Europe/Berlin`) from the `config` state event (§6). Without a valid config: `en`, `UTC`.
- The **day key** of an event is the calendar date `YYYY-MM-DD` of its `origin_server_ts` in the room time zone (`Intl.DateTimeFormat` with `timeZone`, wrapped in `dayKey(ts, tz)` in the sim; Intl is deterministic for a given input and is not wall-clock access). No client clock is ever used for rules; the UI clock only drives timers and the "pending" look.
- A config change takes effect at the **next** day key after the config event's `origin_server_ts` (`since` is stored in the event and checked). Changing the language or time zone never moves or re-words the current day.
- **First setup exception** (so a German family does not have to play its first day in English): the very first config of a room (`first: true`, no `prev`) starts on the room's current UTC day, as long as the new zone is not behind UTC at that moment (`startsToday` in `packages/sim/src/config.ts`; otherwise the normal rule applies). The UI offers it only while today has no counted guess and nothing of ours is pending: a button "Switch to German words" on the main screen when the game language and the word language differ, and the room settings say "starts right away". In a zone ahead of UTC just after local midnight the room jumps straight to the new zone's day; that UTC day had no guesses, so nothing is re-worded.
- The main screen always says when the word language differs from the game language ("Today: English words"); without power it adds that a room moderator can change it in Settings.
- The **secret word** of a day is `answers[lang][ pick(hash32(roomId + "|" + lang + "|" + day)) ]` with mulberry32, plus a no-repeat rule: a word that was an answer in this room in the last 365 day keys is skipped (deterministic re-draw from the same stream). To make "the days before" well defined, each (room, language) walks one chain of days from `EPOCH = 2026-01-01` (`packages/sim/src/secret.ts`); days before the epoch use the plain draw. Every room has different words.

### 3.2 Crackers (guesses)

- A guess is a word of exactly 5 letters from the room language's **accepted list** (§9). Otherwise Polly tilts her head: "Never heard of it." Nothing is sent.
- Each day has **8 crackers** for the whole room.
- **Cap:** before 18:00 local time (by the event's `origin_server_ts`), a member may have at most `2 + received passes - given passes` counted guesses that day.
- **Evening rule:** from 18:00 local, the cap is lifted. Polly tips the leftover crackers into a bowl and anyone may use them, so small crews can always finish.
- **Solo rule:** a player who sees nobody else in the room (the client's joined members are only themselves) sends guesses with `alone: true`. Such a guess ignores the cap as long as nobody else has a counted guess or pass that day, so a player alone in the room can use the whole jar at any hour. The flag travels in the event (and in digests), so every client counts the same, whatever membership it knows. Once somebody else feeds or passes, the flag no longer lifts the cap; the solo guesses already counted stay counted. The status line says "Just you here: the whole jar is yours".
- **Pass:** before 18:00 a member may pass one unused cracker to another member who is in the room (`pass` event). Membership is checked by the UI when sending only; the engine accepts any well-formed other mxid, because membership knowledge differs between clients and the board must not. A member can give at most 2 and receive at most 2 per day. A pass that would make the giver's cap negative does not count. Passes do nothing after 18:00 (everybody can guess anyway).
- A guess stops counting when the day is solved or 8 guesses already count.
- A guess that loses a race (e.g. two people feed the 8th cracker within seconds) is shown as "Polly dozed off - your cracker is back" and changes nothing.

### 3.3 Feedback

Computed locally from `(secret, guess)`; it never travels over the network.

- **Crisp** (gold feather, loud clear squawk): right letter, right spot.
- **Wobbly** (teal curled feather, mangled warble): letter is in the word, but in another spot.
- **Swallowed** (grey pebble, crumbly "bawk"): letter is not in the word (or all of its copies are already accounted for).
- Duplicate letters use the standard two-pass rule: crisp first, then wobbly up to the number of remaining copies in the secret.
- German: Ä, Ö, Ü count as one letter each and are their own keys. Words with ß are not in the lists.
- The keyboard tints each key with the best class known so far (shape marks on the key too, not colour only).

### 3.4 End of a day

- **Solved:** the first counted guess equal to the secret. Polly shouts the word, the word goes into the book, the streak goes up.
- **Missed:** 8 counted guesses without a solve, or the day key ended with at least one counted guess. Polly sulks and says the word the next time anyone opens the widget.
- **Napped:** the day ended with no known counted guess. The streak is frozen (neither up nor broken). Polly is shown asleep that day in the logbook.

### 3.5 Streak, mood and book (all derived, never stored as truth)

- **Streak** = number of solved days in the chain of most recent days, skipping napped days, stopped by the first missed day. Today counts only once solved; an unsolved today does not break the streak yet.
- **Polly's mood**, checked in this order: happy if solved today; sulking (the last finished non-napped day was missed and nothing has been solved since); sleepy (the last 3 finished days were all napped, even with a frozen streak); happy (streak > 0); otherwise idle (fresh room).
- **Vocabulary Book**: every solved day adds a sticker page (word, date, who cracked it, how many crackers). Page decoration (frame, doodles, colour) comes from `hash(roomId + day)`.
- **Tricks**: Polly learns trick _k_ when the book reaches `5k` words (§5).
- **Pennants**: the ship's rigging shows one pennant per streak day up to 14, then a big flag per full week.

### 3.6 Solo extras (never touch the room pool)

- **Practice Perch**: a fresh word from the answer list with 6 private crackers. It skips the words in the book (the crew knows them), today's secret and the last 50 practice words on this device (kept in `polly.practised.<user>|<room>`, so a reload does not reset it), so it never repeats right away and is never a replay. Seeded, local only, no events, no medals (it is practice).
- Before 18:00 a lone player who has used both crackers sees "Polly opens the bowl at 18:00 - in 3 h 12 min".

---

## 4. Core loop

1. Open the widget. Polly sits on her perch above the ship's slate. The slate shows today's 8 crackers (eaten ones carry the eater's initial and colour), the squawk lines so far, the "new word in X h" timer and the keyboard tinted by what the crew knows.
2. If you have a cracker, type a 5-letter word on the big in-game keys (the system keyboard is never opened). The word must be in the list.
3. Tap **Feed**. When 3 or fewer crackers are left in the jar, the widget sends a `perch` claim as you start typing, so others see "Mia is at the perch". The cracker shows "Polly is chewing ..." until the event comes back from the room (about 1 s plain, about 4 s E2EE).
4. Polly squawks the word back letter by letter (crisp / wobbly / swallowed), with hops and feather puffs. The line stays on the slate.
5. Go back to the chat and discuss. Someone feeds the next cracker, maybe hours later. Someone with a better idea gets a passed cracker.
6. Solved: Polly shouts the word, dances, confetti feathers, the sticker flies into the book, the streak and pennants go up, medals pop. Anyone can open the **Crew card** and copy it to paste into the chat.
7. Missed: Polly sulks. Tomorrow she tells you the word, and the next solve cheers her up ("Sulk Buster").

Crew card format (text, no tiles; one line per guess; sun = crisp, coconut = wobbly, wave = swallowed; the initial of the guesser at the end):

```
Polly's Secret Word - 2026-12-27 - cracked in 4/8!
🌊🥥🌊🌊☀️ M
☀️🌊🥥🌊☀️ J
☀️☀️🌊☀️☀️ M
☀️☀️☀️☀️☀️ O
Streak 6 · Book 23
```

---

## 5. Levels and progression

There are no levels. Progress is the crew's collection:

| Book size | Trick Polly learns (EN / DE) |
|---|---|
| 5 | Captain's hat / Kapitänsmütze |
| 10 | Greets each crew member by nickname / Begrüßt jede:n mit Spitznamen |
| 15 | Hums a sea shanty when you open the widget / Summt ein Seemannslied |
| 20 | Eyepatch (she swaps eyes when you tap it) / Augenklappe |
| 25 | Feather fan on a solve / Federfächer beim Lösen |
| 30 | Tiny telescope, watches the clouds when idle / Mini-Fernrohr |
| 40 | Bow tie and a bow on every solve / Fliege und Verbeugung |
| 50 | Golden perch / Goldene Stange |

- Pennants for the streak (§3.5). Sky colour of the ship changes with the crew's best streak: dawn (0-6), day (7-13), sunset (14-29), aurora (30+).
- Personal stats (local and in the ledger): crackers fed, solves, crisp letters, passes given.
- `io.marcade.progress {stars, level}`: `level` = book size (capped 9999), `stars` = stars of the last solved day: 3 for a solve in at most 4 crackers, 2 for 5-6, 1 for 7-8, 0 otherwise (always 0..3, see playbook C0).

---

## 6. Room play and event types

No game server. A pure engine in `packages/sim` turns room events into the day boards. Every client sorts and filters the same events with the same rules and gets the same result whatever order the events arrived in.

### 6.1 Event types

| type | kind | content | notes |
|---|---|---|---|
| `io.pollys_secret_word.config` | state, `state_key` `""` | `{v:1, lang:"en"\|"de", tz:string(≤40, IANA), since:"YYYY-MM-DD", prev?:[[since, lang, tz]] (≤8), first?:true}` | `since` must be > the day key of the event's ts (in the new zone, in UTC and in every zone in `prev`), otherwise it is read as the next such day. Exception: `first:true` without `prev` may start on the UTC day of the event when the new zone is not behind UTC (§3.1). Only the latest state event is readable, so `prev` carries the earlier settings for past days (written by `makeConfig`). Listed under `send.state_event` so the cabinet sets it to power level 0. Element Web: without power, defaults are used and the UI says who can change it. |
| `io.pollys_secret_word.ledger` | state, `state_key` = own mxid (timeline fallback when state is blocked) | `{v:1, ts, name?:string(≤24), days:[[day, solved:0\|1, n:0..8]] (≤400), recent: DigestDay[] (≤14)}` | Each player writes only their own ledger. It is a cache that survives partial history: merged add-only, a day can go from unknown → napped → missed/solved and from missed → solved (only via `recent` guesses that check out), never back. |
| `io.pollys_secret_word.guess` | timeline | `{v:1, day:"YYYY-MM-DD", word:string(5 letters), alone?:true}` | The cracker. `alone` = sender saw nobody else in the room (solo rule, §3.2). |
| `io.pollys_secret_word.pass` | timeline | `{v:1, day, to:mxid}` | Gives one cracker. |
| `io.pollys_secret_word.perch` | timeline | `{v:1, day}` | Soft "I am typing a guess" claim, shown for 20 s after it arrives. Never blocks anybody. Sent on the first typed letter, only when the jar has 3 or fewer crackers left and the sender has one, at most once per 30 s. |
| `io.pollys_secret_word.hello` | timeline | `{v:1}` | "I am missing history." |
| `io.pollys_secret_word.digest` | timeline | `{v:1, re?:event_id, days: DigestDay[] (≤30)}` | Catch-up answer. |

`DigestDay = {day, guesses: [[sender, word, ts, event_id, 1?]] (≤8 counted + ≤4 rejected; the optional 5th item 1 = the guess carried `alone`), passes: [[sender, to, ts, event_id]] (≤16)}`. Passes are capped at 16, not 8: with up to 12 members more than 8 passes can count, and a dropped pass would change other clients' caps.

### 6.2 Counting rules (the heart of `packages/sim/src/day.ts`)

For a day `d`, the engine takes all known `guess` and `pass` events with `content.day == d` **and** `dayKey(origin_server_ts, tz) == d` (events sent near midnight that land on the next day are rejected as "too late, Polly is asleep"), sorts them by `(origin_server_ts, event_id)` and walks them once:

1. Drop unparsable content (`parseGuess`, `parsePass`: version, types, lengths, charset, word in the accepted list, `to` a well-formed mxid other than the sender).
2. Stop counting guesses after a solve or after 8 counted guesses.
3. Before 18:00 local: a guess counts only if the sender's counted guesses < `2 + passesIn - passesOut`. After 18:00: no cap.
4. A pass counts only before 18:00, if the giver still has an unused cracker afterwards ≥ 0, and within the 2-given / 2-received limit.

Output: `DayBoard {day, lang, tz, secret, counted: CountedGuess[], passes, rejected: {ev, reason}[], solvedBy?, solvedAt?, state: open|solved|missed|napped, members}`. Reasons: `dozed` (pool full or after solve), `cap`, `late` (server ts after the day), `invalid` (bad content or a ts before the day), and for passes also `limit` (2 given / 2 received) and `evening`. Events are deduplicated by event id. A day ends (missed/napped) once `dayKey(now)` is past it, where `now` is the client's server-time estimate.

### 6.3 Latency and races (playbook A12: 3.5-4 s in E2EE)

- No reflex timing between clients. The only race is the last cracker(s), and `(ts, event_id)` settles it the same way everywhere.
- Own guesses are optimistic: a local `~pending-<n>` entry with "Polly is chewing ...", your key presses are locked and your crackers greyed out until the echo arrives. Pending guesses never enter digests or ledgers.
- If the echo turns out to be rejected, Polly gives the cracker back kindly ("Polly dozed off - someone was faster. Your cracker is back.").
- A day's end is settled only when no own event is pending and today's board (counted guesses, passes, rejections) did not change for 4 s (`settleEnd`-style grace). Ledgers and digests of other days do not restart the wait. After the day is over the letter keys are switched off; only the practice perch stays playable. Reopening a finished day greets with today's result, never with "Off you go".

### 6.4 Late joiners, reloads, E2EE (Sorting Socks pattern, playbook A6)

- `Store.load()`: subscribe first, merge the local cache (`polly.room.<user>|<room>`), wait for `ready`, read state (config, ledgers) and timelines (guess 200, pass 60, digest 5).
- `needsSync()` is true when today has guesses with unknown predecessors, when known history is shorter than the ledgers claim, or when no other player is known. Then send `hello` (at most once per 20 s).
- Peers answer with `responderDelay()` (rank of active users by user id, `500 + rank*2500 + jitter`, nobody above rank 4, cancelled when another digest arrives, at most one per 10 s). Digests are sent after a join so E2EE newcomers get the key.
- `parseDigest` validates and caps everything; `mergeDigest` only adds events by `event_id`. Ledgers are merged add-only as in 6.1. Streak, book and mood are recomputed from the merged set.

### 6.5 Capabilities (final list, documented in `apps/widget/CAPABILITIES.md`)

- `io.element.requires_client`
- `org.matrix.msc2762.send.state_event:io.pollys_secret_word.config`, `receive.state_event:io.pollys_secret_word.config`
- `org.matrix.msc2762.send.state_event:io.pollys_secret_word.ledger`, `receive.state_event:io.pollys_secret_word.ledger`
- `send.event` + `receive.event` for `guess`, `pass`, `perch`, `hello`, `digest`, `ledger` (timeline fallback)
- `org.matrix.msc2762.receive.state_event:m.room.member`, `receive.state_event:m.room.power_levels` (key `""`, read only)
- `io.element.widgets.layout` only when `clientId` is `io.element.web` or empty.
- **Not** requested: `m.room.message`, `m.room.encrypted`, any wildcard.

Manifest `notifications`: `{type:"io.pollys_secret_word.guess", when:"sender != me", text:"{sender} fed Polly a cracker"}` and `{type:"io.pollys_secret_word.pass", when:"content.to == me", text:"{sender} passed you a cracker"}`.

### 6.6 Local testing

`?mode=local&name=A` / `&name=B` over BroadcastChannel `pollys-secret-word` and a localStorage log (`polly.local.log`, last 1500 events). `&room=<name>` keeps local rooms apart: each gets its own log (`polly.local.log:!<name>:local`) and channel (`pollys-secret-word:!<name>:local`). `&clock=2026-12-27T17:59:50Z&speed=60` gives a fake server clock for the 18:00 and midnight edges; the anchor is shared by all local tabs through localStorage (`&clock=off` clears it). A reload or new tab with the same `&clock`/`&speed` keeps the running clock (no rewind); to start that time again, open once with `&clock=off`. `window.polly = {store, app, scene, clock}` is the test hook.

### 6.7 Widget notes (as built)

- Server time: Matrix mode adds a skew learned from arriving events to the local clock (`net/clock.ts`: an event arrives only after the server stamped it, so the largest recent `ts - arrival` is the estimate).
- Digests are built from the known days and halved until the JSON is under 40,000 bytes (one Matrix event must stay under 64 KiB).
- The own ledger is written when its days change, at most every 30 s and only after the day has settled; as state when the power levels allow it, otherwise on the timeline.
- The game shows after at most 8 s even when the chat app never finishes the widget handshake (playbook B2.6); feeding stays blocked and the status line says so.
- The Feed key stays tappable without crackers, so Polly can say why ("I open the bowl at 18:00").

---

## 7. Medals

Reported with `io.marcade.medal {id, name, icon}` once per session, `.catch(() => undefined)`. Names are localised.

| id | EN | DE | icon | when |
|---|---|---|---|---|
| `first_cracker` | First Cracker | Erster Keks | 🍪 | your first counted guess |
| `polly_said_it` | Polly Said It! | Polly hat's gesagt! | 🦜 | your guess solved the day |
| `golden_beak` | Golden Beak | Goldschnabel | ✨ | one of your guesses had 3+ crisp letters (and did not solve; the hint says so: "…that is not the winning word") |
| `crew_mind` | Crew Mind | Crew-Köpfchen | 🧠 | a day solved where 4+ different members guessed, and you were one |
| `photo_finish` | Photo Finish | Fotofinish | 📸 | the day was solved with the 8th cracker, by anyone (you guessed that day) |
| `early_bird` | Early Bird | Früher Vogel | 🌅 | the day was solved in at most 3 crackers (you guessed that day) |
| `generous_beak` | Generous Beak | Großzügiger Schnabel | 🎁 | a cracker you passed solved the day |
| `feather_week` | Feather Week | Federwoche | 🪶 | the crew streak reaches 7 (progress 0..7 shown in the widget) |
| `old_salt` | Old Salt | Alter Seebär | ⚓ | the crew streak reaches 30 |
| `bookworm` | Polly's Bookworm | Pollys Bücherwurm | 📖 | the book reaches 30 words |
| `sulk_buster` | Sulk Buster | Schmollbrecher | 💛 | you guessed on the first solved day after Polly sulked |

Crew medals (`crew_mind`, `photo_finish`, `early_bird`, `feather_week`, `old_salt`, `bookworm`, `sulk_buster`) go to every member who made a counted guess on the relevant day (streak/book medals: to every member who guessed on the day that crossed the mark). Medal decisions are pure functions in `packages/sim/src/medals.ts`, unit-tested.

---

## 8. Look and sound

**Look.** Cute, warm, hand-drawn-in-code, one ink weight like Sorting Socks (`INK #1d1a24`, `PAPER #fff8e7`, outline 3.6, detail 2.2 in a 100-unit design space).

- **Polly**: a round, chunky parrot, coral-red body, sunflower wing tips, teal tail, big white eye with a blink layer, separate beak (opens per letter), crest feathers that ruffle. Poses: idle (blinks about once per 4 s, head tilts, rare preen), listening, squawk (per letter: crisp = beak wide + crest up, wobbly = head wobble, swallowed = cheeks puff and a crumb drops), dance, sulk (back turned, feathers fluffed, a tiny grey cloud), asleep (napped day). Tricks are separate layers.
- **Scene**: portrait stack. Top: the sky, clouds sliding slowly, the sail edge and the rigging with pennants. Middle: Polly on a rope perch. Below: the **slate** (chalk-board look) with 8 cracker slots and the squawk lines (letters chalk-written, a shape under each letter). Bottom: big keyboard (EN: QWERTY; DE: QWERTZ + Ä Ö Ü row), Feed and Delete keys, ≥ 44 px targets.
- Colours for feedback: gold `#f2b33d` (crisp), teal `#2bb3a3` (wobbly), slate grey `#8a8f98` (swallowed). Never the classic green/yellow/grey tiles; never squares in a grid. Each class has a shape and a screen-reader label.
- Book: a leather notebook that opens with a page flip; each page is a sticker (word in big rounded letters, a doodle drawn from the seed, who cracked it, date).
- Fonts bundled via `@fontsource` (e.g. Baloo 2 for titles, Nunito for text). Splash: inline SVG Polly hopping, honours reduced motion.
- Layout targets: 380x700 (phone, Element drawer), 1280x720 (cabinet/landscape: slate left, Polly + book right), and short widgets ≥ 420 px tall (Polly shrinks to a corner avatar).
- Motion: springs for hops and squash (K 380, damping ~0.3), feather puffs as small particles, confetti feathers on a solve (max 60 particles). Reduced motion: no idle life, no particles, 60 ms tweens, squawks still play.

**Sound.** WebAudio only, rendered once with `OfflineAudioContext` and cached; starts after the first tap ("Wake Polly" button); mute is remembered (`polly.mute`).

- Squawks: a sawtooth/pulse source through two band-pass formant filters (parrot "vowel"), pitch glide and short noise burst. Crisp = bright, rising, loud; wobbly = vibrato 9 Hz + pitch bend, slightly detuned; swallowed = low, filtered, a crunchy noise "bawk".
- Cracker crunch on Feed (filtered noise bursts), chalk tick for each typed letter, soft "hm?" for an unknown word.
- Solve: a short original 4-bar shanty-like sting on a synthesised accordion/whistle (own melody), plus Polly shouting the word as a run of crisp squawks.
- Sulk: a descending grumble. Trick "shanty hum": 8 bars of the same own melody, quietly.
- No samples, no speech synthesis, no melodies from existing songs.

---

## 9. Word lists

- `packages/sim/src/words/{en,de}.answers.ts`: common, family-safe 5-letter answers (v0.1: 1,199 EN, 767 DE after dropping words that are hard for kids 10+ and non-native speakers; target 1,200+ each). `{en,de}.accepted.ts`: accepted guesses (answers ⊂ accepted; v0.1: about 5.6k EN, 1.9k DE; the German list is the main thing to grow, see `docs/WORDS.md`), stored compressed (sorted, prefix-delta + base64), < 150 KB gzip for both. Generated by `npm run words` from `words-src/`; a test fails when the generated files drift from the sources.
- Sources: lists built in-session from word-frequency knowledge and checked by hand, or from sources whose licence allows redistribution in a bundle (recorded in `docs/WORDS.md` with licence and date). **No list is copied from any other word game.** Blocklist for slurs, body/violence words unsuitable for 10+, brand names and proper nouns.
- German: uppercase A-Z plus Ä Ö Ü, no ß, no proper nouns, inflected forms allowed in accepted but answers are base forms (nouns, adjectives, verbs in infinitive where 5 letters).
- The answer list is shuffled once with a fixed hash and lightly obfuscated (xor stream) so the word is not readable at a glance. It is a co-op game; anyone who digs in devtools only spoils their own crew. This is stated in the README.
- Unit tests pin: length 5, charset, uniqueness, answers ⊂ accepted, blocklist empty intersection, list sizes, bundle size budget.

---

## 10. Architecture

Sorting Socks shape (playbook A1), with Antastic's stricter i18n:

- `packages/sim` (pure, no DOM, no `Math.random`, no `Date.now`): `words/`, `rng.ts` (mulberry32, hash32), `day.ts` (`dayKey`, `secretFor`, `localHour`, `buildDay`), `feedback.ts`, `parse.ts`, `crew.ts` (streak, mood, book, tricks), `digest.ts` (build/parse/merge), `ledger.ts`, `medals.ts`, `practice.ts`.
- `apps/widget` (Vite + PixiJS v8 + matrix-widget-api): `net/caps.ts` (the `EV` map and the capability list), `net/room.ts` (MatrixRoom + LocalRoom, requests the capabilities synchronously at module load), `net/clock.ts` (server time estimate), `net/power.ts`, `net/marcade.ts`, `state.ts` (Store), `render/` (`scene.ts`: ship and sky, `polly.ts`: Polly), `art/svg.ts` (DOM icons, marks, crackers, stickers), `audio.ts`, `i18n/{en,de}.ts` (`de` typed `Record<MessageKey, Msg>`), `ui/` (keyboard, screens, crew card).
- `e2e/` as its own npm project (Playwright, real Element, plain + E2EE): **not in the repo yet** (see §11). Until then `e2e/results/` only holds local test screenshots and is git-ignored.
- Vite: `base: "./"`, CSP meta `script-src 'self' 'wasm-unsafe-eval'`, no CDN, `import "pixi.js/unsafe-eval"`.

---

## 11. Done means

**Game**

- [ ] `npm test`, `npm run typecheck`, `npm run build -w @polly/widget` green.
- [ ] Sim tests: feedback (duplicate letters, umlauts), secret determinism per room/day/lang and no-repeat, `dayKey` across DST and both time zones, config `since` rule, counting rules (cap, passes, evening rule at 17:59:59 vs 18:00:00, pool of 8, after-solve, late/midnight), order independence (shuffle events 200 times → same board), streak/mood with napped and missed days, digest/ledger parse + capped add-only merge, medal decisions, word-list pins.
- [ ] Every room event and digest is validated and capped; each player writes only their own ledger; config is the only shared state.
- [ ] Local multi-tab play (A, B, C) with the fake clock covers: 2-cracker cap, pass, evening rule, race for the 8th cracker ("dozed off"), solve, miss → sulk → Sulk Buster, napped day.
- [ ] Copy works without `m.room.message`; no forbidden capability requested; `CAPABILITIES.md` final.
- [ ] All strings EN + DE ("du"), checked at 380x700, 1280x720 and a 420 px tall drawer; keyboard never opens the system keyboard.
- [ ] Muted, colour-blind (shapes + labels) and reduced-motion play are fully playable.
- [ ] Medals and progress reported with `.catch`, stars 0..3.
- [ ] `dist/` loads nothing from other hosts; no CSP violations.
- [ ] e2e in real Element (plain + E2EE): two players guess, a pass, a race, reload, late join gets the day via digest; no uncaught errors.
- [ ] Original: no tile grid, no copied colours, wording, lists, layout or share format; own parrot, ship, sounds and melody.

**Cabinet** (playbook Part C): `game.json` in both repos (id `pollys_secret_word`, `rooms.encrypted` written out, both state types listed, notifications as in 6.5, pinned `bundle.rev`), icons (Polly head on a cracker, `icon.svg` + `icon.png` + Android resources), app.json, provisioner tests, APK builds with `-Pmarcade.widgetDist.pollys_secret_word`, emulator medal check, CI matrix line with `GAME_DEPLOY_KEY_POLLYS_SECRET_WORD`. Nothing pushed, deployed or released; the owner gets the C5 list.

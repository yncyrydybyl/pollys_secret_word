# Polly's Secret Word widget: URL and capabilities

Widget URL (add it as a custom widget, e.g. `/addwidget <url>` in Element):

```
https://<host>/?widgetId=$matrix_widget_id&userId=$matrix_user_id&roomId=$matrix_room_id&displayName=$matrix_display_name&theme=$org.matrix.msc2873.client_theme&clientLanguage=$org.matrix.msc2873.client_language&clientId=$org.matrix.msc2873.client_id
```

Widget type: `io.pollys_secret_word`. Event namespace: `io.pollys_secret_word.*` (one `EV` map in `src/net/caps.ts`).

The list is built by `capabilitiesFor(clientId)` in `src/net/caps.ts` and requested **synchronously at module load**
(`src/main.ts` → `connectRoom` → `MatrixRoom`), because Element sends its single capabilities request on iframe load.
A unit test (`test/room.test.ts`) fails when a requested capability is missing from this file.

| Capability | Why |
|---|---|
| `io.element.requires_client` | the game needs a Matrix client (room events, members) |
| `org.matrix.msc2762.send.state_event:io.pollys_secret_word.config` | change the room's word language and time zone (only users whose power level allows it; the cabinet sets it to 0). Without it the defaults apply and the settings say who may change them. |
| `org.matrix.msc2762.receive.state_event:io.pollys_secret_word.config` | read the room's language and time zone (they decide the day and the word list) |
| `org.matrix.msc2762.send.state_event:io.pollys_secret_word.ledger` | each player writes **only their own** ledger (`state_key` = own mxid): a cache of finished days that survives partial history |
| `org.matrix.msc2762.receive.state_event:io.pollys_secret_word.ledger` | read the crew's ledgers: streak, book and mood for late joiners and reloads |
| `org.matrix.msc2762.receive.state_event:m.room.member` | display names, and who is in the room (a cracker can only be passed to a member); a new member gets a digest |
| `org.matrix.msc2762.receive.state_event:m.room.power_levels#` (state key `""`) | read only: write the ledger as state or straight to the timeline (no 403 every session), and show whether you may change the room settings |
| `org.matrix.msc2762.receive.state_event:m.room.create#` (state key `""`) | read only: in room version 12 and later the room creator (sender of `m.room.create`) and `additional_creators` have the top power level and are not listed in `m.room.power_levels`; without this the creator would be told a moderator must change the settings |
| `send.event:` / `receive.event:io.pollys_secret_word.guess` | a cracker fed to Polly (`{v, day, word}`) |
| `send.event:` / `receive.event:io.pollys_secret_word.pass` | a cracker passed to a crewmate (`{v, day, to}`) |
| `send.event:` / `receive.event:io.pollys_secret_word.perch` | soft "I am thinking at the perch" claim, shown for 20 s, so two people rarely spend the last cracker at once |
| `send.event:` / `receive.event:io.pollys_secret_word.hello` | "I am missing history" after a reload or join |
| `send.event:` / `receive.event:io.pollys_secret_word.digest` | the catch-up answer: recent guesses and passes with their original ids (late joiners, E2EE newcomers who cannot decrypt older events) |
| `send.event:` / `receive.event:io.pollys_secret_word.ledger` | timeline fallback for the own ledger when the room does not let members write state |
| `org.matrix.msc2762.send.state_event:io.element.widgets.layout#` / `receive.state_event:io.element.widgets.layout#` (state key `""`) | optional, only in Element Web/Desktop (`clientId` = `io.element.web` or missing): maximise the widget when the iframe may not use the Fullscreen API (see below) |

(`send.event:` / `receive.event:` stand for `org.matrix.msc2762.send.event:` / `org.matrix.msc2762.receive.event:`.)

**Never requested:** `m.room.message` (the Crew card is copied by the player, not posted), `m.room.encrypted`, any wildcard,
and `send.state_event:m.room.power_levels`.

**State order:** hosts answer `read_events` for state differently (next.marcade.app returns state history newest
first, e.g. a `join` and the older `invite` of the same user; Element returns the current state). The widget keeps only
the newest event per (type, state key) by `origin_server_ts`, whatever the order (`latestState` in `src/net/room.ts`,
`Store.isStale` in `src/state.ts`).

Custom actions (no capability; other hosts refuse them and the game ignores the refusal):

- `io.marcade.medal {id, name, icon}`: one of the 11 medals in GAME.md §7, once per session, name in the player's language.
- `io.marcade.progress {stars, level}`: `level` = words in Polly's book, `stars` 0..3 for the last solved day.

## Exact list (as requested)

In Element Web/Desktop (`clientId` `io.element.web` or missing). Other clients get the same list without the two
`io.element.widgets.layout` lines.

```
io.element.requires_client
org.matrix.msc2762.send.state_event:io.pollys_secret_word.config
org.matrix.msc2762.receive.state_event:io.pollys_secret_word.config
org.matrix.msc2762.send.state_event:io.pollys_secret_word.ledger
org.matrix.msc2762.receive.state_event:io.pollys_secret_word.ledger
org.matrix.msc2762.receive.state_event:m.room.member
org.matrix.msc2762.receive.state_event:m.room.power_levels#
org.matrix.msc2762.receive.state_event:m.room.create#
org.matrix.msc2762.send.event:io.pollys_secret_word.guess
org.matrix.msc2762.receive.event:io.pollys_secret_word.guess
org.matrix.msc2762.send.event:io.pollys_secret_word.pass
org.matrix.msc2762.receive.event:io.pollys_secret_word.pass
org.matrix.msc2762.send.event:io.pollys_secret_word.perch
org.matrix.msc2762.receive.event:io.pollys_secret_word.perch
org.matrix.msc2762.send.event:io.pollys_secret_word.hello
org.matrix.msc2762.receive.event:io.pollys_secret_word.hello
org.matrix.msc2762.send.event:io.pollys_secret_word.digest
org.matrix.msc2762.receive.event:io.pollys_secret_word.digest
org.matrix.msc2762.send.event:io.pollys_secret_word.ledger
org.matrix.msc2762.receive.event:io.pollys_secret_word.ledger
org.matrix.msc2762.send.state_event:io.element.widgets.layout#
org.matrix.msc2762.receive.state_event:io.element.widgets.layout#
```

## Local testing

Without a widget id, or with `?mode=local`, the game runs offline: `?mode=local&name=A` and `&name=B` in two tabs share
one event log (`localStorage` `polly.local.log`, last 1500 events) over BroadcastChannel `pollys-secret-word`.
`&room=<name>` keeps several local rooms apart (own log and channel per room). `&clock=2026-12-27T17:59:50Z&speed=60` runs a fake server clock shared by
all local tabs (`&clock=off` clears it; a reload with the same `&clock` keeps the running clock) to test the 18:00 evening rule and midnight. `window.polly = {store, app, scene, clock}` is the test hook.
Language: `?lang=en|de` → saved choice → `clientLanguage` → browser.

## Full screen / maximise

The ⤢ button picks the first way that works:

1. **Fullscreen API**, when `document.fullscreenEnabled` (Element Web/Desktop create the widget iframe with `allowFullscreen`).
2. **Element room layout**: put this widget into the `center` container of `io.element.widgets.layout`. Only where the
   Fullscreen API is not allowed, only in Element and only after the user approved the capability. It changes the layout
   for everyone in the room (the game asks first) and needs the power level for state events.
3. **Tip** for the client: Element: pin the widget, then ⤢ in the widget header. The Marcade Player and Element X / the
   cabinet already show the widget full window.

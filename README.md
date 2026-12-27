# Polly's Secret Word (Pollys Geheimwort)

A cosy, days-long word game for a Matrix room, made for the Marcade cabinet. The ship's parrot
Polly keeps one secret 5-letter word a day; the whole crew shares 8 crackers to guess it, and Polly
squawks every guess back (crisp, wobbly or swallowed). Design: [`docs/GAME.md`](docs/GAME.md).

## Layout

- `packages/sim` (`@polly/sim`): the pure, deterministic engine. No DOM, no `Math.random`, no
  `Date.now`. Room events in, day boards, streak, book, medals out.
- `apps/widget` (`@polly/widget`): the Matrix widget (Vite + PixiJS v8 + matrix-widget-api).
  - `src/net/` room layer: `caps.ts` (event types + the one capability list), `room.ts` (MatrixRoom, LocalRoom),
    `clock.ts` (server time estimate, fake clock), `power.ts`, `marcade.ts` (medals + progress).
  - `src/state.ts` the Store: known events, pending guesses, races, passes, perch, hello/digest, own ledger, medals.
  - `src/render/` Pixi scene and Polly (drawn in code), `src/art/svg.ts` DOM pictures, `src/audio.ts` synthesised sound.
  - `src/ui/` app screens, keyboard, full screen; `src/i18n/` EN + DE ("du").
  - `CAPABILITIES.md` the widget URL and every capability with the reason.
- `words-src/` + `tools/`: word list sources and the generator (`npm run words`), see
  [`docs/WORDS.md`](docs/WORDS.md).

## Commands

```sh
npm install
npm test            # vitest: sim, word-list pins, widget room layer, i18n
npm run typecheck
npm run build -w @polly/widget
npm run words       # regenerate packages/sim/src/words/*.ts after editing words-src/
```

## Play locally

```sh
npm run dev         # Vite on :5176
```

Open `http://localhost:5176/?mode=local&name=Ann` and, in a second tab, `?mode=local&name=Ben`: both tabs share
one local room. Add `&clock=2026-12-27T17:58:00Z&speed=60` to test the evening rule and midnight with a fake clock,
`&lang=de` for German, `&room=family` for a separate local room.

## Fair play note

The answer list ships inside the widget (lightly obfuscated, shuffled). It is a co-op game:
anyone who digs it out of devtools only spoils the fun for their own crew.

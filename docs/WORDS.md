# Word lists

Status: v0.1 (2026-12-27). The lists live as plain text in `words-src/` and are compiled by
`npm run words` (`tools/build-words.ts`) into `packages/sim/src/words/*.ts`. `tools/words.test.ts`
fails if the generated data does not match the sources, if a blocked word is accepted, or if the
data grows past 150 KB gzip.

| File | What | Source |
|---|---|---|
| `en.answers.txt` | 1,199 English answers | Written in this repo from general word knowledge, then checked against `en.scowl.txt` (every answer is a real dictionary word). Family-safe, mostly base forms. |
| `en.scowl.txt` | 5,617 English 5-letter words (accepted guesses) | All lowercase 5-letter words accepted by the Hunspell `en_US`, `en_GB`, `en_AU` and `en_CA` dictionaries shipped with Fedora (`hunspell-en`, SCOWL-based), found by checking every a-z string of length 5 with `hunspell -G`. Licence below. |
| `de.answers.txt` | 767 German answers | Written in this repo from general word knowledge (base forms: nouns, adjectives, infinitives, a few common adverbs). |
| `de.extra.txt` | German accepted guesses (plurals, verb forms, small words) | Written in this repo. |
| `de.adj.txt`, `de.verbs.txt` | Regular stems | Written in this repo; `tools/wordsrc.ts` generates inflected 5-letter forms from them. |
| `blocklist.txt` | Slurs and crude words | Written in this repo. Never an answer, never an accepted guess. |

No list was copied from any other word game.

## Rules

- 5 letters exactly. English A-Z. German A-Z plus Ä Ö Ü (one letter each), no ß, no proper nouns.
- Answers: common words a 10-year-old knows, family-safe (no alcohol, violence, insults, brands,
  politics, religion). Accepted guesses may be rarer but never contain a blocklisted word.
- The answer list is xor-obfuscated in the bundle and shuffled with a fixed seed at load, so the
  secret is not readable at a glance. It is a co-op game: anyone who digs in devtools only spoils
  their own crew (stated in the README).

## Known gaps

- German accepted guesses (about 1.9k) are far below the 8k target in GAME.md §9, so some valid
  German words get "Never heard of it". Growing `de.extra.txt` (by hand, or from a source whose
  licence allows redistribution in a bundle, recorded here) is the top word-list task.
- German answers (767) are below the 1,200 target. More than 365 is enough for the no-repeat rule.
- 2026-12-28 test round: about 180 English and 160 German answers were dropped because they are
  hard for kids 10+ and for non-native speakers (e.g. guise, homey, mealy, duchy, farce, drawl,
  sprig; Frist, Zeche, Tenne, Molch, Dosis). They stay accepted as guesses (English via
  `en.scowl.txt`, German via the last section of `de.extra.txt`). New answers must pass the same
  test: would a 10-year-old and a grandparent who learned the language at school both know it?

## SCOWL / Hunspell en licence (for `en.scowl.txt`)

Copyright 2000-2026 by Kevin Atkinson

Permission to use, copy, modify, distribute, and sell any part of SCOWLv2, or word lists created
from it, is hereby granted without fee, provided that the above copyright notice appears in all
copies and that both the above copyright notice and this notice appear in supporting
documentation. Kevin Atkinson makes no representations about the suitability of this database for
any purpose. It is provided "as is" without express or implied warranty.

(The Hunspell affix file is a modified version of Geoff Kuenning's Ispell english.aff,
Copyright 1993 Geoff Kuenning, BSD licence. Only the generated word list is used here, not the
affix file.)

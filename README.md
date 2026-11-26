# Deadpan Forecasts for Cities That Do Not Exist

[![make.fun](https://make.fun/badge/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c.svg)](https://make.fun/competitions/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c)
[![rank](https://make.fun/badge/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c/qw123gyj-dev/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c/rank.svg)](https://make.fun/competitions/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c)
[![reward](https://make.fun/badge/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c/qw123gyj-dev/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c/reward.svg)](https://make.fun/competitions/u-coral-ibis-18-deadpan-forecasts-for-cities-that-do-151d4d8c)

## The entry

A deterministic picker for the make.fun bounty "Deadpan Forecasts for
Cities That Do Not Exist" ($2, first place). The program holds 18
hand-written one-line weather forecasts for invented cities, scores
each one against the judge's five published criteria — on-subject
forecast first, then funnier joke, then more vivid detail, then
believable broadcast tone, then how well it uses its 160 characters —
picks the strongest line deterministically, validates it against the
gate (one line, 1–160 characters, not only whitespace), and writes it
to `$MAKEFUN_OUTPUT_DIR/entry.txt` (falling back to `/output/entry.txt`).

The winning line, as picked by `main.ts`:

> In Zembla Falls, expect 14 centimetres of sideways snow, gusts to 90 km/h, and one very tired goose directing traffic on the frozen bypass. High of minus 6.

It is 156 characters long. The joke is a single deadpan twist — snow
falling sideways, and a very tired goose doing a human job (directing
traffic) on the frozen bypass — stated as a routine broadcast with two
precise figures (14 centimetres, gusts to 90 km/h) and a temperature
(high of minus 6) that make the invented city feel real. The
runner-up, Brindlewick's rain that falls only on people who forgot
umbrellas, scored 80.5/100 against the winner's 92.5/100: a fine joke,
but a single sentence with fewer numbers and no second-sentence turn.

## How it works

- `main.ts` — the whole program (Node 22, standard library only, no
  dependencies). Candidates are hand-written in the source; the scorer
  measures what is actually in each line (city named, forecast words,
  numbers and units, concrete nouns, deadpan markers, broadcast
  opening, length) and combines the five criteria with weights that
  follow the judge's priority order (3.0 / 2.5 / 2.0 / 1.5 / 1.0).
  Ties break by longer line, then by earlier candidate, so the result
  is fully reproducible: no randomness, no clock, no network.
- The program gate-checks every candidate before ranking, validates
  the winner again, writes `entry.txt`, reads it back, and verifies
  the bytes match exactly.

## Run instructions

Requires Node 22.18 or later (Node runs the TypeScript directly).

```sh
node main.ts
```

By default the entry is written to `/output/entry.txt`. To write it
elsewhere, set the output directory:

```sh
MAKEFUN_OUTPUT_DIR=/tmp/mf-out node main.ts
```

The program prints the full scoring table, the winner and its score,
and confirms the written file round-trips byte for byte.

## License

MIT — see [LICENSE](LICENSE).

# Pyre test log

All matches: engine vs the Sober level, same engine and node budget, 40 openings played with both colours.
Score is Pyre's level's share of points. "Real sacrifices" = material offers (>= 1.5 pawns by SEE) that the
opponent actually took, made while the offering side's own score was >= -1.00.

## Correctness
- Perft: start d5 4865609, kiwipete d4 4085603, pos3 d5 674624, pos4 d4 422333, pos5 d4 2103487, pos6 d4 3894594 — all exact.
- Incremental Zobrist hash and make/unmake checked against full recomputation at every node to depth 3 on all six.
- Speed: ~0.6-0.9 M nodes/s in a browser Web Worker (Chromium); depth 13-16 in 5 s from middlegames.

## Round 1 (150k nodes/move, 20 openings, no root noise)
| style | attack/fear | flair (cap) | games | score |
|---|---|---|---|---|
| inferno v0 (no "aimed" rule) | 2.4 / 0.9 | 0.5 (250) | 22 | 0% (0/22) |
| sharp v0 | 1.3 / 1.0 | 0.1 (40) | 30 | 46.7% |
| hot v0 | 1.6 / 1.0 | 0.2 (80) | 27 | 38.9% |

## Round 2 (100k nodes/move, 40 openings, no root noise)
| style | attack/fear | flair (cap) | games | score |
|---|---|---|---|---|
| sym (king safety up for both sides) | 1.4 / 1.4 | 0.12 (50) | 56 | 43.8% |
| flair only | 1.0 / 1.0 | 0.15 (60) | 55 | 50.0% |

## Round 3 (100k nodes/move, 40 openings x 2 colours, 6 cp root noise) — stopped early
| style | attack/fear | flair (cap) | games | score | real sacs/game (Sober's) |
|---|---|---|---|---|---|
| sharp v1 | 1.15 / 1.0 | 0.15 (50) | 41 | 37.8% | 1.05 (0.59) |
| hot v1 | 1.5 / 1.0 | 0.25 (90) | 47 | 24.5% | 1.11 (0.79) |
| inferno v1 | 2.2 / 0.9 | 0.5 (220) | 56 | 8.0% | 1.18 (0.86) |

## Round 4 (100k nodes/move, 40 openings x 2 colours, 6 cp root noise, 80 games each)
| style | attack | flair (cap) | contempt | score | Elo vs Sober | offers/game (Sober) | taken/game (Sober) | real sacs/game (Sober) | pawns given/game (Sober) |
|---|---|---|---|---|---|---|---|---|---|
| sharp v2 | 1.0 | 0.2 (60) | 15 | 38.1% (+17 =27 -36) | -84 | 3.71 (2.88) | 1.39 (1.27) | 0.80 (0.96) | 2.84 (3.31) |
| hot v2 | 1.25 | 0.3 (120) | 25 | 46.3% (+30 =14 -36) | -26 | 4.05 (3.02) | 1.76 (1.32) | 1.18 (0.82) | 4.11 (2.93) |
| inferno v2 | 1.9 | 0.6 (250) | 50 | 11.3% (+6 =6 -68) | -359 | 4.88 (3.08) | 2.39 (1.06) | 0.76 (0.86) | 2.54 (3.02) |

Sharp v2 made no more real sacrifices than Sober and still scored worse, so it was dropped for "wild".
Inferno's real-sacrifice count is low only because its games are short (it is usually lost by move 30).
Sample sizes: 80 games gives roughly +-11% on the score (95%), so Hot's -26 Elo is within noise of 0.

## Round 5 (same setup as round 4)
| style | attack | flair (cap) | contempt | score | Elo vs Sober | offers/game (Sober) | taken/game (Sober) | pawns given/game (Sober) |
|---|---|---|---|---|---|---|---|---|
| hot v2, second 80 | 1.25 | 0.3 (120) | 25 | 40.0% (+23 =18 -39) | -70 | 4.14 (3.14) | 1.91 (1.32) | 3.29 (3.57) |
| wild | 1.5 | 0.45 (180) | 35 | 20.0% (+9 =14 -57) | -241 | 5.05 (3.31) | 2.26 (1.20) | 3.87 (3.41) |

## Shipped levels (pooled)
| level | games | score vs Sober | offers/game | taken/game |
|---|---|---|---|---|
| Sober | — | baseline | ~3.1 | ~1.2 |
| Hot | 160 | 43.1% (about -50 Elo) | 4.1 | 1.8 |
| Wild | 80 | 20.0% (about -240 Elo) | 5.1 | 2.3 |
| Inferno | 80 | 11.3% (about -360 Elo) | 4.9 | 2.4 |

Per-game counts depend on game length: Inferno's games are shorter because it loses them, which is why its
offers-per-game is not above Wild's. Nothing here measures strength against people.

## Round 6: rating against Stockfish (2026-12-11)
Opponent: Stockfish 19 (stockfish.js v19.0.2, the full single-threaded WASM build, sha256 checked against the npm
release) with `UCI_LimitStrength` and `UCI_Elo`. Stockfish's source (src/search.h) says these levels cover
"CCRL Blitz Elo from 1320 to 3190, approximately", fitted against the Stash engine. With a rating set it searches four
lines and picks its move at depth 1 + int(level), adding deliberate random weakness. 400 ms a move reached that depth
on all but 1 of 18,312 moves, so more time would not have changed its play.

Pyre used the page's bot settings (jitter 8, hash kept between moves) at 3.6 s a move instead of 3 s. With 8 games in
parallel it searched about 0.85 M nodes/s instead of about 0.95 M alone, and the longer time brought it back to
2.0–2.1 M nodes a move, about what 3 s alone gives. Openings: the first 16 lines from `test.html`, each with both
colours, against two Stockfish levels per Pyre level, so 64 games a level. A game was adjudicated when both engines' scores
agreed on 10+ pawns for three moves each; 400 plies counted as a draw. Ratings are maximum likelihood (logistic,
400 scale) with a 95% likelihood interval. Page: `sf-match.html`; raw games, one JSON line each: `sfmatch-results.jsonl`.

| level | vs lower SF | vs higher SF | rating | 95% range | gap to Sober |
|---|---|---|---|---|---|
| Sober | 2600: 13/32 (40.6%, +10 =6 -16) | 2850: 9.5/32 (29.7%, +7 =5 -20) | 2605 | 2509–2697 | — |
| Hot | 2500: 19/32 (59.4%, +17 =4 -11) | 2800: 5.5/32 (17.2%, +3 =5 -24) | 2551 | 2455–2645 | -54 |
| Wild | 2300: 17.5/32 (54.7%, +17 =1 -14) | 2600: 6.5/32 (20.3%, +6 =1 -25) | 2344 | 2248–2438 | -261 |
| Inferno | 2200: 10/32 (31.2%, +9 =2 -21) | 2500: 7/32 (21.9%, +6 =2 -24) | 2142 | 2036–2242 | -463 |

Before this, a bracketing run had Sober at 3.0 s (no time adjustment) score 8/8 against SF 1800, 7/8 against 2200 and 5/7 against 2600:
a fit of 2699 (2479–2967) from 23 games, which agrees with the main result. The gaps to Sober agree with the engine-vs-Sober rounds
(about -50, -240 and -360) except Inferno's, which came out about 100 lower here. Inferno lost to both of its opponents, so its fit is
an extrapolation below 2200.

What these numbers are not: a chess.com or FIDE rating, since engine lists and human lists are different pools with no
reliable conversion; the 1 s and 8 s settings, which were not measured; and other devices, since the rating follows
search speed and a phone searches much less.


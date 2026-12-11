# Pyre — a sacrificial chess engine

Live at https://somerandomcube.github.io/pyre/ (GitHub Pages from `main`).

`index.html` is a playable board; `engine.js` is the whole engine (no dependencies).
Serve the folder with any static server (CubeLab's `serve.py` on 5173 already does: http://localhost:5173/chess/) and open `index.html`.

## Files
- `engine.js` — move generation (0x88), search, evaluation, Web Worker protocol. Loads as a page script
  (`window.Pyre`) and as a worker (`new Worker('engine.js')`, message `{cmd:'go', id, fen, moves, opts}`).
- `index.html` — the board, handled like the big chess sites: drag or click, legal-move dots, premoves,
  right-click marks and right-drag arrows (Shift/Ctrl/Alt colours), promotion column, synthesised move sounds,
  player bars with captured pieces, eval bar with a number, move list with figurines and ←/→ stepping.
  Play tab: four recklessness levels (Inferno by default), take back, switch sides, "Watch Pyre vs Sober", Copy PGN/FEN.
  Move grading: a sober worker searches every position (~0.7 s, then ~0.3 s with the best move excluded via
  `opts.exclude`) and grades each move by lost winning chances (Brilliant, Great, Best, Excellent, Good, Book,
  Forced, Inaccuracy, Mistake, Miss, Blunder), with a game review and lichess-formula accuracy.
  Sacrifices (1.5 pawns or more offered) get a flame. Free board tab: tap a piece to see its legal moves and play one from its dots (castling,
  en passant, promotion; the turn passes), drag any piece anywhere else, trays to drag new pieces in,
  continuous analysis (starts by itself on every new position, up to 60 s; Inferno by default, Sober for plain analysis), moves played there
  graded like in Play with Book judged by position (so transpositions count), side to move, castling, Engine on/off, Move (plays the current best) / Back, rotate, kings only, FEN load/copy,
  screenshot import (fixes are learned from the first move played on an imported position).
- `pieces.js` — Pyre's own piece set (original SVG drawings, shading from two gradients; colours from the page CSS).
- `vision.js` — screenshot reader (`window.PyreVision`). `recognize(img)` finds the board from the checkerboard's
  alternating edges, cuts each square's piece out against that square's own colour (corner coordinates printed in the
  other square colour are ignored), groups look-alike pieces, and names the groups by 16x16 shape templates: built-in
  ones for the lichess and chess.com default sets and Pyre's own pieces, otherwise font glyphs and Pyre's own drawings plus rules (one king a
  side, no pawns on the back ranks, kings not shorter than other pieces). Piece colour comes from the inside of the
  piece, not its outline. Orientation from where the pawns/kings sit. Fixes the user confirms are stored in
  localStorage (`pyre.vision.v1`) and used as extra templates. The import UI (drop / paste / choose an image,
  redraw the grid on the picture, Black-at-bottom toggle) is in the Free board tab of `index.html`.
- `test-vision.html` + `testimg/` — screenshot tests: `runVision()` checks every image in `testimg/truth.json`
  square by square; `extract([files])` rebuilds a piece set's templates. Current result: 828/832 squares,
  10 of 13 images exact (misses: a chess.com board at 27 px a square, and bishops under Pyre's "!!" badge on the
  old and new boards). `testimg/` holds third-party screenshots and is not published (see `.gitignore`).
- `test.html` + `test-worker.js` — harness: `runPerft()`, `runHash()`, `runSearch(fen, opts)`,
  `runMatch({a, b, nodes, parallel, jitter, reps})`, `summary(name, label)`. Drive it from the browser console.
- `sf-match.html` — rating matches against Stockfish 19 held to fixed `UCI_Elo` strengths: `run(plan, {slots})`, `table()`.
  It needs `sf/stockfish-19-single.js` and `.wasm` from the stockfish.js v19.0.2 release, which are not in the repo (GPL,
  99 MB). Add `?sink=URL` to POST each finished game to a local receiver. Raw games: `sfmatch-results.jsonl`.
- `RESULTS.md` — every test run and what it showed. Ratings against Stockfish at 3 s a move (CCRL Blitz engine scale,
  not a human rating): Sober about 2605, Hot 2551, Wild 2344, Inferno 2142, each ±about 95 (64 games each).

## How the aggression works (engine.js, `STYLES`)
- `attack`: weight on Pyre's own king attack (attackers on the king zone, broken shield, open files, pawn storm, safe checks).
- `fear`: weight on the opponent's attack on Pyre's king (kept at 1.0: lowering it just loses games).
- `flair` / `flairCap`: root bonus per pawn of material a move offers (opponent's best capture by SEE minus what the move took).
  Only for moves aimed at the king (check, or landing within 3 squares of it) or pawn gambits; off when Pyre thinks it is worse.
- `contempt`: a draw counts as this many centipawns lost for Pyre.
- `mob`, `dev`: activity and development weights.

## Search
Iterative deepening PVS with aspiration windows, transposition table (2^20 entries), null move, late-move reductions,
reverse futility and futility pruning, killer/history ordering, check extension, quiescence with SEE pruning,
repetition and fifty-move detection. ~0.6–0.9 M nodes/s in Chromium.

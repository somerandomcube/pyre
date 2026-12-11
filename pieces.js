/* Pyre's piece set: chunky, rounded pieces lit from the left. Original drawings in a 100x100 box.
   Classes: b = body, m = knight's mane, d = detail line, e = eye. Colours come from the page's CSS
   (.pc.wp / .pc.bp), the shading from the two gradients in DEFS, which the page adds once. */
(function () {
'use strict';
const G = typeof globalThis !== 'undefined' ? globalThis : self;
const BASE = '<path class="b" d="M24 90Q24 81 32 79H68Q76 81 76 90Z"/>';
const RING = '<path class="b" d="M30 80Q29 71 35 70H65Q71 71 70 80Z"/>';
const ART = [,
  // pawn
  '<path class="b" d="M38 79Q41 70 43 60H57Q59 70 62 79Z"/>' +
  '<circle class="b" cx="50" cy="39" r="13"/>' +
  '<path class="b" d="M35 56Q35 51 41 51H59Q65 51 65 56Q65 61 59 61H41Q35 61 35 56Z"/>' + BASE,
  // knight
  '<path class="b" d="M66 79C70 65 72 47 66 34C62 25 55 19 47 17L45 8L39 14L34 9L32 19C24 24 18 33 14 44C12 50 15 56 22 56C27 56 31 53 35 51C39 50 42 48 45 46C45 56 39 67 31 79Z"/>' +
  '<path class="m" d="M47 17C58 18 69 27 73 40C77 53 74 68 71 79H66C70 65 72 47 66 34C62 25 55 19 47 17Z"/>' +
  '<circle class="e" cx="33" cy="30" r="3.3"/>' +
  '<path class="d" d="M18 46.5L22.5 45.5M44 45C46 39 46 34 44 29"/>' + BASE,
  // bishop
  '<path class="b" d="M40 79Q44 71 43 64H57Q56 71 60 79Z"/>' +
  '<path class="b" d="M50 19C36 29 30 41 35 50Q38 56 44 56H56Q62 56 65 50C70 41 64 29 50 19Z"/>' +
  '<circle class="b" cx="50" cy="14" r="6"/>' +
  '<path class="b" d="M35 61Q35 56 41 56H59Q65 56 65 61Q65 66 59 66H41Q35 66 35 61Z"/>' +
  '<path class="d" d="M57 31L46 43"/>' + BASE,
  // rook
  '<path class="b" d="M34 72L36 40H64L66 72Z"/>' +
  '<path class="b" d="M27 36V17Q27 15 29 15H37Q39 15 39 17V23H44V17Q44 15 46 15H54Q56 15 56 17V23H61V17Q61 15 63 15H71Q73 15 73 17V36Q73 41 68 41H32Q27 41 27 36Z"/>' +
  '<path class="d" d="M37 52H63"/>' + RING + BASE,
  // queen
  '<path class="b" d="M33 71L21 32L35 51L37 25L46 48L50 19L54 48L63 25L65 51L79 32L67 71Z"/>' +
  '<circle class="b" cx="21" cy="28" r="5.5"/><circle class="b" cx="37" cy="21" r="5.5"/><circle class="b" cx="50" cy="14.5" r="5.5"/>' +
  '<circle class="b" cx="63" cy="21" r="5.5"/><circle class="b" cx="79" cy="28" r="5.5"/>' +
  '<path class="d" d="M35 63H65"/>' + RING + BASE,
  // king
  '<path class="b" d="M46 5H54V13H62V20H54V31H46V20H38V13H46Z"/>' +
  '<path class="b" d="M43 47C42 39 45 33 50 33C55 33 58 39 57 47Z"/>' +
  '<path class="b" d="M34 71C21 57 23 38 38 39C44 40 48 44 50 50C52 44 56 40 62 39C77 38 79 57 66 71Z"/>' +
  '<path class="d" d="M36 63H64"/>' + RING + BASE,
];
const DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>' +
  '<linearGradient id="pyreW" x1="0" y1="0" x2="1" y2=".3"><stop offset="0" stop-color="#ffffff"/><stop offset=".5" stop-color="#f2eee7"/><stop offset="1" stop-color="#cbc3b7"/></linearGradient>' +
  '<linearGradient id="pyreB" x1="0" y1="0" x2="1" y2=".3"><stop offset="0" stop-color="#7a746f"/><stop offset=".5" stop-color="#57514d"/><stop offset="1" stop-color="#36312e"/></linearGradient>' +
  '</defs></svg>';
const svg = (p, cls) => `<svg class="pc ${p & 8 ? 'bp' : 'wp'}${cls ? ' ' + cls : ''}" viewBox="0 0 100 100" aria-hidden="true">${ART[p & 7]}</svg>`;
G.PyrePieces = { ART, DEFS, svg };
})();

/* PyreVision: find a chessboard in a screenshot and read its pieces. Plain script -> window.PyreVision.
   No model and no network: the board is found from the checkerboard's alternating edges, pieces are cut
   out against each square's own background, grouped by shape (every pawn in one screenshot looks alike),
   and the groups are named by comparison with reference silhouettes, chess rules (one king each, no pawns
   on the back ranks) and shapes the user has confirmed before. */
(function () {
'use strict';
const G = typeof globalThis !== 'undefined' ? globalThis : self;
const SQ = 48, N = 16;
const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;

// Pyre's own piece drawings (also used by the page to draw the board).
const BASE = '<path class="b" d="M24 88Q24 80 32 80H68Q76 80 76 88V92H24Z"/>';
const ART = [, '<path class="b" d="M40 54Q42 68 30 80H70Q58 68 60 54Z"/><path class="b" d="M36 50Q50 44 64 50L62 56Q50 51 38 56Z"/><circle class="b" cx="50" cy="31" r="13"/>',
  '<path class="b" d="M64 80C68 62 70 42 60 28C56 22 52 19 50 18L52 9L45 15L40 10L39 20C30 25 22 36 19 48C18 53 22 57 27 55L33 51C37 52 42 50 45 46C46 56 40 66 34 80Z"/><circle class="f" cx="37" cy="29" r="3"/><path class="d" d="M58 26C64 38 66 52 63 68"/>',
  '<path class="b" d="M40 64Q42 72 32 80H68Q58 72 60 64Z"/><path class="b" d="M36 58H64L62 65H38Z"/><path class="b" d="M50 21C35 33 33 48 40 58H60C67 48 65 33 50 21Z"/><circle class="b" cx="50" cy="14" r="6"/><path class="d" d="M56 32L46 45"/>',
  '<path class="b" d="M30 72H70L72 80H28Z"/><path class="b" d="M36 42H64L66 72H34Z"/><path class="b" d="M30 36H70L66 42H34Z"/><path class="b" d="M28 16H38V24H45V16H55V24H62V16H72V36H28Z"/>',
  '<path class="b" d="M30 70H70L72 80H28Z"/><path class="b" d="M30 70L20 31L34 50L36 23L45 46L50 17L55 46L64 23L66 50L80 31L70 70Z"/><circle class="b" cx="20" cy="28" r="5"/><circle class="b" cx="36" cy="20" r="5"/><circle class="b" cx="50" cy="13" r="5"/><circle class="b" cx="64" cy="20" r="5"/><circle class="b" cx="80" cy="28" r="5"/>',
  '<path class="b" d="M30 70H70L72 80H28Z"/><path class="b" d="M42 50C42 40 46 33 50 33C54 33 58 40 58 50Z"/><path class="b" d="M30 70C18 52 24 36 38 40C44 42 48 46 50 52C52 46 56 42 62 40C76 36 82 52 70 70Z"/><path class="b" d="M46 6H54V14H62V21H54V32H46V21H38V14H46Z"/>'];

/* Shapes of the two most common piece sets, 16x16 coverage 0-9 per type (pawn..king), measured from screenshots. */
const SETS = [
  { name: "lichess", h: [0.745, 0.771, 0.792, 0.729, 0.823, 0.802], t: [
    "0000002673000000000001878720000000000499996000000000048787500000000017878781000000005787878400000000699999970000000057878784000000002888888200000000778787861000000699999999800000378787878783000067878787878600007888888888871000999999999999200077878787878710",
    "0002813640000000000599999530000000049777977800000027977797796100019999999999991005779777977977500877977797797780297797779779779089999999999999947977973397797793697792169779779429885399999999990000177797797797000057779779779700009999999999990000566797796775",
    "0000002682000000000000799800000000000046840000000000048688400000000069999996000000008886888620000004999999996000000388868886400000018886888630000000799999970000000068868886000000006886888600000000899999981000023357868885432069999999999999964863454344545574",
    "0067504894067600019887889878891001999999999999100088888898888800003888889888820000088888988870000008888898887000000888889888700000099999999980000008888898887000000888889888700000488888988883000088888898888700069999999999996018988888988889811798888898888970",
    "0000000020000000000246168234200024267927939782328682670480664668567058048066066604917947939719610187688687865830008868868886882000997997999799000068688688868800003979979997940000066886888670000008688688868100003979979997930000176886888672000000123243210000",
    "0000001541000000000000898500000000000016400000000000008885000000035562988835632038889898898898818898989889898986688696966968888689889898898898964898989889898982058898988988982000369696696880000059999999997000003696966968600000289999999950000000238665300000"] },
  { name: "chess.com", h: [0.698, 0.807, 0.833, 0.766, 0.823, 0.844], t: [
    "0000016886100000000007888870000000003888888300000000488888830000000049999993000000000888887000000000788888860000000088888887000000003788987300000000068888500000000038888883000000028888888740000048999999998300017898888888871002889888888897100278988888888720",
    "0000056100000000000019998410000000006876878200000004898898984000000788878888820000388988989886000178888788888700048878768787881008988955989889200168605788888810000106889898890000001776878785000002899999999800000778768787884000199999999999900007787687878850",
    "0000002671000000000000799700000000000056830000000000039983500000000026864583000000018999499920000004668646865000000999995999900000066686868670000009999999999000000466868686500000028999999930000003568686863000004999999999960000586686868686000079899898989800",
    "0001414785142000002996799979930000288787887882000007877787787100000899999999900000028777877830000000878788781000000187778778100000019999999920000002877787783000000187878878400000039999999960000037877787788300015787778778861004799999998897300256877787776510",
    "0000375114720000000299977999300000036775569620002741799459963471596637744691669489994999999699981869577696959681047979879797974001797797979797100049798797979400000977979797900000077987979770000018779797978000006979879797950000797797979797000079798797979700",
    "0000002874000000000003778940000000000578795000000000048789400000003368787977550014878787897978615797787879797974679787878979797767977878797979763898999999898982028677777868661000689999998941000004777778674000003699999989850000467777786866000066899999897700"] },
  // Pyre's own pieces (pieces.js), from two screenshots of this page.
  { name: "Pyre", h: [0.673, 0.831, 0.833, 0.773, 0.839, 0.875], t: [
    "0000016896100000000007999970000000003999999400000000599999940000000049999994000000002999999200000000699999960000000089999998000000006999999600000000079999710000000007999970000000013999999300000038999999998300029999999999992003999999999999400278888888888720",
    "0000016550000000000006999300000000002786867100000003999999994000000687868686800000599999999995000167878686868500038999989898981002678787878787100037842898989820000000478787871000000088989897000000048787878500000079989898970000018787878787100000899898989720",
    "0000000763000000000000399800000000000018650000000000017999100000000005686851000000001999999500000000286868650000000039999998000000000868686300000000099999930000000008686863000000000599996000000000016868200000000489999999600000076868686862000009999999998200",
    "0005766676676000000999999999900000088787887880000008878788788000000999999999900000068787887860000001778788760000000047878874000000006999999600000000678788740000000067878874000000019999999920000004878788784000000887878878800000599999999994000027878788777200",
    "0000000561000000000015789753000000415878787714000498889899898960059678787878786001889898998988200046787878787500002898989989830000057878787860000003999999994000000077777867100000008999999910000000677778681000000599999999600000167777786862000028999999998300",
    "0000000791000000000001478520000000000488986000000000027787300000000000389500000000000028940000000000477787751000000398889888700000069888988880000004877787777000000298889888600000006777877710000000788898881000000298889888500000048777877770000005988898888000",
  ] },
].map(set => ({ name: set.name, h: [0].concat(set.h), t: [null].concat(set.t.map(str => Float32Array.from(str, ch => +ch / 9))) }));

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function ctx2d(c) { return c.getContext('2d', { willReadFrequently: true }); }
function median(a) { const s = Array.from(a).sort((x, y) => x - y); return s[s.length >> 1] || 0; }
function normMax(a) { let m = 0; for (const v of a) if (v > m) m = v; const o = new Float32Array(a.length); if (m > 0) for (let i = 0; i < a.length; i++) o[i] = a[i] / m; return o; }

/* ---------- 1. Find the board ---------- */
function bestLines(h, n, sMin, sMax) {
  const pk = new Float32Array(n + 2);
  for (let i = 0; i < n; i++) pk[i] = Math.sqrt(Math.max(h[i], h[i - 1] || 0, h[i + 1] || 0));
  let best = null;
  for (let s = sMin; s <= sMax + 1e-9; s += 0.25) {
    for (let o = -1; o + 8 * s <= n + 1; o++) {
      let sc = 0;
      for (let k = 1; k <= 7; k++) sc += pk[Math.round(o + k * s)] || 0;
      if (!best || sc > best.score) best = { o, s, score: sc };
    }
  }
  return best;
}

/* Returns {x, y, w, h, score} in image pixels, or null. Internal grid lines show up as columns (rows)
   where the brightness steps both up and down along their length; ordinary page edges step one way. */
function findBoard(img) {
  const W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height;
  if (!W0 || !H0) return null;
  const f = Math.min(1, 1000 / Math.max(W0, H0));
  const W = Math.max(24, Math.round(W0 * f)), H = Math.max(24, Math.round(H0 * f));
  const c = canvas(W, H), x = ctx2d(c);
  x.drawImage(img, 0, 0, W, H);
  const d = x.getImageData(0, 0, W, H).data;
  const L = new Float32Array(W * H);
  for (let i = 0, j = 0; i < L.length; i++, j += 4) L[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  const Px = new Float64Array(W), Nx = new Float64Array(W), Py = new Float64Array(H), Ny = new Float64Array(H);
  for (let y = 1; y < H - 1; y++) {
    const row = y * W;
    for (let xx = 1; xx < W - 1; xx++) {
      const i = row + xx, dx = L[i + 1] - L[i - 1], dy = L[i + W] - L[i - W];
      if (dx > 0) Px[xx] += dx; else Nx[xx] -= dx;
      if (dy > 0) Py[y] += dy; else Ny[y] -= dy;
    }
  }
  const hx = normMax(Px.map((p, i) => p * Nx[i])), hy = normMax(Py.map((p, i) => p * Ny[i]));
  const minS = Math.max(6, Math.min(W, H) / 48), maxS = Math.min(W, H) / 8 + 1;
  const bx = bestLines(hx, W, minS, maxS);
  if (!bx) return null;
  const by = bestLines(hy, H, bx.s * 0.94, Math.min(bx.s * 1.06, H / 8 + 1));
  if (!by) return null;
  return { x: bx.o / f, y: by.o / f, w: 8 * bx.s / f, h: 8 * by.s / f, score: (bx.score + by.score) / 14 };
}

/* ---------- 2. Cut out each square's piece ---------- */
function ringColour(d, S, r, c) {
  const x0 = c * SQ, y0 = r * SQ;
  const R = [], Gr = [], B = [];
  for (let y = 0; y < SQ; y++) for (let x = 0; x < SQ; x++) {
    const e = Math.min(x, y, SQ - 1 - x, SQ - 1 - y);
    if (e < 2 || e > 4) continue;
    const i = ((y0 + y) * S + x0 + x) * 4;
    R.push(d[i]); Gr.push(d[i + 1]); B.push(d[i + 2]);
  }
  return [median(R), median(Gr), median(B)];
}
const cdist = (d, i, c) => Math.max(Math.abs(d[i] - c[0]), Math.abs(d[i + 1] - c[1]), Math.abs(d[i + 2] - c[2]));
/* Distance from a pixel to the colours that lie between two square colours (blends of the two). */
function segd(d, i, a, b) {
  const v0 = b[0] - a[0], v1 = b[1] - a[1], v2 = b[2] - a[2], vv = v0 * v0 + v1 * v1 + v2 * v2 || 1;
  let t = ((d[i] - a[0]) * v0 + (d[i + 1] - a[1]) * v1 + (d[i + 2] - a[2]) * v2) / vv;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.max(Math.abs(d[i] - a[0] - t * v0), Math.abs(d[i + 1] - a[1] - t * v1), Math.abs(d[i + 2] - a[2] - t * v2));
}

/* other = the colour of the opposite squares. Boards print their coordinates in it, in the corners of the
   edge squares, so there pixels that are blends of the two square colours count as background. */
function analyseSquare(d, S, r, c, bg, other) {
  const x0 = c * SQ, y0 = r * SQ;
  const edge = other && (r === 0 || r === 7 || c === 0 || c === 7) && cdist(other, 0, bg) > 40;
  const m = new Uint8Array(SQ * SQ);
  for (let y = 2; y < SQ - 2; y++) for (let x = 2; x < SQ - 2; x++) {
    const i = ((y0 + y) * S + x0 + x) * 4;
    if (cdist(d, i, bg) <= 30) continue;
    if (edge && (x < 0.32 * SQ || x > 0.68 * SQ) && (y < 0.36 * SQ || y > 0.64 * SQ) && segd(d, i, bg, other) < 26) continue;
    m[y * SQ + x] = 1;
  }
  // Connected parts; keep the big central ones (drops coordinate letters in the corners).
  const lab = new Int16Array(SQ * SQ), comps = [];
  const stack = new Int32Array(SQ * SQ);
  for (let p = 0; p < SQ * SQ; p++) {
    if (!m[p] || lab[p]) continue;
    const id = comps.length + 1;
    let sp = 0, area = 0, sx = 0, sy = 0;
    stack[sp++] = p; lab[p] = id;
    while (sp) {
      const q = stack[--sp], qx = q % SQ, qy = (q / SQ) | 0;
      area++; sx += qx; sy += qy;
      if (qx > 0 && m[q - 1] && !lab[q - 1]) { lab[q - 1] = id; stack[sp++] = q - 1; }
      if (qx < SQ - 1 && m[q + 1] && !lab[q + 1]) { lab[q + 1] = id; stack[sp++] = q + 1; }
      if (qy > 0 && m[q - SQ] && !lab[q - SQ]) { lab[q - SQ] = id; stack[sp++] = q - SQ; }
      if (qy < SQ - 1 && m[q + SQ] && !lab[q + SQ]) { lab[q + SQ] = id; stack[sp++] = q + SQ; }
    }
    comps.push({ id, area, cx: sx / area / SQ, cy: sy / area / SQ });
  }
  const out = { occ: false, bg };
  if (!comps.length) return out;
  const big = comps.reduce((a, b) => (b.area > a.area ? b : a));
  const keep = new Set(comps.filter(k => (k.area >= big.area * 0.2 && k.cx > 0.15 && k.cx < 0.85 && k.cy > 0.12 && k.cy < 0.9) ||
    (k.area >= big.area * 0.03 && k.area >= 6 && k.cx > 0.3 && k.cx < 0.7 && k.cy < big.cy)).map(k => k.id));
  if (!keep.size) return out;
  const sil = new Uint8Array(SQ * SQ);
  for (let p = 0; p < SQ * SQ; p++) if (keep.has(lab[p])) sil[p] = 1;
  // Fill holes: anything not reachable from the edge through empty pixels is inside the piece.
  const seen = new Uint8Array(SQ * SQ);
  let sp = 0;
  for (let i = 0; i < SQ; i++) for (const p of [i, (SQ - 1) * SQ + i, i * SQ, i * SQ + SQ - 1]) if (!sil[p] && !seen[p]) { seen[p] = 1; stack[sp++] = p; }
  while (sp) {
    const q = stack[--sp], qx = q % SQ, qy = (q / SQ) | 0;
    for (const n2 of [qx > 0 ? q - 1 : -1, qx < SQ - 1 ? q + 1 : -1, qy > 0 ? q - SQ : -1, qy < SQ - 1 ? q + SQ : -1]) {
      if (n2 >= 0 && !sil[n2] && !seen[n2]) { seen[n2] = 1; stack[sp++] = n2; }
    }
  }
  let area = 0, bx0 = SQ, bx1 = -1, by0 = SQ, by1 = -1;
  for (let p = 0; p < SQ * SQ; p++) {
    if (!sil[p] && !seen[p]) sil[p] = 1;
    if (!sil[p]) continue;
    area++;
    const px = p % SQ, py = (p / SQ) | 0;
    if (px < bx0) bx0 = px; if (px > bx1) bx1 = px; if (py < by0) by0 = py; if (py > by1) by1 = py;
  }
  // Colour from the inside of the piece: outlines are dark on both colours in many piece sets.
  let lums = [];
  const all = [];
  for (let p = 0; p < SQ * SQ; p++) {
    if (!sil[p]) continue;
    const px = p % SQ, py = (p / SQ) | 0, i = ((y0 + py) * S + x0 + px) * 4;
    const L = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    all.push(L);
    let inner = px >= 2 && py >= 2 && px < SQ - 2 && py < SQ - 2;
    for (let dy = -2; inner && dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (!sil[p + dy * SQ + dx]) { inner = false; break; }
    if (inner) lums.push(L);
  }
  if (lums.length < 20) lums = all;
  const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
  const cxm = (bx0 + bx1 + 1) / 2 / SQ;
  if (area < 0.06 * SQ * SQ || bh < 0.28 * SQ || cxm < 0.25 || cxm > 0.75) return out;
  out.occ = true;
  out.sil = sil;
  out.lum = median(lums);
  out.h = bh / SQ; out.w = bw / SQ; out.area = area / (SQ * SQ); out.fill = area / (bw * bh);
  // Mirror symmetry (knights are the lopsided ones).
  let inter = 0, uni = 0;
  for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) {
    const a = sil[y * SQ + x], b = sil[y * SQ + (bx0 + bx1 - x)];
    if (a && b) inter++; if (a || b) uni++;
  }
  out.sym = uni ? inter / uni : 1;
  out.norm = normSil(sil, SQ, bx0, by0, bw, bh);
  const g = new Float32Array(144);
  for (let p = 0; p < SQ * SQ; p++) if (sil[p]) g[(((p / SQ) | 0) >> 2) * 12 + ((p % SQ) >> 2)] += 1 / 16;
  out.grid = g;
  return out;
}

/* Silhouette cropped to its box and scaled to fit N x N, centred. */
function normSil(sil, size, bx0, by0, bw, bh) {
  const o = new Float32Array(N * N), sc = N / Math.max(bw, bh);
  const offX = (N - bw * sc) / 2, offY = (N - bh * sc) / 2, per = sc * sc;
  for (let y = by0; y < by0 + bh; y++) for (let x = bx0; x < bx0 + bw; x++) {
    if (!sil[y * size + x]) continue;
    const u = Math.min(N - 1, ((x - bx0 + 0.5) * sc + offX) | 0), v = Math.min(N - 1, ((y - by0 + 0.5) * sc + offY) | 0);
    o[v * N + u] += per;
  }
  for (let i = 0; i < o.length; i++) if (o[i] > 1) o[i] = 1;
  return o;
}

function iou(a, b) { let s = 0, t = 0; for (let i = 0; i < a.length; i++) { s += Math.min(a[i], b[i]); t += Math.max(a[i], b[i]); } return t ? s / t : 0; }
function l1(a, b) { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; }

/* ---------- 3. Reference silhouettes ---------- */
let REFS = null;
function silFromAlpha(d, size, dark) {
  const sil = new Uint8Array(size * size);
  let bx0 = size, bx1 = -1, by0 = size, by1 = -1;
  for (let p = 0; p < size * size; p++) {
    const on = dark ? (d[p * 4 + 3] > 100 && d[p * 4] < 128) : d[p * 4 + 3] > 100;
    if (!on) continue;
    sil[p] = 1;
    const x = p % size, y = (p / size) | 0;
    if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y;
  }
  if (bx1 < 0) return null;
  return { norm: normSil(sil, size, bx0, by0, bx1 - bx0 + 1, by1 - by0 + 1), h: (by1 - by0 + 1) / size };
}
function ready() {
  if (REFS) return Promise.resolve(REFS);
  const refs = [];
  const size = 64;
  // Font glyphs: whatever chess glyphs this computer's fonts draw.
  const fonts = ['"Segoe UI Symbol"', '"DejaVu Sans"', '"Noto Sans Symbols 2"', '"Arial Unicode MS"', '"Apple Symbols"', 'serif'];
  const glyphs = ['', '♟', '♞', '♝', '♜', '♛', '♚'];
  for (const font of fonts) for (let t = 1; t <= 6; t++) {
    const c = canvas(size, size), x = ctx2d(c);
    x.fillStyle = '#000'; x.font = `52px ${font}`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.fillText(glyphs[t] + '︎', size / 2, size * 0.82);
    const s = silFromAlpha(x.getImageData(0, 0, size, size).data, size, true);
    if (s) refs.push({ type: t, src: 'font', norm: s.norm });
  }
  // Pyre's drawings: the first set it had, and the current one (pieces.js) when the page loaded it.
  const sets = [ART.map((a, t) => (t ? a + BASE : a))];
  if (G.PyrePieces) sets.push(G.PyrePieces.ART);
  const jobs = [];
  for (const set of sets) for (let t = 1; t <= 6; t++) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}"><g fill="#000" stroke="#000" stroke-width="3">${set[t].replace(/class="[^"]*"/g, '')}</g></svg>`;
    jobs.push(new Promise(res => {
      const im = new Image();
      im.onload = () => {
        try {
          const c = canvas(size, size), x = ctx2d(c);
          x.drawImage(im, 0, 0, size, size);
          const s = silFromAlpha(x.getImageData(0, 0, size, size).data, size, false);
          if (s) refs.push({ type: t, src: 'pyre', norm: s.norm });
        } catch (e) { /* a tainted canvas just means one reference fewer */ }
        res();
      };
      im.onerror = () => res();
      im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    }));
  }
  return Promise.all(jobs).then(() => (REFS = refs));
}

/* ---------- 4. Shapes the user confirmed before ---------- */
const LKEY = 'pyre.vision.v1';
function learned() { try { return (JSON.parse(localStorage.getItem(LKEY)) || []).map(t => ({ type: t.type, h: t.h, norm: Float32Array.from(t.norm) })); } catch (e) { return []; } }
function learn(result, grid) {
  const add = [];
  for (const cl of result.clusters) {
    const idx = cl.members.find(i => grid[i]);
    if (idx === undefined) continue;
    const t = grid[idx] & 7;
    if (!cl.members.every(i => (grid[i] & 7) === t)) continue;
    const sq = result.squares[idx];
    add.push({ type: t, h: +sq.h.toFixed(3), norm: Array.from(cl.norm, v => +v.toFixed(2)) });
  }
  for (let i = 0; i < 64; i++) {   // squares the user corrected that sit in mixed groups
    const sq = result.squares[i];
    if (!sq.occ || !grid[i]) continue;
    const cl = result.clusters[sq.cluster];
    if (cl && cl.members.every(j => (grid[j] & 7) === (grid[i] & 7))) continue;
    add.push({ type: grid[i] & 7, h: +sq.h.toFixed(3), norm: Array.from(sq.norm, v => +v.toFixed(2)) });
  }
  try {
    const old = JSON.parse(localStorage.getItem(LKEY)) || [];
    localStorage.setItem(LKEY, JSON.stringify(add.concat(old).slice(0, 80)));
  } catch (e) { /* storage may be unavailable */ }
  return add.length;
}
function forget() { try { localStorage.removeItem(LKEY); } catch (e) {} }

/* ---------- 5. Read the board ---------- */
function readBoard(img, box) {
  const S = 8 * SQ, c = canvas(S, S), x = ctx2d(c);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  x.drawImage(img, box.x, box.y, box.w, box.h, 0, 0, S, S);
  const d = x.getImageData(0, 0, S, S).data;
  const squares = [];
  const bgs = [];
  for (let r = 0; r < 8; r++) for (let cc = 0; cc < 8; cc++) bgs.push(ringColour(d, S, r, cc));
  const par = [[], []];
  bgs.forEach((b, i) => par[((i >> 3) + (i & 7)) & 1].push(b));
  const tone = par.map(list => [0, 1, 2].map(k => median(list.map(b => b[k]))));
  for (let i = 0; i < 64; i++) squares.push(analyseSquare(d, S, i >> 3, i & 7, bgs[i], tone[(((i >> 3) + (i & 7)) & 1) ^ 1]));
  const occ = [];
  squares.forEach((s, i) => { if (s.occ) occ.push(i); });

  // Colour: two groups by brightness.
  const lums = occ.map(i => squares[i].lum);
  let lo = Math.min(...lums), hi = Math.max(...lums);
  if (!(hi - lo > 40)) { lo = 60; hi = 200; }
  for (let it = 0; it < 10; it++) {
    const mid = (lo + hi) / 2, a = lums.filter(v => v < mid), b = lums.filter(v => v >= mid);
    if (!a.length || !b.length) break;
    lo = a.reduce((p, v) => p + v, 0) / a.length; hi = b.reduce((p, v) => p + v, 0) / b.length;
  }
  const cut = (lo + hi) / 2;
  for (const i of occ) squares[i].white = squares[i].lum >= cut;

  // Group squares by shape; within one screenshot every piece of a kind looks the same.
  let groups = occ.map(i => [i]);
  const gd = (A, B) => { let s = 0; for (const a of A) for (const b of B) s += l1(squares[a].grid, squares[b].grid) + 0.5 * Math.abs(squares[a].h - squares[b].h); return s / (A.length * B.length); };
  for (;;) {
    let best = null;
    for (let a = 0; a < groups.length; a++) for (let b = a + 1; b < groups.length; b++) {
      const v = gd(groups[a], groups[b]);
      if (!best || v < best.v) best = { a, b, v };
    }
    if (!best || best.v > 0.055) break;
    groups[best.a] = groups[best.a].concat(groups[best.b]);
    groups.splice(best.b, 1);
  }
  const refs = REFS || [], mem = learned();
  const clusters = groups.map(members => {
    const norm = new Float32Array(N * N);
    let h = 0, sym = 0;
    for (const i of members) { const s = squares[i]; for (let k = 0; k < norm.length; k++) norm[k] += s.norm[k] / members.length; h += s.h / members.length; sym += s.sym / members.length; }
    const generic = [0, 0, 0, 0, 0, 0, 0];
    for (const r of refs) generic[r.type] = Math.max(generic[r.type], iou(norm, r.norm));
    const sets = SETS.map(set => { const v = [0]; for (let t = 1; t <= 6; t++) v.push(iou(norm, set.t[t]) - 2 * Math.abs(h - set.h[t])); return v; });
    let memType = 0, memSim = 0;
    for (const t of mem) { const v = iou(norm, t.norm) - 2 * Math.abs(h - t.h); if (v > memSim) { memSim = v; memType = t.type; } }
    return { members, norm, h, sym, generic, sets, memType, memSim };
  });
  // Does the whole board look like one of the known piece sets?
  let set = -1, fit = 0;
  SETS.forEach((S2, si) => {
    let a = 0, w = 0;
    for (const k of clusters) { a += k.members.length * Math.max(...k.sets[si].slice(1)); w += k.members.length; }
    if (w && a / w > fit) { fit = a / w; set = si; }
  });
  const known = fit > 0.74;
  const hs = clusters.map(k => k.h).sort((a, b) => a - b), hMed = hs[hs.length >> 1] || 0.8;
  for (const k of clusters) {
    k.score = known ? k.sets[set].slice() : k.generic.slice();
    if (!known) {   // shape hints that hold across piece sets
      if (k.sym < 0.8) k.score[KNIGHT] += 0.25; else if (k.sym > 0.88) k.score[KNIGHT] -= 0.25;
      if (k.h < hMed * 0.88) k.score[PAWN] += 0.15; else if (k.h > hMed * 0.97) k.score[PAWN] -= 0.15;
    }
    if (k.memSim > 0.8) k.score[k.memType] += 1;
  }
  assignTypes(clusters, squares);
  const grid = new Int8Array(64);
  clusters.forEach((k, ci) => { for (const i of k.members) { squares[i].cluster = ci; grid[i] = k.type | (squares[i].white ? 0 : 8); } });

  // Which way up: White's pawns (or king) nearer the bottom means White plays up the screen.
  const rowsOf = p => { const r = []; for (let i = 0; i < 64; i++) if (grid[i] === p) r.push(i >> 3); return r; };
  const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
  let flipped = false;
  const wp = rowsOf(PAWN), bp = rowsOf(PAWN | 8), wk = rowsOf(KING), bk = rowsOf(KING | 8);
  if (wp.length && bp.length) flipped = avg(wp) < avg(bp);
  else if (wk.length && bk.length) flipped = avg(wk) < avg(bk);
  return { squares, clusters, grid, flipped, pieceSet: known ? SETS[set].name : null, fit };
}

/* Picks a piece type per shape group: best total match, one king per colour, no pawns on the edge ranks,
   kings not shorter than the other pieces. Hill-climbs over single changes and swaps. */
function assignTypes(clusters, squares) {
  const K = clusters.length;
  if (!K) return;
  const edge = clusters.map(k => k.members.some(i => (i >> 3) === 0 || (i >> 3) === 7));
  const whites = clusters.map(k => k.members.filter(i => squares[i].white).length);
  const blacks = clusters.map((k, i) => k.members.length - whites[i]);
  const wt = clusters.map(k => Math.sqrt(k.members.length));
  const total = a => {
    let s = 0, wk = 0, bk = 0, wp = 0, bp = 0;
    const used = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < K; i++) {
      const t = a[i];
      s += wt[i] * clusters[i].score[t];
      used[t]++;
      if (t === PAWN) { wp += whites[i]; bp += blacks[i]; if (edge[i]) s -= 5; }
      if (t === KING) {
        wk += whites[i]; bk += blacks[i];
        for (let j = 0; j < K; j++) if (a[j] !== KING && clusters[j].h > clusters[i].h + 0.03) s -= 4 * (clusters[j].h - clusters[i].h - 0.03);
      }
    }
    for (let t = 1; t <= 6; t++) if (used[t] > 1) s -= 0.35 * (used[t] - 1);
    s -= 3 * (Math.abs(wk - 1) + Math.abs(bk - 1));
    if (wp > 8) s -= wp - 8; if (bp > 8) s -= bp - 8;
    return s;
  };
  const a = clusters.map((k, i) => { let bt = edge[i] ? 2 : 1; for (let t = bt + 1; t <= 6; t++) if (k.score[t] > k.score[bt] && !(t === PAWN && edge[i])) bt = t; return bt; });
  let cur = total(a);
  for (let it = 0; it < 100; it++) {
    let best = null;
    for (let i = 0; i < K; i++) for (let t = 1; t <= 6; t++) {
      if (t === a[i]) continue;
      const o = a[i]; a[i] = t; const v = total(a); a[i] = o;
      if (v > cur + 1e-9 && (!best || v > best.v)) best = { v, i, t };
    }
    for (let i = 0; i < K; i++) for (let j = i + 1; j < K; j++) {
      if (a[i] === a[j]) continue;
      [a[i], a[j]] = [a[j], a[i]]; const v = total(a); [a[i], a[j]] = [a[j], a[i]];
      if (v > cur + 1e-9 && (!best || v > best.v)) best = { v, i, j };
    }
    if (!best) break;
    if (best.j !== undefined) [a[best.i], a[best.j]] = [a[best.j], a[best.i]]; else a[best.i] = best.t;
    cur = best.v;
  }
  clusters.forEach((k, i) => { k.type = a[i]; });
}

/* Grid in screenshot order (row 0 at the top) -> FEN piece placement. */
function placement(grid, flipped) {
  const P = ' PNBRQK  pnbrqk';
  let s = '';
  for (let rank = 7; rank >= 0; rank--) {
    let e = 0;
    for (let file = 0; file < 8; file++) {
      const row = flipped ? rank : 7 - rank, col = flipped ? 7 - file : file;
      const p = grid[row * 8 + col];
      if (!p) e++; else { if (e) { s += e; e = 0; } s += P[p]; }
    }
    if (e) s += e;
    if (rank) s += '/';
  }
  return s;
}

function recognize(img, box) {
  return ready().then(() => {
    const b = box || findBoard(img);
    if (!b) return null;
    const res = readBoard(img, b);
    res.box = b;
    return res;
  });
}

G.PyreVision = { ART, BASE, findBoard, readBoard, recognize, placement, ready, learn, forget, SQ };
})();

/* Pyre: a chess engine that would rather burn a piece than defend one.
   One plain script that runs three ways: as a page script (window.Pyre), as a Web Worker
   (message protocol at the bottom) and inside a harness worker via importScripts().

   Board: 0x88 mailbox, a1 = 0, h8 = 119. Pieces: type 1..6 (P N B R Q K) | colour (0 white, 8 black).
   Moves: from | to<<7 | promo<<14 | flags<<17. */
(function () {
'use strict';
const G = typeof globalThis !== 'undefined' ? globalThis : self;

const PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
const WHITE = 0, BLACK = 8;
const F_CAP = 1, F_EP = 2, F_CASTLE = 4, F_DOUBLE = 8;
const N_OFF = [33, 31, 18, 14, -33, -31, -18, -14];
const K_OFF = [1, -1, 16, -16, 17, 15, -17, -15];
const B_DIR = [17, 15, -17, -15];
const R_DIR = [16, -16, 1, -1];
const MAXPLY = 128, INF = 32000, MATE = 31000, MATE_BOUND = 30000;
const EXACT = 1, LOWER = 2, UPPER = 3;
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const FILES = 'abcdefgh';

const mv = (from, to, promo, flags) => from | (to << 7) | (promo << 14) | (flags << 17);
const sqName = sq => FILES[sq & 7] + ((sq >> 4) + 1);
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/* ---------- Zobrist keys (fixed seed: hashes are the same in every worker) ---------- */
let seed = 0x2545F491;
function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; }
const ZP_LO = new Int32Array(16 * 128), ZP_HI = new Int32Array(16 * 128);
for (let i = 0; i < 16 * 128; i++) { ZP_LO[i] = rnd(); ZP_HI[i] = rnd(); }
const ZC_LO = new Int32Array(16), ZC_HI = new Int32Array(16);
for (let i = 0; i < 16; i++) { ZC_LO[i] = rnd(); ZC_HI[i] = rnd(); }
const ZE_LO = new Int32Array(8), ZE_HI = new Int32Array(8);
for (let i = 0; i < 8; i++) { ZE_LO[i] = rnd(); ZE_HI[i] = rnd(); }
const ZS_LO = rnd(), ZS_HI = rnd();

const CASTLE_MASK = new Uint8Array(128).fill(15);
CASTLE_MASK[0] = 13; CASTLE_MASK[4] = 12; CASTLE_MASK[7] = 14;
CASTLE_MASK[112] = 7; CASTLE_MASK[116] = 3; CASTLE_MASK[119] = 11;

const CHAR2P = { P: 1, N: 2, B: 3, R: 4, Q: 5, K: 6, p: 9, n: 10, b: 11, r: 12, q: 13, k: 14 };
const P2CHAR = ' PNBRQK  pnbrqk';

/* ---------- Position ---------- */
class Position {
  constructor(fen) {
    this.b = new Int8Array(128);
    this.kSq = new Int32Array(16);
    const S = 2400;
    this.uMove = new Int32Array(S); this.uCap = new Int8Array(S); this.uCastle = new Int8Array(S);
    this.uEp = new Int16Array(S); this.uHalf = new Int16Array(S);
    this.uLo = new Int32Array(S); this.uHi = new Int32Array(S);
    this.setFEN(fen || START_FEN);
  }

  setFEN(fen) {
    const p = fen.trim().split(/\s+/);
    const b = this.b; b.fill(0);
    let r = 7, f = 0;
    for (const ch of p[0]) {
      if (ch === '/') { r--; f = 0; }
      else if (ch >= '1' && ch <= '8') f += +ch;
      else {
        const pc = CHAR2P[ch];
        if (!pc || r < 0 || f > 7) throw new Error('Bad FEN: ' + fen);
        b[r * 16 + f] = pc;
        if ((pc & 7) === KING) this.kSq[pc & 8] = r * 16 + f;
        f++;
      }
    }
    this.side = p[1] === 'b' ? BLACK : WHITE;
    this.castle = 0;
    const c = p[2] || '-';
    if (c.includes('K')) this.castle |= 1;
    if (c.includes('Q')) this.castle |= 2;
    if (c.includes('k')) this.castle |= 4;
    if (c.includes('q')) this.castle |= 8;
    this.ep = (p[3] && p[3] !== '-') ? (FILES.indexOf(p[3][0]) + 16 * (+p[3][1] - 1)) : -1;
    this.half = +p[4] || 0;
    this.full = +p[5] || 1;
    this.startSide = this.side;
    this.ply = 0;
    const h = this.computeHash(); this.hLo = h[0]; this.hHi = h[1];
  }

  computeHash() {
    let lo = 0, hi = 0;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const pc = this.b[sq];
      if (pc) { lo ^= ZP_LO[pc * 128 + sq]; hi ^= ZP_HI[pc * 128 + sq]; }
    }
    lo ^= ZC_LO[this.castle]; hi ^= ZC_HI[this.castle];
    if (this.ep >= 0) { lo ^= ZE_LO[this.ep & 7]; hi ^= ZE_HI[this.ep & 7]; }
    if (this.side === BLACK) { lo ^= ZS_LO; hi ^= ZS_HI; }
    return [lo, hi];
  }

  fen() {
    let s = '';
    for (let r = 7; r >= 0; r--) {
      let e = 0;
      for (let f = 0; f < 8; f++) {
        const pc = this.b[r * 16 + f];
        if (!pc) e++; else { if (e) { s += e; e = 0; } s += P2CHAR[pc]; }
      }
      if (e) s += e;
      if (r) s += '/';
    }
    let c = '';
    if (this.castle & 1) c += 'K'; if (this.castle & 2) c += 'Q';
    if (this.castle & 4) c += 'k'; if (this.castle & 8) c += 'q';
    return s + ' ' + (this.side ? 'b' : 'w') + ' ' + (c || '-') + ' ' +
      (this.ep >= 0 ? sqName(this.ep) : '-') + ' ' + this.half + ' ' + (this.full + ((this.ply + (this.startSide ? 1 : 0)) >> 1));
  }

  attacked(sq, by) {
    const b = this.b;
    let s;
    if (by === WHITE) {
      s = sq - 15; if (!(s & 0x88) && b[s] === PAWN) return true;
      s = sq - 17; if (!(s & 0x88) && b[s] === PAWN) return true;
    } else {
      s = sq + 15; if (!(s & 0x88) && b[s] === (PAWN | 8)) return true;
      s = sq + 17; if (!(s & 0x88) && b[s] === (PAWN | 8)) return true;
    }
    const kn = KNIGHT | by, kg = KING | by, bi = BISHOP | by, ro = ROOK | by, qu = QUEEN | by;
    for (let i = 0; i < 8; i++) { s = sq + N_OFF[i]; if (!(s & 0x88) && b[s] === kn) return true; }
    for (let i = 0; i < 8; i++) { s = sq + K_OFF[i]; if (!(s & 0x88) && b[s] === kg) return true; }
    for (let i = 0; i < 4; i++) {
      const d = B_DIR[i]; s = sq + d;
      while (!(s & 0x88)) { const q = b[s]; if (q) { if (q === bi || q === qu) return true; break; } s += d; }
    }
    for (let i = 0; i < 4; i++) {
      const d = R_DIR[i]; s = sq + d;
      while (!(s & 0x88)) { const q = b[s]; if (q) { if (q === ro || q === qu) return true; break; } s += d; }
    }
    return false;
  }

  inCheck() { return this.attacked(this.kSq[this.side], this.side ^ 8); }

  /* Pseudo-legal moves into out[]; capsOnly = captures + queen promotions (for quiescence). */
  gen(out, capsOnly) {
    const b = this.b, us = this.side, them = us ^ 8;
    let n = 0;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (!p || (p & 8) !== us) continue;
      const t = p & 7;
      if (t === PAWN) {
        const fwd = us === WHITE ? 16 : -16, rank = sq >> 4;
        const lastStep = us === WHITE ? rank === 6 : rank === 1;
        for (let i = 0; i < 2; i++) {
          const to = sq + fwd + (i ? 1 : -1);
          if (to & 0x88) continue;
          const q = b[to];
          if (q && (q & 8) === them) {
            if (lastStep) {
              out[n++] = mv(sq, to, QUEEN, F_CAP);
              if (!capsOnly) { out[n++] = mv(sq, to, KNIGHT, F_CAP); out[n++] = mv(sq, to, ROOK, F_CAP); out[n++] = mv(sq, to, BISHOP, F_CAP); }
            } else out[n++] = mv(sq, to, 0, F_CAP);
          } else if (to === this.ep) out[n++] = mv(sq, to, 0, F_CAP | F_EP);
        }
        const to = sq + fwd;
        if (!b[to]) {
          if (lastStep) {
            out[n++] = mv(sq, to, QUEEN, 0);
            if (!capsOnly) { out[n++] = mv(sq, to, KNIGHT, 0); out[n++] = mv(sq, to, ROOK, 0); out[n++] = mv(sq, to, BISHOP, 0); }
          } else if (!capsOnly) {
            out[n++] = mv(sq, to, 0, 0);
            if ((us === WHITE ? rank === 1 : rank === 6) && !b[to + fwd]) out[n++] = mv(sq, to + fwd, 0, F_DOUBLE);
          }
        }
      } else if (t === KNIGHT || t === KING) {
        const offs = t === KNIGHT ? N_OFF : K_OFF;
        for (let i = 0; i < 8; i++) {
          const to = sq + offs[i];
          if (to & 0x88) continue;
          const q = b[to];
          if (!q) { if (!capsOnly) out[n++] = mv(sq, to, 0, 0); }
          else if ((q & 8) === them) out[n++] = mv(sq, to, 0, F_CAP);
        }
      } else {
        const dirs = t === BISHOP ? B_DIR : t === ROOK ? R_DIR : K_OFF;
        const nd = dirs.length;
        for (let i = 0; i < nd; i++) {
          const d = dirs[i];
          let to = sq + d;
          while (!(to & 0x88)) {
            const q = b[to];
            if (!q) { if (!capsOnly) out[n++] = mv(sq, to, 0, 0); }
            else { if ((q & 8) === them) out[n++] = mv(sq, to, 0, F_CAP); break; }
            to += d;
          }
        }
      }
    }
    if (!capsOnly && this.castle) {
      if (us === WHITE) {
        if ((this.castle & 1) && b[4] === KING && b[7] === ROOK && !b[5] && !b[6] &&
          !this.attacked(4, BLACK) && !this.attacked(5, BLACK) && !this.attacked(6, BLACK)) out[n++] = mv(4, 6, 0, F_CASTLE);
        if ((this.castle & 2) && b[4] === KING && b[0] === ROOK && !b[1] && !b[2] && !b[3] &&
          !this.attacked(4, BLACK) && !this.attacked(3, BLACK) && !this.attacked(2, BLACK)) out[n++] = mv(4, 2, 0, F_CASTLE);
      } else {
        if ((this.castle & 4) && b[116] === (KING | 8) && b[119] === (ROOK | 8) && !b[117] && !b[118] &&
          !this.attacked(116, WHITE) && !this.attacked(117, WHITE) && !this.attacked(118, WHITE)) out[n++] = mv(116, 118, 0, F_CASTLE);
        if ((this.castle & 8) && b[116] === (KING | 8) && b[112] === (ROOK | 8) && !b[113] && !b[114] && !b[115] &&
          !this.attacked(116, WHITE) && !this.attacked(115, WHITE) && !this.attacked(114, WHITE)) out[n++] = mv(116, 114, 0, F_CASTLE);
      }
    }
    return n;
  }

  /* Plays m; returns false (and takes it back) if it leaves the mover's king in check. */
  make(m) {
    const b = this.b, from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = (m >> 17) & 15;
    const us = this.side, them = us ^ 8, p = b[from], i = this.ply;
    this.uMove[i] = m; this.uCastle[i] = this.castle; this.uEp[i] = this.ep; this.uHalf[i] = this.half;
    this.uLo[i] = this.hLo; this.uHi[i] = this.hHi;
    let lo = this.hLo, hi = this.hHi, cap = 0;
    if (fl & F_EP) {
      const cs = us === WHITE ? to - 16 : to + 16;
      cap = b[cs]; b[cs] = 0; lo ^= ZP_LO[cap * 128 + cs]; hi ^= ZP_HI[cap * 128 + cs];
    } else if (b[to]) {
      cap = b[to]; lo ^= ZP_LO[cap * 128 + to]; hi ^= ZP_HI[cap * 128 + to];
    }
    this.uCap[i] = cap;
    b[from] = 0; lo ^= ZP_LO[p * 128 + from]; hi ^= ZP_HI[p * 128 + from];
    const np = promo ? (promo | us) : p;
    b[to] = np; lo ^= ZP_LO[np * 128 + to]; hi ^= ZP_HI[np * 128 + to];
    if ((p & 7) === KING) {
      this.kSq[us] = to;
      if (fl & F_CASTLE) {
        const rf = to > from ? from + 3 : from - 4, rt = to > from ? from + 1 : from - 1, r = b[rf];
        b[rf] = 0; b[rt] = r;
        lo ^= ZP_LO[r * 128 + rf] ^ ZP_LO[r * 128 + rt]; hi ^= ZP_HI[r * 128 + rf] ^ ZP_HI[r * 128 + rt];
      }
    }
    if (this.ep >= 0) { lo ^= ZE_LO[this.ep & 7]; hi ^= ZE_HI[this.ep & 7]; }
    this.ep = -1;
    if (fl & F_DOUBLE) {
      const ep = (from + to) >> 1, ep_p = PAWN | them;
      if ((!((to + 1) & 0x88) && b[to + 1] === ep_p) || (!((to - 1) & 0x88) && b[to - 1] === ep_p)) {
        this.ep = ep; lo ^= ZE_LO[ep & 7]; hi ^= ZE_HI[ep & 7];
      }
    }
    const nc = this.castle & CASTLE_MASK[from] & CASTLE_MASK[to];
    if (nc !== this.castle) { lo ^= ZC_LO[this.castle] ^ ZC_LO[nc]; hi ^= ZC_HI[this.castle] ^ ZC_HI[nc]; this.castle = nc; }
    this.half = (cap || (p & 7) === PAWN) ? 0 : this.half + 1;
    this.side = them; lo ^= ZS_LO; hi ^= ZS_HI;
    this.hLo = lo; this.hHi = hi;
    this.ply = i + 1;
    if (this.attacked(this.kSq[us], them)) { this.unmake(); return false; }
    return true;
  }

  unmake() {
    const i = --this.ply, b = this.b, m = this.uMove[i];
    const from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = (m >> 17) & 15;
    this.side ^= 8;
    const us = this.side;
    const p = promo ? (PAWN | us) : b[to];
    b[from] = p;
    const cap = this.uCap[i];
    if (fl & F_EP) { b[to] = 0; b[us === WHITE ? to - 16 : to + 16] = cap; }
    else b[to] = cap;
    if ((p & 7) === KING) {
      this.kSq[us] = from;
      if (fl & F_CASTLE) {
        if (to > from) { b[from + 3] = b[from + 1]; b[from + 1] = 0; }
        else { b[from - 4] = b[from - 1]; b[from - 1] = 0; }
      }
    }
    this.castle = this.uCastle[i]; this.ep = this.uEp[i]; this.half = this.uHalf[i];
    this.hLo = this.uLo[i]; this.hHi = this.uHi[i];
  }

  makeNull() {
    const i = this.ply;
    this.uMove[i] = 0; this.uCap[i] = 0; this.uCastle[i] = this.castle; this.uEp[i] = this.ep; this.uHalf[i] = this.half;
    this.uLo[i] = this.hLo; this.uHi[i] = this.hHi;
    if (this.ep >= 0) { this.hLo ^= ZE_LO[this.ep & 7]; this.hHi ^= ZE_HI[this.ep & 7]; this.ep = -1; }
    this.side ^= 8; this.hLo ^= ZS_LO; this.hHi ^= ZS_HI;
    this.half++;
    this.ply = i + 1;
  }

  unmakeNull() {
    const i = --this.ply;
    this.side ^= 8; this.ep = this.uEp[i]; this.half = this.uHalf[i]; this.hLo = this.uLo[i]; this.hHi = this.uHi[i];
  }

  /* How many earlier positions (same side to move, since the last irreversible move) match this one. */
  repCount(stopAtFirst) {
    let c = 0;
    const lim = Math.max(0, this.ply - this.half);
    for (let i = this.ply - 2; i >= lim; i -= 2) {
      if (this.uLo[i] === this.hLo && this.uHi[i] === this.hHi) { c++; if (stopAtFirst) return 1; }
    }
    return c;
  }

  hasPieces(c) {
    const b = this.b;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = b[sq];
      if (p && (p & 8) === c && (p & 7) !== PAWN && (p & 7) !== KING) return true;
    }
    return false;
  }

  insufficient() {
    let minors = 0;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const t = this.b[sq] & 7;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      if (t === KNIGHT || t === BISHOP) minors++;
    }
    return minors <= 1;
  }

  legalMoves() {
    const buf = new Int32Array(256), n = this.gen(buf, false), out = [];
    for (let i = 0; i < n; i++) if (this.make(buf[i])) { this.unmake(); out.push(buf[i]); }
    return out;
  }

  uci(m) {
    const promo = (m >> 14) & 7;
    return sqName(m & 127) + sqName((m >> 7) & 127) + (promo ? 'nbrq'[promo - 2] : '');
  }

  parseUci(s) {
    for (const m of this.legalMoves()) if (this.uci(m) === s) return m;
    return 0;
  }

  san(m) {
    const b = this.b, from = m & 127, to = (m >> 7) & 127, fl = (m >> 17) & 15, promo = (m >> 14) & 7;
    const p = b[from], t = p & 7;
    let s;
    if (fl & F_CASTLE) s = to > from ? 'O-O' : 'O-O-O';
    else if (t === PAWN) {
      s = (fl & F_CAP) ? FILES[from & 7] + 'x' + sqName(to) : sqName(to);
      if (promo) s += '=' + 'NBRQ'[promo - 2];
    } else {
      s = 'NBRQK'[t - 2];
      let amb = false, sameFile = false, sameRank = false;
      for (const o of this.legalMoves()) {
        const of = o & 127;
        if (o !== m && ((o >> 7) & 127) === to && b[of] === p) {
          amb = true;
          if ((of & 7) === (from & 7)) sameFile = true;
          if ((of >> 4) === (from >> 4)) sameRank = true;
        }
      }
      if (amb) s += !sameFile ? FILES[from & 7] : !sameRank ? String((from >> 4) + 1) : sqName(from);
      if (fl & F_CAP) s += 'x';
      s += sqName(to);
    }
    this.make(m);
    if (this.inCheck()) s += this.legalMoves().length ? '+' : '#';
    this.unmake();
    return s;
  }

  /* Material in pawns-as-100 units for colour c (king excluded). */
  material(c) {
    let s = 0;
    for (let sq = 0; sq < 120; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      const p = this.b[sq];
      if (p && (p & 8) === c) s += SEE_V[p & 7] === 20000 ? 0 : SEE_V[p & 7];
    }
    return s;
  }

  /* 'checkmate' | 'stalemate' | 'fifty' | 'repetition' | 'material' | null */
  status() {
    if (!this.legalMoves().length) return this.inCheck() ? 'checkmate' : 'stalemate';
    if (this.half >= 100) return 'fifty';
    if (this.repCount(false) >= 2) return 'repetition';
    if (this.insufficient()) return 'material';
    return null;
  }
}

/* ---------- Static exchange evaluation ---------- */
const SEE_V = [0, 100, 320, 330, 500, 900, 20000];
const seeGain = new Int32Array(40), seeSq = new Int32Array(40), seePc = new Int8Array(40);

function leastAttacker(b, sq, side) {
  let s;
  if (side === WHITE) {
    s = sq - 15; if (!(s & 0x88) && b[s] === PAWN) return s;
    s = sq - 17; if (!(s & 0x88) && b[s] === PAWN) return s;
  } else {
    s = sq + 15; if (!(s & 0x88) && b[s] === (PAWN | 8)) return s;
    s = sq + 17; if (!(s & 0x88) && b[s] === (PAWN | 8)) return s;
  }
  const kn = KNIGHT | side;
  for (let i = 0; i < 8; i++) { s = sq + N_OFF[i]; if (!(s & 0x88) && b[s] === kn) return s; }
  let bq = -1, rq = -1, qq = -1;
  for (let i = 0; i < 4; i++) {
    const d = B_DIR[i]; s = sq + d;
    while (!(s & 0x88)) {
      const q = b[s];
      if (q) { if (q === (BISHOP | side)) { if (bq < 0) bq = s; } else if (q === (QUEEN | side)) { if (qq < 0) qq = s; } break; }
      s += d;
    }
  }
  if (bq >= 0) return bq;
  for (let i = 0; i < 4; i++) {
    const d = R_DIR[i]; s = sq + d;
    while (!(s & 0x88)) {
      const q = b[s];
      if (q) { if (q === (ROOK | side)) { if (rq < 0) rq = s; } else if (q === (QUEEN | side)) { if (qq < 0) qq = s; } break; }
      s += d;
    }
  }
  if (rq >= 0) return rq;
  if (qq >= 0) return qq;
  const kg = KING | side;
  for (let i = 0; i < 8; i++) { s = sq + K_OFF[i]; if (!(s & 0x88) && b[s] === kg) return s; }
  return -1;
}

/* Material the mover nets from m if both sides keep recapturing on m's target with their cheapest piece. */
function see(pos, m) {
  const b = pos.b, from = m & 127, to = (m >> 7) & 127, fl = (m >> 17) & 15, promo = (m >> 14) & 7;
  let nr = 0;
  seeGain[0] = (fl & F_EP) ? 100 : SEE_V[b[to] & 7];
  let aVal = SEE_V[b[from] & 7];
  if (promo) { seeGain[0] += SEE_V[promo] - 100; aVal = SEE_V[promo]; }
  let side = (b[from] & 8) ^ 8;
  seeSq[nr] = from; seePc[nr++] = b[from]; b[from] = 0;
  if (fl & F_EP) { const cs = side === BLACK ? to - 16 : to + 16; seeSq[nr] = cs; seePc[nr++] = b[cs]; b[cs] = 0; }
  let d = 0;
  for (;;) {
    d++;
    seeGain[d] = aVal - seeGain[d - 1];
    if (Math.max(-seeGain[d - 1], seeGain[d]) < 0) break;
    const s = leastAttacker(b, to, side);
    if (s < 0) break;
    aVal = SEE_V[b[s] & 7];
    seeSq[nr] = s; seePc[nr++] = b[s]; b[s] = 0;
    side ^= 8;
  }
  while (--d) seeGain[d - 1] = -Math.max(-seeGain[d - 1], seeGain[d]);
  while (nr--) b[seeSq[nr]] = seePc[nr];
  return seeGain[0];
}

/* How much material m hands the opponent: their best capture afterwards (by SEE) minus what m itself took. */
const sacBuf = new Int32Array(256);
function sacAmount(pos, m) {
  const b = pos.b, fl = (m >> 17) & 15, promo = (m >> 14) & 7;
  let got = 0;
  if (fl & F_CAP) got = (fl & F_EP) ? 100 : SEE_V[b[(m >> 7) & 127] & 7];
  if (promo) got += SEE_V[promo] - 100;
  pos.make(m);
  let threat = 0;
  const n = pos.gen(sacBuf, true);
  const moves = Array.from(sacBuf.subarray(0, n));
  for (const c of moves) {
    if (!(((c >> 17) & 15) & F_CAP)) continue;
    if (!pos.make(c)) continue;
    pos.unmake();
    const s = see(pos, c);
    if (s > threat) threat = s;
  }
  pos.unmake();
  return Math.max(0, threat - got);
}

/* ---------- Evaluation ---------- */
const STYLES = {
  // attack: weight on Pyre's own king attack; fear: weight on the opponent's attack on Pyre's king;
  // mob: piece activity; dev: development; flair: bonus per pawn of material offered at the root;
  // flairCap: most that bonus can be; contempt: how much Pyre hates a draw.
  sober:   { attack: 1.0,  fear: 1.0, mob: 1.0, dev: 1.0, flair: 0,    flairCap: 0,   contempt: 0 },
  hot:     { attack: 1.25, fear: 1.0, mob: 1.1, dev: 1.3, flair: 0.3,  flairCap: 120, contempt: 25 },
  wild:    { attack: 1.5,  fear: 1.0, mob: 1.2, dev: 1.5, flair: 0.45, flairCap: 180, contempt: 35 },
  inferno: { attack: 1.9,  fear: 1.0, mob: 1.3, dev: 1.8, flair: 0.6,  flairCap: 250, contempt: 50 },
};
let ST = STYLES.sober, EC = WHITE;   // style in force and the colour Pyre is playing

const VAL_MG = [0, 100, 330, 345, 500, 980, 0];
const VAL_EG = [0, 120, 300, 330, 550, 1000, 0];
const PHASE_INC = [0, 0, 1, 1, 2, 4, 0];
const MOB_BASE = [0, 0, 4, 6, 6, 12, 0], MOB_MG = [0, 0, 4, 5, 2, 1, 0], MOB_EG = [0, 0, 4, 5, 4, 2, 0];
const ATT_W = [0, 0, 2, 2, 3, 5, 0];
const BIT = [0, 1, 2, 4, 8, 16, 32];
const PASSED_MG = [0, 5, 10, 15, 25, 45, 70, 0], PASSED_EG = [0, 10, 20, 35, 60, 100, 160, 0];

// Piece-square tables from White's side, rank 8 first.
const T_P = [0,0,0,0,0,0,0,0, 50,50,50,50,50,50,50,50, 10,10,20,30,30,20,10,10, 5,5,10,25,25,10,5,5,
  0,0,0,20,20,0,0,0, 5,-5,-10,0,0,-10,-5,5, 5,10,10,-20,-20,10,10,5, 0,0,0,0,0,0,0,0];
const T_PE = [0,0,0,0,0,0,0,0, 70,70,70,70,70,70,70,70, 40,40,40,40,40,40,40,40, 20,20,20,20,20,20,20,20,
  10,10,10,10,10,10,10,10, 5,5,5,5,5,5,5,5, 0,0,0,0,0,0,0,0, 0,0,0,0,0,0,0,0];
const T_N = [-50,-40,-30,-30,-30,-30,-40,-50, -40,-20,0,0,0,0,-20,-40, -30,0,10,15,15,10,0,-30, -30,5,15,20,20,15,5,-30,
  -30,0,15,20,20,15,0,-30, -30,5,10,15,15,10,5,-30, -40,-20,0,5,5,0,-20,-40, -50,-40,-30,-30,-30,-30,-40,-50];
const T_B = [-20,-10,-10,-10,-10,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,10,10,5,0,-10, -10,5,5,10,10,5,5,-10,
  -10,0,10,10,10,10,0,-10, -10,10,10,10,10,10,10,-10, -10,5,0,0,0,0,5,-10, -20,-10,-10,-10,-10,-10,-10,-20];
const T_R = [0,0,0,0,0,0,0,0, 5,10,10,10,10,10,10,5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5,
  -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, -5,0,0,0,0,0,0,-5, 0,0,0,5,5,0,0,0];
const T_Q = [-20,-10,-10,-5,-5,-10,-10,-20, -10,0,0,0,0,0,0,-10, -10,0,5,5,5,5,0,-10, -5,0,5,5,5,5,0,-5,
  0,0,5,5,5,5,0,-5, -10,5,5,5,5,5,0,-10, -10,0,5,0,0,0,0,-10, -20,-10,-10,-5,-5,-10,-10,-20];
const T_K = [-30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30, -30,-40,-40,-50,-50,-40,-40,-30,
  -30,-40,-40,-50,-50,-40,-40,-30, -20,-30,-30,-40,-40,-30,-30,-20, -10,-20,-20,-20,-20,-20,-20,-10,
  20,20,0,0,0,0,20,20, 20,30,10,0,0,10,30,20];
const T_KE = [-50,-40,-30,-20,-20,-30,-40,-50, -30,-20,-10,0,0,-10,-20,-30, -30,-10,20,30,30,20,-10,-30,
  -30,-10,30,40,40,30,-10,-30, -30,-10,30,40,40,30,-10,-30, -30,-10,20,30,30,20,-10,-30,
  -30,-30,0,0,0,0,-30,-30, -50,-30,-30,-30,-30,-30,-30,-50];
const PST_MG_T = [null, T_P, T_N, T_B, T_R, T_Q, T_K], PST_EG_T = [null, T_PE, T_N, T_B, T_R, T_Q, T_KE];
const PSQ_MG = new Int16Array(16 * 128), PSQ_EG = new Int16Array(16 * 128);
for (let t = 1; t <= 6; t++) for (const c of [WHITE, BLACK]) for (let sq = 0; sq < 128; sq++) {
  if (sq & 0x88) continue;
  const r = sq >> 4, f = sq & 7, idx = c === WHITE ? (7 - r) * 8 + f : r * 8 + f;
  PSQ_MG[(t | c) * 128 + sq] = VAL_MG[t] + PST_MG_T[t][idx];
  PSQ_EG[(t | c) * 128 + sq] = VAL_EG[t] + PST_EG_T[t][idx];
}

const PATT = [new Uint8Array(128), new Uint8Array(128)];   // pawn attack counts by colour index
const ATT = [new Uint8Array(128), new Uint8Array(128)];    // attack bits (P N B R Q K) by colour index
const ZONE = [new Uint8Array(128), new Uint8Array(128)];   // squares round each king
const PCNT = new Int8Array(16), PMIN = new Int8Array(16), PMAX = new Int8Array(16);
const PCS = new Int16Array(32), PCN = new Int32Array(2);
const ATTACKERS = new Int32Array(2), ATTW = new Int32Array(2), ZHITS = new Int32Array(2);

function kingDanger(b, kSq, ci, hasQueen) {
  if (!ATTACKERS[ci]) return 0;
  const oi = ci ^ 1, o = oi << 3, a = ATT[ci], dpa = PATT[oi];
  let units = ATTW[ci] + ZHITS[ci];
  const kf = kSq & 7, fw = oi === 0 ? 16 : -16;
  for (let df = -1; df <= 1; df++) {
    const f = kf + df;
    if (f < 0 || f > 7) continue;
    const s1 = kSq + fw + df, s2 = s1 + fw;
    if (!(s1 & 0x88) && b[s1] !== (PAWN | o)) units += (!(s2 & 0x88) && b[s2] === (PAWN | o)) ? 1 : 3;
    if (!PCNT[oi * 8 + f]) { units += 2; if (!PCNT[ci * 8 + f]) units += 1; }
    if (PCNT[ci * 8 + f]) {
      const r = ci === 0 ? PMAX[f] : 7 - PMIN[8 + f];
      if (r >= 4) units += r - 3;
    }
  }
  let checks = 0;
  for (let i = 0; i < 8; i++) {
    const s = kSq + N_OFF[i];
    if (s & 0x88) continue;
    const q = b[s];
    if ((a[s] & 2) && !dpa[s] && (!q || (q & 8) === o)) checks += 3;
  }
  for (let i = 0; i < 4; i++) {
    const d = B_DIR[i]; let s = kSq + d;
    while (!(s & 0x88)) { const q = b[s]; if ((a[s] & 20) && !dpa[s] && (!q || (q & 8) === o)) checks += 2; if (q) break; s += d; }
  }
  for (let i = 0; i < 4; i++) {
    const d = R_DIR[i]; let s = kSq + d;
    while (!(s & 0x88)) { const q = b[s]; if ((a[s] & 24) && !dpa[s] && (!q || (q & 8) === o)) checks += 2; if (q) break; s += d; }
  }
  units += checks > 12 ? 12 : checks;
  if (units > 99) units = 99;
  let d = units * units * 0.45;
  if (!hasQueen) d *= 0.35;
  if (ATTACKERS[ci] < 2) d *= 0.35;
  return d > 1000 ? 1000 : d;
}

function drawScore(pos) { return pos.side === EC ? -ST.contempt : ST.contempt; }

/* Score for the side to move, in centipawns. */
function evaluate(pos) {
  const b = pos.b;
  let mg = 0, eg = 0, phase = 0;
  PATT[0].fill(0); PATT[1].fill(0); ATT[0].fill(0); ATT[1].fill(0); ZONE[0].fill(0); ZONE[1].fill(0);
  PCNT.fill(0); PMIN.fill(8); PMAX.fill(-1);
  PCN[0] = PCN[1] = 0;
  ATTACKERS[0] = ATTACKERS[1] = ATTW[0] = ATTW[1] = ZHITS[0] = ZHITS[1] = 0;
  let bish0 = 0, bish1 = 0, q0 = 0, q1 = 0, np0 = 0, np1 = 0, pw0 = 0, pw1 = 0;
  for (let sq = 0; sq < 120; sq++) {
    if (sq & 0x88) { sq += 7; continue; }
    const p = b[sq];
    if (!p) continue;
    const t = p & 7, ci = p >> 3;
    if (ci === 0) { mg += PSQ_MG[p * 128 + sq]; eg += PSQ_EG[p * 128 + sq]; }
    else { mg -= PSQ_MG[p * 128 + sq]; eg -= PSQ_EG[p * 128 + sq]; }
    phase += PHASE_INC[t];
    if (t === PAWN) {
      const f = sq & 7, r = sq >> 4, k = ci * 8 + f;
      PCNT[k]++; if (r < PMIN[k]) PMIN[k] = r; if (r > PMAX[k]) PMAX[k] = r;
      const pa = PATT[ci], at = ATT[ci], d1 = ci ? -15 : 15, d2 = ci ? -17 : 17;
      let s = sq + d1; if (!(s & 0x88)) { pa[s]++; at[s] |= 1; }
      s = sq + d2; if (!(s & 0x88)) { pa[s]++; at[s] |= 1; }
      if (ci) pw1++; else pw0++;
    } else if (t !== KING) {
      PCS[ci * 16 + PCN[ci]++] = sq;
      if (ci) np1 += VAL_MG[t]; else np0 += VAL_MG[t];
      if (t === BISHOP) { if (ci) bish1++; else bish0++; }
      else if (t === QUEEN) { if (ci) q1++; else q0++; }
    }
  }
  if (!pw0 && !pw1 && np0 <= 345 && np1 <= 345 && (np0 === 0 || np1 === 0)) return drawScore(pos);

  for (let ci = 0; ci < 2; ci++) {
    const k = pos.kSq[ci << 3], z = ZONE[ci], a = ATT[ci];
    z[k] = 1;
    for (let i = 0; i < 8; i++) { const s = k + K_OFF[i]; if (!(s & 0x88)) { z[s] = 1; a[s] |= 32; } }
    const fw = ci === 0 ? 32 : -32;
    for (let df = -1; df <= 1; df++) { const s = k + fw + df; if (!(s & 0x88)) z[s] = 1; }
  }

  for (let ci = 0; ci < 2; ci++) {
    const c = ci << 3, oi = ci ^ 1, a = ATT[ci], zE = ZONE[oi], epa = PATT[oi], sgn = ci ? -1 : 1;
    let mMg = 0, mEg = 0;
    for (let j = 0; j < PCN[ci]; j++) {
      const sq = PCS[ci * 16 + j], t = b[sq] & 7, bit = BIT[t];
      let mob = 0, hits = 0;
      if (t === KNIGHT) {
        for (let i = 0; i < 8; i++) {
          const s = sq + N_OFF[i];
          if (s & 0x88) continue;
          a[s] |= bit; if (zE[s]) hits++;
          const q = b[s];
          if ((!q || (q & 8) !== c) && !epa[s]) mob++;
        }
      } else {
        const dirs = t === BISHOP ? B_DIR : t === ROOK ? R_DIR : K_OFF, nd = dirs.length;
        for (let i = 0; i < nd; i++) {
          const d = dirs[i]; let s = sq + d;
          while (!(s & 0x88)) {
            a[s] |= bit; if (zE[s]) hits++;
            const q = b[s];
            if (!q) { if (!epa[s]) mob++; }
            else { if ((q & 8) !== c && !epa[s]) mob++; break; }
            s += d;
          }
        }
        if (t === ROOK) {
          const f = sq & 7;
          if (!PCNT[ci * 8 + f]) { if (!PCNT[oi * 8 + f]) { mg += sgn * 25; eg += sgn * 10; } else { mg += sgn * 12; eg += sgn * 6; } }
          if ((ci === 0 ? sq >> 4 : 7 - (sq >> 4)) === 6) { mg += sgn * 15; eg += sgn * 25; }
        }
      }
      mMg += (mob - MOB_BASE[t]) * MOB_MG[t]; mEg += (mob - MOB_BASE[t]) * MOB_EG[t];
      if (hits) { ATTACKERS[ci]++; ATTW[ci] += ATT_W[t]; ZHITS[ci] += hits; }
    }
    mg += sgn * mMg * ST.mob; eg += sgn * mEg * ST.mob;
  }

  // Pawn structure.
  for (let ci = 0; ci < 2; ci++) {
    const sgn = ci ? -1 : 1, oi = ci ^ 1;
    for (let f = 0; f < 8; f++) {
      const cnt = PCNT[ci * 8 + f];
      if (!cnt) continue;
      if (cnt > 1) { mg -= sgn * 10 * (cnt - 1); eg -= sgn * 20 * (cnt - 1); }
      if ((f === 0 || !PCNT[ci * 8 + f - 1]) && (f === 7 || !PCNT[ci * 8 + f + 1])) { mg -= sgn * 10 * cnt; eg -= sgn * 15 * cnt; }
      const r = ci === 0 ? PMAX[f] : PMIN[8 + f];
      let passed = true;
      for (let ff = f - 1; ff <= f + 1 && passed; ff++) {
        if (ff < 0 || ff > 7 || !PCNT[oi * 8 + ff]) continue;
        if (ci === 0 ? PMAX[8 + ff] > r : PMIN[ff] < r) passed = false;
      }
      if (passed) { const rr = ci === 0 ? r : 7 - r; mg += sgn * PASSED_MG[rr]; eg += sgn * PASSED_EG[rr]; }
    }
  }

  // King attacks: this is where Pyre's appetite lives.
  const dW = kingDanger(b, pos.kSq[BLACK], 0, q0 > 0), dB = kingDanger(b, pos.kSq[WHITE], 1, q1 > 0);
  mg += dW * (EC === WHITE ? ST.attack : ST.fear) - dB * (EC === BLACK ? ST.attack : ST.fear);

  if (bish0 >= 2) { mg += 30; eg += 50; }
  if (bish1 >= 2) { mg -= 30; eg -= 50; }
  let undevW = 0, undevB = 0;
  if (b[1] === KNIGHT) undevW++; if (b[6] === KNIGHT) undevW++;
  if (b[2] === BISHOP) undevW++; if (b[5] === BISHOP) undevW++;
  if (b[113] === (KNIGHT | 8)) undevB++; if (b[118] === (KNIGHT | 8)) undevB++;
  if (b[114] === (BISHOP | 8)) undevB++; if (b[117] === (BISHOP | 8)) undevB++;
  mg += (undevB - undevW) * 12 * ST.dev;
  mg += pos.side === WHITE ? 15 : -15;

  // Mop-up: drive a bare king to the edge so won endings get won.
  if (!pw1 && np1 <= 345 && np0 - np1 >= 400) eg += mopUp(pos.kSq[BLACK], pos.kSq[WHITE]);
  if (!pw0 && np0 <= 345 && np1 - np0 >= 400) eg -= mopUp(pos.kSq[WHITE], pos.kSq[BLACK]);

  if (phase > 24) phase = 24;
  let s = (mg * phase + eg * (24 - phase)) / 24;
  if (s > 0 && !pw0 && np0 - np1 < 400) s /= 4;
  if (s < 0 && !pw1 && np1 - np0 < 400) s /= 4;
  s = s | 0;
  return pos.side === WHITE ? s : -s;
}

function mopUp(loser, winner) {
  const lf = loser & 7, lr = loser >> 4, wf = winner & 7, wr = winner >> 4;
  const centre = Math.max(3 - lf, lf - 4) + Math.max(3 - lr, lr - 4);
  return 20 * centre + 8 * (14 - Math.abs(lf - wf) - Math.abs(lr - wr));
}

/* ---------- Search ---------- */
class Engine {
  constructor(ttBits) {
    const size = 1 << (ttBits || 20);
    this.ttMask = size - 1;
    this.ttKey = new Int32Array(size); this.ttMove = new Int32Array(size); this.ttData = new Int32Array(size);
    this.killers = new Int32Array(MAXPLY * 2);
    this.hist = new Int32Array(16 * 128);
    this.mlist = []; this.mscore = [];
    for (let i = 0; i < MAXPLY; i++) { this.mlist.push(new Int32Array(256)); this.mscore.push(new Int32Array(256)); }
    this.pv = new Int32Array(MAXPLY * MAXPLY); this.pvLen = new Int32Array(MAXPLY);
    this.nodes = 0; this.stop = false;
  }

  clear() { this.ttKey.fill(0); this.ttMove.fill(0); this.ttData.fill(0); this.hist.fill(0); this.killers.fill(0); }

  checkLimits() {
    if ((this.maxNodes && this.nodes >= this.maxNodes) || now() >= this.deadline) this.stop = true;
  }

  ttStore(pos, depth, flag, score, move, ply) {
    if (score > MATE_BOUND) score += ply; else if (score < -MATE_BOUND) score -= ply;
    const i = pos.hLo & this.ttMask;
    if (this.ttKey[i] === pos.hHi && ((this.ttData[i] >> 16) & 255) > depth && flag !== EXACT) return;
    this.ttKey[i] = pos.hHi; this.ttMove[i] = move;
    this.ttData[i] = ((score + 32768) & 0xFFFF) | (depth << 16) | (flag << 24);
  }

  scoreMoves(pos, list, sc, n, ttMove, ply) {
    const b = pos.b, k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
    for (let i = 0; i < n; i++) {
      const m = list[i];
      if (m === ttMove) { sc[i] = 3000000; continue; }
      const fl = (m >> 17) & 15, promo = (m >> 14) & 7;
      if (fl & F_CAP) {
        const victim = (fl & F_EP) ? PAWN : (b[(m >> 7) & 127] & 7), att = b[m & 127] & 7;
        let s = 1000000 + VAL_MG[victim] * 10 - att;
        if (VAL_MG[victim] < VAL_MG[att] && see(pos, m) < 0) s = 100000 + VAL_MG[victim] * 10 - att;
        if (promo === QUEEN) s += 500000;
        sc[i] = s;
      } else if (promo) sc[i] = promo === QUEEN ? 1400000 : -100000;
      else if (m === k1) sc[i] = 900000;
      else if (m === k2) sc[i] = 800000;
      else sc[i] = this.hist[b[m & 127] * 128 + ((m >> 7) & 127)];
    }
  }

  negamax(depth, alpha, beta, ply, allowNull) {
    const pos = this.pos;
    this.pvLen[ply] = ply;
    if ((++this.nodes & 2047) === 0) this.checkLimits();
    if (this.stop) return 0;
    const inCheck = pos.inCheck();
    if (inCheck) depth++;
    if (depth <= 0) return this.qsearch(alpha, beta, ply);
    if (pos.half >= 100 || pos.repCount(true)) return drawScore(pos);
    if (ply >= MAXPLY - 2) return evaluate(pos);
    if (alpha < -MATE + ply) alpha = -MATE + ply;
    if (beta > MATE - ply - 1) beta = MATE - ply - 1;
    if (alpha >= beta) return alpha;
    const pvNode = beta - alpha > 1;

    let ttMove = 0;
    const ti = pos.hLo & this.ttMask;
    if (this.ttKey[ti] === pos.hHi) {
      ttMove = this.ttMove[ti];
      const d = this.ttData[ti];
      if (!pvNode && ((d >> 16) & 255) >= depth) {
        let s = (d & 0xFFFF) - 32768;
        if (s > MATE_BOUND) s -= ply; else if (s < -MATE_BOUND) s += ply;
        const f = (d >>> 24) & 3;
        if (f === EXACT || (f === LOWER && s >= beta) || (f === UPPER && s <= alpha)) return s;
      }
    }

    const staticEval = inCheck ? -INF : evaluate(pos);
    if (!pvNode && !inCheck && depth <= 3 && beta < MATE_BOUND && beta > -MATE_BOUND && staticEval - 110 * depth >= beta) return staticEval;
    if (allowNull && !pvNode && !inCheck && depth >= 3 && staticEval >= beta && pos.hasPieces(pos.side)) {
      const R = 2 + (depth >> 2);
      pos.makeNull();
      const s = -this.negamax(depth - 1 - R, -beta, -beta + 1, ply + 1, false);
      pos.unmakeNull();
      if (this.stop) return 0;
      if (s >= beta) return s >= MATE_BOUND ? beta : s;
    }

    const list = this.mlist[ply], sc = this.mscore[ply];
    const n = pos.gen(list, false);
    this.scoreMoves(pos, list, sc, n, ttMove, ply);
    const k1 = this.killers[ply * 2], k2 = this.killers[ply * 2 + 1];
    let best = -INF, bestMove = 0, legal = 0;
    const oldAlpha = alpha;
    for (let i = 0; i < n; i++) {
      let bi = i;
      for (let j = i + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      if (bi !== i) { const tm = list[i]; list[i] = list[bi]; list[bi] = tm; const ts = sc[i]; sc[i] = sc[bi]; sc[bi] = ts; }
      const m = list[i];
      const piece = pos.b[m & 127];
      if (!pos.make(m)) continue;
      legal++;
      const givesCheck = pos.inCheck();
      const quiet = !(((m >> 17) & 15) & F_CAP) && !((m >> 14) & 7);
      if (!pvNode && !inCheck && !givesCheck && quiet && legal > 1 && depth <= 2 && staticEval + 90 + 140 * depth <= alpha) {
        pos.unmake(); continue;
      }
      let s;
      if (legal === 1) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      else {
        let r = 0;
        if (depth >= 3 && quiet && !inCheck && !givesCheck && legal > 3 && m !== k1 && m !== k2) {
          r = 1 + (legal > 9 ? 1 : 0) + (depth > 7 ? 1 : 0) - (pvNode ? 1 : 0);
          if (r > depth - 2) r = depth - 2;
          if (r < 0) r = 0;
        }
        s = -this.negamax(depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
        if (r > 0 && s > alpha && !this.stop) s = -this.negamax(depth - 1, -alpha - 1, -alpha, ply + 1, true);
        if (s > alpha && s < beta && !this.stop) s = -this.negamax(depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmake();
      if (this.stop) return 0;
      if (s > best) {
        best = s; bestMove = m;
        if (s > alpha) {
          alpha = s;
          const row = ply * MAXPLY, next = row + MAXPLY;
          this.pv[row + ply] = m;
          for (let j = ply + 1; j < this.pvLen[ply + 1]; j++) this.pv[row + j] = this.pv[next + j];
          this.pvLen[ply] = Math.max(this.pvLen[ply + 1], ply + 1);
          if (s >= beta) {
            if (quiet) {
              if (m !== k1) { this.killers[ply * 2 + 1] = k1; this.killers[ply * 2] = m; }
              const hi = piece * 128 + ((m >> 7) & 127);
              this.hist[hi] += depth * depth;
              if (this.hist[hi] > 60000) for (let j = 0; j < this.hist.length; j++) this.hist[j] >>= 1;
            }
            break;
          }
        }
      }
    }
    if (!legal) return inCheck ? -MATE + ply : drawScore(pos);
    this.ttStore(pos, depth, best >= beta ? LOWER : best > oldAlpha ? EXACT : UPPER, best, bestMove, ply);
    return best;
  }

  qsearch(alpha, beta, ply) {
    const pos = this.pos;
    this.pvLen[ply] = ply;
    if ((++this.nodes & 2047) === 0) this.checkLimits();
    if (this.stop) return 0;
    if (ply >= MAXPLY - 2) return evaluate(pos);
    const inCheck = pos.inCheck();
    let best = -INF, stand = 0;
    if (!inCheck) {
      stand = evaluate(pos);
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
    }
    const list = this.mlist[ply], sc = this.mscore[ply], b = pos.b;
    const n = pos.gen(list, !inCheck);
    for (let i = 0; i < n; i++) {
      const m = list[i], fl = (m >> 17) & 15;
      const victim = (fl & F_EP) ? PAWN : (b[(m >> 7) & 127] & 7);
      sc[i] = (fl & F_CAP) ? VAL_MG[victim] * 10 - (b[m & 127] & 7) + (((m >> 14) & 7) === QUEEN ? 9000 : 0) : (((m >> 14) & 7) ? 8000 : -1000);
    }
    let legal = 0;
    for (let i = 0; i < n; i++) {
      let bi = i;
      for (let j = i + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      if (bi !== i) { const tm = list[i]; list[i] = list[bi]; list[bi] = tm; const ts = sc[i]; sc[i] = sc[bi]; sc[bi] = ts; }
      const m = list[i];
      if (!inCheck) {
        const fl = (m >> 17) & 15, promo = (m >> 14) & 7;
        const gain = (fl & F_CAP ? ((fl & F_EP) ? 100 : VAL_MG[b[(m >> 7) & 127] & 7]) : 0) + (promo ? 880 : 0);
        if (stand + gain + 200 < alpha) continue;
        if (see(pos, m) < 0) continue;
      }
      if (!pos.make(m)) continue;
      legal++;
      const s = -this.qsearch(-beta, -alpha, ply + 1);
      pos.unmake();
      if (this.stop) return 0;
      if (s > best) {
        best = s;
        if (s > alpha) {
          alpha = s;
          const row = ply * MAXPLY, next = row + MAXPLY;
          this.pv[row + ply] = m;
          for (let j = ply + 1; j < this.pvLen[ply + 1]; j++) this.pv[row + j] = this.pv[next + j];
          this.pvLen[ply] = Math.max(this.pvLen[ply + 1], ply + 1);
          if (s >= beta) break;
        }
      }
    }
    if (inCheck && !legal) return -MATE + ply;
    return best;
  }

  root(rm, depth, alpha, beta) {
    const pos = this.pos;
    let best = -INF, bestIdx = -1;
    for (let i = 0; i < rm.length; i++) {
      const r = rm[i], m = r.m, bonus = r.bonus;
      pos.make(m);
      let s;
      if (i === 0) s = -this.negamax(depth - 1, bonus - beta, bonus - alpha, 1, true) + bonus;
      else {
        s = -this.negamax(depth - 1, bonus - alpha - 1, bonus - alpha, 1, true) + bonus;
        if (!this.stop && s > alpha && s < beta) s = -this.negamax(depth - 1, bonus - beta, bonus - alpha, 1, true) + bonus;
      }
      pos.unmake();
      if (this.stop) break;
      r.score = s;
      if (s > best) {
        best = s; bestIdx = i;
        if (s > alpha) {
          alpha = s;
          this.pv[0] = m;
          for (let j = 1; j < this.pvLen[1]; j++) this.pv[j] = this.pv[MAXPLY + j];
          this.pvLen[0] = Math.max(this.pvLen[1], 1);
          this.rootPv = Array.from(this.pv.subarray(0, this.pvLen[0]));
          if (s >= beta) break;
        }
      }
    }
    if (bestIdx > 0) rm.unshift(rm.splice(bestIdx, 1)[0]);
    this.rootDone = bestIdx >= 0;
    return best;
  }

  /* opts: timeMs, maxDepth, maxNodes, style (name or object), jitter (cp of random root noise), clearTT, exclude */
  search(pos, opts, onInfo) {
    opts = opts || {};
    const style = typeof opts.style === 'string' ? STYLES[opts.style] : opts.style;
    ST = Object.assign({}, STYLES.sober, style || {});
    EC = pos.side;
    if (opts.clearTT) this.clear();
    this.pos = pos;
    const t0 = now(), timeMs = opts.timeMs || 1e9;
    let maxDepth = opts.maxDepth || 64;
    this.maxNodes = opts.maxNodes || 0;
    this.deadline = t0 + timeMs;
    this.nodes = 0; this.stop = false;
    for (let i = 0; i < this.hist.length; i++) this.hist[i] >>= 3;
    this.killers.fill(0);

    let legal = pos.legalMoves();
    if (!legal.length) return { move: null, score: pos.inCheck() ? -MATE : 0, depth: 0, nodes: 0, pv: [] };
    // exclude: root moves (uci) to leave out, e.g. to score the second-best move.
    if (opts.exclude && opts.exclude.length) {
      legal = legal.filter(m => !opts.exclude.includes(pos.uci(m)));
      if (!legal.length) return { move: null, score: null, depth: 0, nodes: 0, pv: [], excluded: true };
    }
    // Flair: a root bonus for offering material, but only for offers aimed at the king
    // (a check, or landing within three squares of it) or a pawn gambit. Hanging a piece
    // on the other wing is a blunder, not a sacrifice.
    const ek = pos.kSq[pos.side ^ 8];
    const rm = legal.map(m => {
      const sac = sacAmount(pos, m), to = (m >> 7) & 127;
      pos.make(m); const check = pos.inCheck(); pos.unmake();
      const near = Math.max(Math.abs((to & 7) - (ek & 7)), Math.abs((to >> 4) - (ek >> 4))) <= 3;
      const aimed = check || near || sac <= 130;
      const flair = sac >= 90 && aimed ? Math.min(ST.flairCap, Math.round(sac * ST.flair)) : 0;
      const jit = opts.jitter ? Math.floor(Math.random() * opts.jitter) : 0;
      return { m, sac, flair, jit, bonus: flair + jit, score: -INF };
    });
    const ti = pos.hLo & this.ttMask, ttMove = this.ttKey[ti] === pos.hHi ? this.ttMove[ti] : 0;
    const sc = new Int32Array(rm.length), ml = new Int32Array(rm.map(r => r.m));
    this.scoreMoves(pos, ml, sc, rm.length, ttMove, 0);
    rm.forEach((r, i) => { r.order = sc[i] + r.bonus * 1000; });
    rm.sort((a, b) => b.order - a.order);
    if (rm.length === 1) maxDepth = Math.min(maxDepth, 2);

    let prev = 0, depthDone = 0, pv = [rm[0].m], bestScore = 0;
    this.rootPv = pv;
    for (let depth = 1; depth <= maxDepth; depth++) {
      // No showing off once Pyre believes it is worse: then it plays for the result.
      if (depth > 1) for (const r of rm) r.bonus = (bestScore >= -60 ? r.flair : 0) + r.jit;
      let alpha = -INF, beta = INF;
      if (depth >= 5) { alpha = prev - 50; beta = prev + 50; }
      let s;
      for (;;) {
        s = this.root(rm, depth, alpha, beta);
        if (this.stop) break;
        if (s <= alpha) alpha = -INF;
        else if (s >= beta) beta = INF;
        else break;
      }
      if (this.stop && !this.rootDone) break;
      if (this.stop && s <= alpha) break;
      prev = s; depthDone = depth; pv = this.rootPv; bestScore = rm[0].score - rm[0].bonus;
      if (this.stop) break;
      const el = now() - t0;
      if (onInfo) onInfo(this.info(pos, depth, bestScore, pv, el, rm[0]));
      if (el > timeMs * 0.45) break;
      if (this.maxNodes && this.nodes > this.maxNodes * 0.6) break;
      if (Math.abs(bestScore) > MATE_BOUND && depth > (MATE - Math.abs(bestScore)) + 2) break;
    }
    const el = now() - t0;
    const out = this.info(pos, depthDone, bestScore, pv, el, rm[0]);
    out.material = pvMaterial(pos, pv);
    out.offers = rm.filter(r => r.sac >= 150).length;
    return out;
  }

  info(pos, depth, score, pv, ms, r) {
    return {
      depth, score, nodes: this.nodes, ms: Math.round(ms), nps: Math.round(this.nodes / Math.max(ms, 1) * 1000),
      move: pos.uci(pv[0] || r.m), pv: uciLine(pos, pv), sac: r.sac, bonus: r.bonus,
      mate: Math.abs(score) > MATE_BOUND ? Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2) : 0,
    };
  }
}

function uciLine(pos, pv) {
  const out = [];
  let k = 0;
  for (const m of pv) {
    if (!m || !pos.legalMoves().includes(m)) break;
    out.push(pos.uci(m)); pos.make(m); k++;
  }
  while (k--) pos.unmake();
  return out;
}

/* Material balance (mover minus opponent) now and after the PV, to see how much a line gives away. */
function pvMaterial(pos, pv) {
  const me = pos.side, bal = () => pos.material(me) - pos.material(me ^ 8);
  const start = bal();
  let k = 0, low = start;
  for (const m of pv) {
    if (!m || !pos.legalMoves().includes(m)) break;
    pos.make(m); k++;
    if (k % 2 === 0) low = Math.min(low, bal());
  }
  const end = bal();
  while (k--) pos.unmake();
  return { start, end, low: Math.min(low, end) };
}

function perft(pos, depth, bufs) {
  if (depth === 0) return 1;
  bufs = bufs || [];
  const buf = bufs[depth] || (bufs[depth] = new Int32Array(256));
  const n = pos.gen(buf, false);
  let c = 0;
  for (let i = 0; i < n; i++) {
    if (!pos.make(buf[i])) continue;
    c += depth === 1 ? 1 : perft(pos, depth - 1, bufs);
    pos.unmake();
  }
  return c;
}

function evalFor(pos, style, engineColour) {
  ST = Object.assign({}, STYLES.sober, typeof style === 'string' ? STYLES[style] : style || {});
  EC = engineColour === undefined ? pos.side : engineColour;
  return evaluate(pos);
}

const Pyre = { Position, Engine, STYLES, START_FEN, MATE, MATE_BOUND, see, sacAmount, perft, evalFor, sqName,
  PIECE: { PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING, WHITE, BLACK }, FLAGS: { F_CAP, F_EP, F_CASTLE, F_DOUBLE } };
G.Pyre = Pyre;

/* Worker protocol: {cmd:'go', id, fen, moves:[uci...], opts} -> {type:'info'|'best', id, ...} */
if (typeof WorkerGlobalScope !== 'undefined' && G instanceof WorkerGlobalScope && !G.PYRE_NO_LISTEN) {
  let eng = null;
  G.onmessage = function (e) {
    const d = e.data || {};
    if (d.cmd === 'go') {
      if (!eng) eng = new Engine(d.ttBits || 20);
      const pos = new Position(d.fen || START_FEN);
      for (const u of d.moves || []) { const m = pos.parseUci(u); if (!m) break; pos.make(m); }
      const res = eng.search(pos, d.opts, info => G.postMessage({ type: 'info', id: d.id, info }));
      G.postMessage({ type: 'best', id: d.id, res });
    } else if (d.cmd === 'clear' && eng) eng.clear();
  };
}
})();

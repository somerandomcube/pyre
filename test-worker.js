/* Test harness worker: perft, hash checks, benchmark and engine-vs-engine games. Not part of the page. */
self.PYRE_NO_LISTEN = true;
importScripts('engine.js?v=' + Date.now());
const { Position, Engine, perft } = Pyre;
const WHITE = 0;

function perftHash(pos, depth, bad) {
  if (depth === 0) return 1;
  const buf = new Int32Array(256), n = pos.gen(buf, false);
  let c = 0;
  for (let i = 0; i < n; i++) {
    const before = pos.fen();
    if (!pos.make(buf[i])) { if (pos.fen() !== before) bad.push('illegal-unmake ' + before); continue; }
    const h = pos.computeHash();
    if (h[0] !== pos.hLo || h[1] !== pos.hHi) bad.push('hash ' + pos.fen());
    c += perftHash(pos, depth - 1, bad);
    pos.unmake();
    if (pos.fen() !== before) bad.push('unmake ' + before + ' -> ' + pos.fen());
  }
  return c;
}

function playGame(g) {
  const pos = new Position(g.fen);
  const moves = [];
  for (const u of g.opening) {
    const m = pos.parseUci(u);
    if (!m) return { error: 'illegal opening move ' + u + ' in ' + g.opening.join(' ') };
    pos.make(m); moves.push(u);
  }
  const eng = [new Engine(18), new Engine(18)];
  const st = [{ offers: 0, accepted: 0, maxDown: 0, nodes: 0, ms: 0, moves: 0 }, { offers: 0, accepted: 0, maxDown: 0, nodes: 0, ms: 0, moves: 0 }];
  const sacLog = [];
  const scores = [];
  let pending = null, result = null, reason = null;
  const bal = c => pos.material(c) - pos.material(c ^ 8);
  for (;;) {
    const s = pos.status();
    if (s) { result = s === 'checkmate' ? (pos.side === WHITE ? '0-1' : '1-0') : '1/2-1/2'; reason = s; break; }
    if (moves.length >= g.maxPlies) { result = '1/2-1/2'; reason = 'ply limit'; break; }
    const ci = pos.side >> 3, style = ci ? g.black : g.white;
    const res = eng[ci].search(pos, { maxNodes: g.nodes, style, timeMs: g.timeMs || 60000, jitter: g.jitter || 0 });
    st[ci].nodes += res.nodes; st[ci].ms += res.ms; st[ci].moves++;
    const m = pos.parseUci(res.move);
    if (!m) return { error: 'engine returned illegal ' + res.move + ' at ' + pos.fen() };
    const before = bal(pos.side);
    if (res.sac >= 150) {
      st[ci].offers++;
      pending = { ci, before, ply: moves.length, san: pos.san(m), sac: res.sac, score: res.score };
    }
    pos.make(m); moves.push(res.move);
    scores.push(ci ? -res.score : res.score);
    if (pending && moves.length === pending.ply + 2) {
      const after = bal(pending.ci << 3);
      if (pending.before - after >= 150) {
        st[pending.ci].accepted++;
        if (pending.score >= -100) { st[pending.ci].real = (st[pending.ci].real || 0) + 1; st[pending.ci].given = (st[pending.ci].given || 0) + pending.before - after; }
        sacLog.push(Object.assign({ taken: pending.before - after }, pending));
      }
      pending = null;
    }
    for (let c = 0; c < 2; c++) {
      st[c].run = -bal(c << 3) >= 200 ? (st[c].run || 0) + 1 : 0;   // down two pawns for 4+ plies = a real deficit
      if (st[c].run >= 4) st[c].maxDown = Math.max(st[c].maxDown, -bal(c << 3));
    }
    const n = scores.length;
    if (n >= 4) {
      const last = scores.slice(-4);
      if (last.every(x => x > 1200)) { result = '1-0'; reason = 'adjudicated'; break; }
      if (last.every(x => x < -1200)) { result = '0-1'; reason = 'adjudicated'; break; }
    }
  }
  return { result, reason, plies: moves.length, moves, st, sacLog, white: g.whiteName, black: g.blackName, opening: g.openingIdx };
}

onmessage = e => {
  const d = e.data;
  try {
    if (d.cmd === 'perft') {
      const out = [];
      for (const t of d.tests) {
        const pos = new Position(t.fen), t0 = performance.now();
        const got = perft(pos, t.depth);
        out.push({ name: t.name, depth: t.depth, got, want: t.want, ok: got === t.want, ms: Math.round(performance.now() - t0) });
      }
      postMessage({ type: 'perft', out });
    } else if (d.cmd === 'perftHash') {
      const out = [];
      for (const t of d.tests) {
        const bad = [], pos = new Position(t.fen);
        const got = perftHash(pos, t.depth, bad);
        out.push({ name: t.name, depth: t.depth, got, bad: bad.slice(0, 5), nbad: bad.length });
      }
      postMessage({ type: 'perftHash', out });
    } else if (d.cmd === 'search') {
      const pos = new Position(d.fen), eng = new Engine(20), infos = [];
      const res = eng.search(pos, d.opts, i => infos.push(i.depth + ' ' + i.score + ' ' + i.pv.slice(0, 8).join(' ')));
      const sans = [];
      for (const u of res.pv) { const m = pos.parseUci(u); sans.push(pos.san(m)); pos.make(m); }
      res.pvSan = sans.join(' ');
      res.infos = infos;
      postMessage({ type: 'search', res, tag: d.tag });
    } else if (d.cmd === 'game') {
      postMessage({ type: 'game', res: playGame(d.game), idx: d.idx });
    }
  } catch (err) {
    postMessage({ type: 'error', msg: String(err && err.stack || err) });
  }
};

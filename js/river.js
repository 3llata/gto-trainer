/* Heads-up river solver: CFR+ running in the browser on full combo ranges.
   Tree: check / bet 50% / bet 100%; facing a bet: fold / call / raise 3x (or all-in); facing a raise: fold / call.
   Values are net chips from the start of the river: winning an unraised pot is +pot, losing it is 0. */
function rank7(cs) {
  const cnt = new Array(15).fill(0), suit = [[], [], [], []];
  for (const c of cs) { const v = 14 - (c >> 2); cnt[v]++; suit[c & 3].push(v); }
  const straight = has => { for (let t = 14; t >= 5; t--) { let ok = true; for (let k = 0; k < 5; k++) { const v = t - k === 1 ? 14 : t - k; if (!has(v)) { ok = false; break; } } if (ok) return t; } return 0; };
  const code = (cat, v) => { let x = cat; for (let k = 0; k < 5; k++) x = x * 15 + (v[k] || 0); return x; };
  const fl = suit.find(s => s.length >= 5);
  if (fl) { const t = straight(v => fl.includes(v)); if (t) return code(8, [t]); }
  const by = n => { const o = []; for (let v = 14; v > 1; v--) if (cnt[v] === n) o.push(v); return o; };
  const q = by(4), t = by(3), p = by(2), hi = (ex, n) => { const o = []; for (let v = 14; v > 1 && o.length < n; v--) if (cnt[v] && !ex.includes(v)) o.push(v); return o; };
  if (q.length) return code(7, [q[0], ...hi([q[0]], 1)]);
  if (t.length && (t.length > 1 || p.length)) return code(6, [t[0], Math.max(t[1] || 0, p[0] || 0)]);
  if (fl) return code(5, fl.sort((a, b) => b - a).slice(0, 5));
  const st = straight(v => cnt[v] > 0); if (st) return code(4, [st]);
  if (t.length) return code(3, [t[0], ...hi([t[0]], 2)]);
  if (p.length > 1) return code(2, [p[0], p[1], ...hi([p[0], p[1]], 1)]);
  if (p.length) return code(1, [p[0], ...hi([p[0]], 3)]);
  return code(0, hi([], 5));
}
const catOf = r => Math.floor(r / 759375);      // 15^5

class River {
  /* ranges: [oop, ip], each a 169-array of weights 0..1 */
  constructor(board, ranges, pot, stack, later) {   // later: only list the hands, the tree comes from elsewhere
    this.board = board; this.pot = pot; this.stack = stack; this.t = 0; this.nodes = [];
    this.R = ranges.map(r => {
      const h = [];
      for (let c = 0; c < N; c++) if (r[c] > .02) for (const [a, b] of HANDS[c]) if (!board.includes(a) && !board.includes(b)) h.push({ a, b, w: r[c], c });
      for (const x of h) x.r = rank7([x.a, x.b, ...board]);
      h.sort((x, y) => x.r - y.r); return h;
    });
    const key = (x) => x.a * 52 + x.b, ix = this.R.map(h => new Map(h.map((x, k) => [key(x), k])));
    this.same = [0, 1].map(p => Int16Array.from(this.R[p], x => ix[1 - p].has(key(x)) ? ix[1 - p].get(key(x)) : -1));
    this.w0 = this.R.map(h => Float64Array.from(h, x => x.w));
    if (later) return;
    // joint weight of all compatible hand pairs, to turn sums into bb per hand
    const c = this.compat(0, this.w0[1]); this.norm = this.w0[0].reduce((s, w, k) => s + w * c[k], 0);
    this.root = this.build();
  }
  node(p, acts, kids) {
    const n = this.R[p].length, m = acts.length;
    const x = { p, acts, kids, m, reg: new Float64Array(n * m), sum: new Float64Array(n * m), cur: new Float64Array(n * m), id: this.nodes.length };
    this.nodes.push(x); return x;
  }
  build() {
    const r2 = x => Math.round(x * 10) / 10, sizes = [.5, 1].map(f => Math.min(this.stack, r2(f * this.pot)));
    const show = x => ({ show: x }), fold = (who, inv) => ({ fold: who, inv });
    const facing = (p, b) => {                  // player p faces bet b
      const acts = [{ id: "fold" }, { id: "call", size: b }], kids = [fold(p, { [p]: 0, [1 - p]: b }), show(b)];
      if (b < this.stack) {
        let r = r2(b * 3); if (r > this.stack * .6) r = this.stack;
        acts.push({ id: r === this.stack ? "allin" : "raise", size: r });
        kids.push(this.node(1 - p, [{ id: "fold" }, { id: "call", size: r }], [fold(1 - p, { [1 - p]: b, [p]: r }), show(r)]));
      }
      return this.node(p, acts, kids);
    };
    const bets = p => sizes.map(b => [{ id: b === this.stack ? "allin" : "bet", size: b }, facing(1 - p, b)]);
    const ip = bets(1), ipn = this.node(1, [{ id: "check" }, ...ip.map(x => x[0])], [show(0), ...ip.map(x => x[1])]);
    const oop = bets(0);
    return this.node(0, [{ id: "check" }, ...oop.map(x => x[0])], [ipn, ...oop.map(x => x[1])]);
  }
  compat(p, opp) {                              // for each hand of p: total weight of opponent hands it does not block
    const H = this.R[p], O = this.R[1 - p], card = new Float64Array(52); let tot = 0;
    for (let k = 0; k < O.length; k++) { const w = opp[k]; tot += w; card[O[k].a] += w; card[O[k].b] += w; }
    return Float64Array.from(H, (x, k) => tot - card[x.a] - card[x.b] + (this.same[p][k] >= 0 ? opp[this.same[p][k]] : 0));
  }
  beats(p, opp) {                               // weight of opponent hands strictly below / above, both lists sorted by strength
    const H = this.R[p], O = this.R[1 - p], lo = new Float64Array(H.length), hi = new Float64Array(H.length);
    let card = new Float64Array(52), tot = 0, j = 0;
    const add = k => { const w = opp[k]; tot += w; card[O[k].a] += w; card[O[k].b] += w; };
    for (let k = 0; k < H.length; k++) { while (j < O.length && O[j].r < H[k].r) add(j++); lo[k] = tot - card[H[k].a] - card[H[k].b]; }
    card = new Float64Array(52); tot = 0; j = O.length - 1;
    for (let k = H.length - 1; k >= 0; k--) { while (j >= 0 && O[j].r > H[k].r) add(j--); hi[k] = tot - card[H[k].a] - card[H[k].b]; }
    return [lo, hi];
  }
  strat(x, avg) {
    const n = this.R[x.p].length, m = x.m, src = avg ? x.sum : x.reg, out = avg ? new Float64Array(n * m) : x.cur;
    for (let k = 0; k < n; k++) { let s = 0; for (let a = 0; a < m; a++) s += src[k * m + a]; for (let a = 0; a < m; a++) out[k * m + a] = s > 1e-12 ? src[k * m + a] / s : 1 / m; }
    return out;
  }
  /* counterfactual values for player p. mode: "cfr" updates regrets, "avg" evaluates, "br" best-responds and stores each action's value.
     Lines the solver never takes have no learned follow-up of their own, so shown EVs assume the best one. */
  walk(x, p, mine, opp, mode) {
    const n = this.R[p].length;
    if (x.fold !== undefined) { const c = this.compat(p, opp), v = x.fold === p ? -x.inv[p] : this.pot + x.inv[1 - p]; return c.map(w => w * v); }
    if (x.show !== undefined) { const c = this.compat(p, opp), [lo, hi] = this.beats(p, opp), P = this.pot, b = x.show; return c.map((w, k) => lo[k] * (P + b) - hi[k] * b + (w - lo[k] - hi[k]) * P / 2); }
    const m = x.m, s = this.strat(x, mode !== "cfr"), out = new Float64Array(n);
    if (x.p !== p) {
      for (let a = 0; a < m; a++) { const v = this.walk(x.kids[a], p, mine, opp.map((w, k) => w * s[k * m + a]), mode); for (let k = 0; k < n; k++) out[k] += v[k]; }
      return out;
    }
    const vs = [];
    for (let a = 0; a < m; a++) vs.push(this.walk(x.kids[a], p, mine.map((w, k) => w * s[k * m + a]), opp, mode));
    for (let k = 0; k < n; k++) {
      if (mode === "br") { out[k] = Math.max(...vs.map(v => v[k])); continue; }
      for (let a = 0; a < m; a++) out[k] += s[k * m + a] * vs[a][k];
      if (mode === "cfr") for (let a = 0; a < m; a++) {
        const q = k * m + a; x.sum[q] += this.t * mine[k] * s[q]; x.reg[q] = Math.max(0, x.reg[q] + vs[a][k] - out[k]);
      }
    }
    if (mode === "br") x.vals = vs, x.opp = opp;
    return out;
  }
  iterate(n) { while (n--) { this.t++; for (const p of [0, 1]) this.walk(this.root, p, this.w0[p], this.w0[1 - p], "cfr"); } }
  /* what a perfect opponent wins on top of equilibrium, as a share of the pot */
  exploitability() {
    let g = 0;
    for (const p of [0, 1]) { const v = this.walk(this.root, p, this.w0[p], this.w0[1 - p], "br"); for (let k = 0; k < v.length; k++) g += this.w0[p][k] * v[k]; }
    return (g / this.norm - this.pot) / 2 / this.pot;
  }
  finish() { for (const p of [0, 1]) this.walk(this.root, p, this.w0[p], this.w0[1 - p], "br"); }
  /* own probability of reaching node x with each hand */
  reach(x) {
    const go = (y, w) => { if (y === x) return w; if (!y.kids) return null; const s = this.strat(y, true);
      for (let a = 0; a < y.m; a++) { const r = go(y.kids[a], y.p === x.p ? w.map((v, k) => v * s[k * y.m + a]) : w); if (r) return r; } return null; };
    return go(this.root, this.w0[x.p]);
  }
  versus(x, k, opp) {                           // share of opponent weight that hand k beats / ties / loses to
    const h = this.R[x.p][k], O = this.R[1 - x.p]; let w = 0, l = 0, t = 0;
    for (let j = 0; j < O.length; j++) { const o = O[j]; if (o.a === h.a || o.a === h.b || o.b === h.a || o.b === h.b) continue; if (o.r < h.r) w += opp[j]; else if (o.r > h.r) l += opp[j]; else t += opp[j]; }
    const s = w + l + t; return { win: s ? w / s : 0, tie: s ? t / s : 0, eq: s ? (w + t / 2) / s : 0, tot: s };
  }
  evalHand(x, k) {
    const s = this.strat(x, true), c = this.compat(x.p, x.opp)[k] || 1e-9;
    const raw = x.acts.map((a, i) => x.vals[i][k] / c), v = this.versus(x, k, x.opp), info = { win: v.win, eq: v.eq };
    const actions = x.acts.map((a, i) => ({ ...a, f: s[k * x.m + i], ev: raw[i] - raw[0] }));
    x.kids.forEach((y, i) => {                  // villain's reply to each bet or raise
      if (!y.kids || !["bet", "raise", "allin"].includes(x.acts[i].id)) return;
      const r = this.strat(y, true), opp = x.opp, m = y.m;
      const fo = this.versus(x, k, opp.map((w, j) => w * r[j * m])).tot, ca = this.versus(x, k, opp.map((w, j) => w * (1 - r[j * m])));
      actions[i].folds = fo / (fo + ca.tot || 1); actions[i].eqCalled = ca.eq;
    });
    return { actions, info };
  }
}

/* Heads-up turn solver: discounted CFR over the turn AND every river card, run in a Web Worker so the page stays responsive.
   Turn: check / bet 50% / bet 100%; facing a bet: fold / call / raise 3x (or all-in); facing a raise: fold / call.
   River: check / bet 75%; facing a bet: fold / call / raise 3x (or all-in).
   Values are net chips from the start of the turn, as in river.js. TurnSolver only depends on rank7. */
class TurnSolver {
  /* hands: [oop, ip], each a list of {a, b, w} */
  constructor({ board, hands, pot, stack }) {
    this.P = pot; this.S = stack; this.t = 0; this.pool = []; this.sp = 0; this.nodes = [];
    this.max = Math.max(hands[0].length, hands[1].length); this.lo = new Float64Array(52);
    this.w0 = hands.map(h => Float64Array.from(h, x => x.w));
    const table = c => {                        // hands still possible on river c, weakest first; c = null is the turn itself
      const T = { c, p: hands.map(h => {
        let l = h.map((x, i) => ({ i, a: x.a, b: x.b, r: 0 }));
        if (c !== null) { l = l.filter(x => x.a !== c && x.b !== c); for (const x of l) x.r = rank7([x.a, x.b, c, ...board]); l.sort((x, y) => x.r - y.r); }
        return { n: l.length, idx: Uint16Array.from(l, x => x.i), a: Uint8Array.from(l, x => x.a), b: Uint8Array.from(l, x => x.b), r: Int32Array.from(l, x => x.r), at: new Map(l.map((x, k) => [x.a * 52 + x.b, k])) };
      }) };
      for (const p of [0, 1]) { const M = T.p[p], O = T.p[1 - p]; M.same = Int16Array.from(M.idx, (_, k) => O.at.get(M.a[k] * 52 + M.b[k]) ?? -1); }
      return T;
    };
    this.turn = table(null); this.rivers = [];
    for (let c = 0; c < 52; c++) if (!board.includes(c)) this.rivers.push(table(c));
    const all = new Float64Array(this.max); this.folded(this.turn, 0, this.w0[1], all, 1);
    this.norm = this.w0[0].reduce((s, w, k) => s + w * all[k], 0);
    this.root = this.buildTurn();
  }
  node(T, p, acts, kids) {
    const n = T.p[p].n, m = acts.length, x = { T, p, acts, kids, m, reg: new Float32Array(n * m), sum: new Float32Array(n * m) };
    if (T === this.turn) this.nodes.push(x);
    return x;
  }
  /* one street of betting. I = already matched by each player, next(I) = what follows a call or check-check */
  street(T, I, fracs, next) {
    const r1 = x => Math.round(x * 10) / 10, left = r1(this.S - I), pot = this.P + 2 * I;
    if (left <= 0) return next(I);
    const jam = (x, lim) => x > left * lim ? left : r1(x), sizes = [...new Set(fracs.map(f => jam(f * pot, .75)))];
    const fold = (who, mine, his) => ({ fold: who, inv: who ? [I + his, I + mine] : [I + mine, I + his] });
    const facing = (p, b) => {
      const acts = [{ id: "fold" }, { id: "call", size: b }], kids = [fold(p, 0, b), next(r1(I + b))];
      if (b < left) {
        const r = jam(b * 3, .6);
        acts.push({ id: r === left ? "allin" : "raise", size: r });
        kids.push(this.node(T, 1 - p, [{ id: "fold" }, { id: "call", size: r }], [fold(1 - p, b, r), next(r1(I + r))]));
      }
      return this.node(T, p, acts, kids);
    };
    const first = (p, checked) => this.node(T, p, [{ id: "check" }, ...sizes.map(b => ({ id: b === left ? "allin" : "bet", size: b }))], [checked, ...sizes.map(b => facing(1 - p, b))]);
    return first(0, first(1, next(I)));
  }
  buildTurn() { return this.street(this.turn, 0, [.5, 1], I => ({ deal: this.rivers.map(T => this.street(T, I, [.75], J => ({ show: J, T }))), T: this.turn })); }

  /* opp = weight of each opponent hand; card removal is handled by inclusion-exclusion */
  folded(T, p, opp, out, v) {
    const M = T.p[p], O = T.p[1 - p], card = this.lo.fill(0); let tot = 0;
    for (let k = 0; k < O.n; k++) { const w = opp[k]; tot += w; card[O.a[k]] += w; card[O.b[k]] += w; }
    for (let k = 0; k < M.n; k++) { const s = M.same[k]; out[k] = v * (tot - card[M.a[k]] - card[M.b[k]] + (s >= 0 ? opp[s] : 0)); }
  }
  showdown(T, p, opp, out, I) {
    const M = T.p[p], O = T.p[1 - p], n = M.n, m = O.n, half = this.P / 2, q = half + I, card = this.lo.fill(0); let tot = 0, j = 0;
    for (let k = 0; k < n; k++) {               // + hands below
      const r = M.r[k]; while (j < m && O.r[j] < r) { const w = opp[j]; tot += w; card[O.a[j]] += w; card[O.b[j]] += w; j++; }
      out[k] = q * (tot - card[M.a[k]] - card[M.b[k]]);
    }
    while (j < m) { const w = opp[j]; tot += w; card[O.a[j]] += w; card[O.b[j]] += w; j++; }
    for (let k = 0; k < n; k++) { const s = M.same[k]; out[k] += half * (tot - card[M.a[k]] - card[M.b[k]] + (s >= 0 ? opp[s] : 0)); }
    card.fill(0); tot = 0; j = m - 1;
    for (let k = n - 1; k >= 0; k--) {          // - hands above
      const r = M.r[k]; while (j >= 0 && O.r[j] > r) { const w = opp[j]; tot += w; card[O.a[j]] += w; card[O.b[j]] += w; j--; }
      out[k] -= q * (tot - card[M.a[k]] - card[M.b[k]]);
    }
  }
  get() { return this.pool[this.sp] ? this.pool[this.sp++] : (this.pool.push(new Float64Array(this.max)), this.pool[this.sp++]); }
  strat(x, src, s) {                            // s[a] = probability of action a, per hand
    const n = x.T.p[x.p].n, m = x.m;
    for (let k = 0; k < n; k++) {
      let z = 0; for (let a = 0; a < m; a++) { const q = src[a * n + k]; if (q > 0) z += q; }
      if (z > 1e-12) for (let a = 0; a < m; a++) { const q = src[a * n + k]; s[a][k] = q > 0 ? q / z : 0; } else for (let a = 0; a < m; a++) s[a][k] = 1 / m;
    }
  }
  /* counterfactual values of player p into out. mode: "cfr" learns, "avg" evaluates the average strategy, "br" best-responds to it.
     "ev" is "br" that also stores each turn action's value. Lines the solver never takes have no learned follow-up of their own, so they are valued with the best one. */
  walk(x, p, mine, opp, out, mode) {
    if (x.fold !== undefined) return this.folded(x.T || this.at, p, opp, out, x.fold === p ? -x.inv[p] : this.P + x.inv[1 - p]);
    if (x.show !== undefined) return this.showdown(x.T, p, opp, out, x.show);
    const sp = this.sp, n = x.T.p[p].n;
    if (x.deal) {
      const a = this.get(), b = this.get(), v = this.get(); out.fill(0, 0, n);
      for (const y of x.deal) {
        const M = y.T.p[p], O = y.T.p[1 - p];
        for (let k = 0; k < M.n; k++) a[k] = mine[M.idx[k]];
        for (let k = 0; k < O.n; k++) b[k] = opp[O.idx[k]];
        this.walk(y, p, a, b, v, mode);
        for (let k = 0; k < M.n; k++) out[M.idx[k]] += v[k] / 44;   // 52 - 4 board - 4 hole cards
      }
      this.sp = sp; return;
    }
    const m = x.m, s = [], nx = x.T.p[x.p].n, w = this.get(); for (let a = 0; a < m; a++) s.push(this.get());
    this.strat(x, mode === "cfr" ? x.reg : x.sum, s);
    if (x.p !== p) {
      const v = this.get(); out.fill(0, 0, n);
      for (let a = 0; a < m; a++) {
        const sa = s[a]; for (let k = 0; k < nx; k++) w[k] = opp[k] * sa[k];
        this.at = x.T; this.walk(x.kids[a], p, mine, w, v, mode); for (let k = 0; k < n; k++) out[k] += v[k];
      }
      this.sp = sp; return;
    }
    const vs = []; for (let a = 0; a < m; a++) {
      const sa = s[a], v = this.get(); vs.push(v); for (let k = 0; k < n; k++) w[k] = mine[k] * sa[k];
      this.at = x.T; this.walk(x.kids[a], p, w, opp, v, mode);
    }
    if (mode === "br" || mode === "ev") {
      if (mode === "ev" && x.T === this.turn) { x.vals = vs.map(v => Float64Array.from(v.subarray(0, n))); x.opp = Float64Array.from(opp.subarray(0, this.turn.p[1 - p].n)); }
      for (let k = 0; k < n; k++) { let top = vs[0][k]; for (let a = 1; a < m; a++) if (vs[a][k] > top) top = vs[a][k]; out[k] = top; }
      this.sp = sp; return;
    }
    out.fill(0, 0, n); for (let a = 0; a < m; a++) { const sa = s[a], v = vs[a]; for (let k = 0; k < n; k++) out[k] += sa[k] * v[k]; }
    if (mode === "cfr") for (let a = 0; a < m; a++) {
      const sa = s[a], v = vs[a], { reg, sum } = x, o = a * n, keep = this.keep, good = this.good;
      for (let k = 0; k < n; k++) { const g = reg[o + k]; reg[o + k] = (g > 0 ? g * good : g * .5) + v[k] - out[k]; sum[o + k] = sum[o + k] * keep + mine[k] * sa[k]; }
    }
    this.sp = sp;
  }
  iterate(n) {                                  // discounted CFR: old regrets fade, negative ones faster, and the average weighs iteration t by t^4
    const out = new Float64Array(this.max);
    while (n--) { this.t++; const u = (this.t - 1) ** 1.5; this.keep = ((this.t - 1) / this.t) ** 4; this.good = u / (u + 1); for (const p of [0, 1]) this.walk(this.root, p, this.w0[p], this.w0[1 - p], out, "cfr"); }
  }
  value(p, mode) { const out = new Float64Array(this.max); this.walk(this.root, p, this.w0[p], this.w0[1 - p], out, mode); return this.w0[p].reduce((s, w, k) => s + w * out[k], 0) / this.norm; }
  exploitability() { return (this.value(0, "br") + this.value(1, "br") - this.P) / 2 / this.P; }
  /* the turn part of the tree, small enough to send back to the page */
  result() {
    this.value(0, "ev"); this.value(1, "ev");
    const ids = new Map(this.nodes.map((x, k) => [x, k]));
    return {
      t: this.t, root: ids.get(this.root),
      nodes: this.nodes.map(x => { const n = x.T.p[x.p].n, sum = new Float32Array(n * x.m); for (let k = 0; k < n; k++) for (let a = 0; a < x.m; a++) sum[k * x.m + a] = x.sum[a * n + k]; return { p: x.p, m: x.m, acts: x.acts, kids: x.kids.map(y => ids.has(y) ? ids.get(y) : -1), sum, vals: x.vals, opp: x.opp }; }),
      rivers: this.rivers.map(T => ({ c: T.c, r: T.p.map((M, p) => { const r = new Int32Array(this.w0[p].length).fill(-1); for (let k = 0; k < M.n; k++) r[M.idx[k]] = M.r[k]; return r; }) })),
    };
  }
}

/* solve until the gap is under `goal` (share of the pot), or 3x that on a device that has already needed 30 seconds */
function turnJob(spec, post, sync) {
  const s = new TurnSolver(spec), t0 = Date.now(); let early = false; const step = () => {
    s.iterate(10); const gap = s.exploitability(), done = gap < (Date.now() - t0 > 30000 ? 3 : 1) * spec.goal || s.t >= spec.max;
    post({ t: s.t, gap });
    if (!early && !done && gap < 4 * spec.goal) { early = true; post({ early: s.result() }); }   // a rougher answer, to spot verdicts that still move
    if (done) return post({ done: s.result() });
    if (!sync) return setTimeout(step, 0);
    return true;
  };
  if (sync) while (step()); else step();
}
/* returns a function that cancels the job */
function solveTurn(spec, on) {
  let dead = false; const post = m => { if (!dead) on(m); };
  try {
    const src = [rank7, TurnSolver, turnJob].map(String).join("\n") + "\nonmessage = e => { try { turnJob(e.data, m => postMessage(m), true); } catch (err) { postMessage({ error: String(err) }); } };";
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" })), w = new Worker(url); URL.revokeObjectURL(url);
    w.onmessage = e => { post(e.data); if (e.data.done || e.data.error) w.terminate(); }; w.onerror = e => post({ error: e.message || "worker" });
    w.postMessage(spec); return () => { dead = true; w.terminate(); };
  } catch { const go = m => { if (dead) throw 0; on(m); }; setTimeout(() => { try { turnJob(spec, go, false); } catch (e) { if (e) post({ error: String(e) }); } }, 0); return () => { dead = true; }; }
}

/* a solved turn with the same interface as River, so the drill can treat both alike */
class TurnSpot extends River {
  constructor(board, ranges, pot, stack) { super(board, ranges, pot, stack, true); this.street = "turn"; }
  load(d) {
    this.t = d.t; this.rivers = d.rivers; this.nodes = d.nodes;
    d.nodes.forEach((x, id) => { x.id = id; x.kids = x.kids.map(k => k < 0 ? {} : d.nodes[k]); }); this.root = d.nodes[d.root]; return this;
  }
  twin(d) { return new TurnSpot(this.board, [[], []], this.pot, this.stack).share(this).load(d); }
  share(o) { this.R = o.R; this.same = o.same; this.w0 = o.w0; return this; }
  /* does every action get the same right/wrong verdict in the rougher solution? */
  steady(x, k, actions) {
    if (!this.early) return true;
    const y = this.early.nodes[x.id], b = this.early.evalHand(y, k).actions;
    return actions.every((_, i) => grade(actions, i, this.pot).ok === grade(b, i, this.pot).ok);
  }
  versus(x, k, opp) {                           // showdown odds over every river card, plus who is ahead right now
    const h = this.R[x.p][k], O = this.R[1 - x.p]; let e = 0, s = 0, now = 0, all = 0;
    for (let j = 0; j < O.length; j++) { const o = O[j]; if (opp[j] && o.a !== h.a && o.a !== h.b && o.b !== h.a && o.b !== h.b) { all += opp[j]; if (o.r < h.r) now += opp[j]; } }
    for (const { r } of this.rivers) { const me = r[x.p][k], V = r[1 - x.p]; if (me < 0) continue; for (let j = 0; j < V.length; j++) { const w = opp[j]; if (!w || V[j] < 0) continue; const o = O[j]; if (o.a === h.a || o.a === h.b || o.b === h.a || o.b === h.b) continue; s += w; e += V[j] < me ? w : V[j] === me ? w / 2 : 0; } }
    return { win: all ? now / all : 0, eq: s ? e / s : 0, tot: all };
  }
  /* river cards that turn this hand into a straight or a flush the board does not already have */
  draws(x, k) {
    const h = this.R[x.p][k], out = { straight: 0, flush: 0 }; if (catOf(h.r) >= 4) return out;
    for (const { c, r } of this.rivers) { const v = r[x.p][k]; if (v < 0) continue; const g = catOf(v); if (g < 4 || g === 6 || g === 7 || rank7([...this.board, c]) === v) continue; out[g === 4 ? "straight" : "flush"]++; }
    return out;
  }
}

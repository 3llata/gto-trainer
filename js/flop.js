/* Solved flops. They are computed once by solver/flop.py (flop, every turn and every river) and stored in data/flop,
   so a phone only downloads one small file per board. */
const flopWait = {};
function flopIn(id, d) { const f = flopWait[id]; if (f) f.ok(d); }
function loadFlop(id) {                         // a script tag instead of fetch, so it also works from a file:// page
  if (flopWait[id]) return flopWait[id].wait;   // already on its way
  const f = flopWait[id] = {}, s = document.createElement("script"), end = no => { s.remove(); if (flopWait[id] === f) delete flopWait[id]; no(new Error("flop " + id)); };
  f.wait = new Promise((ok, no) => { f.ok = ok; s.onload = s.onerror = () => end(no); });   // once the data has arrived, the late error changes nothing
  s.src = `data/flop/${id}.js`; document.head.append(s); return f.wait;
}
const COMBOS = []; for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) COMBOS.push([a, b]);
const unpack = (s, Type) => new Type(Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer);

/* a solved flop with the same interface as River and TurnSpot */
class FlopSpot extends River {
  constructor(d) {
    const mix = [0, 1, 2, 3].sort(() => Math.random() - .5), suit = c => c - (c & 3) + mix[c & 3];   // same game with the suits renamed
    super(d.board.map(suit), [[], []], d.pot, d.stack, true);
    this.street = "flop"; this.t = d.t; this.gap = d.gap;
    this.R = d.p.map(q => { const w = unpack(q.w, Uint8Array); return Array.from(unpack(q.h, Uint16Array), (h, k) => { let [a, b] = COMBOS[h].map(suit); if (a > b) [a, b] = [b, a]; return { a, b, c: clsOf(a, b), w: w[k] / 250, r: rank7([a, b, ...this.board]) }; }); });
    const key = x => x.a * 52 + x.b, at = this.R.map(h => new Map(h.map((x, k) => [key(x), k])));
    this.same = [0, 1].map(p => Int16Array.from(this.R[p], x => at[1 - p].get(key(x)) ?? -1));
    this.w0 = this.R.map(h => Float64Array.from(h, x => x.w));
    const raw = d.p.map(q => ({ f: unpack(q.f, Uint8Array), ev: unpack(q.ev, Int16Array), eq: unpack(q.eq, Uint8Array), ok: unpack(q.ok, Uint8Array) }));
    /* what is stored per player: strategy rows, equity rows and one "steady" row for each decision */
    const node = (p, row, eqRow, okRow, acts) => {
      const n = this.R[p].length, m = acts.length, S = raw[p], x = { p, acts, m, id: this.nodes.length, sum: new Float64Array(n * m), ev: new Float64Array(n * m), eq: [], ok: S.ok.subarray(okRow * n, (okRow + 1) * n) };
      for (let a = 0; a < m; a++) for (let k = 0; k < n; k++) { x.sum[k * m + a] = S.f[(row + a) * n + k]; x.ev[k * m + a] = S.ev[(row + a) * n + k] / 100; }
      for (let q = 0; q < 3; q++) x.eq.push(S.eq.subarray((eqRow + q) * n, (eqRow + q + 1) * n));
      this.nodes.push(x); return x;
    };
    const size = (id, x) => ({ id: x >= d.stack ? "allin" : id, size: x }), first = [{ id: "check" }, ...d.bet.map(b => size("bet", b))];
    const facing = (p, s) => {
      const b = d.bet[s], r = d.raise[s], x = node(p, 3 + 3 * s, 3 + 2 * s, 1 + s, [{ id: "fold" }, { id: "call", size: b }, ...(r ? [size("raise", r)] : [])]); x.kids = [{}, {}];
      if (r) { const y = node(1 - p, 9 + 2 * s, 7 + s, 3 + s, [{ id: "fold" }, { id: "call", size: r }]); y.kids = [{}, {}]; x.kids.push(y); }
      return x;
    };
    this.root = node(0, 0, 0, 0, first); const ip = node(1, 0, 0, 0, first); ip.kids = [{}, facing(0, 0), facing(0, 1)]; this.root.kids = [ip, facing(1, 0), facing(1, 1)];
    const down = (x, w) => {                    // opponent weights at every decision
      if (!x.kids) return; x.opp = w[1 - x.p]; const s = this.strat(x, true);
      x.kids.forEach((y, a) => { const v = [...w]; v[x.p] = w[x.p].map((q, k) => q * s[k * x.m + a]); down(y, v); });
    };
    down(this.root, this.w0);
  }
  steady(x, k) { return !!x.ok[k]; }
  evalHand(x, k) {
    const s = this.strat(x, true), now = this.versus(x, k, x.opp), eq = q => x.eq[q][k] / 250;
    const actions = x.acts.map((a, i) => ({ ...a, f: s[k * x.m + i], ev: x.ev[k * x.m + i] }));
    x.kids.forEach((y, i) => {                  // villain's reply to each bet or raise
      if (!y.kids) return; if (x.acts[i].id === "check") return;
      const r = this.strat(y, true), m = y.m; actions[i].folds = now.tot ? this.versus(x, k, x.opp.map((w, j) => w * r[j * m])).tot / now.tot : 0;
      actions[i].eqCalled = eq(x.acts[0].id === "check" ? i : 1);
    });
    return { actions, info: { win: now.win, eq: eq(0) } };
  }
  draws(x, k) {                                 // turn cards that make a straight or a flush
    const h = this.R[x.p][k], out = { straight: 0, flush: 0 }; if (catOf(h.r) >= 4) return out;
    for (let c = 0; c < 52; c++) { if (c === h.a || c === h.b || this.board.includes(c)) continue; const g = catOf(rank7([h.a, h.b, c, ...this.board])); if (g === 4) out.straight++; else if (g === 5 || g === 8) out.flush++; }
    return out;
  }
}

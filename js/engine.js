/* Hands, equities and preflop spots. Everything is in big blinds; EVs are shown relative to folding. */
const RANKS = "AKQJT98765432", SUITS = "shdc";
const CLS = window.PF.cls, POSN = { UTG1: "UTG+1", UTG2: "UTG+2" };
const pos = (n, i) => { const p = PF.pos[n][i]; return POSN[p] || p; };
const COMB = CLS.map(c => c.length === 2 ? 6 : c[2] === "s" ? 4 : 12);

const clsOf = (a, b) => {                       // cards 0..51, rank = c>>2 (0 = ace)
  if (a > b) [a, b] = [b, a];
  const ra = a >> 2, rb = b >> 2;
  return ra === rb || (a & 3) === (b & 3) ? ra * 13 + rb : rb * 13 + ra;
};
const HANDS = Array.from({ length: 169 }, () => []);
for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) HANDS[clsOf(a, b)].push([a, b]);

const N = 169, E = new Float64Array(N * N), W = new Float64Array(N * N), WA = new Float64Array(N);
{ let k = 0;
  for (let a = 0; a < N; a++) for (let b = a; b < N; b++) { const v = window.EQ[k++] / 1e4; E[a * N + b] = v; E[b * N + a] = 1 - v; }
  for (let a = 0; a < N; a++) for (let b = 0; b < N; b++) {
    let w = 0;
    for (const [x, y] of HANDS[a]) for (const [u, v] of HANDS[b]) if (x !== u && x !== v && y !== u && y !== v) w++;
    W[a * N + b] = w; WA[a] += w;
  } }

/* against a range q (0..1 per hand): how often villain has it, and hero's equity against it */
function versus(h, q) {
  let w = 0, e = 0;
  for (let b = 0; b < N; b++) { const x = W[h * N + b] * q[b]; w += x; e += x * E[h * N + b]; }
  return { p: w / WA[h], eq: w > 1e-9 ? e / w : 0 };
}
const rangePct = q => q.reduce((s, x, i) => s + x * COMB[i], 0) / 1326;
const frac = a => a.map(x => x / 100);

/* ---------- push / fold ---------- */
const pfSol = s => PF.sol[`${s.n}_${s.S}_${s.A}`];
function pfPot(s, i, j) {
  const last = s.n - 1, c = k => k === last ? 1 + s.A : k === last - 1 ? .5 : 0;
  const total = 1.5 + s.A, risk = j === last ? s.S - s.A : s.S;
  return { total, risk, pot: risk + s.S + total - c(i) - c(j), ci: c(i), cj: c(j) };
}
function pfEval(s, h) {
  const sol = pfSol(s);
  if (s.type === "open") {
    let nobody = 1, called = 0, sumPot = 0, sumEq = 0, evCall = 0; const last = s.n - 1;
    for (let j = s.i + 1; j <= last; j++) {
      const { pot, risk, ci } = pfPot(s, s.i, j), v = versus(h, frac(sol.call[`${s.i}-${j}`])), p = nobody * v.p;
      called += p; sumEq += p * v.eq; sumPot += p * pot; evCall += p * (v.eq * pot - (risk - ci)); nobody *= 1 - v.p;
    }
    const { total } = pfPot(s, s.i, last);
    return { actions: [{ id: "fold", ev: 0, f: 1 - sol.open[s.i][h] / 100 }, { id: "allin", ev: nobody * total + evCall, f: sol.open[s.i][h] / 100, size: s.S }],
      info: { nobody, called, eq: called ? sumEq / called : 0, dead: total, evCall, winPart: nobody * total } };
  }
  const { pot, cj } = pfPot(s, s.i, s.j), q = frac(sol.open[s.i]), v = versus(h, q);
  const last = s.j === s.n - 1, toCall = s.S - cj;
  const f = sol.call[`${s.i}-${s.j}`][h] / 100;
  return { actions: [{ id: "fold", ev: 0, f: 1 - f }, { id: "call", ev: v.eq * pot - toCall, f, size: last ? s.S - s.A : s.S }],
    info: { eq: v.eq, need: toCall / pot, toCall, pot, vr: rangePct(q) } };
}

/* ---------- deep-stack preflop model ---------- */
const preData = s => PRE[s.n][s.fam];
const GAMES = { cash: { S: 100, A: 0 }, mtt: { S: 40, A: 1 }, spin: { S: 25, A: 0 } }, preS = fam => GAMES[fam].S, preA = fam => GAMES[fam].A;
const FAMS = ["pf", "spin", "cash", "mtt", "flop", "turn", "river"], famOk = (fam, n) => fam === "spin" ? n < 4 : fam === "mtt" ? n !== 3 : true;
function preActs(s) {
  const d = preData(s);
  if (s.type === "open") return [{ id: "fold" }, { id: "raise", size: d.open[s.i].size }];
  const p = d.pair[`${s.i}-${s.j}`], jam4 = !p.vj;
  if (s.type === "vo") return [{ id: "fold" }, { id: "call", size: p.o }, { id: "raise", size: p.t }];
  if (s.type === "v3") return [{ id: "fold" }, { id: "call", size: p.t }, { id: jam4 ? "allin" : "raise", size: p.f }];
  if (s.type === "v4") return jam4 ? [{ id: "fold" }, { id: "call", size: p.f }] : [{ id: "fold" }, { id: "call", size: p.f }, { id: "allin", size: p.L }];
  return [{ id: "fold" }, { id: "call", size: p.L }];
}
const preNode = s => s.type === "open" ? preData(s).open[s.i] : preData(s).pair[`${s.i}-${s.j}`][s.type];
/* probability (0..1) that hero arrives at this decision with hand h */
function preReach(s, h) {
  if (s.type === "open" || s.type === "vo") return 1;
  const d = preData(s), p = d.pair[`${s.i}-${s.j}`];
  if (s.type === "v4") return p.vo.s[2][h] / 100;
  const o = d.open[s.i].s[1][h] / 100;
  return s.type === "v3" ? o : o * p.v3.s[2][h] / 100;
}
function preVillain(s) {                        // range hero is facing
  const d = preData(s), p = d.pair[`${s.i}-${s.j}`], o = d.open[s.i].s[1];
  if (s.type === "vo") return frac(o);
  if (s.type === "v3") return frac(p.vo.s[2]);
  if (s.type === "v4") return o.map((x, h) => x * p.v3.s[2][h] / 1e4);
  return p.vo.s[2].map((x, h) => x * p.v4.s[2][h] / 1e4);
}
function preEval(s, h) {
  const node = preNode(s), acts = preActs(s), base = node.ev[0][h];
  const actions = acts.map((a, k) => ({ ...a, f: node.s[k][h] / 100, ev: (node.ev[k][h] - base) / 100 })), info = {}, d = preData(s);
  if (s.type === "open") {
    let nobody = 1;
    for (let j = s.i + 1; j < s.n; j++) nobody *= versus(h, frac(d.pair[`${s.i}-${j}`].vo.s[0])).p;
    info.nobody = nobody; info.dead = 1.5 + preA(s.fam);
  } else {
    const p = d.pair[`${s.i}-${s.j}`], vr = preVillain(s), v = versus(h, vr);
    const mine = { vo: p.cj && s.j === s.n - 1 ? 1 : p.cj, v3: p.o, v4: p.t, vj: p.f }[s.type], size = { vo: p.o, v3: p.t, v4: p.f, vj: p.L }[s.type];
    info.eq = v.eq; info.vr = rangePct(vr); info.toCall = size - mine; info.pot = 2 * size + p.dead; if (s.fam === "cash" && size >= p.L) info.pot -= Math.min(info.pot * .05, 2); info.need = info.toCall / info.pot;
    info.ip = s.type === "vo" || s.type === "v4" ? !p.ip : p.ip; info.allin = size >= p.L;
    if (s.type === "vo") info.behind = s.n - 1 - s.j;
    // how often villain folds to hero's raise, weighted by the range hero is facing
    const reply = { vo: "v3", v3: "v4", v4: "vj" }[s.type];
    if (acts[2] && p[reply]) { const all = versus(h, vr).p, fo = versus(h, vr.map((x, b) => x * p[reply].s[0][b] / 100)).p; info.foldTo = all ? fo / all : 0; }
  }
  return { actions, info };
}

/* ---------- common ---------- */
const evalSpot = (s, h) => s.fam === "pf" ? pfEval(s, h) : preEval(s, h);
function stratGrid(s) {                         // per hand: list of [action id, freq]; null when hero never gets there
  if (s.fam === "pf") {
    const arr = s.type === "open" ? pfSol(s).open[s.i] : pfSol(s).call[`${s.i}-${s.j}`], id = s.type === "open" ? "allin" : "call";
    return arr.map(x => [["fold", 1 - x / 100], [id, x / 100]]);
  }
  const node = preNode(s), acts = preActs(s);
  return CLS.map((_, h) => preReach(s, h) < .02 ? null : acts.map((a, k) => [a.id, node.s[k][h] / 100]));
}
/* all decision points for a format */
function spotList(fam, n, S, A) {
  const out = [], base = { fam, n, S, A };
  for (let i = 0; i < n - 1; i++) out.push({ ...base, type: "open", i });
  for (const type of fam === "pf" ? ["call"] : fam === "cash" ? ["vo", "v3", "v4", "vj"] : ["vo", "v3", "v4"])
    for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) out.push({ ...base, type, i, j });
  return out;
}
const heroOf = s => s.type === "open" || s.type === "v3" || s.type === "vj" ? s.i : s.j;
/* hands of the same family (same high card and suitedness, or pairs) that keep playing, as runs: ["AKs-A8s", "A5s"] */
function familyRuns(s, h) {
  const c = CLS[h], g = stratGrid(s), runs = [];
  const fam = CLS.map((x, k) => k).filter(k => CLS[k].length === c.length && (c.length === 2 || (CLS[k][0] === c[0] && CLS[k][2] === c[2])));
  fam.sort((a, b) => RANKS.indexOf(CLS[a][1]) - RANKS.indexOf(CLS[b][1]));
  let run = null;
  for (const k of fam) { if (g[k] && 1 - g[k][0][1] >= .5) run ? run[1] = CLS[k] : runs.push(run = [CLS[k], CLS[k]]); else run = null; }
  return runs.map(([a, b]) => a === b ? a : `${a}-${b}`);
}

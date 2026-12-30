/* Views: drill, charts, live CFR, guide (the leak view is in stats.js) */
const $ = s => document.querySelector(s), esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem("gto." + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem("gto." + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const pick = a => a[Math.floor(Math.random() * a.length)];
const COLOR = { fold: "var(--fold)", check: "var(--check)", call: "var(--call)", raise: "var(--raise)", bet: "var(--raise)", allin: "var(--allin)" };
const FMTS = [[2, () => t("hu")], [3, () => "3-max"], [6, () => "6-max"], [9, () => "9-max"]];

L = store.get("lang", 0);
let view = "menu";
const F = Object.assign({ fam: "pf", n: 2, seat: "all", S: "all", A: "all", diff: 1, count: 25, timer: 0 }, store.get("filter", {})); delete F.focus; delete F.spot;
const C = { fam: "pf", n: 6, S: 10, A: 1, type: "open", key: "0", hand: 0 };
let missed = store.get("missed", []);
let cur = null, job = 0;

const opts = (list, v) => list.map(([k, n]) => `<option value="${k}"${String(k) === String(v) ? " selected" : ""}>${esc(n)}</option>`).join("");
const field = (id, label, list, v) => `<label>${label}<select id="${id}">${opts(list, v)}</select></label>`;
const stacks = n => PF.stacks.filter(S => PF.sol[`${n}_${S}_0`]);

function shell() {
  document.documentElement.lang = ["en", "fr", "en"][L];   // in Darija mode only the explanations change language
  $("#nav").innerHTML = ["drill", "stats", "charts", "live", "guide"].map(v => `<button data-v="${v}" aria-pressed="${v === view || (v === "drill" && (view === "menu" || view === "sum"))}">${t(v)}</button>`).join("");
  $("#lang").innerHTML = LANG_NAMES.map((n, i) => `<button data-l="${i}" aria-pressed="${i === L}">${n}</button>`).join("");
  $("#foot").innerHTML = `<span${rtl()}>${say(t("foot"))}</span>`;
  const dark = isDark(), b = $("#theme"); b.ariaLabel = b.title = t(dark ? "toLight" : "toDark");
  b.innerHTML = dark ? `<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="5"/><path d="M11 1h2v4h-2zM11 19h2v4h-2zM1 11h4v2H1zM19 11h4v2h-4zM4.9 3.5l2.8 2.8-1.4 1.4-2.8-2.8zM17.7 16.3l2.8 2.8-1.4 1.4-2.8-2.8zM19.1 3.5l1.4 1.4-2.8 2.8-1.4-1.4zM6.3 16.3l1.4 1.4-2.8 2.8-1.4-1.4z"/></svg>` : `<svg viewBox="0 0 24 24"><path d="M20.5 14.6A9 9 0 0 1 9.4 3.5a9 9 0 1 0 11.1 11.1z"/></svg>`;
}
const isDark = () => (document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light")) === "dark";
$("#theme").onclick = () => { const v = isDark() ? "light" : "dark"; document.documentElement.dataset.theme = v; store.set("theme", v); shell(); };
$("#nav").onclick = e => { const v = e.target.dataset.v; if (v) { view = v; render(); } };   // Drill opens the running session, or the menu when there is none
$(".brand").onclick = () => { view = "menu"; render(); scrollTo(0, 0); };
$("#lang").onclick = e => { const l = e.target.dataset.l; if (l !== undefined) { L = +l; store.set("lang", L); render(); } };
function render() {
  live.playing = false; shell();
  ({ menu: menuView, sum: sumView, drill: drillView, stats: statsView, charts: chartsView, live: liveView, guide: () => { $("#main").innerHTML = `<div class="sheet prose"${rtl()}>${bidi(GUIDE[L])}</div>`; } })[view]();
}

/* ---------- shared pieces ---------- */
/* Darija text runs right to left; every English term, number or formula in it is isolated so it keeps its own order */
const rtl = () => L ? "" : ` lang="ary" dir="rtl"`;
const LATIN = /<[^>]+>|&#?\w+;|[+\-\u2212(]*[A-Za-z0-9](?:(?:[A-Za-z0-9()+\-\u2212%=\/, ]|\.(?=[A-Za-z0-9]))*[A-Za-z0-9)%+])?/g;   // a full stop followed by a space ends the run
const bidi = html => L ? html : html.replace(LATIN, m => {
  if (m[0] === "<" || m[0] === "&") return m;
  let a = "", z = "";   // a bracket whose partner sits in the Arabic text stays outside
  while (m[0] === "(" && m.split("(").length > m.split(")").length) { a += "("; m = m.slice(1); }
  while (m.endsWith(")") && m.split(")").length > m.split("(").length) { z += ")"; m = m.slice(0, -1); }
  return `${a}<bdi dir="ltr"${m.length < 14 ? ` class="nb"` : ""}>${m}</bdi>${z}`;   // short terms and ranges such as AA-22 stay on one line
});
const say = s => bidi(esc(s));
const cardHtml = c => `<span class="card ${SUITS[c & 3]}"><b>${RANKS[c >> 2].replace("T", "10")}</b><i>${"♠♥♦♣"[c & 3]}\uFE0E</i></span>`;
const cardsHtml = cs => `<div class="cards">${cs.map(cardHtml).join("")}</div>`;
function evTable(actions, chosen, note) {
  const top = Math.max(...actions.map(a => a.ev));
  return `<table class="evs"><thead><tr><th>${t("action")}</th><th colspan="2">${t("freq")}</th><th class="n">${t("ev")}</th></tr></thead><tbody>` +
    actions.map((a, i) => `<tr class="${a.ev === top ? "best" : ""}"><td>${actName(a)}${i === chosen ? ` (${t("you")})` : ""}</td><td><div class="meter"><i style="width:${a.f * 100}%;background:${COLOR[a.id]}"></i></div></td><td class="n">${pc(a.f)}</td><td class="n">${sg(a.ev)}</td></tr>`).join("") +
    `</tbody></table><p class="mute small"${rtl()}>${say(t(note))}</p>`;
}
const whyHtml = list => `<ul class="why"${rtl()}>${list.map(([a, b]) => `<li><b>${say(a)}</b><span>${say(b)}</span></li>`).join("")}</ul>`;
function gridHtml(g, sel) {
  return `<div class="grid">${CLS.map((c, h) => {
    if (!g[h]) return `<button class="na${h === sel ? " sel" : ""}" data-h="${h}">${c}</button>`;
    let at = 0; const stops = [...g[h]].reverse().filter(x => x[1] > 0).map(([id, f]) => { const s = `${id === "fold" ? "var(--tint)" : COLOR[id]} ${at}% ${at + f * 100}%`; at += f * 100; return s; });
    return `<button class="${g[h][0][0] === "fold" && g[h][0][1] > .5 ? "lite" : ""}${h === sel ? " sel" : ""}" data-h="${h}" style="background:linear-gradient(90deg,${stops.join(",")})">${c}</button>`;
  }).join("")}</div>`;
}
const legend = ids => `<div class="key">${ids.map(([id, n]) => `<span><i style="background:${id === "fold" ? "var(--tint)" : COLOR[id]}"></i>${n}</span>`).join("")}</div>`;
function lineSvg(series, yMax, yFmt, xLabel) {
  const w = 520, h = 170, l = 46, b = 28, n = Math.max(2, ...series.map(s => s.pts.length ? s.pts[s.pts.length - 1][0] : 0));
  const X = x => l + (w - l - 10) * x / n, Y = y => 8 + (h - b - 8) * (1 - Math.min(y, yMax) / yMax);
  return `<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(xLabel)}">` + [0, .5, 1].map(k => `<line x1="${l}" x2="${w - 10}" y1="${Y(k * yMax)}" y2="${Y(k * yMax)}" stroke="var(--line)"/><text x="${l - 6}" y="${Y(k * yMax) + 4}" text-anchor="end">${yFmt(k * yMax)}</text>`).join("") +
    series.map(s => `<polyline fill="none" stroke="${s.color}" stroke-width="${s.w || 2.5}" points="${s.pts.map(([x, y]) => X(x).toFixed(1) + "," + Y(y).toFixed(1)).join(" ")}"/>`).join("") +
    `<text x="${l}" y="${h - 8}">0</text><text x="${w - 10}" y="${h - 8}" text-anchor="end">${n} ${t("iter")}</text></svg>`;
}

/* poker table: seats = [{name, bet, cls}] with the hero and the hero's cards at the bottom */
function tableHtml(seats, hero, mid, cards, board) {
  const n = seats.length, busy = k => { const s = n && seats[(k + n) % n]; return s ? (s.bet ? 2 : 0) + !s.cls.includes("out") : 0; }, left = busy(hero + 1) < busy(hero - 1);   // hero's bet goes on the emptier side
  return `<div class="table"><div class="mid${board ? " board" : ""}">${mid}</div>${seats.map((s, i) => {
    const a = Math.PI / 2 + (i - hero) * 2 * Math.PI / n, x = Math.cos(a), y = Math.sin(a), at = (r, q) => `left:${50 + r * x}%;top:${50 + q * y}%`;
    const me = i === hero, own = me ? `<div class="hold${cur && cur.chosen === undefined ? " deal" : ""}">${cardsHtml(cards)}</div>` : s.cls.includes("out") ? "" : `<div class="back"><i></i><i></i></div>`;
    const dealer = s.name === "BTN" || (n === 2 && s.name === "SB") ? ` <i class="btnd" title="Dealer">D</i>` : "";   // inside the plate, so it never covers cards or chips
    return `<div class="seat ${s.cls}" style="${at(50, 50)}">${own}<b>${s.name}${dealer}</b>${s.stack}</div>` + (s.bet ? `<div class="chip${me ? left ? " mine left" : " mine" : ""}" style="${me ? `top:${n === 6 ? 63 : 79}%;--up:${n > 6 ? 1 : 0}` : board && y < .3 && n > 2 ? `left:${Math.abs(x) < .5 ? 50 : 50 + 30 * x}%;top:${16 + 5 * y}%` : y > .3 ? n === 6 ? at(31, 10) : at(39, 17) : n === 6 ? at(40, 30) : at(33, 29)}">${chipStack(s.bet)}${nb(s.bet)}</div>` : "");
  }).join("")}</div>`;
}

/* ---------- drill ---------- */
/* settings of the start menu (menu.js). seat: hero's seat, S and A: push/fold stack and ante, diff: 0 easy, 1 normal, 2 hard, count: hands per session (0 = no limit), timer: seconds per decision */
const seatsOf = (fam, n) => {
  if (!["flop", "turn", "river"].includes(fam)) return Array.from({ length: n }, (_, i) => i);
  return Array.from({ length: n }, (_, i) => i).filter(i => i === n - 1 || (fam === "flop" ? FLOPS.some(x => +x[0] === n && x[1] === "abcdefgh"[i]) : i >= n - 5));   // after the flop: an opener against the big blind
};
const stackList = n => n === "all" ? stacks(9) : stacks(n), famFits = () => F.n === "all" || F.fam === "all" || famOk(F.fam, F.n);
function fixFilter() {
  if (!famFits()) F.fam = F.fam === "mtt" ? "spin" : "mtt";   // 40bb tournaments have no 3-max, Spin & Go has no 6-max or 9-max
  if (F.n === "all" || (F.seat !== "all" && !seatsOf(F.fam, F.n).includes(F.seat))) F.seat = "all";
  if (F.fam !== "pf") F.S = F.A = "all"; else if (F.S !== "all" && !stackList(F.n).includes(F.S)) F.S = "all";
}
/* does this decision match the chosen difficulty? what counts is how much the cheapest wrong answer costs */
function fits(actions, fam, pot = 0) {
  if (F.diff === 1) { const ev = actions.map(a => a.ev).sort((a, b) => b - a); return ev[0] - ev[1] < (pot ? pot * .25 : fam === "pf" ? .8 : 1.2) || Math.random() < .12; }
  const wrong = actions.map((_, i) => grade(actions, i, pot).loss).filter(x => x > 0); if (!wrong.length) return false;
  const min = Math.min(...wrong); return F.diff ? min < (pot ? pot * .08 : fam === "pf" ? .3 : .35) : min >= (pot ? pot * .12 : fam === "pf" ? .5 : .6);
}
function drillView() {
  if (!session || session.over) { view = "menu"; return render(); }
  $("#main").innerHTML = `<div class="top"><div class="setup"><b>${describe()}</b><button id="toMenu">${t("change")}</button></div><div class="score" id="score"></div></div>
    <div class="cols solo" id="cols"><section class="stage" id="q"></section><section id="a" aria-live="polite"></section></div>`;
  $("#toMenu").onclick = () => { view = "menu"; render(); };
  score(); if (cur && cur.ready) showHand(); else newHand();
}
function score() {
  const s = session;
  $("#score").innerHTML = `<span>${t("hands")}<b>${s.n}${F.count ? `<small>/${F.count}</small>` : ""}</b></span><span>${t("right")}<b>${s.n ? Math.round(s.ok / s.n * 100) + "%" : "-"}</b></span><span>${t("lost")}<b>${s.lost.toFixed(2)}bb</b></span>${s.n ? `<button id="finish">${t("finish")}</button>` : ""}`;
  if (s.n) $("#finish").onclick = endSession;
}
function deal(cls, dead = []) { return pick(HANDS[cls].filter(([a, b]) => !dead.includes(a) && !dead.includes(b))); }

function newHand() {
  if (F.count && session.n >= F.count) return endSession();
  const id = ++job, seat = F.seat, fam = F.fam === "all" ? pick(FAMS.filter(k => F.n === "all" || (famOk(k, F.n) && (seat === "all" || seatsOf(k, F.n).includes(seat))))) : F.fam, n = F.n === "all" ? pick([2, 3, 6, 9].filter(k => famOk(fam, k))) : F.n;
  cur = null; if (narrow() && scrollY > 300) scrollTo(0, 0);
  if (fam === "turn") return turnHand(F.n === "all" ? ([turnNow, turnNext].find(usable) || { n }).n : n, id);
  if (fam === "river") return riverHand(n, id);
  if (fam === "flop") return flopHand(n, id);
  // now and then bring back a hand that was answered wrong
  const old = missed.filter(m => m.s.fam === fam && m.s.n === n);
  if (old.length && seat === "all" && !F.spot && F.S === "all" && F.A === "all" && F.diff === 1 && Math.random() < .2) { const m = pick(old); return start(m.s, m.h); }
  const A = fam === "pf" ? F.A === "all" ? pick([0, 1]) : F.A : preA(fam), S = fam === "pf" ? F.S === "all" ? pick(stacks(n)) : F.S : preS(fam), every = spotList(fam, n, S, A), list = every.filter(s => (!F.spot || s.type === F.spot) && (seat === "all" || heroOf(s) === seat));
  let last = null;
  for (let tries = 0; tries < 400; tries++) {
    const type = pick([...new Set(list.map(s => s.type))]), s = pick(list.filter(x => x.type === type));
    let h; for (let k = 0, r = Math.random() * 1326; k < 169; k++) { r -= COMB[k]; if (r < 0) { h = k; break; } }
    if (h === undefined || (fam !== "pf" && (preReach(s, h) < .15))) continue;
    last = [s, h]; if (fits(evalSpot(s, h).actions, fam)) return start(s, h);   // normal keeps mostly close decisions: obvious hands teach little
  }
  start(...(last || [list[0], 0]));
}
function start(s, h) { cur = { s, h, cards: deal(h), res: evalSpot(s, h), ready: true }; showHand(); }

function seatsFor(s) {
  const hero = heroOf(s), v = hero === s.i ? s.j : s.i, S = s.S, A = s.fam === "pf" ? s.A : preA(s.fam), p = s.fam === "pf" || s.type === "open" ? null : preData(s).pair[`${s.i}-${s.j}`];
  const bets = {}; bets[s.n - 2] = .5; bets[s.n - 1] = 1;
  if (s.type === "call") bets[s.i] = S; else if (p) { bets[s.i] = s.type === "vj" || s.type === "v4" ? p.f : p.o; if (s.type === "v3" || s.type === "v4") bets[s.j] = p.t; if (s.type === "vj") bets[s.j] = p.L; }
  const live = k => k === hero || k === v || (s.type === "open" ? k > s.i : k > s.j && (s.type === "call" || s.type === "vo"));
  const pot = Object.values(bets).reduce((a, b) => a + b, 0) + A;
  return { hero, pot, seats: Array.from({ length: s.n }, (_, k) => { const b = Math.min(bets[k] || 0, S); return { name: pos(s.n, k), bet: b, stack: nb(S - b - (k === s.n - 1 ? Math.min(A, S - b) : 0)) + "bb", cls: (live(k) ? "" : "out ") + (k === hero ? "hero " : "") + (k === v && s.type !== "open" ? "act" : "") }; }) };
}
function situation(s) {
  if (s.type === "open") return t(s.n === 2 ? "s_openHU" : "s_open");
  const v = pos(s.n, heroOf(s) === s.i ? s.j : s.i);
  if (s.type === "call") return t("s_push", v, s.S);
  const p = preData(s).pair[`${s.i}-${s.j}`];
  return t("s_" + s.type, v, nb({ vo: p.o, v3: p.t, v4: p.f, vj: p.L }[s.type]));
}
function showHand() {
  if (cur.river) return showRiver();
  const { s, cards, res } = cur, tb = seatsFor(s);
  const mid = `<div class="pot">${t("pot")} ${nb(tb.pot)}bb</div><div>${s.S}bb${tb.pot && s.A ? " · " + t("bbante") : ""}</div>`;
  ask(tableHtml(tb.seats, tb.hero, mid, cards), situation(s), pos(s.n, tb.hero), res.actions);
  if (cur.chosen === undefined) waiting(); else reveal();
}
const solo = on => $("#cols").classList.toggle("solo", on), narrow = () => innerWidth <= 900;
function ask(table, line, who, actions) {
  $("#q").innerHTML = `${table}<p class="ask"${rtl()}>${say(line)} <b>${say(t("yourTurn", who))}</b></p>${F.timer && cur.chosen === undefined ? `<div class="clock" id="clock"><i></i><b></b></div>` : ""}
    <div class="acts">${actions.map((a, i) => `<button class="a-${a.id}${cur.chosen === i ? " mine" : ""}" data-k="${i}"${cur.chosen !== undefined ? " disabled" : ""}><kbd>${i + 1}</kbd>${actName(a)}</button>`).join("")}</div>`;
  $("#q .acts").onclick = e => { const b = e.target.closest("button"); if (b) answer(+b.dataset.k); }; drawClock();
}
const NEXT = () => `<button class="next">${F.count && session.n >= F.count ? t("results") : matchMedia("(hover:none)").matches ? t("next").replace(/ \(.*/, "") : t("next")}</button>`;   // under the table on wide screens, under the analysis on phones
$("#main").addEventListener("click", e => { if (e.target.closest(".next")) newHand(); });
function waiting() { solo(true); $("#a").innerHTML = `<p class="small"${rtl()}>${say(t("waitText"))}</p>`; }
function answer(k, late) {
  if (!cur || !cur.ready || cur.chosen !== undefined || !cur.res.actions[k]) return;
  cur.chosen = k; const g = grade(cur.res.actions, k, cur.river ? cur.rv.pot : 0); if (late) cur.late = true; else record(k, g);   // running out of time is not a leak
  note(k, g, late);
  if (!cur.river) {
    const same = m => JSON.stringify(m) === JSON.stringify({ s: cur.s, h: cur.h });
    missed = missed.filter(m => !same(m)); if (!g.ok) missed.push({ s: cur.s, h: cur.h }); missed = missed.slice(-60); store.set("missed", missed);
  }
  score(); showHand();
  if (narrow()) $("#a").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
function reveal() {
  const { res, chosen } = cur, g = grade(res.actions, chosen, cur.river ? cur.rv.pot : 0), rel = res.actions[0].id === "check" ? "relCheck" : "relFold";
  const why = cur.river ? (cur.rv.street ? whyTurn : whyRiver)(cur.rv, cur.x, cur.k, res, chosen) : whyPreflop(cur.s, cur.h, res, chosen);
  const [, regret] = why.shift(); solo(false); if (cur.river) why.push(whyRange(cur.rv, cur.x));
  $("#a").innerHTML = `<div class="verdict ${g.ok ? "good" : g.kind === "small" ? "warn" : "bad"}"><strong>${t(g.kind)}${g.ok ? "" : `: ${sg(-g.loss)}bb`}</strong>${cur.late ? `<p${rtl()}>${say(t("lateTxt", actName(res.actions[chosen])))}</p>` : ""}<p${rtl()}>${say(regret)}</p></div>${evTable(res.actions, chosen, rel)}${whyHtml(why)}
    ${cur.rv?.gap !== undefined ? `<p class="mute small" style="margin-top:18px"${rtl()}>${say(t("flopGap", (cur.rv.gap * 100).toFixed(2) + "%", cur.rv.t))}</p>` : cur.river ? `<h2 style="margin-top:20px">${t("conv")}</h2><p class="mute small">${t("expl")}</p>${lineSvg([{ pts: cur.hist, color: "var(--accent)" }], Math.max(...cur.hist.map(p => p[1])), v => v.toFixed(1), t("expl"))}` : `<div style="margin-top:18px">${gridHtml(stratGrid(cur.s), cur.h)}</div>${legend(res.actions.map(a => [a.id, actName(a)]))}`}
    ${NEXT()}`;
  $("#q").insertAdjacentHTML("beforeend", NEXT());
  const g2 = $("#a .grid"); if (g2) g2.onclick = e => { const h = e.target.dataset.h; if (h !== undefined) { Object.assign(C, cur.s, { key: keyOf(cur.s), hand: +h }); view = "charts"; render(); } };
}

/* ---------- flop, turn and river ---------- */
let solved = null, turnNow = null, turnNext = null;
/* a cash pot against the big blind, with ranges from the preflop model; `cards` = board size */
function postflopSpot(n, cards, seat = "all") {
  const d = PRE[n].cash, last = n - 1, i = n === 2 ? 0 : seat !== "all" && seat !== last ? seat : pick([n - 5, n - 4, n - 3, n - 3, n - 2].filter(k => k >= 0)), p = d.pair[`${i}-${last}`], o = d.open[i].s[1], three = Math.random() < .3;
  const opener = three ? o.map((x, h) => x * p.v3.s[1][h] / 1e4) : frac(o), bb = frac(p.vo.s[three ? 2 : 1]), put = three ? p.t : p.o;
  const deck = Array.from({ length: 52 }, (_, c) => c); for (let k = 0; k < cards; k++) { const j = k + Math.floor(Math.random() * (52 - k)); [deck[k], deck[j]] = [deck[j], deck[k]]; }
  return { info: { n, i, three, used: 0, hist: [], seat: p.ip ? [last, i] : [i, last] }, args: [deck.slice(0, cards), p.ip ? [bb, opener] : [opener, bb], 2 * put + p.dead, 100 - put] };
}
const failed = err => { console.error(err); solo(true); $("#a").innerHTML = `<p${rtl()}>${say(t("err"))}</p>${NEXT()}`; };

/* the board on an empty table, with progress towards the stopping point (gap in % of the pot) */
function solving(board, it, e, goal, note = "") {
  solo(true); const done = Math.min(1, Math.max(.03, Math.log(30 / e) / Math.log(30 / goal)));
  $("#q").innerHTML = tableHtml([], 0, cardsHtml(board), [], true); $("#a").innerHTML = `<div class="load"><i style="width:${Math.round(done * 100)}%"></i></div><p${rtl()}>${say(t("solving", it, e.toFixed(1) + "%"))}</p>${note && `<p class="small"${rtl()}>${say(note)}</p>`}`;
}
/* turn boards take 10-20 seconds, so the next one is solved in the background while you answer this one */
const usable = S => S && !S.err && S.used < 4;
function makeTurn(n) {
  const { info, args } = postflopSpot(n, 4, F.seat), rv = new TurnSpot(...args), S = { ...info, rv, key: n + "|" + F.seat };
  S.cancel = solveTurn({ board: rv.board, hands: rv.R.map(h => h.map(({ a, b, w }) => ({ a, b, w }))), pot: rv.pot, stack: rv.stack, goal: .001, max: 300 }, m => {
    if (m.error) S.err = m.error; else if (m.early) rv.early = rv.twin(m.early); else if (m.done) { rv.load(m.done); S.ready = true; } else S.hist.push([m.t, m.gap * 100]);
    if (S.on) S.on();
  });
  return S;
}
function turnHand(n, id) {
  const key = n + "|" + F.seat;
  if (!usable(turnNow) || turnNow.key !== key) {
    if (turnNow) turnNow.cancel();
    if (usable(turnNext) && turnNext.key === key) turnNow = turnNext; else { if (turnNext) turnNext.cancel(); turnNow = makeTurn(n); }
    turnNext = null;
  }
  const S = turnNow;
  S.on = () => {
    if (id !== job || view !== "drill") return;
    if (S.err) return failed(S.err);
    if (S.ready) { S.on = null; askRiver(S); if (!turnNext) turnNext = makeTurn(n); return; }
    const [it, e] = S.hist[S.hist.length - 1] || [0, 100];
    solving(S.rv.board, it, e, .1, t("turnWait"));
  };
  S.on();
}
/* flops are solved in advance: pick a stored board, and fetch the next one while this one is played */
let flopNow = null, flopNext = null, flopSeen = [];
function getFlop(n) {
  const mine = "abcdefgh"[F.seat], ids = FLOPS.filter(x => +x[0] === n && (F.seat === "all" || F.seat === n - 1 || x[1] === mine)), fresh = ids.filter(x => !flopSeen.includes(x)), id = pick(fresh.length ? fresh : ids);
  flopSeen = [...flopSeen, id].slice(-Math.floor(FLOPS.length / 2));
  return { key: n + "|" + F.seat, wait: loadFlop(id).then(d => { const last = n - 1; return { n, key: n + "|" + F.seat, i: d.i, three: d.three, used: 0, seat: d.ip ? [last, d.i] : [d.i, last], rv: new FlopSpot(d) }; }) };
}
function flopHand(n, id) {
  const key = n + "|" + F.seat; if (flopNow && flopNow.key === key && flopNow.used < 4) return askRiver(flopNow);
  const next = flopNext && flopNext.key === key ? flopNext : getFlop(n); flopNext = null;
  const slow = setTimeout(() => { if (id === job && view === "drill") { solo(true); $("#q").innerHTML = tableHtml([], 0, "", [], true); $("#a").innerHTML = `<p${rtl()}>${say(t("loading"))}</p>`; } }, 150);
  next.wait.then(S => { clearTimeout(slow); if (id !== job || view !== "drill") return; flopNow = S; askRiver(S); flopNext = getFlop(n); flopNext.wait.catch(() => { flopNext = null; }); })
    .catch(err => { clearTimeout(slow); if (id === job && view === "drill") failed(err); });
}
function riverHand(n, id) {
  const key = n + "|" + F.seat; if (solved && solved.key === key && solved.used < 4) return askRiver(solved);
  const { info, args } = postflopSpot(n, 5, F.seat), board = args[0], rv = new River(...args), S = { ...info, rv, key };
  const step = () => {
    if (id !== job || view !== "drill") return;
    try {
      rv.iterate(20); const e = rv.exploitability() * 100; S.hist.push([rv.t, e]);
      if (e < .1 || rv.t >= 600) { rv.finish(); solved = S; return askRiver(S); }
      solving(board, rv.t, e, .1);
      setTimeout(step, 0);
    } catch (err) { failed(err); }
  };
  solving(board, 0, 100, .1); setTimeout(step, 0);
}
/* describe how play reached node x */
function pathTo(rv, x) {
  const go = (y, path) => { if (y === x) return path; if (!y.kids) return null; for (let a = 0; a < y.m; a++) { const r = go(y.kids[a], [...path, { p: y.p, a: y.acts[a] }]); if (r) return r; } return null; };
  return go(rv.root, []);
}
function askRiver(S) {
  const rv = S.rv; S.used++;
  // nodes the opponent really reaches, then a hand hero really holds there
  const nodes = rv.nodes.filter(x => { const w = rv.reach(x); return w.reduce((a, b) => a + b, 0) / rv.w0[x.p].reduce((a, b) => a + b, 0) * x.opp.reduce((a, b) => a + b, 0) / rv.w0[1 - x.p].reduce((a, b) => a + b, 0) > (rv.street ? .03 : .01); });
  if (F.seat !== "all" || F.spot) {             // only the chosen seat, or one kind of decision
    const kind = x => x.acts[0].id === "check" ? "first" : rv.nodes.some(y => y.p === x.p && y.kids?.some((z, a) => z.kids?.includes(x) && ["bet", "raise", "allin"].includes(y.acts[a].id))) ? "raise" : "bet";
    const only = (rv.street === "flop" ? rv.nodes : nodes).filter(x => (!F.spot || kind(x) === F.spot) && (F.seat === "all" || S.seat[x.p] === F.seat)); if (only.length) nodes.splice(0, nodes.length, ...only);
  }
  let best = null;
  for (let q = 0; q < 60; q++) {
    const x = pick(nodes), w = rv.reach(x); let r = Math.random() * w.reduce((a, b) => a + b, 0), k = 0; while (k < w.length - 1 && (r -= w[k]) > 0) k++;
    const path = pathTo(rv, x), own = path.filter(z => z.p === x.p).pop(); x.invested = own && own.a.size || 0;
    const res = rv.evalHand(x, k), ok = !rv.steady || rv.steady(x, k, res.actions);
    if (ok || !best) best = { x, k, res, path };
    if (ok && fits(res.actions, "", rv.pot)) { best = { x, k, res, path }; break; }
  }
  const h = rv.R[best.x.p][best.k];
  cur = { river: true, rv, n: S.n, hist: S.hist, S, ...best, cards: [h.a, h.b], ready: true }; showRiver();
}
function showRiver() {
  const { rv, x, S, path, cards, res } = cur, hero = S.seat[x.p], vil = S.seat[1 - x.p], n = S.n, V = pos(n, vil), bets = {};
  for (const z of path) if (z.a.size) bets[S.seat[z.p]] = z.a.size;
  const lastV = path.filter(z => z.p !== x.p).pop(), own = path.filter(z => z.p === x.p && z.a.size).length;
  const st = { flop: "f", turn: "t" }[rv.street] || "r", line = [t(S.three ? "r_3b" : "r_srp", pos(n, S.i), pos(n, n - 1)), st === "f" ? "" : t(st + "_line")].join(" ") + " " + (!lastV ? t(st + "_first") : !lastV.a.size ? t("r_checked", V) : t(own ? "r_raise" : "r_bet", V, nb(lastV.a.size)));
  const seats = Array.from({ length: n }, (_, k) => { const on = k === hero || k === vil; return { name: pos(n, k), bet: bets[k], stack: on ? nb(rv.stack - (bets[k] || 0)) + "bb" : "", cls: (on ? "" : "out ") + (k === hero ? "hero " : "") + (k === vil && bets[k] ? "act" : "") }; });
  ask(tableHtml(seats, hero, `${cardsHtml(rv.board)}<div class="pot">${t("pot")} ${nb(rv.pot + Object.values(bets).reduce((a, b) => a + b, 0))}bb</div>`, cards, true), line, pos(n, hero), res.actions);
  if (cur.chosen === undefined) waiting(); else reveal();
}

/* ---------- charts ---------- */
const keyOf = s => s.type === "open" ? String(s.i) : `${s.i}-${s.j}`;
function chartsView() {
  if (!famOk(C.fam, C.n)) C.fam = C.fam === "mtt" ? "spin" : "mtt";
  if (C.fam !== "pf") { C.S = preS(C.fam); C.A = preA(C.fam); } else if (!stacks(C.n).includes(C.S)) C.S = 10;
  const list = spotList(C.fam, C.n, C.S, C.A), types = [...new Set(list.map(s => s.type))]; if (!types.includes(C.type)) C.type = "open";
  const same = list.filter(s => s.type === C.type), s = same.find(x => keyOf(x) === C.key) || same[same.length - 1]; C.key = keyOf(s);
  const name = x => x.type === "open" ? pos(x.n, x.i) : `${pos(x.n, heroOf(x))} ${t("vs")} ${pos(x.n, heroOf(x) === x.i ? x.j : x.i)}`;
  const g = stratGrid(s), h = C.hand; let w = 0, pl = 0;
  g.forEach((x, k) => { if (x) { const r = COMB[k] * (s.fam === "pf" ? 1 : preReach(s, k)); w += r; pl += r * (1 - x[0][1]); } });
  const res = g[h] ? evalSpot(s, h) : null, acts = res ? res.actions : evalSpot(s, g.findIndex(x => x)).actions;
  $("#main").innerHTML = `<div class="bar">${field("fam", t("family"), ["pf", "spin", "cash", "mtt"].filter(k => famOk(k, C.n)).map(k => [k, t(k)]), C.fam)}${field("n", t("format"), FMTS.map(([n, f]) => [n, f()]), C.n)}
    ${C.fam === "pf" ? field("S", t("stack"), stacks(C.n).map(x => [x, x + "bb"]), C.S) + field("A", t("ante"), [[0, t("noante")], [1, t("bbante")]], C.A) : ""}
    ${field("type", t("stage"), types.map(k => [k, k === "open" ? t("opens") : t("d_" + k)]), C.type)}${field("key", t("spot"), same.map(x => [keyOf(x), name(x)]), C.key)}</div>
    <div class="cols"><section class="sheet">${gridHtml(g, h)}${legend(acts.map(a => [a.id, actName(a)]))}<p class="mute small" style="margin:10px 0 0"${rtl()}>${say(t("plays", pc(pl / w)))}</p></section>
    <section class="sheet"><h1>${CLS[h]}, ${name(s)}</h1><p class="mute small"${rtl()}>${say(t("chartHelp"))}</p>${res ? evTable(res.actions, -1, "relFold") + whyHtml(whyPreflop(s, h, res)) : `<p${rtl()}>${say(t("notReached"))}</p>`}</section></div>`;
  for (const k of ["fam", "n", "S", "A", "type", "key"]) { const el = $("#" + k); if (el) el.onchange = () => { C[k] = ["n", "S", "A"].includes(k) ? +el.value : el.value; chartsView(); $("#" + k)?.focus(); }; }
  $("#main .grid").onclick = e => { const v = e.target.dataset.h; if (v !== undefined) { C.hand = +v; chartsView(); $(`#main .grid [data-h="${v}"]`).focus({ preventScroll: true }); } };
}

/* ---------- live CFR on heads-up push/fold ---------- */
const live = { S: 10, side: 0, hand: CLS.indexOf("K6o"), playing: false };
function liveReset() { const z = () => new Float64Array(N); Object.assign(live, { t: 0, reg: [[z(), z()], [z(), z()]], sum: [z(), z()], den: [z(), z()], ev: [z(), z()], hist: [0, 1].map(() => []) }); }
const liveStrat = (p, h) => { const [f, g] = live.reg[p], s = f[h] + g[h]; return s > 0 ? g[h] / s : .5; };
const liveAvg = (p, h) => live.den[p][h] > 0 ? live.sum[p][h] / live.den[p][h] : .5;
function liveEv(p, q) {                          // [EV of push/call, EV of fold, weight] per hand against villain strategy q
  const S = live.S, go = new Float64Array(N), wt = new Float64Array(N);
  for (let a = 0; a < N; a++) {
    let w = 0, e = 0; for (let b = 0; b < N; b++) { const x = W[a * N + b] * q[b]; w += x; e += x * E[a * N + b]; }
    go[a] = p === 0 ? ((WA[a] - w) + e * 2 * S - w * S) / WA[a] : w > 0 ? e / w * 2 * S - S : 0; wt[a] = p === 0 ? 1 : w / WA[a];
  }
  return [go, p === 0 ? -.5 : -1, wt];
}
function liveStep() {
  live.t++;
  for (const p of [0, 1]) {
    const q = Float64Array.from({ length: N }, (_, h) => liveStrat(1 - p, h)), [go, fold, wt] = liveEv(p, q); live.ev[p] = go;
    for (let h = 0; h < N; h++) {
      const x = liveStrat(p, h), v = x * go[h] + (1 - x) * fold;
      live.sum[p][h] += live.t * x * (wt[h] ? 1 : 0); live.den[p][h] += live.t * (wt[h] ? 1 : 0);
      live.reg[p][1][h] = Math.max(0, live.reg[p][1][h] + wt[h] * (go[h] - v)); live.reg[p][0][h] = Math.max(0, live.reg[p][0][h] + wt[h] * (fold - v));
    }
    live.hist[p].push(Float32Array.from({ length: 2 * N }, (_, k) => k < N ? liveAvg(p, k) : liveStrat(p, k - N)));
  }
}
function liveGap() {
  let g = 0;
  for (const p of [0, 1]) { const [go, fold, wt] = liveEv(p, Float64Array.from({ length: N }, (_, h) => liveAvg(1 - p, h))); for (let h = 0; h < N; h++) { const x = liveAvg(p, h); g += COMB[h] / 1326 * wt[h] * (Math.max(go[h], fold) - x * go[h] - (1 - x) * fold); } }
  return g / 2;
}
function liveView() {
  if (!live.reg) liveReset();
  $("#main").innerHTML = `<h1>${t("liveT")}</h1><p class="intro"${rtl()}>${say(t("liveP"))}</p><div class="bar">${field("lS", t("stack"), [5, 8, 10, 12, 15, 20].map(x => [x, x + "bb"]), live.S)}${field("lp", t("side"), [[0, "SB (push)"], [1, "BB (call)"]], live.side)}
    <button id="l1">+1</button><button id="l10">+10</button><button id="lgo"></button><button id="lr">${t("restart")}</button></div><div class="cols"><section class="sheet" id="lg"></section><section class="sheet" id="lh"></section></div>`;
  $("#lS").onchange = e => { live.S = +e.target.value; live.playing = false; liveReset(); drawLive(); };
  $("#lp").onchange = e => { live.side = +e.target.value; drawLive(); };
  $("#l1").onclick = () => { liveStep(); drawLive(); }; $("#l10").onclick = () => { for (let k = 0; k < 10; k++) liveStep(); drawLive(); };
  $("#lr").onclick = () => { live.playing = false; liveReset(); drawLive(); };
  $("#lgo").onclick = () => { live.playing = !live.playing; if (live.playing) tick(); drawLive(); };
  $("#lg").onclick = e => { const h = e.target.dataset.h; if (h !== undefined) { live.hand = +h; drawLive(); } };
  drawLive();
}
function tick() { if (!live.playing || view !== "live") return; if (live.t >= 1000) { live.playing = false; return drawLive(); } liveStep(); drawLive(); setTimeout(tick, live.t < 30 ? 180 : 40); }
function drawLive() {
  const p = live.side, h = live.hand, act = p ? "Call" : "Push", id = p ? "call" : "allin";
  $("#lgo").textContent = t(live.playing ? "pause" : "play");
  $("#lg").innerHTML = gridHtml(CLS.map((_, k) => [["fold", 1 - liveAvg(p, k)], [id, liveAvg(p, k)]]), h) + legend([["fold", "Fold"], [id, act]]) + `<p class="small" style="margin:10px 0 0"${rtl()}>${say(t("gapNow", live.t, liveGap().toFixed(4)))}</p>`;
  const H = live.hist[p];
  $("#lh").innerHTML = `<h2>${t("curT", CLS[h])}</h2>${lineSvg([{ pts: H.map((x, k) => [k + 1, x[N + h]]), color: "var(--fold)", w: 1.5 }, { pts: H.map((x, k) => [k + 1, x[h]]), color: p ? "var(--call)" : "var(--allin)" }], 1, v => Math.round(v * 100) + "%", CLS[h])}` +
    (live.t ? `<ol class="steps"${rtl()}><li>${say(t("l1", act, sg(live.ev[p][h]), sg(p ? -1 : -.5)))}</li><li>${say(t("l2", act, live.reg[p][1][h].toFixed(2), live.reg[p][0][h].toFixed(2)))}</li><li>${say(t("l3", act, pc(liveStrat(p, h))))}</li><li>${say(t("l4", act, pc(liveAvg(p, h))))}</li></ol>` : "");
}

document.addEventListener("keydown", e => {
  if (view !== "drill" || !cur || !cur.ready || /SELECT|INPUT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[1-4]$/.test(e.key)) answer(+e.key - 1);
  else if (e.key === " " && cur.chosen !== undefined) { e.preventDefault(); newHand(); }
});

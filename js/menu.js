/* Start menu and end-of-session summary. A session is one run of hands with the settings chosen here. */
let session = null;
const group = (key, title, items, cls = "") => `<fieldset class="pickset ${cls}"><legend>${title}</legend><div>${items.map(([v, label]) => `<button data-key="${key}" data-v="${v}" aria-pressed="${String(F[key]) === String(v)}">${label}</button>`).join("")}</div></fieldset>`;
const describe = () => [t(F.fam === "all" ? "mixAll" : F.fam), F.n === "all" ? t("anyFormat") : fmtName(F.n), F.seat === "all" ? "" : pos(F.n, F.seat), F.spot ? spotName(F.fam, F.spot) : "", F.S === "all" ? "" : F.S + "bb"].filter(Boolean).join(", ");

function menuView() {
  fixFilter(); delete F.spot;
  const any = t("all"), n = F.n, open = n === "all" ? [] : seatsOf(F.fam, n), k = n === "all" ? 0 : n;
  /* the position is picked by tapping a seat; the big blind sits at the bottom */
  const table = `<div class="pickbox"><div class="picker"><button class="any" data-key="seat" data-v="all" aria-pressed="${F.seat === "all"}">${t("anySeat")}</button>${Array.from({ length: k }, (_, i) => {
    const a = Math.PI / 2 + (i - n + 1) * 2 * Math.PI / n; return `<button class="spot" style="${(p => `left:${p[0]}%;top:${p[1]}%`)(spotAt("mid", Math.cos(a) * (CAMS.mid.A + .6), .3, Math.sin(a) * (CAMS.mid.B + .6)))}" data-key="seat" data-v="${i}" aria-pressed="${F.seat === i}"${open.includes(i) ? "" : " disabled"}>${pos(n, i)}</button>`;
  }).join("")}</div></div>`;
  $("#main").innerHTML = `<div class="menu"><h1>${t("menuT")}</h1><p class="intro"${rtl()}>${say(t("menuP"))}</p><div class="menucols">
    <section class="where">${group("n", t("format"), [...FMTS.map(([v, f]) => [v, f()]), ["all", any]], "five")}<fieldset class="pickset"><legend>${t("position")}</legend>${table}</fieldset></section>
    <section class="what">${group("fam", t("family"), [...FAMS.filter(f => n === "all" || famOk(f, n)).map(f => [f, t(f)]), ["all", t("mixAll")]], "two")}
      ${F.fam === "pf" ? group("S", t("stack"), [["all", any], ...stackList(n).map(x => [x, x + "bb"])]) + group("A", t("ante"), [["all", any], [0, t("noante")], [1, t("bbante")]]) : ""}
    </section><section class="how">${group("diff", t("diff"), [[0, t("easy")], [1, t("normal")], [2, t("hard")]])}<p class="hint"${rtl()}>${say(t("diffP" + F.diff))}</p>
      ${group("count", t("hands"), [[10, 10], [25, 25], [50, 50], [0, t("noLimit")]])}${group("timer", t("timer"), [[0, t("off")], [15, "15s"], [30, "30s"]])}
      <fieldset class="pickset decks"><legend>${t("cards")}</legend><div>${DECKS.map(d => `<button data-deck="${d}" aria-pressed="${d === deck}">${deckPreview(d)}${t("deck_" + d)}</button>`).join("")}</div></fieldset></section></div>
    <div class="launch"><p>${describe()}</p><button class="next" id="start">${t("start")}</button>${session && !session.over && session.n ? `<button class="plain" id="resume">${t("resume", session.n)}</button>` : ""}</div></div>`;
  $("#main .menu").onclick = e => {
    const c = e.target.closest("[data-deck]"); if (c) { setDeck(c.dataset.deck); document.querySelectorAll("[data-deck]").forEach(x => x.ariaPressed = x === c); return; }
    const b = e.target.closest("[data-key]"); if (!b) return;
    const { key, v } = b.dataset; F[key] = key === "fam" || v === "all" ? v : +v;
    if (key === "n" && !famFits()) F.fam = F.fam === "mtt" ? "spin" : "mtt";
    menuView(); store.set("filter", F); $(`#main [data-key="${key}"][data-v="${v}"]`)?.focus({ preventScroll: true });
  };
  $("#start").onclick = startSession;
  if ($("#resume")) $("#resume").onclick = () => { Object.assign(F, session.set); if (!session.set.spot) delete F.spot; view = "drill"; render(); };
}
function startSession() {
  fixFilter(); store.set("filter", F); session = { n: 0, ok: 0, lost: 0, list: [], set: { ...F } }; cur = null; view = "drill"; render(); scrollTo(0, 0);
}
/* called with every answer */
function note(k, g, late) {
  session.n++; session.ok += g.ok ? 1 : 0; session.lost += g.loss; if (late) session.late = (session.late || 0) + 1;
  const a = cur.res.actions, slipOf = slip([, , , , a[k].id, a[g.top].id, , g.ok]);
  session.list.push({ ok: g.ok, loss: g.loss, slip: slipOf, cards: cur.cards, board: cur.river ? cur.rv.board : null, you: actName(a[k]), best: actName(a[g.top]), where: cur.river ? `${t(cur.rv.street || "river")}, ${pos(cur.n, cur.S.seat[cur.x.p])}` : `${t(cur.s.fam)}, ${pos(cur.s.n, heroOf(cur.s))}, ${spotName(cur.s.fam, cur.s.type)}, ${cur.s.S}bb` });
}
function endSession() { if (!session || !session.n) { view = "menu"; return render(); } session.over = true; job++; cur = null; view = "sum"; render(); scrollTo(0, 0); }
function sumView() {
  if (!session || !session.n) { view = "menu"; return render(); }
  const s = session, bad = s.list.filter(x => !x.ok).sort((a, b) => b.loss - a.loss), c = {}; for (const x of bad) c[x.slip] = (c[x.slip] || 0) + 1;
  const w = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  $("#main").innerHTML = `<div class="menu"><h1>${t("sumT")}</h1><p class="intro">${describe()}</p>
    <div class="score big"><span>${t("hands")}<b>${s.n}</b></span><span>${t("right")}<b>${Math.round(s.ok / s.n * 100)}%</b></span><span>${t("lost")}<b>${s.lost.toFixed(2)}bb</b></span>${s.late ? `<span>${t("lateN")}<b>${s.late}</b></span>` : ""}</div>
    <section class="sheet"><h2>${t("sumBad")}</h2>${bad.length ? `<p${rtl()}>${say(t("tip_" + w[0], w[1], bad.length))}</p><ul class="worst">${bad.slice(0, 5).map(x => `<li><div class="hand">${cardsHtml(x.cards)}${x.board ? `<i></i>${cardsHtml(x.board)}` : ""}</div><div><b>${x.where}</b><p${rtl()}>${say(t("sumRow", x.you, x.best))}</p></div><strong>${sg(-x.loss)}bb</strong></li>`).join("")}</ul>` : `<p${rtl()}>${say(t("sumNone"))}</p>`}</section>
    <div class="launch"><button class="next" id="again">${t("again")}</button><button class="plain" id="toMenu">${t("change")}</button></div></div>`;
  $("#again").onclick = startSession; $("#toMenu").onclick = () => { view = "menu"; render(); };
}
/* decision clock: stops while another page or tab is open; at zero the hand is folded or checked, as at a real table */
let clockAt = performance.now();
setInterval(() => {
  const now = performance.now(), d = (now - clockAt) / 1000; clockAt = now;
  if (!F.timer || view !== "drill" || document.hidden || !cur || !cur.ready || cur.chosen !== undefined) return;
  cur.left = (cur.left ?? F.timer) - Math.min(d, 1); if (cur.left <= 0) return answer(0, true); drawClock();
}, 100);
function drawClock() { const c = $("#clock"); if (!c || !cur) return; const left = cur.left ?? F.timer; c.firstElementChild.style.width = Math.max(0, left / F.timer * 100) + "%"; c.classList.toggle("low", left < 5); c.lastElementChild.textContent = Math.ceil(left); }

/* Leaks: every answer is logged as [family, players, spot, seat, chosen action, best action, EV lost, right], newest last */
let log = store.get("log", []);
const RANK_OF = { fold: 0, check: 1, call: 1, bet: 2, raise: 2, allin: 3 };
const slip = ([, , , , a, b, , ok]) => ok ? null : a === "fold" ? "tight" : b === "fold" ? (a === "call" ? "loose" : "wild") : RANK_OF[a] < RANK_OF[b] ? "passive" : "wild";
const isPost = fam => ["flop", "turn", "river"].includes(fam);
const spotName = (fam, spot) => isPost(fam) ? t("p_" + spot) : spot === "open" ? t("opens") : t("d_" + spot);
const fmtName = n => FMTS.find(f => f[0] === n)[1]();
function record(chosen, g) {
  const { res, s } = cur, id = i => res.actions[i].id, post = cur.river;
  const spot = !post ? s.type : res.actions[0].id === "check" ? "first" : cur.x.invested ? "raise" : "bet";
  log.push([post ? cur.rv.street || "river" : s.fam, post ? cur.n : s.n, spot, post ? cur.S.seat[cur.x.p] : heroOf(s), id(chosen), id(g.top), Math.round(g.loss * 100) / 100, g.ok ? 1 : 0]);
  log = log.slice(-3000); store.set("log", log);
}
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
const tally = rows => ({ rows, n: rows.length, ok: sum(rows, r => r[7]), lost: sum(rows, r => r[6]) });
function groups(rows, key) { const m = new Map(); for (const r of rows) { const k = key(r); if (!m.has(k)) m.set(k, []); m.get(k).push(r); } return [...m.values()].map(tally); }
const worst = rows => { const c = {}; for (const r of rows) { const k = slip(r); if (k) c[k] = (c[k] || 0) + 1; } return Object.entries(c).sort((a, b) => b[1] - a[1])[0]; };

function statsView() {
  const all = tally(log), few = 20, n = all.n;
  if (n < few) { $("#main").innerHTML = `<div class="sheet prose"><h1>${t("leakT")}</h1><p${rtl()}>${say(t("leakFew", few - n))}</p><button class="go" id="toDrill">${t("drill")}</button></div>`; $("#toDrill").onclick = () => { view = "drill"; render(); }; return; }
  const spots = groups(log, r => r.slice(0, 4).join()).filter(g => g.n >= 5 && g.n - g.ok >= 2 && g.lost > 0).sort((a, b) => b.lost - a.lost).slice(0, 3);
  const slips = ["tight", "loose", "passive", "wild"].map(k => [k, log.filter(r => slip(r) === k)]), bad = Math.max(1, n - all.ok);
  const row = (name, g) => `<tr><td>${name}</td><td class="n">${g.n}</td><td class="n">${Math.round(g.ok / g.n * 100)}%</td><td class="n">${(g.lost / g.n).toFixed(2)}</td></tr>`;
  const table = (title, gs, name) => `<h2>${title}</h2><table class="evs"><thead><tr><th></th><th class="n">${t("hands")}</th><th class="n">${t("right")}</th><th class="n">${t("perHand")}</th></tr></thead><tbody>${gs.sort((a, b) => b.lost / b.n - a.lost / a.n).map(g => row(name(g.rows[0]), g)).join("")}</tbody></table>`;
  $("#main").innerHTML = `<div class="top"><h1>${t("leakT")}</h1><div class="score"><span>${t("hands")}<b>${n}</b></span><span>${t("right")}<b>${Math.round(all.ok / n * 100)}%</b></span><span>${t("per100")}<b>${(all.lost / n * 100).toFixed(0)}bb</b></span><button id="wipe">${t("wipe")}</button></div></div>
    <div class="cols"><section class="sheet"><h2>${t("leakTop")}</h2>${spots.length ? `<ol class="leaks">${spots.map((g, i) => {
      const r = g.rows[0], w = worst(g.rows);
      return `<li><h3>${t(r[0])}, ${fmtName(r[1])}: ${pos(r[1], r[3])}, ${spotName(r[0], r[2])}</h3><p class="mute small">${t("leakRow", g.n, Math.round(g.ok / g.n * 100) + "%", g.lost.toFixed(2))}</p><p${rtl()}>${say(t("tip_" + w[0], w[1], g.n - g.ok))}</p><button class="go" data-i="${i}">${t("practise")}</button></li>`;
    }).join("")}</ol>` : `<p${rtl()}>${say(t("leakNone"))}</p>`}</section>
    <section class="sheet"><h2>${t("slipT")}</h2><p class="mute small"${rtl()}>${say(t("slipP"))}</p><table class="evs"><tbody>${slips.map(([k, rows]) => `<tr><td>${t("slip_" + k)}</td><td><div class="meter"><i style="width:${rows.length / bad * 100}%;background:var(--raise)"></i></div></td><td class="n">${rows.length}</td><td class="n">${sg(-sum(rows, r => r[6]))}bb</td></tr>`).join("")}</tbody></table>
      ${table(t("byType"), groups(log, r => r[0]), r => t(r[0]))}${table(t("byPos"), groups(log, r => r[1] + "," + r[3]), r => `${pos(r[1], r[3])}, ${fmtName(r[1])}`)}</section></div>`;
  $("#main .leaks")?.addEventListener("click", e => { const i = e.target.dataset.i; if (i === undefined) return; const [fam, n, spot, seat] = spots[i].rows[0]; Object.assign(F, { fam, n, focus: { spot, seat } }); store.set("filter", F); cur = null; view = "drill"; render(); });
  $("#wipe").onclick = () => { if (confirm(t("wipeAsk"))) { log = []; store.set("log", log); statsView(); } };
}

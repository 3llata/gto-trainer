/* Turns the solver's numbers into a verdict and reasons. */
const pc = x => { const v = x * 100; return (v > 0 && v < 9.95 ? v.toFixed(1) : Math.round(v)) + "%"; };
const sg = x => (Math.abs(x) < .005 ? "0.00" : (x > 0 ? "+" : "\u2212") + Math.abs(x).toFixed(2));
const nb = x => String(Math.round(x * 100) / 100);
const actName = a => ({ fold: "Fold", check: "Check", call: "Call", bet: `Bet ${nb(a.size)}`, raise: `Raise ${nb(a.size)}`, allin: "All-in" })[a.id];

/* pot: on the turn and river the limits grow with the pot, because the solver stops at a gap measured in % of the pot */
function grade(actions, k, pot = 0) {
  const top = actions.reduce((b, a, i) => a.ev > actions[b].ev ? i : b, 0), a = actions[k], raw = actions[top].ev - a.ev;
  const ok = raw < Math.max(.02, .004 * pot) || (a.f >= .1 && raw < Math.max(.1, .04 * pot)), mixed = actions.filter(x => x.f >= .1).length > 1;
  return { top, ok, loss: ok ? 0 : raw, kind: ok ? (mixed ? "mixed" : "best") : raw < Math.max(.15, .03 * pot) ? "small" : "wrong", mixed };
}
const verdictOdds = (ev, eq, need) => Math.abs(eq - need) < .01 ? t("even") : t(ev >= 0 ? "enough" : "short", pc(eq), pc(need));
const famName = h => { const c = CLS[h]; return c.length === 2 ? t("pairs") : c[0] + "x" + c[2]; };

function whyPreflop(s, h, res, chosen) {
  const { actions, info } = res, out = [], V = s.type === "open" ? null : pos(s.n, heroOf(s) === s.i ? s.j : s.i);
  if (s.fam === "pf" && s.type === "open") {
    out.push([t("x_folds"), t("pushMath", pc(info.nobody), nb(info.dead), sg(info.winPart))]);
    out.push([t("x_called"), t("calledMath", pc(info.called), pc(info.eq), sg(info.evCall)) + " " + t("pushSum", sg(actions[1].ev), actions[1].ev > 0)]);
  } else if (s.type === "open") {
    out.push([t("x_folds"), t("openFold", pc(info.nobody), nb(info.dead)) + " " + t("openRest", actions[1].ev > 0)]);
  } else {
    out.push([t("x_odds"), t("odds", nb(info.toCall), nb(info.pot), pc(info.need))]);
    const closing = s.fam === "pf" || info.allin;
    out.push([t("x_eq"), t("eqR", V, pc(info.vr), CLS[h], pc(info.eq)) + (closing ? " " + verdictOdds(actions[1].ev, info.eq, info.need) : "")]);
    if (!closing) out.push([t("x_pos"), t(info.ip ? "ip" : "oop")]);
    if (info.behind) out.push([t("x_behind"), t("behind", info.behind)]);
    if (info.foldTo !== undefined) out.push([t("x_folds"), t("raiseFold", V, pc(info.foldTo))]);
  }
  const runs = familyRuns(s, h);
  out.push([t("x_edge"), runs.length ? t("edge", famName(h), runs.join(", ")) : t("edgeNone", famName(h))]);
  return finishWhy(out, actions, chosen);
}
function whyRiver(rv, x, k, res, chosen) {
  const { actions, info } = res, out = [], hand = rv.R[x.p][k];
  out.push([t("made"), t("madeTxt", T.cats[L][catOf(hand.r)], pc(info.win))]);
  const facing = actions[0].id === "fold", call = actions.find(a => a.id === "call");
  if (facing) {
    const inv = x.invested || 0, need = (call.size - inv) / (rv.pot + 2 * call.size);
    out.push([t("x_odds"), t("odds", nb(call.size - inv), nb(rv.pot + 2 * call.size), pc(need))]);
    out.push([t("bluffs"), t("bluffTxt", pc(info.eq), pc(need)) + " " + verdictOdds(call.ev, info.eq, need)]);
  }
  const bets = actions.filter(a => a.folds !== undefined);
  if (bets.length) out.push([t("bets"), bets.map(a => t("betTxt", actName(a), pc(a.folds), pc(a.eqCalled))).join(" ")]);
  if (!facing && bets.length) {
    const best = bets.reduce((a, b) => b.ev > a.ev ? b : a);
    out.push([t("role"), t(best.eqCalled > .5 ? "r_value" : info.eq > .3 ? "r_show" : best.ev > -.02 ? "r_bluff" : "r_give")]);
  }
  return finishWhy(out, actions, chosen, rv.pot);
}
function whyTurn(rv, x, k, res, chosen) {
  const { actions, info } = res, out = [], hand = rv.R[x.p][k], d = rv.draws(x, k), outs = d.straight + d.flush;
  out.push([t("made"), t("t_made", T.cats[L][catOf(hand.r)], pc(info.win), pc(info.eq))]);
  const flop = rv.street === "flop"; if (outs) out.push([t("draw"), t("drawTxt", d.flush, d.straight, pc(outs / (flop ? 47 : 46)), flop)]);
  const facing = actions[0].id === "fold", call = actions.find(a => a.id === "call");
  if (facing) {
    const inv = x.invested || 0, final = rv.pot + 2 * call.size, need = (call.size - inv) / final, last = call.size >= rv.stack;
    out.push([t("x_odds"), t("odds", nb(call.size - inv), nb(final), pc(need))]);
    // before the river, calling is worth more or less than raw equity says
    const why = last ? verdictOdds(call.ev, info.eq, need) : Math.abs(call.ev) < .02 * rv.pot / 5 ? t("t_even", pc(info.eq), pc(need), flop)
      : call.ev > 0 ? (info.eq >= need ? t("enough", pc(info.eq), pc(need)) : t(outs ? "t_implied" : "t_realise", pc(info.eq), pc(need), flop))
      : info.eq >= need ? t("t_short", pc(info.eq), pc(need), flop) : t("short", pc(info.eq), pc(need));
    out.push([t("x_eq"), why]);
  }
  const bets = actions.filter(a => a.folds !== undefined);
  if (bets.length) out.push([t("bets"), bets.map(a => t("betTxt", actName(a), pc(a.folds), pc(a.eqCalled))).join(" ")]);
  if (!facing && bets.length) {
    const best = bets.reduce((a, b) => b.ev > a.ev ? b : a), good = best.ev > -.02;
    out.push([t("role"), t(best.eqCalled > .5 ? (good ? "t_value" : "t_trap") : outs >= 4 ? (good ? "t_semi" : "t_drawCheck") : info.eq > .4 ? (good ? "t_protect" : "t_show") : good ? "t_bluff" : "t_give")]);
  }
  return finishWhy(out, actions, chosen, rv.pot);
}
/* what the whole range does at this decision */
function whyRange(rv, x) {
  const w = rv.reach(x), s = rv.strat(x, true), all = w.reduce((a, b) => a + b, 0) || 1;
  return [t("x_range"), t("rangeTxt", x.acts.map((a, i) => `${actName(a)} (${pc(w.reduce((z, v, k) => z + v * s[k * x.m + i], 0) / all)})`).join(", "))];
}
function finishWhy(out, actions, chosen, pot) {
  const g = grade(actions, chosen === undefined ? actions.reduce((b, a, i) => a.f > actions[b].f ? i : b, 0) : chosen, pot);
  if (g.mixed) out.push([t("x_mix"), t("mix")]);
  if (chosen !== undefined) out.unshift([t("x_regret"), g.ok ? t("regret0", actName(actions[chosen])) : t("regret", actName(actions[chosen]), actName(actions[g.top]), g.loss.toFixed(2))]);
  return out;
}

/* The poker table. The table and the chips are pictures rendered once by art/render.py; everything that changes (cards, names,
   bets) is HTML placed on them with the same camera, so it stays light and sharp. Three table shapes: wide, mid, tall (phones). */
const CAMS = {"tall":{"A":4.6,"B":5.2,"W":900,"H":1000,"m":[2.85722,0,0,0,0,1.36832,-0.84879,-0.84667,0,-2.17722,-0.53344,-0.53211,0,1.03569,16.86699,17.02462]},"wide":{"A":7.7,"B":4.5,"W":1600,"H":800,"m":[1.65608,0,0,0,0,2.60618,-0.61868,-0.61714,0,-2.04407,-0.78882,-0.78685,0,1.44107,16.27532,16.43444]},"mid":{"A":6.6,"B":4.9,"W":1300,"H":910,"m":[2.03295,0,0,0,0,2.0307,-0.71669,-0.7149,0,-2.07623,-0.70097,-0.69922,0,1.34044,15.958,16.11791]}};
/* percent position in the picture of a point on the table: x to the right, y up, z towards the player */
function spotAt(cam, x, y, z) { const m = CAMS[cam].m, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) * 50, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * 50]; }
/* f(cam) gives [x, y, z] for each shape; css/room.css picks the pair that belongs to the current shape */
const place = f => ["wide", "mid", "tall"].map(c => { const [x, y] = spotAt(c, ...f(CAMS[c], c)); return `--${c[0]}x:${x.toFixed(2)}%;--${c[0]}y:${y.toFixed(2)}%`; }).join(";");
const chipPic = bb => `<img src="img/chips${bb < 2 ? 1 : bb < 10 ? 2 : bb < 40 ? 3 : 4}.webp" alt="">`;

/* seats = [{name, bet, stack, cls}] with the hero at the bottom; board = the middle shows community cards */
function tableHtml(seats, hero, mid, cards, board) {
  const n = seats.length, busy = k => { const s = n && seats[(k + n) % n]; return s ? (s.bet ? 2 : 0) + !s.cls.includes("out") : 0; }, rival = board ? seats.findIndex((s, k) => k !== hero && !s.cls.includes("out")) : -1,
    left = rival < 0 ? busy(hero + 1) < busy(hero - 1) : Math.cos(Math.PI / 2 + (rival - hero) * 2 * Math.PI / n) > .1;   // hero's bet goes on the emptier side
  return `<div class="table${board ? " withboard" : ""}">${mid}${seats.map((s, i) => {
    const a = Math.PI / 2 + (i - hero) * 2 * Math.PI / n, x = Math.cos(a), z = Math.sin(a), me = i === hero, out = s.cls.includes("out"), beside = board && z < 0 && Math.abs(x) < .5;   // with cards in the middle, a bet from the far side sits above them
    const dealer = s.name === "BTN" || (n === 2 && s.name === "SB") ? ` <i class="btnd" title="Dealer">D</i>` : "";
    const plate = place(({ A, B }) => me ? [0, 0, B + 1.15] : [x * (A + .75), .35, z * (B + .75)]);
    const bet = place(({ A, B }, c) => me ? [(left ? -1 : 1) * ({ wide: 3.1, mid: 2.75, tall: n > 6 ? 2.95 : 3.15 })[c], 0, B * .5] : beside ? [(x < -.1 ? -1 : 1) * (c === "tall" ? 1.7 : 2.4), 0, -B * .76]
      : board ? [Math.sign(x) * A * .64, 0, Math.max(z * B * .3, c === "tall" ? 1.5 : .7)] : [x * A * (z > .3 ? .72 : .64), 0, z * B * (z > .3 ? .28 : .64)]);
    return `<div class="seat at ${s.cls}" style="${plate}">${me ? `<div class="hold${cur && cur.chosen === undefined ? " deal" : ""}">${cardsHtml(cards)}</div>` : out ? "" : `<div class="back"><i></i><i></i></div>`}<b>${s.name}${dealer}</b>${s.stack}</div>` +
      (s.bet ? `<div class="chip at${me ? " mine" : ""}${beside ? " row" : ""}" style="${bet}">${chipPic(s.bet)}<b>${nb(s.bet)}</b></div>` : "");
  }).join("")}</div>`;
}
const boardHtml = cs => `<div class="felt at${cs.length > 3 ? " many" : ""}" style="${place(() => [0, 0, -1.55])}"><div>${cardsHtml(cs)}</div></div>`;
const potHtml = (bb, note, board) => `<div class="pot at" style="${place(({ B }) => [0, 0, board ? .4 : B * .03])}">${bb === null ? "" : `<span>${chipPic(Math.max(bb, 2))}${t("pot")} ${nb(bb)}bb</span>`}${note ? `<small>${note}</small>` : ""}</div>`;

/* card designs: green and gold, or classic casino */
const DECKS = ["gold", "classic"]; let deck = store.get("cards", "gold"); if (!DECKS.includes(deck)) deck = "gold";
function setDeck(d) { deck = d; store.set("cards", d); document.documentElement.dataset.cards = d; }
document.documentElement.dataset.cards = deck;
const deckPreview = d => `<span class="cards">${[[0, "s"], [1, "h"]].map(([r, u]) => cardHtml(r * 4 + SUITS.indexOf(u)).replace('class="card', `class="${d} card`)).join("")}</span>`;

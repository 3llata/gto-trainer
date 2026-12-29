"""Deep-stack preflop MODEL (open / call / 3-bet / 4-bet / jam), solved with CFR+.

The preflop betting is solved by CFR+. Postflop play is NOT solved: when both players see a
flop, the pot is split by all-in equity adjusted for position, playability and hand strength
(realize()). Those adjustments are hand-tuned constants, so results are an approximation of
GTO ranges, not solver-exact ones. Also: no limps, one size per raise, no multiway pots.
Writes ../data/preflop_<players>.js.
Usage: python preflop.py [iterations] [players ...]
"""
import json, sys
from multiprocessing import Pool
import numpy as np
from equity import CLS, FREQ, R
from pushfold import E, W, Wa, POS

GAMES = {"cash": dict(S=100., A=0, open=2.5, sb=3., ip3=3.0, oop3=4.2, four=2.3, rake=.05, cap=2.0, pos=.055, skill=.2, sq=.01, lost=.4),
         "mtt":  dict(S=40., A=1, open=2.2, sb=3., ip3=3.0, oop3=3.8, four=0, rake=0, cap=0, pos=.08, skill=.35, sq=.035, lost=.5),
         "spin": dict(S=25., A=0, open=2., sb=2.5, ip3=3.0, oop3=3.5, four=0, rake=0, cap=0, pos=.08, skill=.35, sq=.035, lost=.5)}
PLAYERS = {"cash": [2, 3, 6, 9], "mtt": [2, 6, 9], "spin": [2, 3]}   # spin: three-handed Spin & Go and its heads-up end
FLOOR, PAIRS = .9, .15
# pos: value of position. skill: how much strong hands gain over raw equity. sq: pot share a cold caller loses per player left behind (squeezes).
# lost: part of the dead blinds that goes to a blind who also calls, when a non-BB player cold calls.

def playability(c):
    a, b = R.index(c[0]), R.index(c[1])
    if a == b: return 0.
    x = .045 if c[2] == "s" else -.035
    x += {1: .03, 2: .02, 3: .005}.get(b - a, -.015)
    if c[0] == "A" and c[2] == "s": x += .01 + (.012 if c[1] in "5432" else 0)   # nut flushes, wheel straights
    if c[0] != "A" and b >= 8 and b - a > 3: x -= .015                           # weak kicker, weak flush
    return x
PLAY = np.array([playability(c) for c in CLS]); PLAY -= FREQ @ PLAY
STR = (W * E).sum(1) / Wa - .5                       # equity against a random hand
SMALL = np.array([max(0., (R.index(c[0]) - 3) / 9) if len(c) == 2 else 0. for c in CLS])  # 1 for 22, 0 from JJ up

def realize(spr, pos, skill):                              # share of the pot for the IP player, [ip hand, oop hand]
    g = FLOOR + (1 - FLOOR) * min(1., spr / 12)      # position and skill matter less when stacks are shallow
    sets = PAIRS * (min(1., spr / 12) - .55)         # small pairs want deep stacks to be paid off with a set
    k = PLAY + skill * STR + sets * (SMALL > 0) * (.5 + .5 * SMALL)
    return np.clip(E + g * 4 * E * (1 - E) * (pos + k[:, None] - k[None, :]), 0, 1)

def rmn(r):
    r = np.maximum(r, 0); t = r.sum(1, keepdims=True)
    return np.where(t > 0, r / np.where(t > 0, t, 1), 1 / r.shape[1])

class Pair:
    """Opener i against responder j."""
    def __init__(s, n, g, i, j):
        c = np.zeros(n); c[-2], c[-1] = .5, 1 + g["A"]
        ante = g["A"] if j == n - 1 else 0           # responder's own ante, dead
        L = g["S"] - ante
        order = (lambda x: 1 if x == n - 2 else 0) if n == 2 else (lambda x: (x + 2) % n)
        s.ip = order(i) > order(j)
        s.o = g["sb"] if (i == n - 2 and n > 2) else g["open"]
        s.t = round(s.o * (g["oop3"] if s.ip else g["ip3"]) * 2) / 2
        s.f = round(s.t * g["four"]) if g["four"] else L
        s.jam4 = not g["four"]; s.L = L; s.ci, s.cj = c[i], c[j]; s.ante = ante
        s.dead = c.sum() - c[i] - c[j] + ante        # money from players not in the hand
        s.squeeze = g["sq"] * (n - 1 - j) * (2 * s.o + s.dead)
        def split(x, allin=False, lost=0):
            pot = 2 * x + s.dead * (1 - lost); net = pot - min(pot * g["rake"], g["cap"])
            sh = E if allin else (realize((L - x) / pot, g['pos'], g['skill']) if s.ip else 1 - realize((L - x) / pot, g['pos'], g['skill']).T)
            return W * (net * sh - x), (W * (net * (1 - sh) - x - ante)).T
        s.SRo, s.SRr = split(s.o, lost=0 if j == n - 1 else g['lost']); s.SRr = s.SRr - W.T * s.squeeze; s.SRo = s.SRo - W * s.squeeze / 2
        s.TBo, s.TBr = split(s.t)
        s.FBo, s.FBr = split(s.f, s.jam4); s.AIo, s.AIr = split(L, True)
        k4 = 2 if s.jam4 else 3
        s.reg = {"vo": np.zeros((169, 3)), "v3": np.zeros((169, 3)), "v4": np.zeros((169, k4)), "vj": np.zeros((169, 2))}
        s.sum = {k: np.zeros_like(v) for k, v in s.reg.items()}
    def opener(s, st):
        """counterfactual action values for the opener (per hand, relative to all of j's hands)"""
        r3, v4 = st["vo"][:, 2], st["v4"]
        out = {}
        nj = 0
        if not s.jam4:
            x = r3 * v4[:, 2]; out["vj"] = np.stack([-s.f * (W @ x), s.AIo @ x], 1)
            nj = (st["vj"] * out["vj"]).sum(1)
        out["v3"] = np.stack([-s.o * (W @ r3), s.TBo @ r3,
                              (s.t + s.dead) * (W @ (r3 * v4[:, 0])) + s.FBo @ (r3 * v4[:, 1]) + nj], 1)
        out["open"] = s.SRo @ st["vo"][:, 1] + (st["v3"] * out["v3"]).sum(1)
        return out
    def responder(s, st, p):
        v3 = p[:, None] * st["v3"]; out = {}
        x = v3[:, 2]
        a = [-(s.t + s.ante) * (W @ x), s.FBr @ x]
        if not s.jam4:
            y = x[:, None] * st["vj"]; a.append((s.f + s.dead - s.ante) * (W @ y[:, 0]) + s.AIr @ y[:, 1])
        out["v4"] = np.stack(a, 1)
        out["vo"] = np.stack([-s.cj * (W @ p), s.SRr @ p,
                              (s.o + s.dead - s.ante) * (W @ v3[:, 0]) + s.TBr @ v3[:, 1] + (st["v4"] * out["v4"]).sum(1)], 1)
        return out

def cfrplus(reg, val, strat):
    np.maximum(reg + val - (strat * val).sum(1, keepdims=True), 0, out=reg)

def solve(a):
    n, game, iters = a; g = GAMES[game]
    P = {(i, j): Pair(n, g, i, j) for i in range(n - 1) for j in range(i + 1, n)}
    ro = [np.zeros((169, 2)) for _ in range(n - 1)]; so = [np.zeros((169, 2)) for _ in range(n - 1)]
    blinds = 1.5 + g["A"]
    def openval(i, S):
        ev, nob = np.zeros(169), np.ones(169); parts = {}
        for j in range(i + 1, n):
            o = P[i, j].opener(S[i, j]); parts[j] = o
            ev += nob * o["open"] / Wa; nob = nob * (W @ S[i, j]["vo"][:, 0]) / Wa
        c = P[i, n - 1].ci
        return np.stack([np.full(169, -c), ev + nob * (blinds - c)], 1), parts
    for k in range(1, iters + 1):
        t = (k / iters) ** 2                          # later iterations count more in the average
        for i in range(n - 1):
            S = {(i, j): {k: rmn(v) for k, v in P[i, j].reg.items()} for j in range(i + 1, n)}
            x = rmn(ro[i]); val, parts = openval(i, S)
            for j in range(i + 1, n):
                q, s = P[i, j], S[i, j]
                q.sum["v3"] += t * x[:, 1:] * s["v3"]; cfrplus(q.reg["v3"], parts[j]["v3"], s["v3"])
                if not q.jam4:
                    q.sum["vj"] += t * (x[:, 1] * s["v3"][:, 2])[:, None] * s["vj"]; cfrplus(q.reg["vj"], parts[j]["vj"], s["vj"])
            so[i] += t * x; cfrplus(ro[i], val, x)
            p = rmn(ro[i])[:, 1]
            for j in range(i + 1, n):
                q = P[i, j]; s = {k: rmn(v) for k, v in q.reg.items()}; o = q.responder(s, p)
                q.sum["vo"] += t * s["vo"]; q.sum["v4"] += t * s["vo"][:, 2:3] * s["v4"]
                cfrplus(q.reg["vo"], o["vo"], s["vo"]); cfrplus(q.reg["v4"], o["v4"], s["v4"])
    avg = lambda m, fb: np.where(m.sum(1, keepdims=True) > 1e-12, m / np.maximum(m.sum(1, keepdims=True), 1e-12), fb)
    enc = lambda x: np.round(x * 100).astype(int).T.tolist()
    res = {"open": [], "pair": {}, "ranges": {}}
    gap = 0
    for i in range(n - 1):
        x = avg(so[i], .5)
        S = {(i, j): {k: avg(P[i, j].sum[k], rmn(P[i, j].reg[k])) for k in P[i, j].reg} for j in range(i + 1, n)}
        val, parts = openval(i, S)
        gap = max(gap, float(FREQ @ (val.max(1) - (val * x).sum(1))))
        res["open"].append({"s": enc(x), "ev": enc(val), "size": P[i, n - 1].o})
        for j in range(i + 1, n):
            q, s = P[i, j], S[i, j]; r = q.responder(s, x[:, 1]); o = parts[j]
            reach = {"vo": W @ x[:, 1], "v4": W @ (x[:, 1] * s["v3"][:, 2]), "v3": W @ s["vo"][:, 2]}
            vals = {"vo": r["vo"], "v4": r["v4"], "v3": o["v3"]}
            if not q.jam4: vals["vj"] = o["vj"]; reach["vj"] = W @ (s["vo"][:, 2] * s["v4"][:, 2])
            e = {"o": q.o, "t": q.t, "f": q.f, "L": q.L, "ip": bool(q.ip), "dead": round(q.dead, 2), "cj": q.cj}
            for k, v in vals.items():
                ev = v / np.maximum(reach[k], 1e-9)[:, None]
                e[k] = {"s": enc(s[k]), "ev": enc(np.clip(ev, -q.L * 2, q.L * 2))}
            res["pair"][f"{i}-{j}"] = e
    res["gap"] = round(gap, 5)
    return a, res

if __name__ == "__main__":
    iters = int(sys.argv[1]) if len(sys.argv) > 1 else 5000
    only = [int(x) for x in sys.argv[2:]] or list(POS)
    out = {n: {} for n in only}
    with Pool(6) as pool:
        for (n, game, _), r in pool.imap(solve, [(n, g, iters) for g in GAMES for n in PLAYERS[g] if n in only]):
            out[n][game] = r
            f = lambda k, a: "/".join(f"{FREQ @ np.array(x):.0f}" for x in r["pair"][k]["vo"]["s"][1:])
            print(n, game, "gap", r["gap"], "open:", " ".join(f"{POS[n][i]} {FREQ @ np.array(o['s'][1]):.0f}" for i, o in enumerate(r["open"])))
            b = n - 1
            for i in range(max(0, n - 6), n - 1):
                print("   vs", POS[n][i], "call/3bet:", " ".join(f"{POS[n][j]} {f(f'{i}-{j}', 0)}" for j in range(i + 1, n)),
                      "| vs3bet BB f/c/4:", "/".join(f"{(FREQ*np.array(r['open'][i]['s'][1])/100) @ np.array(x) / (FREQ @ np.array(r['open'][i]['s'][1])/100):.0f}" for x in r["pair"][f"{i}-{b}"]["v3"]["s"]))
    for n in out:
        with open(f"../data/preflop_{n}.js", "w", newline="\n") as f:
            f.write(f"(window.PRE=window.PRE||{{}})[{n}]=" + json.dumps(out[n], separators=(",", ":")) + ";\n")

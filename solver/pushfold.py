"""Push/fold (chip EV) for 2, 3, 6 and 9 players, solved with CFR+.

First player in pushes or folds; each player behind calls or folds. Equal stacks S (bb).
SB posts 0.5, BB posts 1 plus the BB ante A. The ante is dead money: it is not part of
BB's live bet, so a pusher can only win or lose S-A against BB.
Below 8bb several players often call, so 3-max, 6-max and 9-max start at 8bb.
Approximation with 3 players or more: once someone calls, players behind fold.
Writes ../data/pushfold.js with strategies and the measured distance from equilibrium.
Usage: python pushfold.py [players ...]   with a list, the other formats in the file are kept.
"""
import json, sys
from multiprocessing import Pool
import numpy as np
from equity import CLS, FREQ

d = np.load("equity.npz"); E, W = d["E"], d["W"]
Wa = W.sum(1); WE = W * E
POS = {2: ["SB", "BB"], 3: ["BTN", "SB", "BB"], 6: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
       9: ["UTG", "UTG1", "UTG2", "LJ", "HJ", "CO", "BTN", "SB", "BB"]}
STACKS, ANTES = [3, 5, 8, 10, 12, 15, 20], [0, 1]

def spot(n, S, A, i, j):
    """pot, pusher's risk, caller's risk when i pushes and j calls"""
    c = np.zeros(n); c[-2], c[-1] = .5, 1 + A
    risk_i = S - A if j == n - 1 else S
    dead = c.sum() - c[i] - c[j]
    return risk_i + S + dead, risk_i, S, c

def rm(r):
    t = r.sum(1)
    return np.where(t > 0, r[:, 1] / np.where(t > 0, t, 1), .5)

def push_ev(n, S, A, i, Q):
    ev, nobody = np.zeros(169), np.ones(169)
    for j in range(i + 1, n):
        pot, ri, _, c = spot(n, S, A, i, j); q = Q[i, j]
        called = (W @ q) / Wa
        ev += nobody * (pot * (WE @ q) / Wa - ri * called)
        nobody = nobody * (1 - called)
    c = spot(n, S, A, i, n - 1)[3]
    return ev + nobody * (c.sum() - c[i]), -c[i]

def call_ev(n, S, A, i, j, p):
    pot, _, rj, c = spot(n, S, A, i, j)
    rs = W @ p
    # E is antisymmetric around 1/2, so row j of WE is the caller's own equity
    return pot * (WE @ p) / np.maximum(rs, 1e-12) - rj, -c[j], rs / Wa

def solve(n, S, A, iters=1200):
    pairs = [(i, j) for i in range(n - 1) for j in range(i + 1, n)]
    rP = [np.zeros((169, 2)) for _ in range(n - 1)]; rQ = {k: np.zeros((169, 2)) for k in pairs}
    sP = [np.zeros(169) for _ in range(n - 1)]; sQ = {k: np.zeros(169) for k in pairs}
    nQ = {k: np.full(169, 1e-12) for k in pairs}
    def upd(r, go, stay, x, w=1.):
        v = x * go + (1 - x) * stay
        r[:, 1] = np.maximum(r[:, 1] + w * (go - v), 0); r[:, 0] = np.maximum(r[:, 0] + w * (stay - v), 0)
    for t in range(1, iters + 1):
        Q = {k: rm(rQ[k]) for k in pairs}
        for i in range(n - 1):                      # reach of earlier folds scales every regret alike: dropped
            p = rm(rP[i]); go, stay = push_ev(n, S, A, i, Q)
            upd(rP[i], go, stay, p); sP[i] += t * p
            p = rm(rP[i])                           # alternating updates
            for j in range(i + 1, n):
                go, stay, w = call_ev(n, S, A, i, j, p); q = Q[i, j]
                upd(rQ[i, j], go, stay, q, w); sQ[i, j] += t * w * q; nQ[i, j] += t * w
    T = iters * (iters + 1) / 2
    P = [x / T for x in sP]; Q = {k: sQ[k] / nQ[k] for k in pairs}
    # what a perfect opponent could still gain, worst decision point (bb per hand dealt there)
    gap = 0
    for i in range(n - 1):
        go, stay = push_ev(n, S, A, i, Q)
        gap = max(gap, float(FREQ @ (np.maximum(go, stay) - (P[i] * go + (1 - P[i]) * stay))))
        for j in range(i + 1, n):
            go, stay, w = call_ev(n, S, A, i, j, P[i]); q = Q[i, j]
            w = FREQ * w / max(float(FREQ @ w), 1e-12)
            gap = max(gap, float(w @ (np.maximum(go, stay) - (q * go + (1 - q) * stay))))
    return P, Q, gap

def job(a):
    n, S, A = a; P, Q, gap = solve(n, S, A)
    enc = lambda x: [int(round(v * 100)) for v in x]
    return a, {"open": [enc(p) for p in P], "call": {f"{i}-{j}": enc(q) for (i, j), q in Q.items()},
               "gap": round(gap, 5)}, P, Q

if __name__ == "__main__":
    only = [int(x) for x in sys.argv[1:]] or list(POS)
    old = json.loads(open("../data/pushfold.js").read()[10:-2])["sol"] if len(only) < len(POS) else {}
    out = {"pos": POS, "stacks": STACKS, "antes": ANTES, "cls": CLS, "sol": {k: v for k, v in old.items() if int(k.split("_")[0]) not in only}}
    with Pool(20) as pool:
        for (n, S, A), r, P, Q in pool.imap(job, [(n, S, A) for n in only for A in ANTES for S in STACKS if n == 2 or S >= 8], chunksize=1):
            out["sol"][f"{n}_{S}_{A}"] = r
            print(f"{n}-max {S:>2}bb ante{A} gap={r['gap']:.5f} open:", " ".join(f"{POS[n][i]} {FREQ@p*100:.1f}" for i, p in enumerate(P)),
                  "| BB vs SB", round(float(FREQ @ Q[n-2, n-1]) * 100, 1), flush=True)
    iu = [int(round(E[a, b] * 10000)) for a in range(169) for b in range(a, 169)]
    with open("../data/pushfold.js", "w", newline="\n") as f:
        f.write("window.PF=" + json.dumps(out, separators=(",", ":")) + ";\n")
    with open("../data/equity.js", "w", newline="\n") as f:
        f.write("window.EQ=" + json.dumps(iu, separators=(",", ":")) + ";\n")

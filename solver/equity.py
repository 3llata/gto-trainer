"""169x169 all-in equity matrix.

Samples random 5-card boards. On each board every one of the 1326 combos is ranked once
and all pairs are compared, so each matchup averages over all its suit combinations.
Usage: python equity.py [boards]   ->  equity.npz (E = equity of row vs column, W = combo pairs)
"""
import itertools, random, sys
from multiprocessing import Pool, cpu_count
import numpy as np
import eval7

R, S = "AKQJT98765432", "shdc"

def _classes():
    out = []
    for i in range(13):
        for j in range(13):
            out.append(R[i] + R[j] + ("" if i == j else "s") if i <= j else R[j] + R[i] + "o")
    return out

CLS = _classes()                                   # 13x13 grid order
IDX = {c: i for i, c in enumerate(CLS)}
DECK = [r + s for r in R for s in S]
CARDS = [eval7.Card(c) for c in DECK]
COMBOS = list(itertools.combinations(range(52), 2))

def cls_of(a, b):                                  # a < b, so a has the higher (or equal) rank
    ra, rb = a // 4, b // 4
    return ra * 13 + rb if ra == rb or a % 4 == b % 4 else rb * 13 + ra

CC = np.array([cls_of(a, b) for a, b in COMBOS])
MASK = np.zeros((1326, 52), np.float32)
for k, (a, b) in enumerate(COMBOS): MASK[k, a] = MASK[k, b] = 1
DISJ = (MASK @ MASK.T) == 0
IND = np.zeros((169, 1326), np.float32); IND[CC, np.arange(1326)] = 1
FREQ = IND.sum(1) / 1326

def work(args):
    seed, n = args
    rng = random.Random(seed)
    win = np.zeros((1326, 1326), np.float32); cnt = np.zeros((1326, 1326), np.float32)
    for _ in range(n):
        bd = rng.sample(range(52), 5); bs = set(bd); board = [CARDS[c] for c in bd]
        r = np.full(1326, -1, np.int32)
        for k, (a, b) in enumerate(COMBOS):
            if a not in bs and b not in bs:
                r[k] = eval7.evaluate([CARDS[a], CARDS[b]] + board)
        ix = np.flatnonzero(r >= 0); order = ix
        rr = r[ix]
        cmp = (rr[:, None] > rr[None, :]).astype(np.float32) + 0.5 * (rr[:, None] == rr[None, :])
        full = np.zeros((1326, 1326), np.float32); full[np.ix_(ix, ix)] = cmp
        win += full
        v = (r >= 0).astype(np.float32); cnt += np.outer(v, v)
    win *= DISJ; cnt *= DISJ
    return IND @ win @ IND.T, IND @ cnt @ IND.T

if __name__ == "__main__":
    boards = int(sys.argv[1]) if len(sys.argv) > 1 else 40000
    k = cpu_count() * 4
    if boards < k: sys.exit(f"need at least {k} boards")
    with Pool() as p: res = p.map(work, [(1000 + i, boards // k) for i in range(k)], chunksize=1)
    E = sum(np.float64(a) for a, _ in res) / sum(np.float64(b) for _, b in res)
    W = np.float64(IND @ DISJ.astype(np.float32) @ IND.T)
    np.savez("equity.npz", E=E, W=W)
    for a, b in [("AA","KK"),("AKo","22"),("AKs","QQ"),("AA","72o"),("JTs","AKo"),("22","33")]:
        print(a, "vs", b, round(E[IDX[a], IDX[b]] * 100, 2))
    print("symmetry error", np.abs(E + E.T - 1).max())

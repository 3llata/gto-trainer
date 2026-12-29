"""Heads-up flop solver: discounted CFR over the flop AND every turn and river card, in parallel on the CPU.

The site cannot solve a flop in the browser (gigabytes of regrets), so flops are solved here once and
saved as small files: only the flop decisions are kept, with the EV of every action.

Flop:  check / bet 33% / bet 75%; facing a bet: fold / call / raise 3x (or all-in); facing a raise: fold / call.
Turn:  check / bet 75%; facing a bet: fold / call / raise 3x (or all-in); facing a raise: fold / call.
River: check / bet 75%; facing a bet: fold / call.
Values are net chips from the start of the flop, as in river.js. No rake after the flop.

All arrays end with a "line" axis (one entry per betting history), so the same hand sweep serves every pot at once.
Suits that play the same part on the board are solved once and mirrored.

Usage: python flop.py [boards per format, or players:boards ...]      needs numba
Solved boards are kept: run it again with a larger number to add more.
Writes ../data/flop/<name>.js and ../data/flops.js (the list).
"""
import base64, json, os, random, sys, time
import numpy as np
import numba as nb
from numba import njit, prange

THREADS = max(1, min(20, (os.cpu_count() or 4) * 5 // 8))
nb.set_num_threads(min(THREADS, nb.get_num_threads()))
F, K, L = 9, 5, 45                    # flop histories that reach a turn, turn histories that reach a river, F*K
FLOP_BETS, NEXT_BET = (.33, .75), .75
FAST = dict(cache=True, fastmath=True)
RANKS = "AKQJT98765432"

# ---------------------------------------------------------------- hands
def cls_of(a, b):
    if a > b: a, b = b, a
    ra, rb = a >> 2, b >> 2
    return ra * 13 + rb if ra == rb or (a & 3) == (b & 3) else rb * 13 + ra
COMBOS = [(a, b, cls_of(a, b)) for a in range(52) for b in range(a + 1, 52)]

@njit(**FAST)
def rank7(cs, n):
    """larger is better; same ordering as rank7 in river.js"""
    cnt = np.zeros(15, np.int64); sm = np.zeros(4, np.int64); sc = np.zeros(4, np.int64); m = 0
    for q in range(n):
        v = 14 - (cs[q] >> 2); s = cs[q] & 3; cnt[v] += 1; sm[s] |= 1 << v; sc[s] += 1; m |= 1 << v
    st = 0; fl = -1
    for s in range(4):
        if sc[s] >= 5: fl = s
    for pas in range(2):
        mm = (sm[fl] if fl >= 0 else 0) if pas == 0 else m
        if mm & (1 << 14): mm |= 2
        top = 0
        for t in range(14, 4, -1):
            if (mm >> (t - 4)) & 31 == 31: top = t; break
        if pas == 0 and top: return 8 * 759375 + top * 50625
        if pas == 1: st = top
    q4 = t1 = t2 = p1 = p2 = 0
    for v in range(14, 1, -1):
        if cnt[v] == 4: q4 = v
        elif cnt[v] == 3:
            if not t1: t1 = v
            elif not t2: t2 = v
        elif cnt[v] == 2:
            if not p1: p1 = v
            elif not p2: p2 = v
    def kick(cat, x, y, mask, k):
        r = cat; used = 0
        if x: r = r * 15 + x; used += 1
        if y: r = r * 15 + y; used += 1
        for v in range(14, 1, -1):
            if k == 0: break
            if (mask >> v) & 1 and v != x and v != y: r = r * 15 + v; used += 1; k -= 1
        while used < 5: r *= 15; used += 1
        return r
    if q4: return kick(7, q4, 0, m, 1)
    if t1 and (t2 or p1): return kick(6, t1, max(t2, p1), 0, 0)
    if fl >= 0: return kick(5, 0, 0, sm[fl], 5)
    if st: return kick(4, st, 0, 0, 0)
    if t1: return kick(3, t1, 0, m, 2)
    if p2: return kick(2, p1, p2, m, 1)
    if p1: return kick(1, p1, 0, m, 3)
    return kick(0, 0, 0, m, 5)

# ---------------------------------------------------------------- one sweep over the opponent's range, all lines at once
@njit(**FAST)
def compat(n, a, b, same, m, oa, ob, w, cmp):
    """cmp[k] = opponent weight that hand k does not block"""
    l_ = w.shape[1]; tot = np.zeros(l_, np.float32); card = np.zeros((52, l_), np.float32)
    for j in range(m):
        wj = w[j]; ca = card[oa[j]]; cb = card[ob[j]]
        for l in range(l_): tot[l] += wj[l]; ca[l] += wj[l]; cb[l] += wj[l]
    for k in range(n):
        ca = card[a[k]]; cb = card[b[k]]; o = cmp[k]
        for l in range(l_): o[l] = tot[l] - ca[l] - cb[l]
        if same[k] >= 0:
            ws = w[same[k]]
            for l in range(l_): o[l] += ws[l]

@njit(**FAST)
def sweep(n, a, b, r, same, m, oa, ob, or_, w, cmp, dif):
    """hands sorted by strength; dif[k] = weight of worse hands minus weight of better hands"""
    l_ = w.shape[1]; tot = np.zeros(l_, np.float32); card = np.zeros((52, l_), np.float32); j = 0; k = 0
    while k < n:
        rk = r[k]
        while j < m and or_[j] < rk:
            wj = w[j]; ca = card[oa[j]]; cb = card[ob[j]]; j += 1
            for l in range(l_): tot[l] += wj[l]; ca[l] += wj[l]; cb[l] += wj[l]
        e = k
        while e < n and r[e] == rk:
            ca = card[a[e]]; cb = card[b[e]]; o = dif[e]; e += 1
            for l in range(l_): o[l] = tot[l] - ca[l] - cb[l]
        while j < m and or_[j] == rk:
            wj = w[j]; ca = card[oa[j]]; cb = card[ob[j]]; j += 1
            for l in range(l_): tot[l] += wj[l]; ca[l] += wj[l]; cb[l] += wj[l]
        for q in range(k, e):
            ca = card[a[q]]; cb = card[b[q]]; o = dif[q]
            for l in range(l_): o[l] += tot[l] - ca[l] - cb[l]
        k = e
    while j < m:
        wj = w[j]; ca = card[oa[j]]; cb = card[ob[j]]; j += 1
        for l in range(l_): tot[l] += wj[l]; ca[l] += wj[l]; cb[l] += wj[l]
    for k in range(n):
        ca = card[a[k]]; cb = card[b[k]]; c = cmp[k]; o = dif[k]
        for l in range(l_): c[l] = tot[l] - ca[l] - cb[l]; o[l] -= c[l]
        if same[k] >= 0:
            ws = w[same[k]]
            for l in range(l_): c[l] += ws[l]

@njit(**FAST)
def strat(src, n, mask, out):
    """regret matching (or the average strategy); src, out: [action, hand, line], mask: [action, line]"""
    m, _, l_ = src.shape; z = np.empty(l_, np.float32); u = np.zeros(l_, np.float32)
    for a in range(m):
        for l in range(l_): u[l] += mask[a, l]
    for l in range(l_): u[l] = 1 / u[l]
    for k in range(n):
        z[:] = 0
        for a in range(m):
            s = src[a, k]; ma = mask[a]
            for l in range(l_): z[l] += max(s[l], np.float32(0)) * ma[l]
        for a in range(m):
            s = src[a, k]; ma = mask[a]; o = out[a, k]
            for l in range(l_): o[l] = ma[l] * (max(s[l], np.float32(0)) / max(z[l], np.float32(1e-20)) if z[l] > np.float32(1e-20) else u[l])

@njit(**FAST)
def settle(reg, tot, s, v, mine, mask, n, br, good, wt, out):
    """value of a decision; learns unless br, where the best action is taken instead"""
    m, _, l_ = s.shape; neg = np.float32(.5)
    for k in range(n):
        o = out[k]
        if br:
            for l in range(l_): o[l] = -1e30
            for a in range(m):
                va = v[a, k]; ma = mask[a]
                for l in range(l_): o[l] = max(o[l], va[l]) if ma[l] > 0 else o[l]
            continue
        for l in range(l_): o[l] = 0
        for a in range(m):
            va = v[a, k]; sa = s[a, k]
            for l in range(l_): o[l] += va[l] * sa[l]
        mk = mine[k]
        for a in range(m):
            va = v[a, k]; sa = s[a, k]; g = reg[a, k]; t = tot[a, k]
            for l in range(l_):
                g[l] = g[l] * (good if g[l] > 0 else neg) + va[l] - o[l]
                t[l] += wt * mk[l] * sa[l]

# ---------------------------------------------------------------- river: check / bet, then fold / call
@njit(**FAST)
def river(p, n, m, Ma, Mb, Mr, Ms, Oa, Ob, Or, reg, tot, osrc, mine, opp, P, I, B, br, good, wt, out):
    """reg, tot: hero's [4, hand, line] = check, bet, then fold, call. osrc: the opponent's, same order"""
    h = np.float32(P / 2); f4 = np.float32
    ones = np.ones((2, L), f4); mb = np.ones((2, L), f4)
    for l in range(L): mb[1, l] = 1. if B[l] > 0 else 0.
    o1 = np.empty((2, m, L), f4); o2 = np.empty((2, m, L), f4); strat(osrc[:2], m, mb, o1); strat(osrc[2:], m, ones, o2)
    s1 = np.empty((2, n, L), f4); s2 = np.empty((2, n, L), f4); w = np.empty((m, L), f4)
    if not br: strat(reg[:2], n, mb, s1); strat(reg[2:], n, ones, s2)
    v1 = np.empty((2, n, L), f4); v2 = np.empty((2, n, L), f4); c = np.empty((n, L), f4); d = np.empty((n, L), f4); x = np.empty((n, L), f4)
    if p == 0:
        for k in range(m):                                          # check, opponent checks
            for l in range(L): w[k, l] = opp[k, l] * o1[0, k, l]
        sweep(n, Ma, Mb, Mr, Ms, m, Oa, Ob, Or, w, c, d)
        for k in range(n):
            for l in range(L): v1[0, k, l] = h * c[k, l] + (h + I[l]) * d[k, l]
        for k in range(m):                                          # check, opponent bets
            for l in range(L): w[k, l] = opp[k, l] * o1[1, k, l]
        sweep(n, Ma, Mb, Mr, Ms, m, Oa, Ob, Or, w, c, d)
        for k in range(n):
            for l in range(L): v2[0, k, l] = -I[l] * c[k, l]; v2[1, k, l] = h * c[k, l] + (h + I[l] + B[l]) * d[k, l]
        if not br:
            for k in range(n):
                for l in range(L): x[k, l] = mine[k, l] * s1[0, k, l]
        settle(reg[2:], tot[2:], s2, v2, x, ones, n, br, good, wt, c)
        for k in range(n):
            for l in range(L): v1[0, k, l] += c[k, l]
        for k in range(m):                                          # bet, opponent folds
            for l in range(L): w[k, l] = opp[k, l] * o2[0, k, l]
        compat(n, Ma, Mb, Ms, m, Oa, Ob, w, c)
        for k in range(n):
            for l in range(L): v1[1, k, l] = (P + I[l]) * c[k, l]
        for k in range(m):                                          # bet, opponent calls
            for l in range(L): w[k, l] = opp[k, l] * o2[1, k, l]
        sweep(n, Ma, Mb, Mr, Ms, m, Oa, Ob, Or, w, c, d)
        for k in range(n):
            for l in range(L): v1[1, k, l] += h * c[k, l] + (h + I[l] + B[l]) * d[k, l]
        settle(reg[:2], tot[:2], s1, v1, mine, mb, n, br, good, wt, out)
        return
    for k in range(m):                                              # opponent checked, hero checks
        for l in range(L): w[k, l] = opp[k, l] * o1[0, k, l]
    sweep(n, Ma, Mb, Mr, Ms, m, Oa, Ob, Or, w, c, d)
    for k in range(n):
        for l in range(L): v1[0, k, l] = h * c[k, l] + (h + I[l]) * d[k, l]
    for k in range(m):                                              # hero bets, opponent folds
        for l in range(L): w[k, l] = opp[k, l] * o1[0, k, l] * o2[0, k, l]
    compat(n, Ma, Mb, Ms, m, Oa, Ob, w, c)
    for k in range(n):
        for l in range(L): v1[1, k, l] = (P + I[l]) * c[k, l]
    for k in range(m):                                              # hero bets, opponent calls
        for l in range(L): w[k, l] = opp[k, l] * o1[0, k, l] * o2[1, k, l]
    sweep(n, Ma, Mb, Mr, Ms, m, Oa, Ob, Or, w, c, d)
    for k in range(n):
        for l in range(L): v1[1, k, l] += h * c[k, l] + (h + I[l] + B[l]) * d[k, l]
    settle(reg[:2], tot[:2], s1, v1, mine, mb, n, br, good, wt, out)
    for k in range(m):                                              # opponent bet
        for l in range(L): w[k, l] = opp[k, l] * o1[1, k, l]
    sweep(n, Ma, Mb, Mr, Ms, m, Oa, Ob, Or, w, c, d)
    for k in range(n):
        for l in range(L): v2[0, k, l] = -I[l] * c[k, l]; v2[1, k, l] = h * c[k, l] + (h + I[l] + B[l]) * d[k, l]
    settle(reg[2:], tot[2:], s2, v2, mine, ones, n, br, good, wt, x)
    for k in range(n):
        for l in range(L): out[k, l] += x[k, l]

# ---------------------------------------------------------------- one turn card
# turn slots of each player: check, bet | fold, call, raise (facing a bet) | fold, call (facing a raise)
@njit(**FAST)
def turn(p, t, G, tr0, trn, rimg, rcount, RN, RI, RA, RB, RR, RS, A, B_, SAME, regT, totT, srcT, regR, totR, srcR, mine, opp, P, It, Bt, Rt, Ir, Br, mb, mr, br, good, wt, out):
    f4 = np.float32; q = 1 - p; n = G[p]; m = G[q]; NF = It.shape[0]
    a, b, oa, ob, same = A[p], B_[p], A[q], B_[q], SAME[p]
    so = np.empty((7, m, NF), f4); two = np.ones((2, NF), f4)
    strat(srcT[:2], m, mb, so[:2]); strat(srcT[2:5], m, mr, so[2:5]); strat(srcT[5:], m, two, so[5:])
    s = np.zeros((7, n, NF), f4)
    if not br: strat(regT[:2], n, mb, s[:2]); strat(regT[2:5], n, mr, s[2:5]); strat(regT[5:], n, two, s[5:])
    # reach of the five histories that see a river: x-x, x-b-c, b-c, x-b-r-c, b-r-c
    RO = np.empty((m, L), f4); RM = np.zeros((n, L), f4)
    for who in range(2):
        z, w0, W, c = (so, opp, RO, m) if who == q else (s, mine, RM, n)
        for k in range(c):
            for f in range(NF):
                w = w0[k, f]; g = f * K
                if who == 0:
                    W[k, g] = w * z[0, k, f]; W[k, g + 1] = w * z[0, k, f] * z[3, k, f]; W[k, g + 2] = w * z[1, k, f]
                    W[k, g + 3] = w * z[0, k, f] * z[4, k, f]; W[k, g + 4] = w * z[1, k, f] * z[6, k, f]
                else:
                    W[k, g] = w * z[0, k, f]; W[k, g + 1] = w * z[1, k, f]; W[k, g + 2] = w * z[3, k, f]
                    W[k, g + 3] = w * z[1, k, f] * z[6, k, f]; W[k, g + 4] = w * z[4, k, f]
    V = np.zeros((n, L), f4); rm = np.empty((n, L), f4); ro = np.empty((m, L), f4); rv = np.empty((n, L), f4); inv44 = f4(1 / 44)
    for r in range(tr0, tr0 + trn):
        rn, rmn = RN[p][r], RN[q][r]; ix, ox = RI[p][r], RI[q][r]
        if not br:
            for k in range(rn): rm[k] = RM[ix[k]]
        for k in range(rmn): ro[k] = RO[ox[k]]
        river(p, rn, rmn, RA[p][r], RB[p][r], RR[p][r], RS[p][r], RA[q][r], RB[q][r], RR[q][r], regR[r], totR[r], srcR[r], rm, ro, P, Ir, Br, br, good, wt, rv)
        for g in range(rcount[r]):
            im = rimg[p][r, g]
            for k in range(rn):
                o = V[im[ix[k]]]; vk = rv[k]
                for l in range(L): o[l] += vk[l] * inv44
    c1 = np.empty((n, NF), f4); w = np.empty((m, NF), f4); v = np.empty((3, n, NF), f4); y = np.empty((n, NF), f4); top = np.empty((2, n, NF), f4); x = np.zeros((n, NF), f4)
    if p == 0:
        # check, opponent bets
        for k in range(m):
            for f in range(NF): w[k, f] = opp[k, f] * so[1, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): v[0, k, f] = -It[f] * c1[k, f]; v[1, k, f] = V[k, f * K + 1]; v[2, k, f] = V[k, f * K + 3]
        for k in range(m):                                          # raise, opponent folds
            for f in range(NF): w[k, f] = opp[k, f] * so[1, k, f] * so[5, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): v[2, k, f] += (P + It[f] + Bt[f]) * c1[k, f]; x[k, f] = mine[k, f] * s[0, k, f]
        settle(regT[2:5], totT[2:5], s[2:5], v, x, mr, n, br, good, wt, y)
        for k in range(n):
            for f in range(NF): top[0, k, f] = V[k, f * K] + y[k, f]
        # bet, opponent raises
        for k in range(m):
            for f in range(NF): w[k, f] = opp[k, f] * so[4, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): v[0, k, f] = -(It[f] + Bt[f]) * c1[k, f]; v[1, k, f] = V[k, f * K + 4]; x[k, f] = mine[k, f] * s[1, k, f]
        settle(regT[5:], totT[5:], s[5:], v[:2], x, two, n, br, good, wt, y)
        for k in range(m):                                          # bet, opponent folds
            for f in range(NF): w[k, f] = opp[k, f] * so[2, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): top[1, k, f] = y[k, f] + V[k, f * K + 2] + (P + It[f]) * c1[k, f]
        settle(regT[:2], totT[:2], s[:2], top, mine, mb, n, br, good, wt, out)
    else:
        # opponent bets
        for k in range(m):
            for f in range(NF): w[k, f] = opp[k, f] * so[1, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): v[0, k, f] = -It[f] * c1[k, f]; v[1, k, f] = V[k, f * K + 2]; v[2, k, f] = V[k, f * K + 4]
        for k in range(m):
            for f in range(NF): w[k, f] = opp[k, f] * so[1, k, f] * so[5, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): v[2, k, f] += (P + It[f] + Bt[f]) * c1[k, f]
        settle(regT[2:5], totT[2:5], s[2:5], v, mine, mr, n, br, good, wt, out)
        # opponent checks, hero bets, opponent raises
        for k in range(m):
            for f in range(NF): w[k, f] = opp[k, f] * so[0, k, f] * so[4, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): v[0, k, f] = -(It[f] + Bt[f]) * c1[k, f]; v[1, k, f] = V[k, f * K + 3]; x[k, f] = mine[k, f] * s[1, k, f]
        settle(regT[5:], totT[5:], s[5:], v[:2], x, two, n, br, good, wt, y)
        for k in range(m):
            for f in range(NF): w[k, f] = opp[k, f] * so[0, k, f] * so[2, k, f]
        compat(n, a, b, same, m, oa, ob, w, c1)
        for k in range(n):
            for f in range(NF): top[0, k, f] = V[k, f * K]; top[1, k, f] = y[k, f] + V[k, f * K + 1] + (P + It[f]) * c1[k, f]
        settle(regT[:2], totT[:2], s[:2], top, mine, mb, n, br, good, wt, y)
        for k in range(n):
            for f in range(NF): out[k, f] += y[k, f]
    for k in range(n):
        if a[k] == t or b[k] == t: out[k] = 0

@njit(parallel=True, **FAST)
def turns(p, T, G, tr0, trn, rimg, rcount, RN, RI, RA, RB, RR, RS, A, B, SAME, regT, totT, srcT, regR, totR, srcR, RMp, ROp, P, It, Bt, Rt, Ir, Br, mb, mr, br, good, wt, timg, tcount):
    """value of the nine flop histories, averaged over the turn cards"""
    n, m = G[p], G[1 - p]; nT = T.shape[0]; O = np.empty((nT, n, F), np.float32)
    for t in prange(nT):
        c = T[t]; mine = RMp.copy(); opp = ROp.copy()
        for k in range(n):
            if A[p][k] == c or B[p][k] == c: mine[k] = 0
        for k in range(m):
            if A[1 - p][k] == c or B[1 - p][k] == c: opp[k] = 0
        turn(p, c, G, tr0[t], trn[t], rimg, rcount, RN, RI, RA, RB, RR, RS, A, B, SAME, regT[t], totT[t], srcT[t], regR, totR, srcR, mine, opp, P, It, Bt, Rt, Ir, Br, mb, mr, br, good, wt, O[t])
    V = np.zeros((n, F), np.float32)
    for t in range(nT):
        for g in range(tcount[t]):
            im = timg[p][t, g]
            for k in range(n):
                for f in range(F): V[im[k], f] += O[t, k, f] / np.float32(45)
    return V

@njit(parallel=True, **FAST)
def shares(p, T, G, tr0, trn, rimg, rcount, RN, RI, RA, RB, RR, RS, timg, tcount, W):
    """all-in equity of every hand against each column of opponent weights, over every runout"""
    n = G[p]; nT = T.shape[0]; c_ = W.shape[1]; q = 1 - p
    N1 = np.zeros((nT, n, c_)); N2 = np.zeros((nT, n, c_))
    for t in prange(nT):
        a1 = np.zeros((n, c_)); a2 = np.zeros((n, c_))
        for r in range(tr0[t], tr0[t] + trn[t]):
            rn, rm = RN[p][r], RN[q][r]; w = np.empty((rm, c_), np.float32); c = np.empty((rn, c_), np.float32); d = np.empty((rn, c_), np.float32)
            for k in range(rm): w[k] = W[RI[q][r][k]]
            sweep(rn, RA[p][r], RB[p][r], RR[p][r], RS[p][r], rm, RA[q][r], RB[q][r], RR[q][r], w, c, d)
            for g in range(rcount[r]):
                im = rimg[p][r, g]
                for k in range(rn):
                    h = im[RI[p][r][k]]
                    for l in range(c_): a1[h, l] += (c[k, l] + d[k, l]) / 2; a2[h, l] += c[k, l]
        for g in range(tcount[t]):
            im = timg[p][t, g]
            for k in range(n):
                for l in range(c_): N1[t, im[k], l] += a1[k, l]; N2[t, im[k], l] += a2[k, l]
    return N1.sum(0) / np.maximum(N2.sum(0), 1e-12)

@njit(parallel=True, **FAST)
def deal_rivers(board, Rt, Rr, A, B, n, RN, RI, RA, RB, RR):
    for r in prange(Rr.shape[0]):
        t, c = Rt[r], Rr[r]; idx = np.empty(n, np.int64); val = np.empty(n, np.int64); k = 0; cs = np.empty(7, np.int64); cs[:3] = board; cs[3] = t; cs[4] = c
        for h in range(n):
            if A[h] == t or A[h] == c or B[h] == t or B[h] == c: continue
            cs[5] = A[h]; cs[6] = B[h]; idx[k] = h; val[k] = rank7(cs, 7); k += 1
        o = np.argsort(val[:k], kind="mergesort"); RN[r] = k
        for j in range(k): h = idx[o[j]]; RI[r, j] = h; RA[r, j] = A[h]; RB[r, j] = B[h]; RR[r, j] = val[o[j]]

def swap(c, x, y): s = c & 3; return c - s + (y if s == x else x if s == y else s)

def cards_left(board):
    """[(card, [suit swaps that give the equivalent cards])]; the first swap is always the identity.
    Two suits are twins when they hold the same ranks on the flop and on the board so far: the play up to here is then the same too."""
    on = lambda s: (sorted(c >> 2 for c in board[:3] if c & 3 == s), sorted(c >> 2 for c in board if c & 3 == s)); out = []
    for c in range(52):
        s = c & 3; twins = [x for x in range(4) if on(x) == on(s)]
        if c in board or s != twins[0]: continue
        out.append((c, [(s, x) for x in twins]))
    return out

class Flop:
    def __init__(z, board, ranges, pot, stack):
        z.board, z.P, z.S, z.it = list(board), float(pot), float(stack), 0
        z.H = [[(a, b, r[c], c) for a, b, c in COMBOS if r[c] > .02 and a not in board and b not in board] for r in ranges]
        z.G = np.array([len(h) for h in z.H]); z.w0 = [np.array([x[2] for x in h], np.float32) for h in z.H]
        A = [np.array([x[0] for x in h], np.int64) for h in z.H]; B = [np.array([x[1] for x in h], np.int64) for h in z.H]
        at = [{(a, b): k for k, (a, b, _, _) in enumerate(h)} for h in z.H]
        same = [np.array([at[1 - p].get((a, b), -1) for a, b, _, _ in z.H[p]], np.int64) for p in (0, 1)]
        def image(p, sw):
            f = lambda c: swap(c, *sw)
            return [at[p][tuple(sorted((f(a), f(b))))] for a, b, _, _ in z.H[p]]
        T = cards_left(board); z.T = np.array([c for c, _ in T]); tc = np.array([len(g) for _, g in T]); R = []; r0 = []; rn = []
        for c, _ in T: q = cards_left(board + [c]); r0.append(len(R)); rn.append(len(q)); R += [(c, x, g) for x, g in q]
        ti = tuple(np.zeros((len(T), 4, z.G[p]), np.int64) for p in (0, 1)); ri = tuple(np.zeros((len(R), 4, z.G[p]), np.int64) for p in (0, 1)); memo = {}
        for p in (0, 1):
            for X, D in ((T, ti[p]), (R, ri[p])):
                for k, x in enumerate(X):
                    for g, sw in enumerate(x[-1]):
                        if (p, sw) not in memo: memo[p, sw] = image(p, sw if sw[0] != sw[1] else (0, 0))
                        D[k, g] = memo[p, sw]
        nR = len(R); Rt = np.array([x[0] for x in R]); Rr = np.array([x[1] for x in R]); rc = np.array([len(x[2]) for x in R])
        RN = tuple(np.zeros(nR, np.int64) for _ in (0, 1)); RI, RA, RB, RR = (tuple(np.zeros((nR, z.G[p]), np.int64) for p in (0, 1)) for _ in range(4)); RS = tuple(np.full((nR, z.G[p]), -1, np.int64) for p in (0, 1))
        for p in (0, 1): deal_rivers(np.array(board), Rt, Rr, A[p], B[p], int(z.G[p]), RN[p], RI[p], RA[p], RB[p], RR[p])
        for p in (0, 1):
            for r in range(nR):
                inv = np.full(z.G[1 - p] + 1, -1); k = RN[1 - p][r]; inv[RI[1 - p][r][:k]] = np.arange(k); j = RN[p][r]; RS[p][r][:j] = inv[same[p][RI[p][r][:j]]]
        z.geo = (z.T, z.G, np.array(r0), np.array(rn), ri, rc, RN, RI, RA, RB, RR, RS); z.cards = (tuple(A), tuple(B), tuple(same)); z.timg = (ti, tc)
        z.sizes()
        f4 = np.float32; nT = len(T)
        z.rT, z.sT = ([np.zeros((nT, 7, z.G[p], F), f4) for p in (0, 1)] for _ in range(2)); z.rR, z.sR = ([np.zeros((nR, 4, z.G[p], L), f4) for p in (0, 1)] for _ in range(2))
        z.rF, z.sF = ([np.zeros((13, z.G[p], 1), f4) for p in (0, 1)] for _ in range(2))
        c = np.empty((z.G[0], 1), f4); compat(z.G[0], A[0], B[0], same[0], z.G[1], A[1], B[1], z.w0[1][:, None], c); z.norm = float(z.w0[0] @ c[:, 0])
    def sizes(z):
        r1 = lambda x: round(x * 10) / 10; P, S = z.P, z.S
        jam = lambda x, left, lim: left if x > left * lim else r1(x)
        z.bet = [jam(f * P, S, .75) for f in FLOP_BETS]; z.rse = [jam(3 * b, S, .6) if b < S else 0 for b in z.bet]
        It = [0, *z.bet, *z.bet, *z.rse, *z.rse]; Bt = []; Rt = []; Ir = []; Br = []
        for I in It:
            left = r1(S - I); b = jam(NEXT_BET * (P + 2 * I), left, .75) if left > 0 else 0; r = jam(3 * b, left, .6) if 0 < b < left else 0
            Bt.append(b); Rt.append(r)
            for J in (I, I + b, I + b, I + (r or b), I + (r or b)): l2 = r1(S - J); Ir.append(J); Br.append(jam(NEXT_BET * (P + 2 * J), l2, .75) if l2 > 0 else 0)
        f4 = lambda x: np.array(x, np.float32); one = np.ones(F, np.float32); z.pay = tuple(map(f4, (It, Bt, Rt, Ir, Br)))
        z.mb = np.stack([one, f4(Bt) > 0]).astype(np.float32); z.mr = np.stack([one, one, f4(Rt) > 0]).astype(np.float32)
        z.m3 = [np.ones((3, 1), np.float32) for _ in (0, 1)]
        for s in (0, 1):
            if not z.rse[s]: z.m3[s][2] = 0
        z.mf = np.ones((3, 1), np.float32)
        if z.bet[0] == z.bet[1]: z.mf[1] = 0
    # flop slots: check, bet small, bet big | for each size: fold, call, raise | for each size: fold, call (facing a raise)
    def play(z, p, src):
        n = int(z.G[p]); s = np.empty((13, n, 1), np.float32); two = np.ones((2, 1), np.float32); strat(src[:3], n, z.mf, s[:3])
        for q in (0, 1): strat(src[3 + 3 * q:6 + 3 * q], n, z.m3[q], s[3 + 3 * q:6 + 3 * q]); strat(src[9 + 2 * q:11 + 2 * q], n, two, s[9 + 2 * q:11 + 2 * q])
        return s
    def reach(z, p, s):
        w = z.w0[p][:, None] * np.ones(F, np.float32); s = s[:, :, 0]
        if p == 0:
            w[:, 0] *= s[0]
            for q in (0, 1): w[:, 1 + q] *= s[0] * s[4 + 3 * q]; w[:, 3 + q] *= s[1 + q]; w[:, 5 + q] *= s[0] * s[5 + 3 * q]; w[:, 7 + q] *= s[1 + q] * s[10 + 2 * q]
        else:
            w[:, 0] *= s[0]
            for q in (0, 1): w[:, 1 + q] *= s[1 + q]; w[:, 3 + q] *= s[4 + 3 * q]; w[:, 5 + q] *= s[1 + q] * s[10 + 2 * q]; w[:, 7 + q] *= s[5 + 3 * q]
        return w
    def walk(z, p, br=False, keep=None):
        """one pass for player p against the opponent's current (or, for br, average) strategy"""
        q = 1 - p; n = int(z.G[p]); A, B, same = z.cards; f4 = np.float32; P = z.P; good = f4(0); wt = f4(0)
        if not br: u = (z.it - 1) ** 1.5; good = f4(u / (u + 1)); wt = f4((z.it / 100) ** 4)
        src = (z.sF, z.sT, z.sR) if br else (z.rF, z.rT, z.rR)
        so = z.play(q, src[0][q]); s = z.play(p, src[0][p]); ro = z.reach(q, so); rm = z.reach(p, s)
        V = turns(p, *z.geo, *z.cards, z.rT[p], z.sT[p], src[1][q], z.rR[p], z.sR[p], src[2][q], rm, ro, P, *z.pay, z.mb, z.mr, br, good, wt, *z.timg)
        w0 = z.w0[q][:, None]; me = z.w0[p][:, None]
        def cm(w): c = np.empty((n, 1), f4); compat(n, A[p], B[p], same[p], int(z.G[q]), A[q], B[q], w.astype(f4), c); return c
        def node(a, m, v, mine, mask, opp=None):
            v = np.ascontiguousarray(np.stack(v).astype(f4)); o = np.empty((n, 1), f4)
            if keep is not None: keep[a] = v[:, :, 0], opp
            settle(z.rF[p][a:a + m], z.sF[p][a:a + m], s[a:a + m], v, mine.astype(f4), mask, n, br, good, wt, o); return o
        two = np.ones((2, 1), f4); g = lambda f: V[:, f:f + 1]; root = [g(0), None, None]
        if p == 0:
            for t in (0, 1):
                b, r = z.bet[t], z.rse[t]; w = w0 * so[1 + t]; rf = so[9 + 2 * t]
                root[0] = root[0] + node(3 + 3 * t, 3, [0 * cm(w), g(1 + t), g(5 + t) + (P + b) * cm(w * rf)], me * s[0], z.m3[t], w)
                w = w0 * so[5 + 3 * t]; y = node(9 + 2 * t, 2, [-b * cm(w), g(7 + t)], me * s[1 + t], two, w)
                root[1 + t] = y + g(3 + t) + P * cm(w0 * so[3 + 3 * t])
            return node(0, 3, root, me, z.mf, w0)[:, 0]
        out = 0
        for t in (0, 1):
            b, r = z.bet[t], z.rse[t]; w = w0 * so[1 + t]; rf = so[9 + 2 * t]
            out = out + node(3 + 3 * t, 3, [0 * cm(w), g(3 + t), g(7 + t) + (P + b) * cm(w * rf)], me, z.m3[t], w)
            w = w0 * so[0] * so[5 + 3 * t]; y = node(9 + 2 * t, 2, [-b * cm(w), g(5 + t)], me * s[1 + t], two, w)
            root[1 + t] = y + g(1 + t) + P * cm(w0 * so[0] * so[3 + 3 * t])
        return (out + node(0, 3, root, me, z.mf, w0 * so[0]))[:, 0]
    def step(z, k):
        for _ in range(k):
            z.it += 1
            for p in (0, 1): z.walk(p)
    def gap(z, keep=None):
        """what a perfect opponent wins on top of equilibrium, as a share of the pot"""
        g = sum(float(z.w0[p].astype(np.float64) @ z.walk(p, True, None if keep is None else keep[p])) for p in (0, 1))
        return (g / z.norm - z.P) / 2 / z.P
    def solution(z):
        """per player and decision: frequencies, EVs against the first action, equities"""
        keep = [{}, {}]; gap = z.gap(keep); A, B, same = z.cards; S = [z.play(p, z.sF[p])[:, :, 0] for p in (0, 1)]; out = []
        for p in (0, 1):
            q = 1 - p; n = int(z.G[p]); o = S[q]; w = z.w0[q] * (1 if p == 0 else o[0]); cols = [w]
            for t in (0, 1): cols.append(w * (1 - o[3 + 3 * t]))                                          # called or raised
            for t in (0, 1): v = z.w0[q] * o[1 + t]; cols += [v, v * o[10 + 2 * t]]                       # facing a bet; raise called
            for t in (0, 1): cols.append(z.w0[q] * (o[5 + 3 * t] if p == 0 else o[0] * o[5 + 3 * t]))     # facing a raise
            eq = shares(p, *z.geo, *z.timg, np.stack(cols, 1).astype(np.float32)); nodes = []
            for a, m, e in ((0, 3, [0, 1, 2]), (3, 3, [3, 4]), (6, 3, [5, 6]), (9, 2, [7]), (11, 2, [8])):
                v, opp = keep[p][a]; c = np.empty((n, 1), np.float32); compat(n, A[p], B[p], same[p], int(z.G[q]), A[q], B[q], (opp * np.ones(1)).astype(np.float32), c)
                v = v / np.maximum(c[:, 0], 1e-9); nodes.append(dict(f=S[p][a:a + m], ev=np.clip(v - v[0], -300, 300), eq=eq[:, e].T))
            out.append(nodes)
        return gap, out

def right(f, ev, pot):
    """the site's verdict for every action: is it right to take it?"""
    raw = ev.max(0) - ev; return (raw < max(.02, .004 * pot)) | ((f >= .1) & (raw < max(.1, .04 * pot)))

def solve(board, ranges, pot, stack, goal=.0025, most=400, log=None):
    z = Flop(board, ranges, pot, stack); early = None; t0 = time.time()
    while True:
        z.step(20); g = z.gap()
        if log: log(f"    {z.it:>4} iterations, gap {g * 100:.3f}% of the pot, {time.time() - t0:.0f}s")
        if early is None and g < 3 * goal: early = z.solution()[1]
        if g < goal or z.it >= most: break
    g, sol = z.solution()
    for p in (0, 1):                                  # hands whose verdict still moved between the rough and the final solution are not asked
        for a, b in zip(sol[p], (early or sol)[p]): a["ok"] = (right(a["f"], a["ev"], pot) == right(b["f"], b["ev"], pot)).all(0)
    return z, g, sol

# ---------------------------------------------------------------- spots from the preflop model
def load(n): s = open(f"../data/preflop_{n}.js").read(); return json.loads(s[s.index("]=") + 2:s.rindex(";")])["cash"]
def spot(n, rnd, d):
    """a cash pot against the big blind, as in postflopSpot() in app.js"""
    last = n - 1; i = 0 if n == 2 else rnd.choice([x for x in (n - 5, n - 4, n - 3, n - 3, n - 2) if x >= 0]); three = rnd.random() < .3
    p = d["pair"][f"{i}-{last}"]; o = d["open"][i]["s"][1]; bb = [x / 100 for x in p["vo"]["s"][2 if three else 1]]
    op = [x * y / 1e4 for x, y in zip(o, p["v3"]["s"][1])] if three else [x / 100 for x in o]; put = p["t"] if three else p["o"]
    board = rnd.sample(range(52), 3); suits = {}; board = sorted(board, key=lambda c: (c >> 2, c & 3))
    for c in board: suits.setdefault(c & 3, len(suits))
    board = sorted(c - (c & 3) + suits[c & 3] for c in board)          # same flop, suits renamed in order of appearance
    return dict(n=n, i=i, three=three, board=board, ip=bool(p["ip"])), ([bb, op] if p["ip"] else [op, bb]), round(2 * put + p["dead"], 2), 100 - put
name = lambda s: f"{s['n']}{'abcdefgh'[s['i']]}{3 if s['three'] else 2}" + "".join(RANKS[c >> 2] + "shdc"[c & 3] for c in s["board"])
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()

def save(s, z, g, sol, pot, stack, path):
    combo = {(a, b): k for k, (a, b, _) in enumerate(COMBOS)}; u8 = lambda x: np.clip(np.round(x), 0, 255).astype(np.uint8)
    out = {**s, "pot": pot, "stack": stack, "bet": z.bet, "raise": z.rse, "t": z.it, "gap": round(g, 5), "p": [
        {"h": b64(np.array([combo[a, b] for a, b, _, _ in z.H[p]], np.uint16)), "w": b64(u8(z.w0[p] * 250)),
         "f": b64(np.concatenate([u8(x["f"] * 200) for x in sol[p]])), "ev": b64(np.concatenate([np.clip(np.round(x["ev"] * 100), -32000, 32000).astype(np.int16) for x in sol[p]])),
         "eq": b64(np.concatenate([u8(x["eq"] * 250) for x in sol[p]])), "ok": b64(np.stack([x["ok"].astype(np.uint8) for x in sol[p]]))} for p in (0, 1)]}
    with open(path, "w", newline="\n") as f: f.write("flopIn(" + json.dumps(name(s)) + "," + json.dumps(out, separators=(",", ":")) + ");\n")

if __name__ == "__main__":
    want = {int(a.split(":")[0]): int(a.split(":")[1]) for a in sys.argv[1:] if ":" in a} or {n: int(sys.argv[1]) if len(sys.argv) > 1 else 24 for n in (2, 3, 6, 9)}
    if os.name == "nt": import ctypes; ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), 0x4000)   # stay out of the way of other programs
    os.makedirs("../data/flop", exist_ok=True); t0 = time.time()
    def index():
        ids = sorted(f[:-3] for f in os.listdir("../data/flop") if f.endswith(".js"))
        with open("../data/flops.js", "w", newline="\n") as f: f.write("window.FLOPS=" + json.dumps(ids, separators=(",", ":")) + ";\n")
        return ids
    rnds = {n: random.Random(1000 + n) for n in want}; pre = {n: load(n) for n in want}
    for k in range(max(want.values())):
        for n in want:
            if k >= want[n]: continue
            s, ranges, pot, stack = spot(n, rnds[n], pre[n]); path = f"../data/flop/{name(s)}.js"
            if os.path.exists(path): continue
            z, g, sol = solve(s["board"], ranges, pot, stack); save(s, z, g, sol, pot, stack, path + ".tmp"); os.replace(path + ".tmp", path); index()
            print(f"{name(s)} hands {z.G[0]}x{z.G[1]} rivers {len(z.geo[4][0])} {z.it} iterations, gap {g * 100:.3f}%, asked {np.mean([x['ok'].mean() for p in sol for x in p]) * 100:.0f}%, {os.path.getsize(path) // 1024}KB, {time.time() - t0:.0f}s", flush=True); del z
    index()

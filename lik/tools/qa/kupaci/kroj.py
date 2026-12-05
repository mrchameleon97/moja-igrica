# Python preslika polja kupaćeg iz lik/swim.js (suitField) – za brzu provjeru izvan preglednika
import numpy as np
def ss(a, b, v): t = np.clip((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
mix = lambda a, b, t: a + (b - a) * t
def field(R, A):
    x, y, z = np.abs(R[..., 0]), R[..., 1], R[..., 2]
    front = ss(-0.02, 0.03, z - 0.03)
    # --- gornji dio
    topF = 1.205 + 0.095 * ss(0.004, 0.082, x) - 0.05 * ss(0.098, 0.15, x)
    topB = 1.212 + 0.035 * ss(0.10, 0.15, x)
    top = mix(topB, topF, front)
    bot = mix(1.183, 1.137, front)
    braD = np.minimum(y - bot, top - y)
    # naramenica: kut oko osi ramena (y-z ravnina), sredina trake po x ovisi o kutu
    dz, dy = z - 0.035, y - 1.30
    th = np.arctan2(-(dz + dy), dy - dz) + 2.356  # 0 sprijeda, π/2 vrh ramena, π straga; prekid kuta je unutar košarice
    xsF = 0.083 + 0.017 * np.clip((y - 1.30) / 0.13, 0, 1); xsB = 0.088 + 0.012 * np.clip((y - 1.21) / 0.22, 0, 1)
    xs = mix(xsF, xsB, ss(1.3, 1.85, th))
    strapD = np.minimum(np.minimum(0.0115 - np.abs(x - xs), y - (bot + 0.012)), 1.47 - y)
    # --- donji dio
    CR = 0.822
    cutF = CR - 0.012 + ss(0.035, 0.16, x) * (0.935 - CR)
    cutB = CR - 0.012 + ss(0.035, 0.175, x) * (0.878 - CR)
    cut = mix(cutB, cutF, front)
    waist = mix(0.962, 0.952, front) + 0.012 * ss(0.08, 0.16, x)
    briefD = np.minimum(y - cut, waist - y)
    d = np.maximum(np.maximum(braD, strapD), briefD)
    return np.minimum(d, (0.8 - A) * 0.04)
def grad(R, A, I):  # nagib polja po površini (kao prepareSwimsuit u swim.js)
    D = field(R, A); G = np.full(len(R), 0.35)
    for k in range(3):
        i, j = I[:, k], I[:, (k + 1) % 3]; l = np.linalg.norm(R[i] - R[j], axis=1)
        gr = np.minimum(3, np.abs(D[i] - D[j]) / np.maximum(l, 1e-5)); gr[l <= 1e-5] = 0
        np.maximum.at(G, i, gr); np.maximum.at(G, j, gr)
    return G
def mask(Rb, Ab, Gb, hit, px=0.0015):  # maska i porub po pikselu (px ~ veličina piksela u m)
    dist = field(Rb, Ab) / np.maximum(Gb, 0.05)
    m = np.clip(dist / px * 0.5 + 0.5, 0, 1); tr = m * np.clip((0.004 - dist) / px * 0.5 + 0.5, 0, 1)
    m[~hit] = 0; tr[~hit] = 0
    return m, tr

def XS_pts(R):
    x, y, z = np.abs(R[..., 0]), R[..., 1], R[..., 2]
    dz, dy = z - 0.035, y - 1.30; th = np.arctan2(-(dz + dy), dy - dz) + 2.356
    return mix(0.083 + 0.017 * np.clip((y - 1.30) / 0.13, 0, 1), 0.088 + 0.012 * np.clip((y - 1.21) / 0.22, 0, 1), ss(1.3, 1.85, th))

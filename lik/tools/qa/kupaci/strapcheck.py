# neprekinutost naramenice: gusto uzorkovanje površine (baricentrično, kao fragment shader); za svaki kut oko
# ramena udaljenost sredine trake do ruba (negativno = rupa). python3 strapcheck.py
import numpy as np, sys, importlib
exec(open('load.py').read())
F = importlib.import_module('kroj')
G = F.grad(R, A, I)
c = R[I].mean(1)
sel = I[(np.abs(c[:, 0]) > 0.04) & (np.abs(c[:, 0]) < 0.16) & (c[:, 1] > 1.1) & (c[:, 1] < 1.5)]
k = 14; ws = np.array([(i / k, j / k, 1 - (i + j) / k) for i in range(k + 1) for j in range(k + 1 - i)])
Rs = np.einsum('sk,tkd->tsd', ws, R[sel]).reshape(-1, 3); As = np.einsum('sk,tk->ts', ws, A[sel]).ravel(); Gs = np.einsum('sk,tk->ts', ws, G[sel]).ravel()
dist = F.field(Rs, As) / np.maximum(Gs, 0.05)
th = np.arctan2(Rs[:, 1] - 1.30, Rs[:, 2] - 0.035)
for side in (1, -1):
    m = Rs[:, 0] * side > 0
    worst = (9, 0)
    out = []
    for t in np.arange(0.35, 2.75, 0.1):  # od vrha košarice preko ramena do leđne trake
        b = m & (np.abs(th - t) < 0.05) & (np.hypot(Rs[:, 1] - 1.30, Rs[:, 2] - 0.035) > 0.04)
        rr = np.hypot(Rs[:, 1] - 1.30, Rs[:, 2] - 0.035)
        # vanjska površina po x-odsječcima od 1 mm: za svaki odsječak uzorak s najvećim polumjerom
        xb = np.floor(np.abs(Rs[b, 0]) * 1000).astype(int); rb = rr[b]; db = dist[b]
        o = np.lexsort((-rb, xb)); xb, db = xb[o], db[o]; first = np.r_[True, xb[1:] != xb[:-1]]
        xs_, ins = xb[first], db[first] > 0
        # najdulji neprekinut niz odsječaka unutar trake
        w = best = 0; prev = None
        for xv, iv in zip(xs_, ins):
            w = (w + 1 if (iv and prev is not None and xv == prev + 1 and w) else (1 if iv else 0)); best = max(best, w); prev = xv
        w = best / 1000
        out.append(f'{t:.1f}:{w*100:.1f}')
        if w < worst[0]: worst = (w, t)
    print('LR'[side < 0], 'širina [cm] po kutu:', ' '.join(out))
    print('   najuže', f'{worst[0]*100:.1f} cm @ {worst[1]:.1f} rad')
# središnja linija: udaljenost do ruba na vanjskoj površini točno ispod sredine trake (polovica širine)
ss = lambda a, b, v: np.clip((v - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((v - a) / (b - a), 0, 1))
XS = getattr(F, 'XS', lambda t: 0.083 + 0.017 * ss(0.15, 1.45, t) - 0.012 * ss(1.75, 2.6, t))
rr = np.hypot(Rs[:, 1] - 1.30, Rs[:, 2] - 0.035)
for side in (1, -1):
    row = []
    for t in np.arange(0.2, 2.8, 0.05):
        b = (Rs[:, 0] * side > 0) & (np.abs(th - t) < 0.025) & (np.abs(np.abs(Rs[:, 0]) - (F.XS_pts(Rs) if hasattr(F, 'XS_pts') else XS(t))) < 0.0015)
        if not b.any(): row.append(' --'); continue
        j = np.argmax(np.where(b, rr, -1)); row.append(f'{dist[j]*1000:3.0f}')
    print('LR'[side < 0], 'sredina→rub [mm] θ 0.2..2.8:', ' '.join(row))

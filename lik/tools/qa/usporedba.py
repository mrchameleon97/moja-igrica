# Usporedba držanja i kretanja dvaju likova: kosturi svedeni na istu visinu i nacrtani jedan preko drugoga
# (profil i sprijeda) u istoj fazi pokreta, putanje zglobova kroz vrijeme i tablica kutova držanja.
# python3 usporedba.py ona.json on.json izlazna_mapa [scenarij,...]
import json, sys, os
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

A, B, OUT = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])), sys.argv[3]
ONLY = sys.argv[4].split(',') if len(sys.argv) > 4 else None
os.makedirs(OUT, exist_ok=True)
LOOP = {'walk', 'run', 'uphill', 'downhill', 'walkturn'}
BONES = [('root', 'spine05'), ('spine05', 'spine03'), ('spine03', 'spine01'), ('spine01', 'neck01'), ('neck01', 'head'), ('head', 'headTop'), ('head', 'nose'),
         ('neck01', 'clavicleL'), ('clavicleL', 'upperarm01L'), ('upperarm01L', 'lowerarm01L'), ('lowerarm01L', 'wristL'), ('wristL', 'finger3-1L'),
         ('neck01', 'clavicleR'), ('clavicleR', 'upperarm01R'), ('upperarm01R', 'lowerarm01R'), ('lowerarm01R', 'wristR'), ('wristR', 'finger3-1R'),
         ('root', 'upperleg01L'), ('upperleg01L', 'lowerleg01L'), ('lowerleg01L', 'footL'), ('footL', 'toe3-1L'),
         ('root', 'upperleg01R'), ('upperleg01R', 'lowerleg01R'), ('lowerleg01R', 'footR'), ('footR', 'toe3-1R')]


def local(f):
    """zglobovi u prostoru lika: x = desno, y = gore (od tla), z = naprijed; ishodište ispod zdjelice"""
    h = f['heading']; c, s = np.cos(h), np.sin(h); rx, _, rz = f['J']['root']
    g = min(f['lowL'][1], f['lowR'][1]) if f['lowL'] and f['lowR'] else 0
    out = {}
    for k, (x, y, z) in f['J'].items():
        dx, dz = x - rx, z - rz
        out[k] = np.array([dx * c - dz * s, y - g, dx * s + dz * c])
    return out


def height(F):
    """visina lika u stajanju (vrh glave iznad tla) – za svođenje na istu visinu"""
    return np.median([local(f)['headTop'][1] for f in F[:20]])


def phases(F, n):
    """ciklus: početak zaključavanja lijevog stopala u ustaljenom hodu; vraća indekse kadrova za n faza"""
    t = np.array([f['t'] for f in F]); lk = np.array([f['lockL'] for f in F])
    up = [i for i in range(1, len(F)) if lk[i - 1] < 0.5 <= lk[i] and 1.5 < t[i] < t[-1] - 1.5]
    if len(up) < 2: return np.linspace(len(F) * 0.3, len(F) * 0.7, n).astype(int), None
    i0, i1 = up[0], up[1]
    return np.round(np.linspace(i0, i1, n, endpoint=False)).astype(int), (t[i0], t[i1])


def deg(v): return np.degrees(v)


def angles(L):
    """kutovi držanja (°): + znači naprijed / prema van / gore"""
    a = {}
    up = lambda v: v / np.linalg.norm(v)
    trunk = L['neck01'] - L['root']
    a['nagib trupa (naprijed)'] = deg(np.arctan2(trunk[2], trunk[1]))
    lo, hi = L['spine03'] - L['root'], L['neck01'] - L['spine03']
    a['savijenost leđa (prsni dio prema donjem)'] = deg(np.arctan2(hi[2], hi[1]) - np.arctan2(lo[2], lo[1]))
    nk = L['headTop'] - L['neck01']
    a['glava naprijed (vrat–tjeme prema okomici)'] = deg(np.arctan2(nk[2], nk[1]))
    a['glava naprijed prema trupu'] = a['glava naprijed (vrat–tjeme prema okomici)'] - a['nagib trupa (naprijed)']
    nose = L['nose'] - L['head']
    a['nos gore (nagib glave)'] = deg(np.arctan2(nose[1], np.hypot(nose[0], nose[2])))
    for s, sg in (('L', 1), ('R', -1)):
        sh, el, wr = L['upperarm01' + s], L['lowerarm01' + s], L['wrist' + s]
        a['rame podignuto ' + s + ' (rame iznad vrata, cm/visina)'] = (sh[1] - L['neck01'][1]) * 100
        ua = el - sh
        a['nadlaktica od tijela ' + s] = deg(np.arctan2(sg * ua[0], -ua[1]))
        a['nadlaktica naprijed ' + s] = deg(np.arctan2(ua[2], -ua[1]))
        fa = wr - el
        a['lakat savijen ' + s] = deg(np.arccos(np.clip(up(ua) @ up(fa), -1, 1)))
        a['šaka od bedra ' + s + ' (cm/visina)'] = (sg * (wr[0] - L['upperleg01' + s][0])) * 100
        hp, kn, an = L['upperleg01' + s], L['lowerleg01' + s], L['foot' + s]
        th, sn = kn - hp, an - kn
        # koljeno od crte kuk–gležanj prema unutra (bočno, % visine); kut u čeonoj ravnini se pri savijenom koljenu
        # (potkoljenica vodoravno unatrag) preokreće preko ±180°, a ovaj pomak ne
        ha = an - hp; tt = np.clip((kn - hp) @ ha / max(ha @ ha, 1e-9), 0, 1)
        a['koljeno prema unutra ' + s + ' (cm/visina)'] = -sg * (kn[0] - (hp[0] + tt * ha[0])) * 100
        a['bedro naprijed ' + s] = deg(np.arctan2(th[2], -th[1]))
        a['koljeno savijeno ' + s] = deg(np.arccos(np.clip(up(th) @ up(sn), -1, 1)))
    a['razmak stopala (cm/visina)'] = abs(L['footL'][0] - L['footR'][0]) * 100
    a['razmak koljena (cm/visina)'] = abs(L['lowerleg01L'][0] - L['lowerleg01R'][0]) * 100
    a['širina ramena (cm/visina)'] = abs(L['upperarm01L'][0] - L['upperarm01R'][0]) * 100
    a['visina zdjelice (cm/visina)'] = L['root'][1] * 100
    return a


def draw(ax, L, ox, view, col, lw, alpha=1):
    for a, b in BONES:
        if a not in L or b not in L: continue
        pa, pb = L[a], L[b]
        xa, xb = (pa[2], pb[2]) if view == 'side' else (-pa[0], -pb[0])
        c = col if isinstance(col, str) else (col[0] if a.endswith('L') or b.endswith('L') else col[1] if a.endswith('R') or b.endswith('R') else col[2])
        ax.plot([ox + xa, ox + xb], [pa[1], pb[1]], c=c, lw=lw, alpha=alpha, solid_capstyle='round')


rows = []
for name in (ONLY or [n for n in B if n in A]):
    FA, FB = A[name], B[name]
    hA, hB = height(A['idle']), height(B['idle'])
    if name in LOOP:
        iA, tA = phases(FA, 8); iB, tB = phases(FB, 8)
    else:
        idx = np.linspace(len(FA) * 0.08, len(FA) * 0.92, 8).astype(int); iA, iB = idx, np.minimum(idx, len(FB) - 1); tA = tB = None
    norm = lambda L, h: {k: v / h for k, v in L.items()}
    fig = plt.figure(figsize=(20, 11.5), dpi=75)
    gs = fig.add_gridspec(3, 4, height_ratios=[1.25, 1.25, 1])
    for vi, view in enumerate(('side', 'front')):
        ax = fig.add_subplot(gs[vi, :]); ax.set_aspect('equal'); ax.axis('off')
        for j, (ia, ib) in enumerate(zip(iA, iB)):
            ox = j * 0.62
            LA, LB = norm(local(FA[ia]), hA), norm(local(FB[ib]), hB)
            ax.plot([ox - 0.28, ox + 0.28], [0, 0], c='0.75', lw=0.8)
            draw(ax, LA, ox, view, '#c8a2c8', 5.0, 0.55)      # ona: široka svijetla linija
            draw(ax, LB, ox, view, ('tab:blue', 'tab:red', 'k'), 1.6)  # on: tanka, lijevo plavo, desno crveno
            lab = f"faza {j}/8" if tA else f"{FA[ia]['t']:.1f} s"
            ax.text(ox, -0.07, lab, ha='center', fontsize=9)
        ax.set_title(('PROFIL (naprijed = desno)' if view == 'side' else 'SPRIJEDA (lijeva strana lika = lijevo)') +
                     '   široko ljubičasto = ona, tanko = on (plavo lijevo, crveno desno); oba svedena na istu visinu', fontsize=10, loc='left')
    # putanje zglobova kroz vrijeme (profil, u prostoru lika)
    for k, (jn, lab) in enumerate((('headTop', 'tjeme'), ('wristL', 'lijevi zglob šake'), ('lowerleg01L', 'lijevo koljeno'), ('footL', 'lijevi gležanj'))):
        ax = fig.add_subplot(gs[2, k]); ax.set_aspect('equal')
        for F, h, c, lw in ((FA, hA, '#b07ab0', 3), (FB, hB, 'k', 1.2)):
            P = np.array([local(f)[jn] / h for f in F if f['t'] > 1])
            ax.plot(P[:, 2], P[:, 1], c=c, lw=lw, alpha=0.8)
        ax.set_title(f'putanja: {lab} (profil)', fontsize=9); ax.grid(alpha=0.3)
    fig.suptitle(f'{name}: ona (ljubičasto) i on (crno) – držanje i kretanje u istoj fazi', fontsize=12)
    fig.tight_layout(); fig.savefig(f'{OUT}/{name}.png'); plt.close(fig)
    # kutovi: srednja vrijednost i raspon po scenariju
    angA = [angles(norm(local(f), hA)) for f in FA if f['t'] > 1]
    angB = [angles(norm(local(f), hB)) for f in FB if f['t'] > 1]
    for key in angA[0]:
        a = np.array([x[key] for x in angA]); b = np.array([x[key] for x in angB])
        rows.append((name, key, a.mean(), a.min(), a.max(), b.mean(), b.min(), b.max()))

with open(f'{OUT}/kutovi.txt', 'w') as fo:
    cur = None
    for name, key, am, a0, a1, bm, b0, b1 in rows:
        if name != cur: fo.write(f'\n== {name}\n{"":52} {"ona prosjek [raspon]":>24} {"on prosjek [raspon]":>24}  razlika\n'); cur = name
        flag = '  <<<' if abs(bm - am) > (6 if 'cm' not in key else 2) else ''
        fo.write(f'{key:52} {am:7.1f} [{a0:6.1f} {a1:6.1f}] {bm:9.1f} [{b0:6.1f} {b1:6.1f}] {bm - am:7.1f}{flag}\n')
print(open(f'{OUT}/kutovi.txt').read())

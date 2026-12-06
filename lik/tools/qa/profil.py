"""Presjek tijela po sredini (linija leđa i prednja linija) – usporedba držanja dvaju likova.

Mjeri se na mreži (qa.js s PROFIL=1), a ne na zglobovima: kosti kralježnice ne leže na istom mjestu u tijelu
kod oba modela, pa kutovi među zglobovima ne govore kako tijelo stvarno stoji.

  PROFIL=1 URL='...&lik=ona' node qa.js ona.json idle,walk
  python3 profil.py izlaz.png ona.json:ona on.json:on [on2.json:on-novo ...]

Oba lika su svedena na istu visinu (vrh glave = 1), vodoravno je ishodište sredina između gležnjeva
(točka oslonca), naprijed je desno. U hodu se prosječi po cijelom ciklusu.
"""
import json, sys
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

out, specs = sys.argv[1], sys.argv[2:]
COL = ['#c9a0cc', '#222222', '#d62728', '#1f77b4']
WID = [7, 1.6, 1.6, 1.6]


def profile(frames):
    fr, bk = [], []
    for r in frames[30:]:
        if 'prof' not in r:
            continue
        h = r['heading']; f = np.array([np.sin(h), 0, np.cos(h)])
        J = r['J']; root = np.array(J['root'])
        ank = (np.array(J['footL']) + np.array(J['footR'])) / 2
        o = (ank - root) @ f
        a = np.array([np.nan if v is None else v - o for v in r['prof'][0]])
        b = np.array([np.nan if v is None else v - o for v in r['prof'][1]])
        fr.append(a); bk.append(b)
    fr, bk = np.nanmean(fr, 0), np.nanmean(bk, 0)
    top = max(np.max(np.nonzero(~np.isnan(v))[0]) for v in (fr, bk)) + 1
    y = (np.arange(200) + 0.5) / top
    return y, fr, bk, top


scen = ['idle', 'walk']
fig, ax = plt.subplots(1, len(scen), figsize=(5.2 * len(scen), 8.5))
data = {}
for k, sp in enumerate(specs):
    fn, name = sp.split(':')
    D = json.load(open(fn))
    for j, sc in enumerate(scen):
        if sc not in D:
            continue
        y, fr, bk, top = profile(D[sc])
        fr, bk = fr * 100 / top, bk * 100 / top  # u visinama tijela (m → cm, kroz visinu u cm)
        a = ax[j]
        ok = ~np.isnan(fr)
        a.plot(fr[ok], y[ok], color=COL[k], lw=WID[k], label=name if j == 0 else None, solid_capstyle='round')
        ok = ~np.isnan(bk)
        a.plot(bk[ok], y[ok], color=COL[k], lw=WID[k], solid_capstyle='round')
        data.setdefault(sc, {})[name] = (y, fr, bk)
for j, sc in enumerate(scen):
    a = ax[j]
    a.set_title(f'{sc}: presjek po sredini tijela (profil, naprijed = desno)', fontsize=9)
    a.axvline(0, color='#999', lw=0.6, ls='--')
    a.set_aspect('equal'); a.set_ylim(0.38, 1.01); a.grid(alpha=0.3)
    a.set_xlabel('naprijed od gležnjeva (visina tijela = 1)')
fig.legend(loc='upper center', ncol=len(specs), fontsize=9)
plt.tight_layout(rect=(0, 0, 1, 0.96))
plt.savefig(out, dpi=110)

# tablica: položaj karakterističnih točaka linije leđa i prednje linije (u % visine, + naprijed)
H = [('potiljak', 0.92), ('vrat straga', 0.85), ('lopatice', 0.76), ('struk straga', 0.64), ('stražnjica', 0.52)]
F = [('lice/brada', 0.90), ('prsa', 0.74), ('trbuh', 0.62), ('prepone', 0.53)]
for sc, d in data.items():
    print('==', sc)
    names = list(d)
    print(f"{'':16}" + ''.join(f'{n:>12}' for n in names))
    for lab, h in H:
        row = []
        for n in names:
            y, fr, bk = d[n]
            m = (y > h - 0.012) & (y < h + 0.012)
            row.append(np.nanmean(bk[m]) * 100)
        print(f'{lab:16}' + ''.join(f'{v:12.1f}' for v in row))
    for lab, h in F:
        row = []
        for n in names:
            y, fr, bk = d[n]
            m = (y > h - 0.012) & (y < h + 0.012)
            row.append(np.nanmean(fr[m]) * 100)
        print(f'{lab:16}' + ''.join(f'{v:12.1f}' for v in row))

# provjera da se mreža u pozi nigdje ne rastvara: kopije vrhova na šavu UV-a (isti položaj u mirovanju) moraju i u
# pozi biti na istom mjestu, a spojena mreža ne smije imati rubnih bridova (rupa). Ulaz: izvoz dump.js.
# python3 pukotine.py
import numpy as np, collections
exec(open('load.py').read())
def weld(X, q):
    _, inv = np.unique(np.round(X * q).astype(np.int64), axis=0, return_inverse=True); return inv.ravel()
g = collections.defaultdict(list)
for i, k in enumerate(weld(R, 1e5)): g[k].append(i)
bad = sorted(((max(np.linalg.norm(P[a] - P[l[0]]) for a in l), l) for l in g.values() if len(l) > 1), reverse=True)
print(f'najveći razmak kopija vrha u pozi: {bad[0][0]*1000:.2f} mm')
for d, l in bad[:5]:
    if d > 1e-4: print(f'  {d*1000:.1f} mm  vrhovi {l}  mirovanje {R[l[0]].round(3)}  kost {names[B[l[0]]]}')
w = weld(P, 1e4); E = collections.Counter()
for a, b, c in w[I]:
    for u, v in ((a, b), (b, c), (c, a)): E[(min(u, v), max(u, v))] += 1
print('rubnih bridova u pozi (rupe):', sum(1 for c in E.values() if c == 1))

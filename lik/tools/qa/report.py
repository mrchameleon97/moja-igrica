# Analiza QA mjerenja: tablica nalaza + jedna slika po scenariju (grafovi + kostur iz profila i sprijeda)
# python3 report.py data.json outdir [usporedba.json]
import json, sys, os, numpy as np
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt

D = json.load(open(sys.argv[1])); OUT = sys.argv[2]; os.makedirs(OUT, exist_ok=True)
B = json.load(open(sys.argv[3])) if len(sys.argv) > 3 else None
BONES = [('root','spine03'),('spine03','spine05'),('spine05','neck01'),('neck01','head'),
         ('spine05','clavicleL'),('clavicleL','upperarm01L'),('upperarm01L','lowerarm01L'),('lowerarm01L','wristL'),('wristL','finger3-1L'),
         ('spine05','clavicleR'),('clavicleR','upperarm01R'),('upperarm01R','lowerarm01R'),('lowerarm01R','wristR'),('wristR','finger3-1R'),
         ('root','upperleg01L'),('upperleg01L','lowerleg01L'),('lowerleg01L','footL'),('footL','toe3-1L'),
         ('root','upperleg01R'),('upperleg01R','lowerleg01R'),('lowerleg01R','footR'),('footR','toe3-1R')]

def ang(a, b, c):
    u = np.array(a) - b; v = np.array(c) - b
    return np.degrees(np.arccos(np.clip(np.dot(u, v) / np.linalg.norm(u) / np.linalg.norm(v), -1, 1)))

def metrics(F):
    n = len(F); t = np.array([f['t'] for f in F]); dt = 1/30
    m = {}
    for s in 'LR':
        clr = np.array([f['clr'+s] for f in F]); m['tlo_min_'+s] = clr.min()
        m['tlo_kadrova_ispod5mm_'+s] = int((clr < -0.005).sum())
        lock = np.array([f['lock'+s] for f in F])
        st = lock > 0.9
        m['razmak_u_osloncu_'+s] = float(np.abs(clr[st]).mean()) if st.any() else 0
        sl = np.array([f.get('slide'+s) or 0 for f in F])
        m['klizanje_p95_'+s] = float(np.percentile(sl[sl > 0], 95)) if (sl > 0).any() else 0
        m['klizanje_put_'+s] = float(sl.sum() * dt)
        kn = np.array([ang(f['J']['upperleg01'+s], f['J']['lowerleg01'+s], f['J']['footL' if s=='L' else 'footR']) for f in F])
        m['koljeno_max_'+s] = kn.max()
    pen = {}
    for k in F[0]['pen']:
        d = np.array([f['pen'][k][0] for f in F]); pen[k] = (d.min(), int((d < -0.004).sum()))
    m['pen'] = pen
    # skokovi: kutna brzina kosti odskače od susjeda (pop)
    pops = []
    names = set(k for f in F for k in f['av'])
    for nm in names:
        a = np.array([f['av'].get(nm, 0) for f in F])
        j = np.abs(a[1:-1] - 0.5 * (a[:-2] + a[2:])); j[:3] = 0
        i = int(j.argmax())
        if j[i] > 5: pops.append((float(j[i]), nm, float(t[i+1])))
    m['pops'] = sorted(pops, reverse=True)[:6]
    return m

def local(J, f):
    h = f['heading']; c, s_ = np.cos(h), np.sin(h); px, pz = f['pos']
    out = {}
    for k, (x, y, z) in J.items():
        dx, dz = x - px, z - pz
        out[k] = (dx*c - dz*s_, y, dx*s_ + dz*c)  # x = desno, z = naprijed
    return out

def plot(name, F, m, Fb):
    t = np.array([f['t'] for f in F])
    fig = plt.figure(figsize=(16, 11), dpi=80)
    gs = fig.add_gridspec(4, 2, height_ratios=[1, 1, 1, 1.6])
    ax = fig.add_subplot(gs[0, 0])
    for s, c in (('L', 'tab:blue'), ('R', 'tab:red')):
        ax.plot(t, np.array([f['clr'+s] for f in F]) * 1000, c, lw=1.2, label='stopalo '+s)
        ax.fill_between(t, -15, -15 + 10*np.array([f['lock'+s] for f in F]), color=c, alpha=0.15)
        if Fb: ax.plot([f['t'] for f in Fb], np.array([f['clr'+s] for f in Fb]) * 1000, c, lw=0.6, ls=':')
    ax.axhline(0, c='k', lw=0.8); ax.axhspan(-30, -5, color='r', alpha=0.06)
    ax.set_ylim(-20, 60); ax.set_ylabel('najniži vrh tabana\niznad tla [mm]'); ax.legend(fontsize=8, loc='upper right'); ax.grid(alpha=0.3)
    ax = fig.add_subplot(gs[0, 1])
    for s, c in (('L', 'tab:blue'), ('R', 'tab:red')):
        sp = [f.get('slide'+s) if f.get('slide'+s) is not None else np.nan for f in F]
        ax.plot(t, np.array(sp) * 100, c, lw=1.2, marker='.', ms=3)
    ax.set_ylabel('klizanje vrhova na tlu [cm/s]'); ax.set_ylim(0, 40); ax.grid(alpha=0.3)
    ax = fig.add_subplot(gs[1, 0])
    for k in F[0]['pen']:
        d = np.array([f['pen'][k][0] for f in F]) * 1000
        if d.min() < -2: ax.plot(t, d, lw=1.2, label=k)
    ax.axhline(0, c='k', lw=0.8); ax.set_ylim(-25, 2); ax.set_ylabel('prodiranje [mm]'); ax.legend(fontsize=7, ncol=2); ax.grid(alpha=0.3)
    ax = fig.add_subplot(gs[1, 1])
    for s, c in (('L', 'tab:blue'), ('R', 'tab:red')):
        ax.plot(t, [ang(f['J']['upperleg01'+s], f['J']['lowerleg01'+s], f['J']['foot'+s]) for f in F], c, lw=1.2)
    ax.set_ylabel('kut koljena [°]'); ax.grid(alpha=0.3)
    ax = fig.add_subplot(gs[2, 0])
    names = sorted(set(k for f in F for k in f['av']), key=lambda k: -max(f['av'].get(k, 0) for f in F))[:6]
    for nm in names: ax.plot(t, [f['av'].get(nm, 0) for f in F], lw=1, label=nm)
    ax.set_ylabel('kutna brzina kosti [rad/s]'); ax.legend(fontsize=7, ncol=3); ax.grid(alpha=0.3)
    ax = fig.add_subplot(gs[2, 1])
    ax.plot(t, [f['speed'] for f in F], 'k', lw=1.2, label='brzina m/s')
    ax.plot(t, [f['turn'] for f in F], 'g', lw=1, label='okret rad/s')
    ax.plot(t, [f['J']['root'][1] - f['J']['footL'][1]*0 for f in F] - np.array([F[0]['J']['root'][1]]*len(F)), 'm', lw=1, label='visina kukova (Δ)')
    ax.legend(fontsize=8); ax.grid(alpha=0.3)
    # kostur: profil (z-y) i sprijeda (x-y), 10 trenutaka razmaknutih po vremenu
    ax = fig.add_subplot(gs[3, :]); ax.set_aspect('equal'); ax.axis('off')
    idx = np.linspace(0, len(F) - 1, 10).astype(int)
    for j, i in enumerate(idx):
        L_ = local(F[i]['J'], F[i]); y0 = F[i]['J']['root'][1] - L_['root'][1]
        gy = min(F[i]['lowL'][1], F[i]['lowR'][1]) if F[i]['lowL'] else 0
        for view, ox in (('side', j * 1.25), ('front', j * 1.25 + 0.55)):
            for a, b in BONES:
                pa, pb = L_[a], L_[b]
                xa, xb = (pa[2], pb[2]) if view == 'side' else (pa[0], pb[0])
                col = 'tab:blue' if a.endswith('L') or b.endswith('L') else 'tab:red' if a.endswith('R') or b.endswith('R') else 'k'
                ax.plot([ox + xa, ox + xb], [pa[1] - gy, pb[1] - gy], col, lw=1.4)
        ax.plot([j*1.25 - 0.3, j*1.25 + 0.85], [0, 0], c='0.6', lw=0.8)
        ax.text(j * 1.25 + 0.25, -0.12, f"{F[i]['t']:.1f} s", ha='center', fontsize=8)
    fig.suptitle(f"{name}   (plavo = lijevo, crveno = desno; sjena u 1. grafu = zaključano stopalo; točkasto = prije)", fontsize=11)
    fig.tight_layout(); fig.savefig(f'{OUT}/{name}.png'); plt.close(fig)

rows = []
for name, F in D.items():
    m = metrics(F); Fb = B.get(name) if B else None
    plot(name, F, m, Fb)
    mb = metrics(Fb) if Fb else None
    def fmt(k, sc=1000, u='mm'):
        v = f"{m[k]*sc:.1f}"
        return v + (f" (prije {mb[k]*sc:.1f})" if mb else '')
    print(f"\n== {name}")
    print(f"  tlo min L/R: {fmt('tlo_min_L')} / {fmt('tlo_min_R')} mm;  kadrova <-5mm L/R: {m['tlo_kadrova_ispod5mm_L']}/{m['tlo_kadrova_ispod5mm_R']}")
    print(f"  razmak u osloncu L/R: {fmt('razmak_u_osloncu_L')} / {fmt('razmak_u_osloncu_R')} mm")
    print(f"  klizanje put L/R: {fmt('klizanje_put_L',100)} / {fmt('klizanje_put_R',100)} cm;  p95 {m['klizanje_p95_L']*100:.0f}/{m['klizanje_p95_R']*100:.0f} cm/s")
    print(f"  koljeno max L/R: {m['koljeno_max_L']:.0f}° / {m['koljeno_max_R']:.0f}°")
    bad = {k: v for k, v in m['pen'].items() if v[0] < -0.004}
    print('  prodiranje:', ', '.join(f"{k} {v[0]*1000:.0f}mm/{v[1]}kadr" for k, v in bad.items()) or '—')
    print('  skokovi:', ', '.join(f"{nm} {j:.0f}@{tt:.2f}s" for j, nm, tt in m['pops']) or '—')

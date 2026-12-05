# Ortografski softverski rasterizator: tijelo s maskom kupaćeg (kao shader) iz šest pogleda -> PNG
# python3 render.py izlaz.png [P = stajanje | R = koordinate kroja]
import numpy as np, sys, importlib
from PIL import Image, ImageDraw
exec(open('load.py').read())

def raster(V, tris, attrs, view, W=360, H=480, box=None):
    # view: (desno, gore) jedinični vektori u svijetu; pogled = desno × gore
    rt, up = np.array(view[0], float), np.array(view[1], float); fw = np.cross(rt, up)  # prema gledatelju
    X, Y, Z = V @ rt, V @ up, V @ fw
    cx, cy, half = box
    sc = H / (2 * half)
    px = (X - cx) * sc + W / 2; py = H / 2 - (Y - cy) * sc
    zb = np.full((H, W), -1e9); out = [np.zeros((H, W) + a.shape[1:]) for a in attrs]; nrm = np.zeros((H, W))
    hit = np.zeros((H, W), bool)
    for t in tris:
        a, b, c = t
        x0, x1 = int(max(0, np.floor(min(px[a], px[b], px[c])))), int(min(W - 1, np.ceil(max(px[a], px[b], px[c]))))
        y0, y1 = int(max(0, np.floor(min(py[a], py[b], py[c])))), int(min(H - 1, np.ceil(max(py[a], py[b], py[c]))))
        if x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (py[b] - py[c]) * (px[a] - px[c]) + (px[c] - px[b]) * (py[a] - py[c])
        if abs(d) < 1e-12: continue
        l0 = ((py[b] - py[c]) * (gx - px[c]) + (px[c] - px[b]) * (gy - py[c])) / d
        l1 = ((py[c] - py[a]) * (gx - px[c]) + (px[a] - px[c]) * (gy - py[c])) / d
        l2 = 1 - l0 - l1
        ins = (l0 >= -1e-6) & (l1 >= -1e-6) & (l2 >= -1e-6)
        if not ins.any(): continue
        z = l0 * Z[a] + l1 * Z[b] + l2 * Z[c]
        sub = zb[y0:y1 + 1, x0:x1 + 1]
        m = ins & (z > sub)
        if not m.any(): continue
        sub[m] = z[m]; hit[y0:y1 + 1, x0:x1 + 1] |= m
        e1, e2 = V[b] - V[a], V[c] - V[a]; n = np.cross(e1, e2); n /= np.linalg.norm(n) + 1e-12
        nrm[y0:y1 + 1, x0:x1 + 1][m] = abs(n @ fw) * 0.7 + 0.3 * max(0, n @ (0.4 * rt + 0.6 * up + 0.5 * fw) / 0.9)
        for o, at in zip(out, attrs):
            v = (l0[..., None] * at[a] + l1[..., None] * at[b] + l2[..., None] * at[c]) if at.ndim == 2 else (l0 * at[a] + l1 * at[b] + l2 * at[c])
            o[y0:y1 + 1, x0:x1 + 1][m] = v[m]
    return hit, nrm, out

def shade(hit, nrm, mask, trim):
    skin = np.array([0.93, 0.76, 0.66]); fab = np.array([0.08, 0.16, 0.32]); wht = np.array([0.95, 0.95, 0.93])
    col = skin * (1 - mask[..., None]) + (fab * (1 - trim[..., None]) + wht * trim[..., None]) * mask[..., None]
    img = col * nrm[..., None]
    img[~hit] = [0.85, 0.88, 0.92]
    return (np.clip(img, 0, 1) * 255).astype(np.uint8)

def views(pose='P'):
    if pose == 'R':
        V = R.copy(); fwd = np.array([0, 0, 1.]); rgt = np.array([1., 0, 0]); base = np.zeros(3)
    else:
        V = P.copy(); h = M['heading']; fwd = np.array([np.sin(h), 0, np.cos(h)]); rgt = np.array([np.cos(h), 0, -np.sin(h)]); base = np.array([M['pos'][0], P[:, 1].min(), M['pos'][2]])
    up = np.array([0, 1., 0])
    def d(a, el=0):  # azimut a (0 = sprijeda), elevacija
        f = np.cos(a) * fwd + np.sin(a) * rgt; f = f * np.cos(el) + up * np.sin(el)
        r = np.cross(up, f); r /= np.linalg.norm(r); u = np.cross(f, r)
        return (r, u)
    return V, base, fwd, rgt, up, [('sprijeda', d(0)), ('lijevo 3/4', d(0.8)), ('bok', d(1.57)), ('straga 3/4', d(2.4)), ('straga', d(3.14)), ('rame odozgo', d(0.9, 0.9))]

def run(field, out, pose='P', ylo=0.72, yhi=1.62, W=330, H=440):
    V, base, fwd, rgt, up, vs = views(pose)
    G = field.grad(R, A, I)
    keep = (R[I].mean(1)[:, 1] > ylo) & (R[I].mean(1)[:, 1] < yhi) & (A[I].mean(1) < 0.98)
    tris = I[keep]
    yc = (ylo + yhi) / 2 + (base[1] if pose == 'P' else 0)
    tiles = []
    for name, (rt, u) in vs:
        c = base + up * ((ylo + yhi) / 2 - 0.02)
        cx, cy = c @ rt, c @ u
        if 'odozgo' in name: cy += 0.12
        hit, nrm, (Rb, Ab, Gb) = raster(V, tris, [R, A, G], (rt, u), W, H, (cx, cy, (yhi - ylo) / 2 * 1.02))
        mask, trim = field.mask(Rb, Ab, Gb, hit)
        im = Image.fromarray(shade(hit, nrm, mask, trim)); ImageDraw.Draw(im).text((6, 4), name, fill=(0, 0, 0))
        tiles.append(im)
    sheet = Image.new('RGB', (W * 3, H * 2), 'white')
    for i, t in enumerate(tiles): sheet.paste(t, ((i % 3) * W, (i // 3) * H))
    sheet.save(out); print(out)

if __name__ == '__main__':
    field = importlib.import_module('kroj'); run(field, sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'P')

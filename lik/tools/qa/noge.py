import json, numpy as np, sys
def ana(f, sc='run', t0=2.0, t1=4.8):
    D=json.load(open(f))[sc]; out=[]
    for x in D:
        if not (t0<x['t']<t1): continue
        J={k:np.array(v) for k,v in x['J'].items()}
        h=x['heading']; fwd=np.array([np.sin(h),0,np.cos(h)]); r={}
        for s in 'LR':
            hip,kn,an=J['upperleg01'+s],J['lowerleg01'+s],J['foot'+s]
            a=kn-hip; b=an-kn; L=np.linalg.norm(a)+np.linalg.norm(b)
            r[s]=(np.degrees(np.arccos(a@b/np.linalg.norm(a)/np.linalg.norm(b))), np.degrees(np.arctan2(a@fwd,-a[1])), np.degrees(np.arctan2(b@fwd,-b[1])), (an-hip)@fwd/L, (hip[1]-an[1])/L)
        trunk=J['neck01']-J['root']; out.append((x['t'],r,np.degrees(np.arctan2(trunk@fwd,trunk[1])),x['speed']))
    return out
sc=sys.argv[1]
for f in sys.argv[2:]:
    o=ana(f,sc); A=lambda i: np.array([v[1][s][i] for v in o for s in 'LR'])
    print(f'{f:14} v {o[-1][3]:.2f} koljeno {np.round(np.percentile(A(0),[2,50,98]))} bedro {np.round(np.percentile(A(1),[2,98]))} potkolj {np.round(np.percentile(A(2),[2,98]))} stopalo/L {np.round(np.percentile(A(3),[2,98]),2)} visina kuka/L {np.round(np.percentile(A(4),[2,98]),2)} trup {np.mean([v[2] for v in o]):.1f}')

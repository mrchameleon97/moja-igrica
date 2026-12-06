import json, sys, numpy as np
# zaključano stopalo na nagibu: peta i prednji dio moraju biti na tlu (mm)
for f in sys.argv[1:]:
    D=json.load(open(f))
    for sc in ['uphill','downhill','slopestand','slopestand2','walk','idle']:
        if sc not in D: continue
        hh=[];ht=[]
        for x in D[sc]:
            if x['t']<1: continue
            for s in 'LR':
                if x['lock'+s]>0.9 and 'hh'+s in x: hh.append(x['hh'+s]*1000); ht.append(x['ht'+s]*1000)
        if not hh: print(f,sc,'nema zaključanih kadrova'); continue
        hh=np.array(hh); ht=np.array(ht)
        print(f'{f:12} {sc:11} n{len(hh):4}  peta p50 {np.median(hh):5.1f} p90 {np.percentile(hh,90):5.1f} >8mm {np.mean(hh>8)*100:3.0f}%  | prednji p50 {np.median(ht):5.1f} p90 {np.percentile(ht,90):5.1f} >8mm {np.mean(ht>8)*100:3.0f}% | min {min(hh.min(),ht.min()):5.1f}')

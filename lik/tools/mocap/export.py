import json,sys,numpy as np
import retarget as r
FEAT=['upperleg01.L','lowerleg01.L','upperleg01.R','lowerleg01.R','upperarm01.L','upperarm01.R','spine03','root','foot.L','foot.R']
def feat(Q,T,i):
    v=[]
    for nm in FEAT:
        q=Q[i][nm];v+=list(q if q[3]>=0 else -q)
    return np.array(v+[T[i][1]*4])
def footpos(Q,T,i):
    W={}
    for nm in r.order:
        p=r.tpar[nm];L=r.q2m(Q[i][nm]) if nm in Q[i] else r.restL[nm]
        W[nm]=L if p is None else W[p]@L
    P=r.fkT(W);return P['foot.L'],P['foot.R']
def findloop(Q,T,lmin,lmax,skip=10):
    Fs=[feat(Q,T,i) for i in range(len(Q))];best=(1e9,0,0)
    for a in range(skip,len(Q)-lmin-2):
        for b in range(a+lmin,min(len(Q)-2,a+lmax)):
            d=np.linalg.norm(Fs[a]-Fs[b])+np.linalg.norm(Fs[a+1]-Fs[b+1])+0.5*np.linalg.norm(Fs[a+2]-Fs[b+2])
            if d<best[0]: best=(d,a,b)
    return best
CLIPS=[ # ime, datoteka, f0, f1, način, (lmin,lmax) za petlju
 ('idle','dataset-2_wave-right-hand_normal_001',0,1,'proc',None),
 ('walk','dataset-2_walk_normal_004',0,285,'loop',(26,46)),
 ('run','dataset-2_run_normal_022',0,100,'loop',(16,28)),
 ('wave','dataset-2_wave-right-hand_normal_001',0,187,'once',None),
 ('bow','dataset-1_bow_normal_001',0,138,'once',None),
 ('guide','dataset-1_guide_normal_001',0,86,'once',None),
 ('cheer','dataset-2_raise-up-both-hands_youthful_001',0,61,'once',None),
 ('dance','dataset-1_dance-long_normal_001',450,1250,'once',None),
]
# neutralna glava: prosjek vrata i glave u hodu (gleda naprijed) = poza mirovanja modela
NECK=['neck01','neck02','neck03','head']
_m,_Q,_T,_y=r.bake('dataset-2_walk_normal_004',0,285,'loop')
CORR={}
for nm in NECK:
    qs=np.array([q[nm]*(1 if np.dot(q[nm],_Q[0][nm])>=0 else -1) for q in _Q]);A=qs.mean(0);A/=np.linalg.norm(A)
    CORR[nm]=r.q2m(A).T@r.restL[nm]
# stopala: kalibracijska poza (ples) nije imala ravna stopala, pa su prsti u osloncu bili ispod tla.
# U referentnoj pozi mirnog stajanja (prvi kadar mahanja) nagib gležanj→prsti se postavi kao u modelu u mirovanju.
FOOTC={}
_m,_Qr,_Tr,_y=r.bake('dataset-2_wave-right-hand_normal_001',0,1,'once')
_W={}
for nm in r.order:
    p=r.tpar[nm];L=r.q2m(_Qr[0][nm]) if nm in _Qr[0] else r.restL[nm]
    _W[nm]=L if p is None else _W[p]@L
_P=r.fkT(_W)
for s in 'LR':
    v=_P[f'toe3-1.{s}']-_P[f'foot.{s}'];vr=r.Pr[f'toe3-1.{s}']-r.Pr[f'foot.{s}']
    hz=np.linalg.norm(v[[0,2]]);ln=np.linalg.norm(v);dy=vr[1]/np.linalg.norm(vr)*ln
    want=np.array([v[0]/hz*np.sqrt(ln*ln-dy*dy),dy,v[2]/hz*np.sqrt(ln*ln-dy*dy)])
    D=r.swing(v,want);Wf=_W[f'foot.{s}'];FOOTC[s]=Wf.T@D@Wf
    print('stopalo',s,'nagib prije %.1f° poslije %.1f°'%(np.degrees(np.arcsin(v[1]/ln)),np.degrees(np.arcsin(dy/ln))))
def fixfeet(Q):
    for q in Q:
        for s in 'LR': q[f'foot.{s}']=r.m2q(r.q2m(q[f'foot.{s}'])@FOOTC[s])
def fixneck(Q):
    for q in Q:
        for nm in NECK: q[nm]=r.m2q(r.q2m(q[nm])@CORR[nm])
only=sys.argv[1:]
out={'bones':r.EXPORT,'fps':30,'clips':[]};buf=[]
off=0
for name,fn,f0,f1,mode,lr in CLIPS:
    if only and name not in only: continue
    if name=='dance':  # kraj plesa: kad se plesačica vrati blizu početnog mjesta i smjera
        m,R,P=r.load(fn);h=m.idx['Hips'];fa=np.unwrap([r.facing(m,P,f) for f in range(len(P))])
        c=[np.linalg.norm(P[f,h,[0,2]]-P[f0,h,[0,2]])/100+0.4*abs(np.angle(np.exp(1j*(fa[f]-fa[f0])))) for f in range(f0+600,min(f1,len(P)))]
        f1=f0+600+int(np.argmin(c));print('ples do',f1,'odmak %.2f'%min(c))
    if mode=='proc':
        import procidle;m,Q,T=procidle.make(fn,f0)
    else: m,Q,T,yl=r.bake(fn,f0,f1,mode)
    fixneck(Q);fixfeet(Q)
    info={'name':name,'loop':mode in('loop','proc')}
    if mode=='loop':
        d,a,b=findloop(Q,T,*lr);n=b-a
        disp=T[b]-T[a];k=min(8,a)
        q=[dict(Q[a+i]) for i in range(n)];t=[T[a+i]-disp*i/n for i in range(n)]
        for i in range(n-k,n):  # šav: pretapanje prema kadrovima prije a
            w=(i-(n-k)+1)/(k+1);j=a+i-n
            for nm in r.EXPORT: q[i][nm]=r.slerp(q[i][nm],Q[j][nm],w)
            t[i]=t[i]*(1-w)+(T[j]-disp*(j-a)/n)*w
        Q,T=q,np.array(t)
        sp=np.linalg.norm(disp[[0,2]])/(n/30)
        if name!='idle':  # faza: kadar 0 = lijeva noga najviše naprijed (dodir pete)
            dd=[footpos(Q,T,i)[0][2]-footpos(Q,T,i)[1][2] for i in range(n)];k0=int(np.argmax(dd))
            Q=Q[k0:]+Q[:k0];T=np.roll(T,-k0,axis=0)
        info.update(speed=round(float(sp),4))
        print(name,'petlja',a,b,'dist %.3f'%d,'brzina %.3f'%sp,'drift yaw %.2f'%(yl[-1]-yl[0]))
    if mode=='proc': info.update(speed=0)
    T=T-np.array([T[0][0],0,T[0][2]])
    nf=len(Q);info.update(frames=nf,offset=off)
    qa=np.array([[Q[i][nm] for nm in r.EXPORT] for i in range(nf)])  # nf x B x 4
    for bi in range(qa.shape[1]):  # kontinuitet predznaka
        for i in range(1,nf):
            if np.dot(qa[i,bi],qa[i-1,bi])<0: qa[i,bi]*=-1
    buf.append(np.round(qa*32767).astype('<i2').tobytes());off+=qa.size*2
    buf.append(np.round(np.array(T)*10000).astype('<i2').tobytes());off+=nf*3*2  # 0,1 mm
    out['clips'].append(info)
    print(name,nf,'kadrova', 'T raspon', np.ptp(T,axis=0).round(3))
open('/home/user/moja-igrica/lik/assets/anim.bin','wb').write(b''.join(buf))
json.dump(out,open('/home/user/moja-igrica/lik/assets/anim.json','w'))
print('bajtova',off)

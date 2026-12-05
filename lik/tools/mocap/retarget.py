import json,struct,glob,sys,numpy as np
from bvh import BVH
D='/home/user/bandainamcoresearchinc/bandai-namco-research-motiondataset/dataset/'
GLB='/home/user/moja-igrica/lik/assets/ona.glb'
# ---------- matematika ----------
def q2m(q):
    x,y,z,w=q
    return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def m2q(m):
    t=np.trace(m)
    if t>0:
        s=np.sqrt(t+1)*2;q=[(m[2,1]-m[1,2])/s,(m[0,2]-m[2,0])/s,(m[1,0]-m[0,1])/s,0.25*s]
    elif m[0,0]>m[1,1] and m[0,0]>m[2,2]:
        s=np.sqrt(1+m[0,0]-m[1,1]-m[2,2])*2;q=[0.25*s,(m[0,1]+m[1,0])/s,(m[0,2]+m[2,0])/s,(m[2,1]-m[1,2])/s]
    elif m[1,1]>m[2,2]:
        s=np.sqrt(1+m[1,1]-m[0,0]-m[2,2])*2;q=[(m[0,1]+m[1,0])/s,0.25*s,(m[1,2]+m[2,1])/s,(m[0,2]-m[2,0])/s]
    else:
        s=np.sqrt(1+m[2,2]-m[0,0]-m[1,1])*2;q=[(m[0,2]+m[2,0])/s,(m[1,2]+m[2,1])/s,0.25*s,(m[1,0]-m[0,1])/s]
    q=np.array(q);return q/np.linalg.norm(q)
def slerp(a,b,t):
    if np.dot(a,b)<0: b=-b
    d=np.clip(np.dot(a,b),-1,1)
    if d>0.9995: r=a+(b-a)*t;return r/np.linalg.norm(r)
    th=np.arccos(d);return (np.sin((1-t)*th)*a+np.sin(t*th)*b)/np.sin(th)
def axang(ax,a):
    ax=ax/np.linalg.norm(ax);s=np.sin(a/2);return q2m(np.array([ax[0]*s,ax[1]*s,ax[2]*s,np.cos(a/2)]))
def swing(u,v):
    u=u/np.linalg.norm(u);v=v/np.linalg.norm(v);c=np.cross(u,v);s=np.linalg.norm(c)
    if s<1e-8: return np.eye(3)
    return axang(c,np.arctan2(s,np.dot(u,v)))
def rotY(a): return axang(np.array([0,1.,0]),a)
def yawOf(v): return np.arctan2(v[0],v[2])  # kut smjera u xz (0 = +Z)
# ---------- ciljni kostur ----------
b=open(GLB,'rb').read();L=struct.unpack('<I',b[12:16])[0];G=json.loads(b[20:20+L])
N=G['nodes'];sk=G['skins'][0]['joints'];names=[N[i]['name'] for i in sk]
par={}
for i,n in enumerate(N):
    for c in n.get('children',[]): par[c]=i
nid={N[i]['name']:i for i in sk}
tpar={nm:(N[par[nid[nm]]]['name'] if par[nid[nm]] in sk else None) for nm in names}
restL={};restT={}
for nm in names:
    n=N[nid[nm]];restL[nm]=q2m(n.get('rotation',[0,0,0,1]));restT[nm]=np.array(n.get('translation',[0,0,0]))
order=[];seen=set()
def visit(nm):
    if nm in seen: return
    if tpar[nm]: visit(tpar[nm])
    seen.add(nm);order.append(nm)
for nm in names: visit(nm)
def fkT(W):  # svjetske pozicije iz svjetskih rotacija
    P={}
    for nm in order:
        p=tpar[nm]
        P[nm]=restT[nm].copy() if p is None else P[p]+W[p]@restT[nm]
    return P
Wr={}
for nm in order:
    p=tpar[nm];Wr[nm]=restL[nm] if p is None else Wr[p]@restL[nm]
Pr=fkT(Wr)
assert Pr['upperleg01.L'][0]>0, 'L strana nije +X'
# ---------- mapiranje ----------
MAP={'root':('Hips',),'spine05':('Hips','Spine',.5),'spine04':('Spine',),'spine03':('Spine','Chest',.5),'spine02':('Chest',),'spine01':('Chest',),
     'neck01':('Neck',),'neck02':('Neck','Head',.33),'neck03':('Neck','Head',.66),'head':('Head',)}
for s in 'LR':
    MAP.update({f'clavicle.{s}':(f'Shoulder_{s}',),f'upperarm01.{s}':(f'UpperArm_{s}',),f'lowerarm01.{s}':(f'LowerArm_{s}',),f'wrist.{s}':(f'Hand_{s}',),
                f'upperleg01.{s}':(f'UpperLeg_{s}',),f'lowerleg01.{s}':(f'LowerLeg_{s}',),f'foot.{s}':(f'Foot_{s}',)})
    for t in range(1,6): MAP[f'toe{t}-1.{s}']=(f'Toes_{s}',)
SWING=[]
for s in 'LR':
    SWING+=[(f'upperarm01.{s}',f'lowerarm01.{s}',f'UpperArm_{s}',f'LowerArm_{s}'),(f'lowerarm01.{s}',f'wrist.{s}',f'LowerArm_{s}',f'Hand_{s}'),
            (f'wrist.{s}',f'finger3-1.{s}',f'Hand_{s}',None),(f'upperleg01.{s}',f'lowerleg01.{s}',f'UpperLeg_{s}',f'LowerLeg_{s}'),
            (f'lowerleg01.{s}',f'foot.{s}',f'LowerLeg_{s}',f'Foot_{s}'),(f'foot.{s}',f'toe3-1.{s}',f'Foot_{s}',f'Toes_{s}')]
SW={a[0]:a for a in SWING}
NAT={'upperarm01':(0.1,-1,-0.03),'lowerarm01':(0.04,-1,0.2),'wrist':(-0.06,-1,0.1)}
def load(name):
    m=BVH(glob.glob(D+'*/data/'+name+'.bvh')[0]);R,P=m.fk();return m,R,P
def mdir(m,R,P,f,a,bj):
    i=m.idx[a]
    if bj: return P[f,m.idx[bj]]-P[f,i]
    o=m.offset[i];return R[f,i]@(o/np.linalg.norm(o))
def facing(m,P,f):
    l=P[f,m.idx['UpperLeg_L']]-P[f,m.idx['UpperLeg_R']]+P[f,m.idx['UpperArm_L']]-P[f,m.idx['UpperArm_R']]
    v=np.cross(l,[0,1,0]);return yawOf(v)
def mapped(m,R,f,Y):
    out={}
    for nm,spec in MAP.items():
        if len(spec)==1: out[nm]=Y@R[f,m.idx[spec[0]]]
        else:
            qa=m2q(Y@R[f,m.idx[spec[0]]]);qb=m2q(Y@R[f,m.idx[spec[1]]]);out[nm]=q2m(slerp(qa,qb,spec[2]))
    return out
# ---------- kalibracija (mirno stajanje) ----------
cm,cR,cP=load('dataset-1_dance-short_normal_001');cf=60
Ycal=rotY(-facing(cm,cP,cf))
P0={}
for nm in order:
    p=tpar[nm];W=restL[nm] if p is None else P0[p]@restL[nm]
    if nm in SW:
        _,ch,a,bj=SW[nm]
        dcur=W@Wr[nm].T@(Pr[ch]-Pr[nm]);dm=Ycal@mdir(cm,cR,cP,cf,a,bj)
        if nm[:-2] in NAT:  # ruke: kalibracijska poza glumice = prirodno opuštene ruke našeg lika (drugačije proporcije tijela)
            x=1 if nm.endswith('L') else -1;n=NAT[nm[:-2]];dm=np.array([n[0]*x,n[1],n[2]])
        W=swing(dcur,dm)@W
    P0[nm]=W
Mc=mapped(cm,cR,cf,Ycal)
O={nm:Mc[nm].T@P0[nm] for nm in MAP}
legT=np.linalg.norm(Pr['lowerleg01.L']-Pr['upperleg01.L'])+np.linalg.norm(Pr['foot.L']-Pr['lowerleg01.L'])
TW={f'lowerarm02.{s}':(f'wrist.{s}',0.6) for s in 'LR'}
TW.update({f'upperarm02.{s}':(f'lowerarm01.{s}',0.0) for s in 'LR'})
TWPREV={}
def solve(m,R,P,f,Y):
    M=mapped(m,R,f,Y);W={}
    for nm in order:
        p=tpar[nm];W[nm]=M[nm]@O[nm] if nm in MAP else (restL[nm] if p is None else W[p]@restL[nm])
    # uvijanje podlaktice: dio rotacije zgloba oko osi podlaktice ide na lowerarm02
    for s in 'LR':
        lo=f'lowerarm02.{s}';wr=f'wrist.{s}'
        ax=W[lo]@np.array([0,1.,0]);follow=W[lo]@restL[wr];d=W[wr]@follow.T
        q=m2q(d);tw=np.dot(q[:3],ax);ang=2*np.arctan2(tw,q[3])
        # kut uvijanja je zadan do na 2π: uzmi granu najbližu prošlom kadru (inače podlaktica preskoči za 216°)
        if s in TWPREV: ang=TWPREV[s]+(ang-TWPREV[s]+np.pi)%(2*np.pi)-np.pi
        TWPREV[s]=ang
        W[lo]=axang(ax,0.6*ang)@W[lo]
    return W
EXPORT=[nm for nm in order if nm in MAP or nm in TW]
def bake(name,f0,f1,mode,Yfix=None):
    TWPREV.clear()
    m,R,P=load(name);s=legT/(np.linalg.norm(m.offset[m.idx['LowerLeg_L']])+np.linalg.norm(m.offset[m.idx['Foot_L']]))
    F=range(f0,f1);hi=m.idx['Hips']
    yaws=np.unwrap([facing(m,P,f) for f in F])
    if mode=='loop':  # linearni drift smjera i položaja se uklanja
        k=np.polyfit(np.arange(len(yaws)),yaws,1);yl=np.polyval(k,np.arange(len(yaws)))
    else: yl=np.full(len(yaws),yaws[:10].mean())
    if Yfix is not None: yl=yl+Yfix
    Q=[];T=[]
    for i,f in enumerate(F):
        Y=rotY(-yl[i]);W=solve(m,R,P,f,Y)
        Q.append({nm:m2q(W[nm] if tpar[nm] is None else W[tpar[nm]].T@W[nm]) for nm in EXPORT})
        T.append(s*(Y@P[f,hi])/1.0)
    T=np.array(T)
    # visina: kontakt stopala na tlo (medijan nižeg stopala = mirovanje)
    fy=[]
    for i in range(len(Q)):
        W={}
        for nm in order:
            p=tpar[nm];W[nm]=(q2m(Q[i][nm]) if nm in Q[i] else restL[nm]) if p is None else W[p]@(q2m(Q[i][nm]) if nm in Q[i] else restL[nm])
        Pp=fkT(W);fy.append(min(Pp['foot.L'][1],Pp['foot.R'][1])+T[i][1]-restT['root'][1])
    dy=Pr['foot.L'][1]-np.percentile(fy,20)
    T[:,1]+=dy-0
    T[:,1]-=0  # root.translation se postavlja izravno
    return m,Q,T,yl

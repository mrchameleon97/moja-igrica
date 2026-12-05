# proceduralno stajanje: neutralna poza iz mocapa + sporo prebacivanje težine (kukovi bočno, spuštanje kuka
# neopterećene noge, kralježnica kompenzira), stopala stoje na mjestu (IK dviju kostiju)
import numpy as np, retarget as r
def worldW(q):
    W={}
    for nm in r.order:
        p=r.tpar[nm];L=r.q2m(q[nm]) if nm in q else r.restL[nm]
        W[nm]=L if p is None else W[p]@L
    return W
def pos(q,t):
    P=r.fkT(worldW(q));d=t-r.restT['root']
    return {k:v+d for k,v in P.items()}
def rot(q,nm,D):  # zakreni kost (i podstablo) za D u svjetskom prostoru
    W=worldW(q);p=r.tpar[nm]
    if p is None: q[nm]=r.m2q(D@r.q2m(q[nm]))
    else: q[nm]=r.m2q(W[p].T@D@W[p]@r.q2m(q[nm]))
def setWorld(q,nm,Wt):
    W=worldW(q);q[nm]=r.m2q(W[r.tpar[nm]].T@Wt)
def ik2(q,t,a0,a1,a2,target):
    for it in range(3):
        P=pos(q,t);H=P[a0];K=P[a1];A=P[a2]
        a=np.linalg.norm(K-H);b=np.linalg.norm(A-K);c=min(np.linalg.norm(target-H),a+b-1e-4)
        u=H-K;v=A-K;phi=np.arccos(np.clip(np.dot(u,v)/a/b,-1,1))
        phi2=np.arccos(np.clip((a*a+b*b-c*c)/(2*a*b),-1,1))
        n=np.cross(u,v);n/=np.linalg.norm(n)
        rot(q,a1,r.axang(n,phi2-phi))
        P=pos(q,t);rot(q,a0,r.swing(P[a2]-H,target-H))
def legIK(q,t,s,target,footW):
    for it in range(2):
        P=pos(q,t);H=P[f'upperleg01.{s}'];K=P[f'lowerleg01.{s}'];A=P[f'foot.{s}']
        a=np.linalg.norm(K-H);b=np.linalg.norm(A-K);c=min(np.linalg.norm(target-H),a+b-1e-4)
        u=H-K;v=A-K;phi=np.arccos(np.clip(np.dot(u,v)/a/b,-1,1))
        phi2=np.arccos(np.clip((a*a+b*b-c*c)/(2*a*b),-1,1))
        n=np.cross(u,v);n/=np.linalg.norm(n)
        rot(q,f'lowerleg01.{s}',r.axang(n,phi2-phi))
        P=pos(q,t);rot(q,f'upperleg01.{s}',r.swing(P[f'foot.{s}']-H,target-H))
    setWorld(q,f'foot.{s}',footW)
HX,HY,HZ=0.115,0.02,0.0   # šaka uz bok bedra, lakat blago savijen
def kabsch2(a1,a2,b1,b2):  # rotacija koja (a1,a2) prevodi u (b1,b2)
    def fr(u,v):
        u=u/np.linalg.norm(u);w=np.cross(u,v);w/=np.linalg.norm(w);return np.stack([u,np.cross(w,u),w],1)
    return fr(b1,b2)@fr(a1,a2).T
def handPose(q,t,s,sg):
    # dlan okrenut prema bedru: prsti prema dolje (malo naprijed), kažiprst sprijeda, mali prst straga;
    # 60 % uvijanja ide na podlakticu (lowerarm02), ostatak na zglob
    P=pos(q,t);hd=P[f'finger3-1.{s}']-P[f'wrist.{s}'];ac=P[f'finger5-1.{s}']-P[f'finger2-1.{s}']
    fa=P[f'wrist.{s}']-P[f'lowerarm01.{s}'];fa/=np.linalg.norm(fa)
    hdT=fa+np.array([-sg*0.04,0,0.1]);acT=np.array([sg*0.25,0,-1.])
    D=kabsch2(hd,ac,hdT,acT)
    # zakret oko osi podlaktice (twist dio od D)
    v=np.array([1.,0,0]) if abs(fa[0])<0.9 else np.array([0,0,1.]);v=v-fa*np.dot(v,fa)
    w=D@v;w=w-fa*np.dot(w,fa);ang=np.arctan2(np.dot(np.cross(v,w),fa),np.dot(v,w))
    rot(q,f'lowerarm02.{s}',r.axang(fa,0.6*ang))
    W=worldW(q);P=pos(q,t);hd=P[f'finger3-1.{s}']-P[f'wrist.{s}'];ac=P[f'finger5-1.{s}']-P[f'finger2-1.{s}']
    setWorld(q,f'wrist.{s}',kabsch2(hd,ac,hdT,acT)@W[f'wrist.{s}'])
    print('ruka',s,'uvijanje podlaktice',round(np.degrees(ang),1))
POLE=np.array([0.,0.,-1.])  # lakat prema natrag (ne prema van): u mirnom stajanju bez "garda"
def elbowPole(q,t,s,sg):
    # zakret cijele ruke oko osi rame→zglob tako da lakat gleda u smjeru POLE (šaka ostaje na mjestu)
    P=pos(q,t);H=P[f'upperarm01.{s}'];K=P[f'lowerarm01.{s}'];A=P[f'wrist.{s}']
    ax=(A-H)/np.linalg.norm(A-H)
    e=K-H;e-=ax*np.dot(e,ax);d=np.array([sg*POLE[0],POLE[1],POLE[2]]);d-=ax*np.dot(d,ax)
    ang=np.arctan2(np.dot(np.cross(e,d),ax),np.dot(e,d))
    rot(q,f'upperarm01.{s}',r.axang(ax,ang))
    print('lakat',s,'zakret',round(np.degrees(ang),1),'°')
def make(fn,frame,N=360):
    m,Q,T,yl=r.bake(fn,frame,frame+1,'once')
    q0=Q[0];t0=T[0].copy()
    # ruke opuštene uz bedra (u snimci su šake ispred tijela)
    P0=pos(q0,t0)
    for s,sg in (('L',1),('R',-1)):
        hip=P0[f'upperleg01.{s}'];tw=np.array([hip[0]+sg*HX,P0[f'wrist.{s}'][1]+HY,hip[2]+HZ])
        ik2(q0,t0,f'upperarm01.{s}',f'lowerarm01.{s}',f'wrist.{s}',tw)
        elbowPole(q0,t0,s,sg)
        handPose(q0,t0,s,sg)
    P0=pos(q0,t0);W0=worldW(q0)
    for s in 'LR': print('idle',s,'wrist',np.round(P0[f'wrist.{s}'],3),'elbow',np.round(P0[f'lowerarm01.{s}'],3))
    tg={s:P0[f'foot.{s}'] for s in 'LR'};fw={s:W0[f'foot.{s}'] for s in 'LR'}
    Z=np.array([0,0,1.]);X=np.array([1.,0,0]);Yax=np.array([0,1.,0])
    outQ=[];outT=[]
    for i in range(N):
        ph=2*np.pi*i/N
        sx=0.024*np.sin(ph)+0.006*np.sin(2*ph+0.7)+0.003*np.sin(5*ph+2)
        sz=0.006*np.sin(2*ph+1.9)+0.003*np.sin(3*ph)
        sy=-0.006*np.sin(ph)**2-0.002*(1-np.cos(4*ph))/2
        roll=sx*2.2;yaw=0.035*np.sin(ph+0.9)+0.015*np.sin(3*ph);pitch=0.012*np.sin(2*ph+0.4)
        q=dict(q0);t=t0+np.array([sx,sy,sz])
        rot(q,'root',r.axang(Z,roll)@r.axang(Yax,yaw*0.4))
        for nm,k in [('spine05',-0.35),('spine04',-0.3),('spine03',-0.25),('spine02',-0.15)]:
            rot(q,nm,r.axang(Z,roll*k*1.1)@r.axang(Yax,yaw*0.2)@r.axang(X,pitch*0.25))
        # ruke vise: lagano njihanje s tijelom (zaostaje)
        for s,sg in (('L',1),('R',-1)):
            rot(q,f'upperarm01.{s}',r.axang(X,0.025*np.sin(ph-0.6)+0.01*np.sin(2*ph+sg))@r.axang(Z,-roll*0.5))
        for s in 'LR': legIK(q,t,s,tg[s],fw[s])
        outQ.append(q);outT.append(t)
    return m,outQ,np.array(outT)

"""Majica, kosa, trepavice, obrve, oči i boja kože – sve računato (numpy), spremljeno u npz/png."""
import numpy as np, sys, time
from scipy.ndimage import map_coordinates, gaussian_filter, gaussian_filter1d
from scipy.spatial import cKDTree
from PIL import Image
import head as H
from head import F, smin, smax, ell, g2
rng=np.random.default_rng(7)

# ---------------- majica
def neck2d(x,y):
    """ravninska udaljenost do ruba kroja: <0 unutar tkanine (x>=0)"""
    n=ell2(x,y+14.4,6.9,7.8)                 # izrez oko vrata
    a=ell2(x-18.2,y+20.0,7.7,8.2)            # otvor za ruku
    return np.maximum(-n,-a)
def ell2(x,y,a,b):
    k0=np.sqrt((x/a)**2+(y/b)**2); k1=np.sqrt((x/a**2)**2+(y/b**2)**2); return k0*(k0-1)/np.maximum(k1,1e-4)
def tank():
    # tkanina ne prati ključne kosti nego leži preko njih
    xs=np.arange(0,14,.035,F); ys=np.arange(-26,-11.4,.09,F); zs=np.arange(-13,1.5,.07,F)
    def fn(X,Y,Z):
        d=smin(H.field(X,Y,Z,False)-.20,H.field(X,Y,Z)-.07,F(1.2)); g=neck2d(X,Y-1.2)
        rib=np.cos(X*2*np.pi/.30); d2=d-.02*np.sign(rib)*np.abs(rib)**.6
        sh=smax(np.abs(d2-.13)-.065,g,F(.05))
        # deblji porub: rebra okomita na rub
        band=np.maximum(np.abs(d-.17)-.105,np.abs(g+.42)-.42)
        sh=smin(sh,band-.03,F(.05))
        return sh.astype(F)
    P,f=H.polygonise(fn,xs,ys,zs); np.savez('tank.npz',P=P,f=f); print('majica',len(f))

# ---------------- boja i reljef kože (projekcija sprijeda: x -8..8, y -12..8, 130 px/cm)
PX=110; X0,X1,Y0,Y1=-10,10,-24,8
def noise(shape,s,seed):
    r=np.random.default_rng(seed).standard_normal(shape).astype(F); n=gaussian_filter(r,s,mode='wrap'); return n/n.std()
def skin():
    w,h=(X1-X0)*PX,(Y1-Y0)*PX; xs=(np.arange(w)+.5)/PX+X0; ys=Y1-(np.arange(h)+.5)/PX
    X,Y=np.meshgrid(xs.astype(F),ys.astype(F)); A=np.abs(X); sh=X.shape
    base=np.array([.760,.480,.365],F); C=np.ones(sh+(3,),F)*base
    def mix(m,c): 
        nonlocal C; C=C*(1-m[...,None])+np.array(c,F)*m[...,None]
    blo=noise(sh,55,1)*.5+noise(sh,18,2)*.45+noise(sh,6,3)*.4+noise(sh,2,18)*.35
    C*=(1+.035*blo)[...,None]; C[...,1:]*=(1-.035*noise(sh,30,4)-.03*noise(sh,10,19))[...,None]
    red=.55*g2(X,Y,0,-3.5,.95,.85)+.42*g2(A,Y,3.6,-3.1,1.7,1.25)+.22*g2(A,Y,1.12,-3.95,.35,.45)+.16*g2(X,Y,0,-9.0,1.2,.75)+.10*g2(X,Y,0,4,2.5,1.2)
    red*=1+.22*noise(sh,14,5); mix(np.clip(red,0,1)*.62,(.70,.285,.225))
    eye=.55*g2(A,Y,2.9,-.95,1.3,.35)+.4*g2(A,Y,1.75,-.35,.35,.5); mix(np.clip(eye,0,1)*.30,(.50,.27,.26))
    # gornji kapak i rub kapaka
    lu,ll=H.lidU(A),H.lidL(A); env=np.clip((A-1.5)/.3,0,1)*np.clip((4.95-A)/.4,0,1)
    mix(env*np.clip(1-(Y-lu)/.5,0,1)*(Y>lu)*.35,(.60,.31,.26))
    rim=env*np.exp(-(np.minimum(np.abs(Y-lu),np.abs(Y-ll))/.075)**2); mix(rim*.55,(.62,.25,.22)); mix(env*np.exp(-((Y-lu)/.05)**2)*.75,(.16,.075,.065))
    mix(env*np.exp(-((Y-lu-.27)/.05)**2)*.5,(.36,.17,.13)); mix(g2(A,Y,1.74,-.18,.17,.13)*.95,(.52,.15,.13))
    # pjegice
    fr=np.zeros(sh,F); dens=lambda x,y:(.05*(y<-11)+1.0*g2(x,y,0,-2.6,1.15,1.35)+1.0*g2(abs(x),y,3.1,-2.5,1.75,1.15)+.45*g2(abs(x),y,4.9,-3.4,1.4,1.7)+.10*g2(x,y,0,3.6,3.5,1.8)+.10*g2(x,y,0,-8.8,2.4,1.4)+.035)
    n=0
    while n<4300:
        x,y=rng.uniform(-9,9),rng.uniform(-22,7.5)
        if rng.random()>dens(x,y): continue
        if abs(x)<2.5 and H.ybot(abs(x))-.1<y<H.ytop(abs(x))+.1: continue
        if 1.5<abs(x)<4.8 and H.lidL(abs(x))-.15<y<H.lidU(abs(x))+.25: continue
        big=rng.random()<.055; r=rng.uniform(.05,.085) if big else rng.gamma(3.2,.0078)+.012; o=rng.uniform(.25,.62) if not big else rng.uniform(.35,.7)
        R=int(r*2.6*PX)+2; ci,cj=int((Y1-y)*PX),int((x-X0)*PX)
        if not(R<ci<h-R and R<cj<w-R): n+=1; continue
        jj,ii=np.meshgrid(np.arange(-R,R+1),np.arange(-R,R+1)); th=np.arctan2(ii,jj); ph=rng.uniform(0,6.28,3)
        rr=np.hypot(ii*rng.uniform(.8,1.25),jj)/PX/(r*(1+.18*np.sin(2*th+ph[0])+.12*np.sin(3*th+ph[1])+.07*np.sin(5*th+ph[2])))
        m=o/(1+np.exp((rr-1)*6)); q=fr[ci-R:ci+R+1,cj-R:cj+R+1]; np.maximum(q,m+q*.35,out=q); n+=1
    fr=np.clip(gaussian_filter(fr,.9)*(1+.25*noise(sh,3,6)),0,.85); mix(fr*.74,(.39,.165,.085))
    # usne
    up,lo,m=H.ytop(A),H.ybot(A),H.ym(A); edge=.085*(1+.0*Y); up=up+.02*noise(sh,9,71); lo=lo+.025*noise(sh,9,72)
    lip=1/(1+np.exp(-(up-Y)/edge*1.6))*1/(1+np.exp(-(Y-lo)/edge*1.3))*np.clip((2.42-A)/.22,0,1)
    lip=np.clip(lip,0,1); mott=noise(sh,9,8)*.5+noise(sh,3,9)*.3
    lc=np.array([.50,.185,.175],F)*(1+.09*mott)[...,None]; C=C*(1-lip[...,None]*.92)+lc*lip[...,None]*.92
    inner=lip*np.exp(-((Y-m)/.13)**2); mix(inner*.45,(.36,.10,.10))
    C=np.clip(C,0,1)
    # reljef: brazdice na usnama, pore, bore
    str_=gaussian_filter(np.random.default_rng(11).standard_normal(sh).astype(F),(26,2.6)); str_/=str_.std(); s2=gaussian_filter(np.random.default_rng(12).standard_normal(sh).astype(F),(40,7)); s2/=s2.std()
    hgt=np.full(sh,.5,F); hgt+=lip*(-.24*np.clip(str_-.2,0,3)-.16*np.clip(s2,0,3))
    pr=noise(sh,1.7,13); pd=np.clip(.35+.9*g2(A,Y,1.6,-3.2,1.7,1.4)+.5*g2(X,Y,0,4,3,1.6)+.4*g2(X,Y,0,-9,2,1),0,1.2)
    hgt-=(1-lip)*(.45+pd)*.24*np.clip(pr-.8,0,2)
    hgt+=(1-lip)*.050*noise(sh,3.2,14)+(1-lip)*.050*noise(sh,1.5,15)
    # masni sjaj
    oil=np.clip(.9*g2(X,Y,0,-2.4,.8,2.2)+.7*g2(X,Y,0,3.6,2.8,1.4)+.35*g2(A,Y,3.4,-2.2,1.2,.8)+.4*g2(X,Y,0,-9.2,.9,.6),0,1)
    rough=np.clip(.49-.15*oil+.035*noise(sh,8,16)+.03*noise(sh,2,17)-.14*lip,.15,.8)
    srgb=np.where(C<.0031308,C*12.92,1.055*C**(1/2.4)-.055)
    Image.fromarray((srgb*255+.5).astype(np.uint8)).save('skin_col.png')
    Image.fromarray((np.clip(hgt,0,1)*65535).astype(np.uint16)).save('skin_h.png')
    Image.fromarray((np.stack([rough,lip,oil],-1)*255).astype(np.uint8)).save('skin_r.png'); print('koža',sh)

# ---------------- šarenica (crtana u polarnim koordinatama)
def iris():
    n=1024; y,x=np.mgrid[0:n,0:n]; x=(x+.5)/n*2-1; y=1-(y+.5)/n*2; r=np.hypot(x,y); th=np.arctan2(y,x)
    W=2048; R=256; g=np.random.default_rng(21).standard_normal((R,W)).astype(F)
    fib=gaussian_filter(g,(26,2.2),mode=('nearest','wrap')); fib/=fib.std(); f2=gaussian_filter(np.random.default_rng(22).standard_normal((R,W)).astype(F),(14,6),mode=('nearest','wrap')); f2/=f2.std()
    wob=gaussian_filter1d(np.random.default_rng(23).standard_normal(W),14,mode='wrap'); wob/=wob.std()
    c=[np.clip(r,0,1)*(R-1),(th/(2*np.pi)%1)*(W-1)]; a=map_coordinates(fib,c,order=1,mode='wrap'); b=map_coordinates(f2,c,order=1,mode='wrap'); w=map_coordinates(wob,[c[1]],order=1,mode='wrap')
    pup=.36; t=np.clip((r-pup)/(1-pup),0,1); v=np.clip(.52+.20*a+.13*b,0,1.3)
    col=np.array([.105,.140,.160])*v[...,None]*1.2+np.array([.055,.060,.055])*np.clip(a,0,2)[...,None]
    cz=np.exp(-((t-.20-.035*w)/.11)**2); col=col*(1-.45*cz[...,None])+np.array([.24,.20,.13])*(cz*.45*v)[...,None]
    limb=np.clip((r-.80)/.17,0,1)**1.4; col*=(1-.86*limb)[...,None]
    pe=1/(1+np.exp(-(r-pup-.008*w)/.010)); col*=pe[...,None]; col=np.clip(col,0,1)
    s=np.where(col<.0031308,col*12.92,1.055*col**(1/2.4)-.055); Image.fromarray((s*255).astype(np.uint8)).save('iris.png')

# ---------------- kosa
class Dist:
    """polje udaljenosti od glave na mreži 0,25 cm (za sudare kose)"""
    def __init__(s):
        s.o=np.array([-20,-24,-22]); s.h=.25; ax=[np.arange(a,b,.25,F) for a,b in((0,20),(-24,16),(-22,7))]
        X,Y,Z=np.meshgrid(*ax,indexing='ij'); d=H.field(X,Y,Z); s.d=np.concatenate([d[:0:-1],d],0); s.o=np.array([-19.75,-24,-22]); 
        s.d=gaussian_filter(s.d,.8); s.g=np.stack(np.gradient(s.d,.25),0)
    def __call__(s,P):
        c=((P-s.o)/s.h).T; d=map_coordinates(s.d,c,order=1,mode='nearest'); g=np.stack([map_coordinates(q,c,order=1,mode='nearest') for q in s.g],1)
        return d,g/np.maximum(np.linalg.norm(g,axis=1,keepdims=True),1e-6)
def nrm(v): return v/np.maximum(np.linalg.norm(v,axis=1,keepdims=True),1e-6)
def part_x(z): return np.interp(-z,[-1,2,8,12],[2.5,2.3,1.5,.6])
def roots(n,D):
    """korijeni na vlasištu: smjerovi iz središta lubanje, iznad linije kose"""
    out=[]
    c=np.array([0,1.5,-8.])
    while sum(map(len,out))<n:
        v=nrm(rng.standard_normal((n*3,3))); r=np.full(len(v),14.)
        P=c+v*r[:,None]
        for _ in range(14): d,g=D(P); r-=d*.9; P=c+v*r[:,None]
        x,y,z=P.T; az=np.degrees(np.arctan2(np.abs(x),z+8.0))        # 0 = sprijeda
        hl=np.interp(az,[0,14,28,40,52,62,75,88,100,125,180],[6.4,6.4,5.8,4.4,2.5,.5,-.9,-1.2,.0,-5.5,-7.2])+.22*np.sin(az*1.3)+.12*np.sin(az*3.1+x)
        k=(y>hl+rng.exponential(.12,len(y))); out.append(P[k])
    return np.concatenate(out)[:n]
def grow(P0,D,kind,NS=30):
    """kind: 0 lijevo (gledatelj), 1 desno, 2 šiške; vraća putanje i duljinu"""
    n=len(P0); x,y,z=P0.T; u=np.clip((y+7)/18.5,0,1)
    gg=rng.choice(n,1300,replace=False); jj=cKDTree(P0[gg]).query(P0)[1]; lm=rng.uniform(.25,1.0,1300)[jj]; lay=(.25+np.where(kind==1,1.95,1.28)*u**1.5)*np.clip(lm+rng.normal(0,.10,n),.15,1.1); lay=np.where(kind==2,.12+.50*rng.random(n),lay)
    side=np.where(kind==1,1.,-1.)
    P=P0.copy(); path=[P0.copy()]; d,g=D(P); V=nrm(g*.6+np.stack([side*.8,np.zeros(n),np.zeros(n)],1)); st=.42; N=75
    cut=np.where(kind==2,0,-9.7)+rng.normal(0,.30,n)+.35*np.sin(np.arctan2(P0[:,0],P0[:,2]+8)*9)*.4
    for i in range(N):
        d,g=D(P); x,y,z=P.T; up=np.clip((y-1.0)/4,0,1)
        G=np.tile([0,-1.,0],(n,1)).astype(float)
        comb=np.zeros((n,3)); comb[:,0]=side*1.5; 
        # strana: prednji pramenovi idu u stranu i malo natrag dok ne prođu sljepoočnicu
        front=np.clip((z+5.5)/3,0,1)*np.clip((6.6-np.abs(x))/1.6,0,1); comb[:,0]+=side*4.0*front; comb[:,2]-=1.3*front*up
        w=np.where(kind==2,0,np.maximum(up,front*np.clip((y+3)/3,0,1)))[:,None]
        T=G+comb*w
        b=kind==2
        if b.any():  # šiške: od razdjeljka lepezasto prema lijevoj obrvi
            tx=np.interp(x[b],[-7,2.5],[-.20,-.78]); T[b]=np.stack([tx*np.clip((y[b]-1.5)/3.5,.12,1),np.full(b.sum(),-1.),np.full(b.sum(),.0)],1)
        # tangencijalno dok leži na glavi
        lift=np.minimum(lay,lay*(i+1.5)/3.5); near=np.clip(1.6-(d-lift)/.8,0,1)[:,None]
        T=nrm(T); T-=g*(np.minimum((T*g).sum(1),0)*1.0)[:,None]*near
        # vrhovi se uvijaju prema unutra
        if (~b).any():
            c=np.clip((-4.6-y)/4.6,0,1)*np.where(b,0,1); inn=nrm(np.stack([-x,np.zeros(n),-(z+7.5)],1)); T+=inn*(c*.70)[:,None]-inn*(np.exp(-((y+.5)/2.6)**2)*.10*(1-b))[:,None]
        V=nrm(V*.55+nrm(T)*.55); P=P+V*st
        d,g=D(P); e=lift-d; P=P+g*np.where(e>0,e,np.where((P[:,1]>.5),e*.35,0))[:,None]
        path.append(P.copy())
    Q=np.stack(path,1)                                # n,N+1,3
    return Q,cut
def resample(Q,L,NS):
    """skrati na duljinu L (cm) i ravnomjerno rasporedi točke"""
    seg=np.linalg.norm(np.diff(Q,axis=1),axis=2); s=np.concatenate([np.zeros((len(Q),1)),np.cumsum(seg,1)],1)
    L=np.minimum(L,s[:,-1]-1e-3); t=np.linspace(0,1,NS)[None]*L[:,None]; out=np.empty((len(Q),NS,3),F)
    idx=np.array([np.searchsorted(a,b,side='right') for a,b in zip(s,t)])-1; idx=np.clip(idx,0,Q.shape[1]-2)
    r=np.arange(len(Q))[:,None]; a=s[r,idx]; w=((t-a)/np.maximum(s[r,idx+1]-a,1e-6))[...,None]
    return (Q[r,idx]*(1-w)+Q[r,idx+1]*w).astype(F)
def cutlen(Q,cut):
    """duljina do visine cut (prvi prolaz ispod)"""
    seg=np.linalg.norm(np.diff(Q,axis=1),axis=2); s=np.concatenate([np.zeros((len(Q),1)),np.cumsum(seg,1)],1)
    below=Q[:,:,1]<cut[:,None]; k=np.where(below.any(1),below.argmax(1),Q.shape[1]-1); return s[np.arange(len(Q)),k]
def smooth_noise(n,NS,s,seed):
    r=np.random.default_rng(seed).standard_normal((n,NS+20,3)); v=gaussian_filter1d(r,s,axis=1)[:,10:-10]; return v/v.std()
def clump(S,nc,k0,k1,seed,p=1.3):
    """pramenovi: privuci vlasi prema najbližoj vodilji"""
    r=np.random.default_rng(seed); gi=r.choice(len(S),nc,replace=False); mid=S.shape[1]//3
    key=np.concatenate([S[:,0],S[:,mid]*.8],1); _,j=cKDTree(key[gi]).query(key); G=S[gi][j]
    t=np.linspace(0,1,S.shape[1])[None,:,None]; k=(k0+(k1-k0)*t**p)*r.uniform(.55,1.15,(nc,1,1))[j]
    return S+(G-S)*np.clip(k,0,.95),j
def hair(n=90000,NS=26):
    D=Dist(); P0=roots(n,D); x,y,z=P0.T
    kind=np.where(x>part_x(z),1,0)
    bang=(z>-5.2)&(x<part_x(z)+.15)&(x>-5.9)&(y>4.2); kind[bang]=2
    Q,cut=grow(P0,D,kind); b=kind==2
    # šiške: neravno rezane (po pramenu), prema lijevoj strani duže
    gi=rng.choice(np.flatnonzero(b),95,replace=False); _,j=cKDTree(P0[gi]).query(P0[b]); lev=rng.normal(0,.55,95)
    ex=Q[b][:,14,0]; cut[b]=np.interp(ex,[-7,-5.6,-3.5,-.5,2],[-1.6,1.1,2.0,2.5,3.7])+lev[j]+rng.normal(0,.12,b.sum())
    L=cutlen(Q,cut); L*=np.where(rng.random(n)<.12,rng.uniform(.72,.97,n),1); S=resample(Q,L,NS)
    t=np.linspace(0,1,NS)[None,:,None]
    a,j1=clump(S,1100,.0,.80,31); wv=smooth_noise(1100,NS,4.5,61)*.17+smooth_noise(1100,NS,2.2,62)*.05; a=a+wv[j1]*t**.8
    a,j2=clump(a,8000,.0,.66,32); S=a+(smooth_noise(8000,NS,3.,63)*.05)[j2]*t
    S[b],_=clump(S[b],150,.05,.80,33)
    S+=smooth_noise(n,NS,5,41)*.10*t+smooth_noise(n,NS,3.,42)*.02*t
    fly=rng.random(n)<.030; S[fly]+=smooth_noise(int(fly.sum()),NS,6,43)*(.55*t**.8)+np.array([0,.25,0])*t*(1-t)*4
    # ne kroz kožu
    sh=S.shape; q=S.reshape(-1,3); d,g=D(q); e=np.maximum(.05-d,0); e[::NS]=0; S=(q+g*e[:,None]).reshape(sh)
    rad=np.random.default_rng(5).uniform(.0045,.0068,n)
    np.savez('hair.npz',S=S.astype(F),r=rad.astype(F),kind=kind); print('kosa',n,'vlasi,',b.sum(),'šiške')
    return D
def streak(D,n=3200,NS=30):
    """crveno-narančasti pramen: od razdjeljka dijagonalno preko čela, na gledateljevu desnu stranu"""
    from scipy.interpolate import CubicSpline
    K=np.array([[1.75,10.3,-4.6],[2.1,8.7,-1.3],[2.75,6.9,1.0],[3.6,5.2,1.55],[4.7,3.3,1.0],[5.75,1.2,-.1],[6.45,-1.2,-1.1],[6.75,-3.8,-1.8],[6.6,-6.4,-2.0],[6.0,-8.4,-2.0]])
    tt=np.r_[0,np.cumsum(np.linalg.norm(np.diff(K,axis=0),axis=1))]; tt/=tt[-1]; c=CubicSpline(tt,K); t=np.linspace(0,1,NS); G=c(t); T=nrm(c(t,1))
    d,g=D(G); B=nrm(np.cross(T,g)); Nn=np.cross(B,T)
    a=np.where(rng.random(n)<.22,rng.normal(0,1.05,n),np.clip(rng.normal(0,.50,n),-1.5,1.5)); b=rng.random(n); wd=np.interp(t,[0,.12,.35,.7,1],[.16,.42,.66,.62,.46]); th=np.interp(t,[0,.2,1],[.15,.60,.75])
    S=G[None]+B[None]*(a[:,None]*wd)[...,None]+Nn[None]*(b[:,None]*th)[...,None]
    S,js=clump(S,17,.10,.93,51); q=np.random.default_rng(56); u=np.linspace(0,1,NS)[None,:,None]; S+=((smooth_noise(17,NS,5,55)*np.array([.34,.16,.22])+q.normal(0,1,(17,1,3))*np.array([.62,.0,.18])*u)*u**.8)[js]
    S,j2=clump(S,170,.0,.55,57); S+=(smooth_noise(170,NS,4,58)*.07)[j2]*u+smooth_noise(n,NS,6,52)*(.03+.13*u**1.4)
    Lc=np.clip(rng.uniform(.70,1.,17)[js]*rng.beta(9,.8,n),.3,1); S=resample(S,Lc*np.linalg.norm(np.diff(S,axis=1),axis=2).sum(1),NS)
    q=S.reshape(-1,3); d,g=D(q); e=np.maximum(.12-d,0); S=(q+g*e[:,None]).reshape(S.shape); np.savez('streak.npz',S=S.astype(F),r=np.full(n,.0055,F))

def lashes_brows():
    L=[];Rr=[];eyeid=[];root=[]
    for s in(-1,1):
        for up,n,ln in((1,250,.74),(0,95,.42)):
            t=np.sort(rng.beta(1.15,1.0,n)); x=H.XI+.16+(H.XO-H.XI-.20)*t+rng.normal(0,.012,n)
            y=(H.lidU(x)+.012 if up else H.lidL(x)-.012)+rng.normal(0,.012,n)
            ex,ey=x-H.EYE[0],y-H.EYE[1]; R=H.RE+.115; z=H.EYE[2]+np.sqrt(np.maximum(R*R-ex*ex-ey*ey,.02))
            p=np.stack([x,y,z],1); out=nrm(p-H.EYE); fan=(t-.42)*1.25
            l=ln*np.interp(t,[0,.2,.6,.9,1],[.45,.8,1,.95,.7])*rng.uniform(.72,1.08,n)
            k=9; u=np.linspace(0,1,k); S=np.empty((n,k,3))
            d0=nrm(out*np.array([.5,.4,1.])+np.stack([fan,np.full(n,-.10 if up else -.35),np.full(n,.55)],1)+rng.normal(0,.09,(n,3)))
            d1=nrm(np.stack([fan*1.1,np.full(n,1.05 if up else -.75),np.full(n,.55)],1)+rng.normal(0,.17,(n,3)))
            for i in range(k):
                S[:,i]=p if i==0 else S[:,i-1]+nrm(d0*(1-u[i])+d1*u[i])*(l/(k-1))[:,None]
            if up: # spajanje vrhova u šiljke
                c=rng.choice(n,62,replace=False); j=cKDTree(p[c]).query(p)[1]; S+=((S[c][j]-S)*(u**1.6*.38)[None,:,None])
            S[...,0]*=s; L.append(S); Rr.append(np.full(n,.0064 if up else .0036)); eyeid+=[(s,up)]*n
        # obrve
    ln=np.array(L[0]); S=np.concatenate(L); np.savez('lash.npz',S=S.astype(F),r=np.concatenate(Rr).astype(F),id=np.array(eyeid))
    B=[]
    for s in(-1,1):
        n=520; t=rng.beta(1.05,1.15,n); cx=1.45+3.75*t; cy=np.interp(t,[0,.3,.62,.8,1],[1.52,1.90,2.16,2.08,1.62])+(.05 if s>0 else 0)
        wd=np.interp(t,[0,.12,.45,.75,1],[.14,.215,.185,.115,.03]); v=rng.uniform(-1,1,n); y=cy+v*wd; x=cx+rng.normal(0,.03,n)
        z=np.full(n,2.5); 
        for _ in range(30): z-=np.clip(H.field(x,y,z),-.3,.5)*.8
        an=np.interp(t,[0,.12,.3,.7,1],[1.25,.80,.35,-.12,-.50])-v*.42+rng.normal(0,.11,n); l=np.interp(t,[0,.3,.8,1],[.36,.52,.50,.34])*rng.uniform(.65,1.1,n)
        k=7; S=np.empty((n,k,3)); p=np.stack([x,y,z-.01],1); S[:,0]=p; g=H.grad(p)
        for i in range(1,k):
            a=an-(i/(k-1))*.35; dr=np.stack([np.cos(a),np.sin(a),np.zeros(n)],1); dr=nrm(dr-g*((dr*g).sum(1)-.18*(1-i/k))[:,None]); S[:,i]=S[:,i-1]+dr*(l/(k-1))[:,None]
        S[...,0]*=s; B.append(S)
    np.savez('brow.npz',S=np.concatenate(B).astype(F),r=rng.uniform(.0034,.0050,1040).astype(F))
    # tanke dlačice lica
    d=np.load('head.npz'); P=d['P']; m=(P[:,2]>-5)&(P[:,1]>-10.8)&(P[:,1]<6.3); eyx=np.abs(P[:,0])
    m&=~((eyx>1.4)&(eyx<4.9)&(np.abs(P[:,1])<.8)); m&=~((eyx<2.5)&(P[:,1]>-7.7)&(P[:,1]<-5.6)); m&=~((eyx<1.3)&(P[:,1]>-4.9)&(P[:,1]<-3.9))
    p=P[rng.choice(np.flatnonzero(m),22000,replace=False)]; g=H.grad(p); dn=nrm(np.stack([np.sign(p[:,0])*.35,np.full(len(p),-1.),np.full(len(p),-.1)],1)+rng.normal(0,.25,p.shape))
    S=np.stack([p+g*l_*.10+dn*l_*(.0 if i==0 else 1)*l_ for i,l_ in enumerate((0,.33,.66,1))],1); S=p[:,None]+(S-p[:,None])*(rng.uniform(.06,.14,len(p))[:,None,None]); np.savez('fuzz.npz',S=S.astype(F),r=np.full(len(p),.0009,F))
if __name__=='__main__':
    todo=sys.argv[1:] or ['tank','skin','iris','hair','lash']; t=time.time()
    if 'tank' in todo: tank()
    if 'skin' in todo: skin()
    if 'iris' in todo: iris()
    if 'hair' in todo: D=hair(); streak(D)
    if 'lash' in todo: lashes_brows()
    print(todo,'%.1fs'%(time.time()-t))

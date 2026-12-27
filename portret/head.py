"""Glava od nule: implicitna ploha (X = desno za gledatelja, Y gore, Z prema kameri; cm; zjenice na y=0)."""
import numpy as np, sys, time
from scipy.interpolate import PchipInterpolator, CubicSpline
from skimage.measure import marching_cubes
F=np.float32
def spl(pts,sm=.16):
    """glatka krivulja kroz točke (PCHIP pa Gauss, bez loma zakrivljenosti)"""
    from scipy.ndimage import gaussian_filter1d
    a=np.array(pts,float); a=a[np.argsort(a[:,0])]; f=PchipInterpolator(a[:,0],a[:,1])
    lo,hi=a[0,0],a[-1,0]; t=np.arange(lo-1,hi+1,.01); v=f(np.clip(t,lo,hi))
    if sm: v=gaussian_filter1d(v,sm/.01,mode='nearest')
    return lambda y: np.interp(y,t,v).astype(F)
def smin(a,b,k):
    h=np.maximum(k-np.abs(a-b),0)/k; return np.minimum(a,b)-h*h*k*F(.25)
def smax(a,b,k): return -smin(-a,-b,k)
def ell(X,Y,Z,c,r):
    x,y,z=(X-F(c[0]))/F(r[0]),(Y-F(c[1]))/F(r[1]),(Z-F(c[2]))/F(r[2])
    k0=np.sqrt(x*x+y*y+z*z); k1=np.sqrt((x/F(r[0]))**2+(y/F(r[1]))**2+(z/F(r[2]))**2)
    return k0*(k0-1)/np.maximum(k1,F(1e-4))
def cap(X,Y,Z,a,b,ra,rb):
    a=np.array(a,F);b=np.array(b,F);d=b-a
    t=np.clip(((X-a[0])*d[0]+(Y-a[1])*d[1]+(Z-a[2])*d[2])/(d@d),0,1)
    return np.sqrt((X-a[0]-t*d[0])**2+(Y-a[1]-t*d[1])**2+(Z-a[2]-t*d[2])**2)-(F(ra)+t*F(rb-ra))
def g2(x,y,cx,cy,sx,sy,rot=0):
    c,s=np.cos(rot),np.sin(rot); dx,dy=x-cx,y-cy
    return np.exp(-(((dx*c+dy*s)/sx)**2+((-dx*s+dy*c)/sy)**2)*.5).astype(F)

# --- oči
EYE=np.array([3.10,0.0,-1.39]); RE=1.32
XI,XO=1.56,4.56                 # unutarnji i vanjski kut oka
def _lid(pts):
    a=np.array(pts); return PchipInterpolator(a[:,0],a[:,1])
_U=_lid([(XI,-.17),(1.76,-.03),(2.0,.17),(2.35,.315),(2.85,.405),(3.35,.415),(3.8,.355),(4.2,.245),(XO,.06)])
_L=_lid([(XI,-.17),(1.76,-.245),(2.0,-.31),(2.35,-.40),(2.85,-.49),(3.35,-.52),(3.8,-.455),(4.2,-.265),(XO,.06)])
def lidU(x): x=np.asarray(x); return np.where(x<XI,-.17-(XI-x)*.6,np.where(x>XO,.06-(x-XO)*.5,_U(np.clip(x,XI,XO)))).astype(F)
def lidL(x): x=np.asarray(x); return np.where(x<XI,-.17+(XI-x)*.6,np.where(x>XO,.06+(x-XO)*.5,_L(np.clip(x,XI,XO)))).astype(F)

# --- profil i širine lica (bez nosa i usana)
zf=spl([(9.5,-3.6),(8.5,-1.9),(7.5,-.55),(6.5,.35),(5.5,.92),(4.5,1.25),(3.5,1.42),(2.4,1.47),(1.4,1.30),(.5,.95),(-.5,.82),(-1.5,.92),(-2.5,1.12),(-3.5,1.42),(-4.5,1.80),(-5.5,1.98),(-6.5,1.88),(-7.4,1.60),(-7.95,1.48),(-8.65,1.60),(-9.3,1.50),(-9.85,1.10),(-10.3,.2),(-10.6,-1.0),(-11.0,-3.4)])
wf=spl([(9.5,4.6),(8.5,5.4),(7.5,6.0),(6.5,6.35),(5,6.65),(3,6.75),(1.5,6.65),(0,6.5),(-1.5,6.38),(-3,6.08),(-4.5,5.66),(-6,5.10),(-7.2,4.44),(-8.1,3.72),(-8.9,2.92),(-9.5,2.12),(-10.0,1.55),(-10.45,1.0),(-11.0,.6)])
zc=spl([(9.5,-8),(5,-7),(2,-6.2),(-1,-5.6),(-3,-5.4),(-5,-5.6),(-7,-5.6),(-8.2,-5.0),(-9.2,-3.9),(-10,-2.9),(-10.7,-2.6),(-11.4,-4.2)])
nf=spl([(9.5,2.2),(5,2.35),(2,2.3),(0,2.15),(-2,2.05),(-4,2.0),(-6,1.95),(-8,1.95),(-9.5,2.0),(-11,2.0)])
# usne: x -> sredina otvora, obrub
MW=2.28
ym=spl([(0,-6.50),(.35,-6.47),(.9,-6.44),(1.5,-6.45),(2.0,-6.45),(2.42,-6.44),(3,-6.42)],sm=.05)
ytop=spl([(0,-5.89),(.2,-5.85),(.48,-5.73),(.75,-5.78),(1.2,-5.97),(1.7,-6.18),(2.05,-6.34),(2.28,-6.43),(3,-6.45)],sm=.05)
ybot=spl([(0,-7.44),(.5,-7.42),(1.0,-7.30),(1.5,-7.06),(1.9,-6.79),(2.28,-6.49),(3,-6.45)],sm=.05)
def sect(x,y,z):
    """presjek lica: superelipsa; vraća približnu udaljenost"""
    w,c,n=wf(y),zc(y),nf(y); a=zf(y)-c
    dz=z-c; a=np.where(dz>0,a,F(9.)); 
    u,v=np.abs(x)/w,np.abs(dz)/a
    q=(u**n+v**n+F(1e-9)); r=q**(1/n)
    gx=(u**(n-1))/w; gz=(v**(n-1))/a; g=np.sqrt(gx*gx+gz*gz)*q**(1/n-1)
    return (r-1)/np.maximum(g,F(.05))
def zbase(x,y):
    w,c,n=wf(y),zc(y),nf(y); a=zf(y)-c
    return c+a*np.maximum(1-(np.abs(x)/w)**n,0)**(1/n)
ridge=spl([(2.2,0),(1.5,.10),(.9,.24),(.3,.42),(-.4,.72),(-1.2,1.02),(-2.0,1.33),(-2.7,1.66),(-3.25,1.76),(-3.85,1.3),(-4.6,.35),(-5.0,0)])
rw=spl([(2.2,1.7),(1.2,1.2),(.4,.86),(-.4,.80),(-1.4,.84),(-2.4,.92),(-3.3,.92),(-4.2,.88),(-5,1.0)])
def delta(x,y):
    """pomak lica prema naprijed kao funkcija (x>=0,y)"""
    d=ridge(y)*np.exp(-(x/rw(y))**F(2.0))
    # očna duplja
    d-=1.00*g2(x,y,2.95,.05,1.35,.80)+.22*g2(x,y,1.55,.55,.45,.6)
    d+=.20*g2(x,y,3.3,2.0,1.6,.45,.10)            # rub obrve
    d+=.30*g2(x,y,4.3,-2.3,1.35,.95,-.35)         # jagodica
    d+=.16*g2(x,y,2.9,-3.4,1.1,1.0)               # prednji obraz
    d-=.05*g2(x,y,4.3,-5.6,1.0,1.4)               # udubina obraza
    d-=.10*g2(x,y,1.95,-4.9,.28,.9,.45)           # nosno-usna brazda (blago)
    d-=.10*g2(x,y,2.55,-6.62,.45,.5)             # kut usana
    d-=.075*g2(x,y,0,-5.15,.24,.50)                # filtrum
    d+=.02*g2(x,y,.45,-5.35,.14,.45,-.1)
    d-=.16*g2(x,y,0,-7.98,1.2,.26)                # brazda ispod usne
    d+=.14*g2(x,y,0,-8.95,.90,.70)                # brada
    d-=.07*g2(x,y,1.9,-1.05,.55,.18,-.5)          # suzna brazda
    return d.astype(F)
def lips(x,y,z):
    b=zbase(x,F(-6.5))
    t=np.clip(x/MW,0,1); e=np.sqrt(np.maximum(1-t**2.6,0)).astype(F)
    m,u,l=ym(x),ytop(x),ybot(x)
    # gornja
    ry=np.maximum((u-m)*.60,.05); yc=m+ry*.93; rz=.14+.44*e; zz=b+.66*e**1.5-.10-rz+.06*np.exp(-(x/.45)**2)
    du=(np.sqrt(((y-yc)/ry)**2+((z-zz)/rz)**2)-1)*np.minimum(ry,rz)
    ry2=np.maximum((m-l)*.56,.06); yc2=m-ry2*.96; rz2=.14+.50*e; zz2=b+.53*e**1.5-.12-rz2-.03*np.exp(-(x/.35)**2)
    dl=(np.sqrt(((y-yc2)/ry2)**2+((z-zz2)/rz2)**2)-1)*np.minimum(ry2,rz2)
    out=np.maximum(x-MW-.05,0)*.8
    return (du+out).astype(F),(dl+out).astype(F),m
def field(X,Y,Z,CLAV=True):
    """X>=0. negativno = unutra"""
    X=X.astype(F);Y=Y.astype(F);Z=Z.astype(F)
    D=delta(X,Y); fr=1/(1+np.exp(-(Z+4.0)*F(2.2)))       # samo prednja strana
    d=sect(X,Y,Z-D*fr)
    d=smax(smax(d,-10.9-Y,F(1.2)),(Y-6.8)*.9-(Z+4)*.35,F(4))
    cr=ell(X,Y,Z,(0,3.3,-8.0),(7.05,8.1,9.1))
    d=smin(d,cr,F(1.2))
    # donja čeljust prema uhu
    d=smin(d,cap(X,Y,Z,(2.2,-8.3,-2.8),(4.2,-5.0,-7.2),.9,1.2),F(1.6))
    # nos: vršak, krila, kolumela
    tip=smin(ell(X,Y,Z,(.15,-3.28,2.66),(.44,.52,.62)),ell(X,Y,Z,(0,-3.42,2.62),(.54,.48,.66)),F(.3))
    lat=cap(X,Y,Z,(.28,-3.42,2.62),(.82,-3.70,1.85),.41,.38); tip=smin(tip,lat,F(.45))
    d=smin(d,tip,F(.80))
    al=ell(X,Y,Z,(.88,-3.78,1.72),(.31,.41,.70))
    d=smin(d,al,F(.42))
    d=smin(d,cap(X,Y,Z,(0,-3.86,2.68),(0,-4.38,1.90),.20,.22),F(.20))
    n1=ell(X-.16*(2.4-Z),Y-.12*(Z-2.3),Z,(.49,-3.97,2.10),(.19,.57,.46))
    d=smax(d,-n1,F(.15))
    # usne
    du,dl,m=lips(X,Y,Z)
    dl0=smin(du,dl,F(.05)); d=smin(d,dl0,F(.24))
    # usna šupljina i prorez
    cav=ell(X,Y,Z,(0,-6.6,-1.6),(2.75,1.9,3.0))
    slit=np.maximum(np.maximum(np.abs(Y-m)-.028,X-MW+.10),-(Z+1.0))
    d=smax(d,-slit,F(.05)); d=smax(d,-cav,F(.1))
    # kapci: koža preko očne jabučice pa izrez
    ex,ey,ez=X-F(EYE[0]),Y-F(EYE[1]),Z-F(EYE[2]); re=np.sqrt(ex*ex+ey*ey+ez*ez)
    lu,ll=lidU(X),lidL(X)
    lid=re-(RE+.135)
    yc=lu+.24+.07*np.sin(np.clip((X-XI)/(XO-XI),0,1)*np.pi)                 # nabor gornjeg kapka
    env=np.clip((X-1.75)/.5,0,1)*np.clip((4.8-X)/.6,0,1)
    d=smin(d,lid,F(.55))
    d=d+(.17*env*np.exp(-((Y-yc)/.055)**2)-.06*env*np.exp(-((Y-yc-.20)/.16)**2))*(Z>-2)
    d=d-.03*np.exp(-((Y-ll+.17)/.12)**2)*env*(Z>-2)          # punoća donjeg kapka
    d=d.astype(F)
    ap=np.maximum(Y-lu,ll-Y)*F(.92); ap=np.maximum(ap,-(ez-.1))
    pocket=re-(RE+.004)
    cut=np.minimum(ap,pocket)
    car=ell(X,Y,Z,(1.74,-.175,-.60),(.17,.11,.2))
    d=smax(d,-cut,F(.055))
    d=smin(d,np.maximum(car,-pocket-.05),F(.05))
    # vrat i ramena
    ny=np.clip((-9-Y)/12,0,1); wx=3.95+2.8*np.clip((-15.5-Y)/6,0,1)**2
    cx=np.sqrt((X/wx)**2+((Z+8.6+ny*.6)/4.7)**2); nk=(cx-1)*4.0; nk=smax(nk,Y+4,F(2))
    d=smin(d,nk,F(1.6))
    d=smin(d,cap(X,Y,Z,(3.2,-9.5,-8.6),(1.1,-19.3,-5.3),.6,.48),F(1.2))   # m. sternokleidomastoideus
    Y=Y-F(1.2)                                            # ramena
    d=smin(d,cap(X,Y,Z,(1.8,-14.5,-11),(14.6,-21.9,-9.8),2.4,2.6),F(3.0))   # trapez
    d=smin(d,ell(X,Y,Z,(14.9,-23.8,-9.4),(3.6,4.4,4.0)),F(2.4))
    d=smin(d,ell(X,Y,Z,(0,-31.5,-10.5),(16.0,12.0,7.6)),F(3.2))
    cl=smin(cap(X,Y,Z,(1.3,-20.7,-4.65),(7.0,-20.0,-5.5),.42,.30),cap(X,Y,Z,(7.0,-20.0,-5.5),(14.2,-19.9,-9.0),.30,.40),F(1.5)); d=smin(d,cl,F(2.6)) if CLAV else d
    if CLAV: d=d+.40*np.exp(-(X/.9)**2-((Y+20.3)/.9)**2)*(Z>-9)
    return d.astype(F)

def lines(segs,q):
    out=[]
    for a,b,h in segs:
        n=max(2,int(round((b-a)/(h*q)))); out.append(np.linspace(a,b,n,endpoint=False))
    out.append([segs[-1][1]]); v=np.concatenate(out)
    for _ in range(12): v[1:-1]=.25*v[:-2]+.5*v[1:-1]+.25*v[2:]     # postupan prijelaz gustoće
    return v.astype(F)
def build(q=1.0):
    xs=lines([(0,5.2,.04),(5.2,8,.09),(8,20.5,.28)],q); xs[0]=0
    ys=lines([(-27,-12,.2),(-12,-8,.09),(-8,-5.2,.036),(-5.2,-3,.04),(-3,-1,.07),(-1,1.2,.034),(1.2,3,.08),(3,12.4,.16)],q)
    zs=lines([(-18.5,-4,.3),(-4,-1.8,.09),(-1.8,4,.038)],q)
    X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij',sparse=False)
    d=np.empty(X.shape,F)
    from concurrent.futures import ThreadPoolExecutor
    idx=np.array_split(np.arange(len(xs)),12)
    def go(i): d[i]=field(X[i],Y[i],Z[i])
    with ThreadPoolExecutor(4) as ex: list(ex.map(go,idx))
    d=np.concatenate([d[:0:-1],d],0); xf=np.concatenate([-xs[:0:-1],xs])
    v,f,_,_=marching_cubes(d,0.0)
    P=np.stack([np.interp(v[:,k],np.arange(len(a)),a) for k,a in enumerate((xf,ys,zs))],1)
    # zadrži najveći povezani dio
    from scipy.sparse import coo_matrix; from scipy.sparse.csgraph import connected_components
    n=len(P); g=coo_matrix((np.ones(len(f)*2),(np.r_[f[:,0],f[:,1]],np.r_[f[:,1],f[:,2]])),shape=(n,n))
    _,lab=connected_components(g,directed=False); big=np.bincount(lab).argmax(); keep=lab==big
    keep&=True; mp=np.cumsum(keep)-1; f=mp[f[keep[f].all(1)]]; P=P[keep]
    return P.astype(F),f.astype(np.int32)
def cavity(P):
    """0..1: dubina u nosnici / usnoj šupljini / ispod kapka (tamni se)"""
    x,y,z=np.abs(P[:,0]),P[:,1],P[:,2]
    n1=ell(x-.16*(2.4-z),y-.12*(z-2.3),z,(.49,-3.97,2.10),(.19,.57,.46)); a=np.clip((.09-np.abs(n1))/.06,0,1)*np.clip((y+4.36)/.16,0,1)*(y<-3.2)*(x<1.1)*(z>1.2)
    b=np.clip((.045-np.abs(y-ym(x)))/.02,0,1)*(x<MW)*np.clip((zbase(x,y)+.12-z)/.3,0,1)
    c=(np.abs(ell(x,y,z,(0,-6.6,-1.6),(2.75,1.9,3.0)))<.13)*(z<1.75)*(y<-4.4)*(y>-8.8)
    e=np.clip((y-7.3-.12*(z+1))/.6,0,1)*.8; c=np.maximum(c,e)
    c=np.maximum(c,1.0*np.exp(-.5*((x-.57)/.125)**4-.5*((y+4.33)/.115)**4)*(z>-1))   # prag nosnice u sjeni
    return np.clip(a+b+c,0,1)
def asym(P):
    """prirodna nesimetrija (mm)"""
    x,y,z=P[...,0],P[...,1],P[...,2]; f=1/(1+np.exp(-(z+5)*1.5)); Q=P.copy(); far=1-np.exp(-((np.abs(x)-3.1)/1.9)**2-(y/1.0)**2)
    Q[...,0]+=f*far*(.07*np.exp(-((y+3.6)/1.6)**2-(x/1.6)**2)-.06*np.exp(-((y+9)/2)**2)+.05*np.exp(-((y+6.5)/1)**2))
    Q[...,1]+=f*far*(.075*np.exp(-((x-2.3)/1.2)**2-((y+6.5)/1.1)**2)-.05*np.exp(-((x+2.3)/1.2)**2-((y+6.5)/1.1)**2)+.10*np.exp(-((x-3.4)/1.6)**2-((y-2.1)/.8)**2))
    return Q
def polygonise(fn,xs,ys,zs,mirror=True):
    X,Y,Z=np.meshgrid(xs,ys,zs,indexing='ij'); d=np.empty(X.shape,F)
    from concurrent.futures import ThreadPoolExecutor
    def go(i): d[i]=fn(X[i],Y[i],Z[i])
    with ThreadPoolExecutor(4) as ex: list(ex.map(go,np.array_split(np.arange(len(xs)),12)))
    xf=xs
    if mirror: d=np.concatenate([d[:0:-1],d],0); xf=np.concatenate([-xs[:0:-1],xs])
    v,f,_,_=marching_cubes(d,0.0)
    return np.stack([np.interp(v[:,k],np.arange(len(a)),a) for k,a in enumerate((xf,ys,zs))],1).astype(F),f.astype(np.int32)
def grad(P,e=.02):
    """normala plohe iz polja, točke bilo gdje (x zrcaljen)"""
    x,y,z=P.T; s=np.where(x<0,-1,1); fn=lambda x,y,z: field(np.abs(x),y,z)
    g=np.stack([fn(x+e,y,z)-fn(x-e,y,z),fn(x,y+e,z)-fn(x,y-e,z),fn(x,y,z+e)-fn(x,y,z-e)],1)
    return g/np.maximum(np.linalg.norm(g,axis=1,keepdims=True),1e-6)
if __name__=='__main__':
    q=float(sys.argv[1]) if len(sys.argv)>1 else 1.; t=time.time()
    P,f=build(q); np.savez('head.npz',P=P,f=f); print('mreža',len(P),len(f),'%.1fs'%(time.time()-t))

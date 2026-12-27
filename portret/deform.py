"""Izrazi lica: pomaci kao funkcija položaja u mirovanju (isti za kožu, trepavice, obrve i dlačice)."""
import numpy as np, head as H
ss=lambda t:(lambda t:t*t*(3-2*t))(np.clip(t,0,1)); G=lambda x,y,cx,cy,sx,sy:np.exp(-.5*((x-cx)/sx)**2-.5*((y-cy)/sy)**2)
def lidrot(P,side,up,lo):
    """zakret (rad) oko vodoravne osi oka: gornji kapak za up, donji za lo dijela otvora"""
    x,y,z=P[...,0]*side,P[...,1],P[...,2]-H.EYE[2]; dx=x-H.EYE[0]; a=np.arctan2(y,z)
    zs=np.sqrt(np.maximum((H.RE+.1)**2-dx**2,.05)); xc=np.clip(x,H.XI,H.XO); aU=np.arctan2(H.lidU(xc),zs); aL=np.arctan2(H.lidL(xc),zs); gap=np.maximum(aU-aL,0); mid=aL+.5*gap
    rr=np.sqrt(dx**2+y**2+z**2); win=ss((x-1.42)/.34)*ss((5.0-x)/.5)*ss((H.RE+.95-rr)/.60)
    wu=np.where(a>=mid,1-ss((a-aU)/.40),0); wl=np.where(a<mid,1-ss((aL-a)/.50),0)
    d=(-up*wu+lo*wl)*gap*win*(np.abs(a)<2.2)*(z>-.6); return d
def rotx(P,d):
    y,z=P[...,1],P[...,2]-H.EYE[2]; c,s=np.cos(d),np.sin(d); Q=P.copy(); Q[...,1]=y*c+z*s; Q[...,2]=z*c-y*s+H.EYE[2]; return Q
def lids(P,side,up,lo,skin=True):
    d=lidrot(P,side,up,lo); Q=rotx(P,d)
    if skin:   # kapak ostaje iznad jabučice i ispupčenja rožnice
        c=np.array([side*H.EYE[0],0,H.EYE[2]]); v=Q-c; r=np.linalg.norm(v,axis=-1); r0=np.linalg.norm(P-c,axis=-1); act=ss(np.abs(d)/.12)
        need=H.RE+np.where(r0>H.RE+.06,.125,.02)+.165*np.exp(-((v[...,0]**2+v[...,1]**2)/.42**2)); e=np.maximum(need-r,0)*act*(P[...,2]>H.EYE[2]); Q=Q+v/np.maximum(r,1e-6)[...,None]*e[...,None]
    return Q-P
def mouthw(P):
    x,y,z=np.abs(P[...,0]),P[...,1],P[...,2]; s=ss((-4.9-y)/3.2); st=(y<H.ym(np.minimum(x,3))).astype(float); c=ss((H.MW+.05-x)/.9)*ss((z+3)/2)
    near=np.exp(-((y+6.5)/1.7)**2); k=c*near; w=s*(1-k)+st*k
    q=y+.35*(z+4); return w*ss((q+12.2)/2.2)*ss((z+7)/3.5)
def jaw(P,deg=1.):
    a=np.radians(deg)*mouthw(P); y,z=P[...,1]+1.5,P[...,2]+7.2; Q=np.zeros_like(P); Q[...,1]=y*np.cos(a)-z*np.sin(a)-y; Q[...,2]=z*np.cos(a)+y*np.sin(a)-z; return Q
def front(P): return ss((P[...,2]+3.2)/2.5)
def smile(P):
    x,y=np.abs(P[...,0]),P[...,1]; sg=np.sign(P[...,0]); f=front(P); D=np.zeros_like(P); c=G(x,y,2.35,-6.45,1.05,1.0); ch=G(x,y,3.3,-3.7,1.25,1.25); lm=G(x,y,0,-6.5,1.3,.8)
    D[...,0]=sg*f*(.52*c+.12*ch); D[...,0]+=sg*f*.16*G(x,y,2.7,-9.0,1.3,1.4); D[...,1]=f*(.60*c+.26*ch-.03*lm); D[...,2]=f*(-.30*c+.26*ch-.10*lm-.10*G(x,y,2.75,-5.0,.35,1.0)-.10*G(x,y,3.05,-6.3,.35,.5)); return D
def grin(P):
    """gornja usna gore i jači osmijeh (smijeh)"""
    x,y,z=np.abs(P[...,0]),P[...,1],P[...,2]; f=front(P); D=np.zeros_like(P); up=(y>H.ym(np.minimum(x,3))); u=np.where(up,np.exp(-((y+6.5)/1.5)**2),0)*ss((H.MW+.3-x)/1.6)
    cr=G(x,y,2.35,-6.45,.95,.9); D[...,1]=f*(.34*u+.30*cr); D[...,2]=f*(-.22*u-.10*(~up)*G(x,y,0,-7.1,1.6,.6)); D[...,0]=np.sign(P[...,0])*f*(.10*G(x,y,1.25,-3.9,.6,.6)+.12*cr); return D
def cheeks(P):
    x,y=np.abs(P[...,0]),P[...,1]; f=front(P); D=np.zeros_like(P); c=G(x,y,3.4,-2.2,1.35,.95); D[...,1]=f*(.24*c-.13*G(x,y,3.2,2.0,1.6,.6)); D[...,2]=f*.17*c; return D
def press(P):
    x,y=np.abs(P[...,0]),P[...,1]; f=front(P); D=np.zeros_like(P); m=H.ym(np.minimum(x,3)); l=np.exp(-((y-m)/.75)**4)*ss((H.MW+.4-x)/.7); D[...,1]=-(y-m)*.36*l*f; D[...,2]=-.17*l*f; D[...,0]=np.sign(P[...,0])*.10*G(x,y,2.3,-6.45,.8,.7)*f; return D
def brows(P):
    x,y=np.abs(P[...,0]),P[...,1]; D=np.zeros_like(P); D[...,1]=front(P)*.30*G(x,y,3.0,2.2,1.9,.75); return D
def breath(P):
    x,y,z=P[...,0],P[...,1],P[...,2]; w=ss((-13.5-y)/6); D=np.zeros_like(P); D[...,1]=.13*w; D[...,2]=.12*w*ss((z+11)/5); return D
def close(P):
    x,y,z=np.abs(P[...,0]),P[...,1],P[...,2]; m=H.ym(np.minimum(x,3)); d=y-m; Q=P.copy(); k=np.maximum(1-np.abs(d)/.30,0)*ss((H.MW+.02-x)/.12)*(z>-.5); Q[...,1]-=np.sign(d)*.024*k; return Q
KEYS=dict(blL1=lambda P:lids(P,-1,.45,.06),blL2=lambda P:lids(P,-1,.88,.12),blR1=lambda P:lids(P,1,.45,.06),blR2=lambda P:lids(P,1,.88,.12),
  squint=lambda P:lids(P,-1,.02,.26)+lids(P,1,.02,.26),smile=smile,grin=grin,cheeks=cheeks,press=press,brows=brows,jaw=lambda P:jaw(P,10.),breath=breath)
def headw(P): return ss((P[...,1]+.35*(P[...,2]+4)+17.5)/8.3)
def lashdelta(S,ids,key):
    """trepavice: cijela se vlas zakrene s korijenom"""
    if not (key.startswith('bl') or key=='squint'): return np.broadcast_to(KEYS[key](S[:,:1]),S.shape)
    D=np.zeros_like(S); up,lo=dict(bl1=(.45,.06),bl2=(.88,.12),squ=(.02,.26))[key[:2]+key[3] if key!='squint' else 'squ']
    for s in((-1,) if key[2:3]=='L' else (1,) if key[2:3]=='R' else (-1,1)):
        m=ids[:,0]==s; R=S[m][:,:1]; d=lidrot(R,s,up,lo); off=lids(R,s,up,lo)-(rotx(R,d)-R); D[m]=rotx(S[m],np.broadcast_to(d,S[m].shape[:2])*np.where(ids[m][:,1:]==1,1,1))-S[m]+off
    return D
if __name__=='__main__':
    d=np.load('head.npz'); P=d['P'].astype(float)
    for k,f in KEYS.items(): q=f(P); print(k,'max %.2f cm'%np.linalg.norm(q,axis=1).max(),'nan',np.isnan(q).any())

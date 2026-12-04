import numpy as np, re
def rotm(axis, deg):
    a=np.radians(deg); c,s=np.cos(a),np.sin(a)
    if axis=='X': return np.array([[1,0,0],[0,c,-s],[0,s,c]])
    if axis=='Y': return np.array([[c,0,s],[0,1,0],[-s,0,c]])
    return np.array([[c,-s,0],[s,c,0],[0,0,1]])
class BVH:
    def __init__(s, path):
        t=open(path).read().split('MOTION')
        toks=t[0].split()
        s.names=[];s.parent=[];s.offset=[];s.chans=[]
        stack=[];i=0;last=None
        while i<len(toks):
            w=toks[i]
            if w in('ROOT','JOINT'):
                s.names.append(toks[i+1]);s.parent.append(stack[-1] if stack else -1);last=len(s.names)-1;i+=2
            elif w=='End': last=None;i+=2
            elif w=='{': stack.append(last);i+=1
            elif w=='}': stack.pop();i+=1
            elif w=='OFFSET':
                if last is not None and len(s.offset)<len(s.names): s.offset.append([float(x) for x in toks[i+1:i+4]])
                i+=4
            elif w=='CHANNELS':
                n=int(toks[i+1]);s.chans.append(toks[i+2:i+2+n]);i+=2+n
            else: i+=1
        m=t[1].split('\n')
        s.dt=float([l for l in m if 'Frame Time' in l][0].split()[-1])
        rows=[l for l in m[3:] if l.strip()]
        s.data=np.array([[float(x) for x in l.split()] for l in rows])
        s.idx={n:k for k,n in enumerate(s.names)}
        s.offset=np.array(s.offset)
    def fk(s):
        F=len(s.data);J=len(s.names)
        R=np.zeros((F,J,3,3));P=np.zeros((F,J,3))
        col=0
        loc=[]
        for j in range(J):
            ch=s.chans[j];vals=s.data[:,col:col+len(ch)];col+=len(ch)
            loc.append((ch,vals))
        for f in range(F):
            for j in range(J):
                ch,vals=loc[j];pos=s.offset[j].copy();Rl=np.eye(3)
                for k,c in enumerate(ch):
                    if c.endswith('position'): pos['XYZ'.index(c[0])]=vals[f,k]
                    else: Rl=Rl@rotm(c[0],vals[f,k])
                p=s.parent[j]
                if p<0: R[f,j]=Rl;P[f,j]=pos
                else: R[f,j]=R[f,p]@Rl;P[f,j]=P[f,p]+R[f,p]@pos
        return R,P

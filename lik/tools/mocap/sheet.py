# python3 sheet.py out.png clip[:f0:f1] ...  -> po redu kontakt-list (front + bok), 10 kadrova
import sys,glob,numpy as np
from PIL import Image,ImageDraw
from bvh import BVH
D='/home/user/bandainamcoresearchinc/bandai-namco-research-motiondataset/dataset/'
out=sys.argv[1];rows=[]
K=12;CW=110;CH=200
for spec in sys.argv[2:]:
    p=spec.split(':');m=BVH(glob.glob(D+'*/data/'+p[0]+'.bvh')[0]);R,P=m.fk()
    f0=int(p[1]) if len(p)>1 else 0;f1=int(p[2]) if len(p)>2 else len(P)
    im=Image.new('RGB',(CW*K,CH*2+14),(250,250,250));d=ImageDraw.Draw(im)
    d.text((3,1),f'{p[0]} {f0}-{f1} ({len(P)} kadrova)',fill=(0,0,0))
    hi=m.idx['Hips']
    for k in range(K):
        f=f0+int((f1-f0-1)*k/(K-1))
        l=P[f,m.idx['UpperLeg_L']]-P[f,m.idx['UpperLeg_R']]+P[f,m.idx['UpperArm_L']]-P[f,m.idx['UpperArm_R']]
        fw=np.cross(l,[0,1,0]);a=np.arctan2(fw[0],fw[2])
        c,s=np.cos(-a),np.sin(-a);Ry=np.array([[c,0,s],[0,1,0],[-s,0,c]])
        Q=(P[f]-P[f,hi]*[1,0,1])@Ry.T
        for v,(ox,oy) in enumerate([(0,14),(0,14+CH)]):
            for j,pa in enumerate(m.parent):
                if pa<0 or m.names[pa]=='joint_Root': continue
                A=Q[pa];B=Q[j];ax=A[0] if v==0 else A[2];bx=B[0] if v==0 else B[2]
                col=(200,40,40) if j in [m.idx[n] for n in m.names if n.endswith('_L')] else (40,40,200)
                col=(200,40,40) if m.names[j].endswith('_L') else (40,90,200) if m.names[j].endswith('_R') else (30,30,30)
                S=1.05
                d.line([(k*CW+CW/2+ax*S*(-1 if v==0 else 1),oy+CH-5-A[1]*S),(k*CW+CW/2+bx*S*(-1 if v==0 else 1),oy+CH-5-B[1]*S)],fill=col,width=2)
        d.text((k*CW+3,14),str(f),fill=(120,120,120))
    rows.append(im)
o=Image.new('RGB',(CW*K,sum(r.height for r in rows)));y=0
for r in rows: o.paste(r,(0,y));y+=r.height
o.save(out)

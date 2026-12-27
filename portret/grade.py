"""Obrada kao filmski kompakt: krivulja, zasićenje, blago zrno, vinjeta."""
import sys,numpy as np; from PIL import Image
def grade(a,seed,crop=False,g=.0075):
    a=a.astype('f')/255; L=a@np.array([.3,.59,.11],'f'); a=L[...,None]+(a-L[...,None])*1.16
    a=np.clip(a,0,1); a=a+.10*(a*a*(3-2*a)-a)*2; a[...,0]*=1.012; a[...,2]*=.992
    r=np.random.default_rng(seed); h,w=L.shape; n=r.standard_normal((h,w)).astype('f'); n=(n+np.roll(n,1,0)+np.roll(n,1,1))/1.73; c=r.standard_normal((h//2+1,w//2+1,3)).astype('f').repeat(2,0).repeat(2,1)[:h,:w]
    a+=(n[...,None]*g+c*g*.35)*(.55+.9*np.sqrt(np.clip(L,0,1))*(1-np.clip(L,0,1)*.6))[...,None]
    return (np.clip(a,0,1)*255+.5).astype(np.uint8)
if __name__=='__main__': Image.fromarray(grade(np.array(Image.open(sys.argv[1]).convert('RGB')),1)).save(sys.argv[2])

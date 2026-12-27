"""Izrazi (shape keys), okret glave, kosa s kašnjenjem i vremenska crta 361 kadar."""
import bpy,numpy as np,math,scene,deform as DF,head as H
from scene import B,N,mesh
from mathutils import Matrix
PIV=np.array([0,-7.0,-8.3])     # os okreta glave
T=np.arange(1,362)
def e(a,b,f=T): t=np.clip((f-a)/(b-a),0,1); return t*t*t*(t*(6*t-15)+10)
def bump(a,b,c,d): return e(a,b)*(1-e(c,d))
def blink(f,c=3,h=1,o=6): return bump(f-c,f,f+h,f+h+o)
def timeline():
    t=T/24.; K={}; no=lambda s,a:sum(np.sin(2*np.pi*t*fq+s*7.1+i*2.3)*w for i,(fq,w) in enumerate(((.11,1),(.23,.55),(.41,.25))))*a
    laugh=bump(115,127,146,171); hold=bump(118,126,145,163); bob=np.sin((T-122)/24*2*np.pi*3.1)*bump(120,125,138,150)
    settle=e(190,222)
    K['smile']=.95*laugh+.66*settle+.03*bump(60,70,100,112); K['cheeks']=1.35*laugh+.45*settle; K['grin']=.95*bump(116,126,142,160); K['jaw']=(.33+.07*bob)*bump(116,126,141,160)+.02
    K['squint']=.95*hold+.16*settle; K['press']=.85*bump(160,174,186,206); K['brows']=.25*bump(47,56,95,108)-.35*hold+.15*bump(196,206,230,260)
    bl=np.maximum.reduce([blink(24),blink(49,3,0,5)*.55,blink(88),blink(180,8,3,11),blink(233),blink(288),blink(336,3,1,7),.80*hold]); lf=bl; rt=np.r_[bl[:1],bl[:-1]]*.35+bl*.65
    for s,v in(('L',np.maximum(lf,.075)),('R',np.maximum(rt,.06))): K[f'bl{s}1']=np.where(v<.5,2*v,2*(1-v)); K[f'bl{s}2']=np.clip(2*v-1,0,1)
    K['breath']=.5-.5*np.cos(2*np.pi*t/3.6)+.35*bob
    yaw=25*e(71,93)*(1-e(109,127))+no(1,.55)+1.4*e(205,240)*np.sin((T-205)/24*.9); pit=8.5*bump(117,130,143,172)+1.6*bob+no(2,.40)-1.0*settle+1.5*bump(172,184,196,212); rol=-2.6*bump(75,95,108,126)+3.0*bump(118,130,146,175)+no(3,.45)+1.8*settle*np.cos((T-222)/24*.55)
    gz=21*e(46,52)*(1-e(91,98))+no(4,.10); gp=0*t+no(5,.08)
    sac=np.interp(T,[1,30,31,200,201,250,251,300,301,361],[0,0,.7,.7,-.5,-.5,.6,.6,-.3,-.3]); ey=np.clip(gz+sac*.5-yaw,-30,30); ep=gp-pit*.85
    return K,yaw,pit,rol,ey,ep
def lag(a,w0=2*np.pi*1.5,z=.34):
    """prigušena opruga: kosa kasni za glavom i malo zaljulja"""
    x=a[0]; v=0.; out=[]; dt=1/24/8
    for i in range(len(a)):
        for k in range(8): g=a[max(i-1,0)]+(a[i]-a[max(i-1,0)])*(k+1)/8; v+=(w0*w0*(g-x)-2*z*w0*v)*dt; x+=v*dt
        out.append(x)
    return np.array(out)-a
def key(o,path,vals,idx=-1,data=None):
    """gusto zapečena krivulja (jedan ključ po kadru)"""
    vals=np.asarray(vals,float)
    for f in (0,): o.keyframe_insert(path,index=idx,frame=1)
    ad=o.animation_data; fc=None; act=ad.action
    try: fcs=act.fcurves
    except AttributeError:
        from bpy_extras import anim_utils; fcs=anim_utils.action_get_channelbag_for_slot(act,ad.action_slot).fcurves
    fc=next(f for f in fcs if f.data_path==path and (idx<0 or f.array_index==idx)); fc.keyframe_points.clear() if hasattr(fc.keyframe_points,'clear') else None
    n=len(vals)-len(fc.keyframe_points); fc.keyframe_points.add(n); c=np.stack([T[:len(vals)],vals],1).ravel(); fc.keyframe_points.foreach_set('co',c); fc.keyframe_points.foreach_set('interpolation',[1]*len(vals)); fc.update()
def gn(o,floats,hair=False):
    """pomaci krivulja: zbroj spremljenih atributa × jačina, plus zaostajanje kose"""
    g=bpy.data.node_groups.new('gn_'+o.name,'GeometryNodeTree'); I=g.interface; I.new_socket('Geometry',in_out='INPUT',socket_type='NodeSocketGeometry'); I.new_socket('Geometry',in_out='OUTPUT',socket_type='NodeSocketGeometry'); ids={}
    for k in floats: ids[k]=I.new_socket(k,in_out='INPUT',socket_type='NodeSocketFloat').identifier
    if hair: ids['lag']=I.new_socket('lag',in_out='INPUT',socket_type='NodeSocketVector').identifier
    n=g.nodes; L=g.links.new; gi=n.new('NodeGroupInput'); go=n.new('NodeGroupOutput'); sp=n.new('GeometryNodeSetPosition'); L(gi.outputs[0],sp.inputs[0]); L(sp.outputs[0],go.inputs[0]); acc=None
    def add(v):
        nonlocal acc
        if acc is None: acc=v; return
        a=n.new('ShaderNodeVectorMath'); a.operation='ADD'; L(acc,a.inputs[0]); L(v,a.inputs[1]); acc=a.outputs[0]
    for k in floats:
        a=n.new('GeometryNodeInputNamedAttribute'); a.data_type='FLOAT_VECTOR'; a.inputs[0].default_value='d_'+k; s=n.new('ShaderNodeVectorMath'); s.operation='SCALE'; L(a.outputs[0],s.inputs[0]); L(gi.outputs[k],s.inputs['Scale']); add(s.outputs[0])
    if hair:
        p=n.new('GeometryNodeInputPosition'); q=n.new('ShaderNodeVectorMath'); q.operation='SUBTRACT'; q.inputs[1].default_value=B(PIV); L(p.outputs[0],q.inputs[0]); x=n.new('ShaderNodeVectorMath'); x.operation='CROSS_PRODUCT'; L(gi.outputs['lag'],x.inputs[0]); L(q.outputs[0],x.inputs[1])
        a=n.new('GeometryNodeInputNamedAttribute'); a.data_type='FLOAT'; a.inputs[0].default_value='lagw'; s=n.new('ShaderNodeVectorMath'); s.operation='SCALE'; L(x.outputs[0],s.inputs[0]); L(a.outputs[0],s.inputs['Scale']); add(s.outputs[0])
    L(acc,sp.inputs['Offset']); m=o.modifiers.new('izraz','NODES'); m.node_group=g; return m,ids
def attr(o,name,v,t='FLOAT_VECTOR'): a=o.data.attributes.new(name,t,'POINT'); a.data.foreach_set('vector' if t=='FLOAT_VECTOR' else 'value',v.astype('f').ravel())
def teeth():
    P=[];F=[];n=0
    def tooth(x,w,y0,y1,z0):
        nonlocal n
        a=np.linspace(0,2*np.pi,28,endpoint=False); b=np.linspace(-1,1,16); sl=np.sign; pw=lambda v,q:sl(v)*np.abs(v)**q; h=(y1-y0)/2; cy=(y0+y1)/2; r=(1-np.abs(b)**7)**(1/2.6); r=np.maximum(r,.02)
        an=-np.arctan(.62*x); wd=w/2*np.interp(b,[-1,1],[1.0,.92]); X=wd[:,None]*r[:,None]*pw(np.cos(a),.5); Z=.24*r[:,None]*pw(np.sin(a),.7); Y=np.repeat((cy+h*b)[:,None],28,1); zc=z0-.31*x*x
        Q=np.stack([x+X*np.cos(an)-Z*np.sin(an),Y,zc+Z*np.cos(an)+X*np.sin(an)],-1).reshape(-1,3); i=np.arange(15)[:,None]*28; j=np.arange(28); k=(j+1)%28; P.append(Q); F.append(np.stack([i+j,i+k,i+28+k,i+28+j],-1).reshape(-1,4)+n); n+=len(Q)
    x=0
    for w,y in((.80,-6.78),(.62,-6.71),(.60,-6.77),(.44,-6.70),(.36,-6.68)):
        for s in(-1,1): tooth(s*(x+w/2),w*1.05,y,-5.55,1.12)
        x+=w*.97
    up=(np.concatenate(P),np.concatenate(F)); P.clear();F.clear();n=0;x=0
    for w in(.50,.54,.56,.46,.38):
        for s in(-1,1): tooth(s*(x+w/2),w*1.05,-8.0,-7.02,.82)
        x+=w*.97
    lo=(np.concatenate(P),np.concatenate(F)); return up,lo
def rig(S,O):
    S.frame_start=1; S.frame_end=361; K,yaw,pit,rol,ey,ep=timeline(); bpy.context.view_layer.update()
    hd=scene.link(bpy.data.objects.new('glava',None)); hd.location=B(PIV); hd.rotation_mode='XYZ'; bpy.context.view_layer.update(); inv=hd.matrix_world.inverted()
    # koža: shape keys + hook s težinama vrata
    P=np.load('head.npz')['P'].astype(float); Pc=DF.close(P); base=H.asym(Pc); sk=O['skin']; sk.data.vertices.foreach_set('co',B(base).ravel()); sk.shape_key_add(name='Basis',from_mix=False)
    for k,f in DF.KEYS.items():
        q=sk.shape_key_add(name=k,from_mix=False); q.data.foreach_set('co',B(base+f(Pc)).ravel()); q.slider_min=-1; q.slider_max=1.5
    w=DF.headw(P); vg=sk.vertex_groups.new(name='glava'); wi=np.round(w*200).astype(int)
    for v in np.unique(wi):
        if v: vg.add(np.flatnonzero(wi==v).tolist(),v/200,'REPLACE')
    hk=sk.modifiers.new('okret','HOOK'); hk.object=hd; hk.vertex_group='glava'; hk.matrix_inverse=inv
    tk=O['tank']; tp=np.load('tank.npz')['P'].astype(float); tk.shape_key_add(name='Basis'); q=tk.shape_key_add(name='breath'); q.data.foreach_set('co',B(tp+DF.breath(tp)).ravel())
    for k in DF.KEYS: key(sk.data.shape_keys,f'key_blocks["{k}"].value',K[k])
    key(tk.data.shape_keys,'key_blocks["breath"].value',K['breath'])
    # sve na glavi prati glavu
    for o in [O['sj']]+O['eyes']+O['tear']+[O[k] for k in('hair','streak','lash','brow','fuzz','star')]: o.parent=hd; o.matrix_parent_inverse=inv
    # suzna crta prati donji kapak
    for o,s in zip(O['tear'],(-1,1)):
        v=np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',v); v=v.reshape(-1,3); p=np.stack([v[:,0],v[:,2],-v[:,1]],1); o.shape_key_add(name='Basis'); sd='LR'[s>0]
        for k,lo in((f'bl{sd}1',.06),(f'bl{sd}2',.12),('squint',.26)): q=o.shape_key_add(name=k); q.data.foreach_set('co',B(DF.rotx(p,DF.lidrot(p*np.array([1,1,1]),s,0,lo))).ravel()); key(o.data.shape_keys,f'key_blocks["{k}"].value',K[k])
    for o in O['eyes']: o.rotation_mode='XYZ'; key(o,'rotation_euler',np.radians(ey),2); key(o,'rotation_euler',np.radians(ep),0)
    for i,v in((0,pit),(1,rol),(2,yaw)): key(hd,'rotation_euler',np.radians(v),i)
    # krivulje
    q=np.load('lash.npz'); SL=q['S'].astype(float); ids=q['id']; ks=['blL1','blL2','blR1','blR2','squint','cheeks']
    for k in ks: attr(O['lash'],'d_'+k,B(DF.lashdelta(SL,ids,k)))
    m,i=gn(O['lash'],ks); [key(O['lash'],f'modifiers["izraz"].properties.inputs.{i[k]}.value',K[k]) for k in ks]
    for nm,ks in(('brow',['brows','cheeks']),('fuzz',['smile','grin','cheeks','press','jaw','brows'])):
        Q=np.load(nm+'.npz')['S'].astype(float)
        for k in ks: attr(O[nm],'d_'+k,B(np.broadcast_to(DF.KEYS[k](Q[:,:1]),Q.shape)))
        m,i=gn(O[nm],ks); [key(O[nm],f'modifiers["izraz"].properties.inputs.{i[k]}.value',K[k]) for k in ks]
    lg=[lag(np.radians(v)) for v in(pit,rol,yaw)]
    for nm in('hair','streak'):
        Q=np.load(nm+'.npz')['S']; t=np.linspace(0,1,Q.shape[1])[None]; r=np.random.default_rng(3).uniform(.75,1.15,(len(Q),1)); attr(O[nm],'lagw',(np.clip((6.-Q[...,1])/14,0,1)**1.1*t**.8*1.0*r),'FLOAT'); m,i=gn(O[nm],[],True)
        for ax in range(3): key(O[nm],f'modifiers["izraz"].properties.inputs.{i["lag"]}.value',lg[ax],ax)
    # zubi, jezik
    M=N('zubi'); M.set(Roughness=.22,Subsurface_Weight=.5,Subsurface_Scale=.08,Coat_Weight=.6,Coat_Roughness=.05); M.b.inputs['Base Color'].default_value=(.74,.63,.49,1); up,lo=teeth(); a=mesh('zubi_gore',*up,mat=M.m); b=mesh('zubi_dolje',*lo,mat=M.m); Gm=N('meso'); Gm.set(Roughness=.3,Subsurface_Weight=.4,Subsurface_Scale=.1); Gm.b.inputs['Base Color'].default_value=(.42,.13,.12,1)
    u,v=np.meshgrid(np.linspace(0,2*np.pi,40,endpoint=False),np.linspace(.02,np.pi-.02,20)); f=lambda c,r:np.stack([c[0]+r[0]*np.sin(v)*np.cos(u),c[1]+r[1]*np.cos(v),c[2]+r[2]*np.sin(v)*np.sin(u)],-1).reshape(-1,3); i=np.arange(19)[:,None]*40; j=np.arange(40); k=(j+1)%40; fq=np.stack([i+j,i+k,i+40+k,i+40+j],-1).reshape(-1,4)
    c1=mesh('jezik',f((0,-7.75,-1.0),(1.7,.55,1.75)),fq,mat=Gm.m); O['mouth']=[a,b,c1]
    for o in(a,b,c1): o.parent=hd; o.matrix_parent_inverse=inv
    for o in(b,c1):
        vv=np.empty(len(o.data.vertices)*3); o.data.vertices.foreach_get('co',vv); vv=vv.reshape(-1,3); p=np.stack([vv[:,0],vv[:,2],-vv[:,1]],1); an=math.radians(10); y,z=p[:,1]+1.5,p[:,2]+7.2; p2=np.stack([p[:,0],y*np.cos(an)-z*np.sin(an)-1.5,z*np.cos(an)+y*np.sin(an)-7.2],1); o.shape_key_add(name='Basis'); q=o.shape_key_add(name='jaw'); q.data.foreach_set('co',B(p2).ravel()); key(o.data.shape_keys,'key_blocks["jaw"].value',K['jaw'])
    return S,O

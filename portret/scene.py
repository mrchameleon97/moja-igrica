"""Slaže Blender scenu iz izračunatih dijelova. 1 jedinica = 1 cm. Blender: x=x, y=-z, z=y."""
import bpy,numpy as np,math,os
from mathutils import Vector
import head as H
B=lambda P:np.stack([P[...,0],-P[...,2],P[...,1]],-1).astype('f')
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True); return bpy.context.scene
def link(o): bpy.context.scene.collection.objects.link(o); return o
def mesh(n,P,f,uv=None,mat=None):
    m=bpy.data.meshes.new(n); m.vertices.add(len(P)); m.vertices.foreach_set('co',B(H.asym(P) if n=='koza' else P).ravel()); m.loops.add(f.size); m.loops.foreach_set('vertex_index',f.ravel().astype('i'))
    m.polygons.add(len(f)); m.polygons.foreach_set('loop_start',np.arange(0,f.size,f.shape[1],dtype='i')); m.update(calc_edges=True); m.shade_smooth()
    if uv is not None: u=m.uv_layers.new(name='uv'); u.data.foreach_set('uv',uv[f.ravel()].astype('f').ravel())
    a=m.attributes.new('rest','FLOAT_VECTOR','POINT'); a.data.foreach_set('vector',B(P).ravel())
    if mat: m.materials.append(mat)
    return link(bpy.data.objects.new(n,m))
def curves(n,S,r,mat,taper=.25,rootw=1.):
    c=bpy.data.hair_curves.new(n); k=S.shape[1]; c.add_curves([k]*len(S)); c.attributes['position'].data.foreach_set('vector',B(S).ravel())
    t=np.linspace(0,1,k); w=np.interp(t,[0,.7,1],[rootw,1,taper]); a=c.attributes.get('radius') or c.attributes.new('radius','FLOAT','POINT'); a.data.foreach_set('value',(r[:,None]*w[None]).astype('f').ravel())
    c.materials.append(mat); return link(bpy.data.objects.new(n,c))
class N:
    """kratki zapis za čvorove"""
    def __init__(s,name):
        s.m=bpy.data.materials.new(name)
        try: s.m.use_nodes=True
        except Exception: pass
        s.t=s.m.node_tree; s.b=next((n for n in s.t.nodes if n.type=='BSDF_PRINCIPLED'),None) or s.t.nodes.new('ShaderNodeBsdfPrincipled')
        s.o=next((n for n in s.t.nodes if n.type=='OUTPUT_MATERIAL'),None) or s.t.nodes.new('ShaderNodeOutputMaterial'); s.l(s.b,0,s.o,0)
    def n(s,t,**k):
        x=s.t.nodes.new(t)
        for a,v in k.items(): setattr(x,a,v)
        return x
    def l(s,a,i,b,j): s.t.links.new(a.outputs[i],b.inputs[j])
    def set(s,**k):
        for a,v in k.items(): s.b.inputs[a.replace('_',' ')].default_value=v
        return s
def img(M,path,data=True,ext='EXTEND'):
    i=bpy.data.images.load(os.path.abspath(path)); i.colorspace_settings.name='Non-Color' if data else 'sRGB'; i.pack()
    x=M.n('ShaderNodeTexImage',image=i,extension=ext,interpolation='Cubic' if data else 'Linear'); return x
def skin_mat():
    M=N('koza'); b=M.b
    c=img(M,'skin_col.png',False,'MIRROR'); h=img(M,'skin_h.png',True,'MIRROR'); r=img(M,'skin_r.png',True,'MIRROR'); ca=M.n('ShaderNodeAttribute',attribute_name='cav'); mxc=M.n('ShaderNodeMix',data_type='RGBA'); mxc.inputs[7].default_value=(.045,.012,.010,1); M.l(ca,2,mxc,0); M.l(c,0,mxc,6); M.l(mxc,2,b,'Base Color'); sw=M.n('ShaderNodeMath',operation='SUBTRACT'); sw.inputs[0].default_value=1; M.l(ca,2,sw,1); M.l(sw,0,b,'Subsurface Weight'); s=M.n('ShaderNodeSeparateColor'); M.l(r,0,s,0); M.l(s,0,b,'Roughness')
    at=M.n('ShaderNodeAttribute',attribute_name='rest'); 
    v=M.n('ShaderNodeTexVoronoi',feature='F1'); v.inputs['Scale'].default_value=17; M.l(at,1,v,'Vector'); mr=M.n('ShaderNodeMapRange'); mr.inputs[1].default_value=.0; mr.inputs[2].default_value=.42; M.l(v,'Distance',mr,0)
    n2=M.n('ShaderNodeTexNoise'); n2.inputs['Scale'].default_value=9; n2.inputs['Detail'].default_value=4; M.l(at,1,n2,'Vector')
    inv=M.n('ShaderNodeMath',operation='SUBTRACT'); inv.inputs[0].default_value=1; M.l(s,1,inv,1)
    b1=M.n('ShaderNodeBump'); b1.inputs['Distance'].default_value=.012; M.l(mr,0,b1,'Height'); m1=M.n('ShaderNodeMath',operation='MULTIPLY'); m1.inputs[1].default_value=.30; M.l(inv,0,m1,0); M.l(m1,0,b1,'Strength')
    b2=M.n('ShaderNodeBump'); b2.inputs['Distance'].default_value=.03; b2.inputs['Strength'].default_value=.10; M.l(n2,0,b2,'Height'); M.l(b1,0,b2,'Normal')
    b3=M.n('ShaderNodeBump'); b3.inputs['Distance'].default_value=.036; b3.inputs['Strength'].default_value=.70; M.l(h,0,b3,'Height'); M.l(b2,0,b3,'Normal'); M.l(b3,0,b,'Normal')
    M.set(Subsurface_Weight=1.,Subsurface_Radius=(1.,.34,.17),Subsurface_Scale=.11,IOR=1.42,Specular_IOR_Level=.5,Coat_Roughness=.28); b.subsurface_method='BURLEY'
    cm=M.n('ShaderNodeMath',operation='MULTIPLY'); cm.inputs[1].default_value=.30; ad=M.n('ShaderNodeMath',operation='ADD'); M.l(s,1,ad,0); M.l(s,2,ad,1); M.l(ad,0,cm,0); M.l(cm,0,b,'Coat Weight')
    return M.m
def hair_mat(name,mel=.97,red=.3,rough=.24,col=None,rnd=.12):
    M=N(name); h=M.n('ShaderNodeBsdfHairPrincipled'); h.parametrization='COLOR' if col else 'MELANIN'
    if col: h.inputs['Color'].default_value=(*col,1)
    else: h.inputs['Melanin'].default_value=mel; h.inputs['Melanin Redness'].default_value=red
    h.inputs['Roughness'].default_value=rough; h.inputs['Radial Roughness'].default_value=.38; h.inputs['Random Roughness'].default_value=.15; 
    if 'Random Color' in h.inputs: h.inputs['Random Color'].default_value=rnd
    h.inputs['IOR'].default_value=1.50 if col else 1.43
    M.l(h,0,M.o,0); return M.m
def dark(name):
    M=N(name); M.set(Roughness=.5,Specular_IOR_Level=.2); M.b.inputs['Base Color'].default_value=(.006,.004,.003,1); return M.m
def clear(name,tint=(1,1,1),ior=1.376,rough=0.):
    """prozirno mokro (rožnica, suza): lom za kameru, propusno za sjene"""
    M=N(name); M.set(Transmission_Weight=1.,Roughness=rough,IOR=ior); M.b.inputs['Base Color'].default_value=(*tint,1)
    lp=M.n('ShaderNodeLightPath'); tr=M.n('ShaderNodeBsdfTransparent'); mx=M.n('ShaderNodeMixShader'); mm=M.n('ShaderNodeMath',operation='MAXIMUM'); M.l(lp,'Is Shadow Ray',mm,0); M.l(lp,'Is Diffuse Ray',mm,1)
    M.l(mm,0,mx,0); M.l(M.b,0,mx,1); M.l(tr,0,mx,2); M.l(mx,0,M.o,0); return M.m
def lathe(prof,seg=96):
    """rotacijsko tijelo oko osi z (prema kameri): prof [(r,z)]"""
    p=np.array(prof); a=np.linspace(0,2*np.pi,seg,endpoint=False); P=np.stack([p[:,None,0]*np.cos(a),p[:,None,0]*np.sin(a),np.broadcast_to(p[:,None,1],(len(p),seg))],-1).reshape(-1,3)
    i=np.arange(len(p)-1)[:,None]*seg; j=np.arange(seg); k=(j+1)%seg; f=np.stack([i+j,i+k,i+seg+k,i+seg+j],-1).reshape(-1,4); return P,f
def lidshade(M,cin):
    tc=M.n('ShaderNodeTexCoord'); tc.object=bpy.data.objects['sjena_oka']; sx=M.n('ShaderNodeSeparateXYZ'); M.l(tc,'Object',sx,0); mr=M.n('ShaderNodeMapRange'); mr.interpolation_type='SMOOTHSTEP'; mr.inputs[1].default_value=.08; mr.inputs[2].default_value=.46; mr.inputs[3].default_value=1; mr.inputs[4].default_value=.34; M.l(sx,2,mr,0)
    vm=M.n('ShaderNodeVectorMath',operation='SCALE'); M.l(cin[0],cin[1],vm,0); M.l(mr,0,vm,'Scale'); M.l(vm,0,M.b,'Base Color')
def eye(s):
    R=H.RE; rl=.55; zl=math.sqrt(R*R-rl*rl)
    e=bpy.data.objects.new('oko'+'LD'[s>0],None); link(e); e.location=(s*H.EYE[0],-H.EYE[2],H.EYE[1]); e.empty_display_size=.5
    # bjeloočnica do ruba šarenice, pa udubljena šarenica
    th=np.linspace(math.pi,math.asin((rl+.0)/R),70); prof=[(R*math.sin(t),R*math.cos(t)) for t in th]; P,f=lathe(prof)
    M=N('bjeloocnica'+str(s)); tc=M.n('ShaderNodeTexCoord'); sx=M.n('ShaderNodeSeparateXYZ'); M.l(tc,'Object',sx,0)
    nz=M.n('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value=2.2; nz.inputs['Detail'].default_value=5; nz.inputs['Distortion'].default_value=1.6; M.l(tc,'Object',nz,'Vector')
    ve=M.n('ShaderNodeValToRGB'); ve.color_ramp.elements[0].position=.475; ve.color_ramp.elements[1].position=.50; ve.color_ramp.elements.new(.525); 
    for q,c in zip(ve.color_ramp.elements,(0,1,0)): q.color=(c,c,c,1)
    M.l(nz,0,ve,0)
    # crvenije prema kutovima (|x|), sivlje uz šarenicu
    ab=M.n('ShaderNodeMath',operation='ABSOLUTE'); M.l(sx,0,ab,0); mr=M.n('ShaderNodeMapRange'); mr.inputs[1].default_value=.55; mr.inputs[2].default_value=1.12; M.l(ab,0,mr,0)
    mx=M.n('ShaderNodeMix',data_type='RGBA'); mx.inputs[6].default_value=(.56,.535,.52,1); mx.inputs[7].default_value=(.47,.28,.24,1); mu=M.n('ShaderNodeMath',operation='MULTIPLY'); mu.inputs[1].default_value=.55; M.l(mr,0,mu,0); M.l(mu,0,mx,0)
    m2=M.n('ShaderNodeMix',data_type='RGBA'); m2.inputs[7].default_value=(.50,.10,.08,1); mv=M.n('ShaderNodeMath',operation='MULTIPLY'); M.l(ve,0,mv,0); md=M.n('ShaderNodeMath',operation='MULTIPLY_ADD'); md.inputs[1].default_value=.30; md.inputs[2].default_value=.05; M.l(mr,0,md,0); M.l(md,0,mv,1); M.l(mv,0,m2,0); M.l(mx,2,m2,6); lidshade(M,(m2,2))
    M.set(Roughness=.35,Subsurface_Weight=.6,Subsurface_Radius=(1,.5,.35),Subsurface_Scale=.10,Coat_Weight=1.,Coat_Roughness=.02,Coat_IOR=1.36)
    o=mesh('jabucica',P,f,mat=M.m); o.parent=e
    pr=[(.02,zl-.135)]+[(r,zl-.135+.05*(r/rl)**2) for r in np.linspace(.03,rl,30)]+[(rl+.004,zl+.004)]
    P,f=lathe(pr); uv=np.stack([P[:,0]/rl*.5+.5,P[:,1]/rl*.5+.5],1); I=N('sarenica'+str(s)); ti=img(I,'iris.png',False); lidshade(I,(ti,0)); bp=I.n('ShaderNodeBump'); bp.inputs['Distance'].default_value=.02; bp.inputs['Strength'].default_value=.5; I.l(ti,0,bp,'Height'); I.l(bp,0,I.b,'Normal'); I.set(Roughness=.7,Specular_IOR_Level=0.)
    o=mesh('sarenica',P,f,uv,I.m); o.parent=e
    # rožnica: kapa manjeg polumjera
    rc=.82; r0=.66; zc=math.sqrt(R*R-r0*r0)-math.sqrt(rc*rc-r0*r0); a=np.linspace(math.asin(r0/rc),.004,30); P,f=lathe([(rc*math.sin(t),zc+rc*math.cos(t)+.004) for t in a]); o=mesh('roznica',P,f,mat=bpy.data.materials.get('roznica') or clear('roznica',rough=.045)); o.parent=e
    return e
def tearline():
    out=[]
    for s in(-1,1):
        x=np.linspace(H.XI+.07,H.XO-.05,60); y=H.lidL(x)+.012; ex,ey=x-H.EYE[0],y-H.EYE[1]; R=H.RE+.018; z=H.EYE[2]+np.sqrt(np.maximum(R*R-ex*ex-ey*ey,.02)); c=np.stack([x*s,y,z],1); T=np.gradient(c,axis=0); T/=np.linalg.norm(T,axis=1,keepdims=True)
        n=c-H.EYE*np.array([s,1,1]); n/=np.linalg.norm(n,axis=1,keepdims=True); b=np.cross(T,n); a=np.linspace(0,2*np.pi,10,endpoint=False); r=(.030*np.interp(x,[x[0],x[8],x[-8],x[-1]],[.5,1,1,.4]))[:,None,None]
        P=(c[:,None]+r*(np.cos(a)[None,:,None]*n[:,None]+np.sin(a)[None,:,None]*b[:,None])).reshape(-1,3); i=np.arange(59)[:,None]*10; j=np.arange(10); k=(j+1)%10; f=np.stack([i+j,i+k,i+10+k,i+10+j],-1).reshape(-1,4); out.append(mesh('suza'+'LD'[s>0],P,f,mat=bpy.data.materials.get('suza') or clear('suza',ior=1.336)))
    return out
def star():
    """zaobljena petokraka: izdignuta 2D forma"""
    n=161; g=np.linspace(-1.25,1.25,n); x,y=np.meshgrid(g,g); th=np.arctan2(x,y); r=np.hypot(x,y); k=2*np.pi/5; a=np.abs((th+k/2)%k-k/2)
    # udaljenost do kraka (trokut) + zaobljenje
    R,ri=.72,.33; p1=np.array([0,R]); p2=np.array([ri*np.sin(k/2),ri*np.cos(k/2)]); qx,qy=r*np.sin(a),r*np.cos(a); e=p2-p1; t=np.clip(((qx-p1[0])*e[0]+(qy-p1[1])*e[1])/(e@e),0,1); dd=np.hypot(qx-p1[0]-t*e[0],qy-p1[1]-t*e[1]); sg=np.sign((qx-p1[0])*e[1]-(qy-p1[1])*e[0]); d=dd*np.where(sg>0,-1,1); inside=((qx-p1[0])*e[1]-(qy-p1[1])*e[0])>0
    d=np.where(inside,-dd,dd)-.17
    zz=np.linspace(-.4,.4,41); D=np.sqrt(np.maximum(d[None]+.14,0)**2+zz[:,None,None]**2)-.14; D=np.where((d[None]+.14)<0,np.abs(zz)[:,None,None]-.14,D)
    from skimage.measure import marching_cubes; v,f,_,_=marching_cubes(D.astype('f'),0.); P=np.stack([np.interp(v[:,2],np.arange(n),g),np.interp(v[:,1],np.arange(n),g),np.interp(v[:,0],np.arange(41),zz)],1); return P,f
def build():
    S=reset(); O={}
    h=np.load('head.npz'); P=h['P']; AS=H.asym; sm=lambda t:np.clip(t,0,1)**2*(3-2*np.clip(t,0,1)); ax=np.abs(P[:,0])
    ux=np.sign(P[:,0])*(ax+.85*np.clip(-2.2-P[:,2],0,9)*sm((ax-3.4)/2.2)*sm((P[:,1]+12)/3)*sm((7-P[:,1])/3)); uv=np.stack([(ux+10)/20,(P[:,1]+24)/32],1); O['skin']=mesh('koza',P,h['f'],uv,skin_mat()); cv=O['skin'].data.attributes.new('cav','FLOAT','POINT'); cv.data.foreach_set('value',H.cavity(P).astype('f'))
    t=np.load('tank.npz'); M=N('pamuk'); M.set(Roughness=.9,Subsurface_Weight=.25,Subsurface_Scale=.08,Sheen_Weight=.35,Sheen_Roughness=.4); M.b.inputs['Base Color'].default_value=(.80,.80,.78,1); at=M.n('ShaderNodeAttribute',attribute_name='rest'); w=M.n('ShaderNodeTexWave',wave_type='BANDS',bands_direction='Z'); w.inputs['Scale'].default_value=3.6; w.inputs['Distortion'].default_value=2.5; w.inputs['Detail'].default_value=2; M.l(at,1,w,'Vector'); bp=M.n('ShaderNodeBump'); bp.inputs['Distance'].default_value=.02; bp.inputs['Strength'].default_value=.5; M.l(w,1,bp,'Height'); M.l(bp,0,M.b,'Normal'); O['tank']=mesh('majica',t['P'],t['f'],mat=M.m)
    sj=link(bpy.data.objects.new('sjena_oka',None)); O['sj']=sj; O['eyes']=[eye(-1),eye(1)]; O['tear']=tearline()
    hm=hair_mat('kosa_crna',.96,.25,.19); q=np.load('hair.npz'); O['hair']=curves('kosa',q['S'],q['r'],hm)
    q=np.load('streak.npz'); O['streak']=curves('pramen',q['S'],q['r'],hair_mat('pramen_narancast',col=(.80,.024,.005),rough=.20,rnd=.05))
    q=np.load('lash.npz'); O['lash']=curves('trepavice',AS(q['S']),q['r'],dark('trepavice'),.12)
    q=np.load('brow.npz'); O['brow']=curves('obrve',AS(q['S']),q['r'],hair_mat('obrve',.96,.35,.4),.2)
    q=np.load('fuzz.npz'); O['fuzz']=curves('dlacice',AS(q['S']),q['r'],hair_mat('dlacice',.12,.5,.45),.3)
    P,f=star(); st=mesh('zvjezdica',P,f,mat=N('naranc').set(Roughness=.55).m); st.data.materials[0].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(.90,.20,.01,1); O['star']=st
    st.location=B(np.array([6.7,5.0,.35])); st.rotation_mode='QUATERNION'; nn=Vector((.42,-.88,.14)).normalized(); st.rotation_quaternion=nn.to_track_quat('-Y','Z'); 
    # zid
    bpy.ops.mesh.primitive_plane_add(size=400,location=(0,24.5,0),rotation=(math.pi/2,0,0)); wl=bpy.context.object; wl.name='zid'; M=N('zid'); M.set(Roughness=.85,Specular_IOR_Level=.25); M.b.inputs['Base Color'].default_value=(.66,.685,.715,1); nz=M.n('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value=400; nz.inputs['Detail'].default_value=3; bp=M.n('ShaderNodeBump'); bp.inputs['Distance'].default_value=.03; bp.inputs['Strength'].default_value=.25; tc=M.n('ShaderNodeTexCoord'); M.l(tc,'Generated',nz,'Vector'); M.l(nz,0,bp,'Height'); M.l(bp,0,M.b,'Normal'); wl.data.materials.append(M.m)
    # kamera 85 mm, okomito; bljeskalica tik iznad objektiva
    c=bpy.data.cameras.new('kamera'); co=link(bpy.data.objects.new('kamera',c)); S.camera=co; c.lens=85; c.sensor_fit='VERTICAL'; c.sensor_height=36; c.sensor_width=27; c.clip_end=2000; c.clip_start=1
    FH=35.; Ds=FH*85/36; cy=-2.6; co.location=(0,-Ds,cy); co.rotation_euler=(math.pi/2,0,0); O['cam']=co
    l=bpy.data.lights.new('bljeskalica','AREA'); l.shape='DISK'; l.size=3.2; l.energy=36000; l.color=(1,.98,.955); lo=link(bpy.data.objects.new('bljeskalica',l)); lo.location=(-3.5,-Ds+1,cy+13); lo.rotation_euler=(Vector((0,0,-1))-lo.location).to_track_quat('-Z','Y').to_euler(); O['flash']=lo; l.spread=math.radians(120)
    w=bpy.data.worlds.new('w'); S.world=w
    try: w.use_nodes=True
    except Exception: pass
    bg=next(n for n in w.node_tree.nodes if n.type=='BACKGROUND'); bg.inputs[0].default_value=(.75,.85,1,1); bg.inputs[1].default_value=.03
    R=S.render; R.engine='CYCLES'; R.resolution_x=1248; R.resolution_y=1664; R.fps=24; S.cycles.use_denoising=True; S.cycles.denoiser='OPENIMAGEDENOISE'; S.cycles.samples=64; S.cycles.adaptive_threshold=.02
    S.cycles.max_bounces=8; S.cycles.diffuse_bounces=2; S.cycles.glossy_bounces=3; S.cycles.transmission_bounces=6; S.cycles.transparent_max_bounces=12; S.cycles.caustics_reflective=False; S.cycles.caustics_refractive=False; S.cycles.sample_clamp_indirect=4
    S.cycles_curves.shape='RIBBONS'; S.render.use_persistent_data=True
    S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Punchy'; S.view_settings.exposure=.95
    return S,O
def shot(S,path,pct=50,spp=32,box=None):
    """box: (x0,x1,y0,y1) u cm na ravnini lica -> izrez"""
    S.render.resolution_percentage=pct; S.cycles.samples=spp; S.render.use_border=box is not None; S.render.use_crop_to_border=True
    if box:
        w=35*.75; S.render.border_min_x=box[0]/w+.5; S.render.border_max_x=box[1]/w+.5; S.render.border_min_y=(box[2]+2.6)/35+.5; S.render.border_max_y=(box[3]+2.6)/35+.5
    S.render.filepath=os.path.abspath(path); bpy.ops.render.render(write_still=True)

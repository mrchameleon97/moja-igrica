import sys,time,os; sys.path.insert(0,'.'); import scene,rig,bpy
S,O=scene.build(); rig.rig(S,O); S.cycles.seed=0; S.frame_set(8)
t=time.time()
if not os.path.exists('foto.png'): scene.shot(S,'foto.png',100,72); print('FOTO %.0f'%(time.time()-t),flush=True)
S.render.resolution_percentage=60; S.cycles.samples=9
for im in bpy.data.images:
    if im.source=='FILE' and not im.packed_file: im.pack()
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('portrait.blend'),compress=True); print('BLEND %.0f MB'%(os.path.getsize('portrait.blend')/1e6),flush=True)
dg=bpy.context.evaluated_depsgraph_get(); tr=0
for o in S.objects:
    if o.type=='MESH': m=o.evaluated_get(dg).to_mesh(); m.calc_loop_triangles(); tr+=len(m.loop_triangles)
print('TROKUTA',tr,'VLASI',{k:len(O[k].data.curves) for k in('hair','streak','lash','brow','fuzz')},flush=True)
for st in(1,3,2,4):
    for f in range(st,362,4):
        p=f'fin/{f:04d}.png'
        if os.path.exists(p): continue
        t=time.time(); S.frame_set(f); scene.shot(S,'fin/_tmp.png',60,9); os.rename('fin/_tmp.png',p); print('KADAR',f,'%.1f'%(time.time()-t),flush=True)
print('GOTOVO',flush=True)

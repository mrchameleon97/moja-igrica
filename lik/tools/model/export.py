# Izvoz lika za web: zapeče oblik tijela (zadržava samo ARKit izraze), ukloni pomoćnu i skrivenu
# geometriju (maske), plavu kosu, pa glTF s kostima i morph targetima.
import bpy, bmesh, sys, os, importlib, addon_utils
import numpy as np
M = 'bl_ext.user_default.mpfb'
addon_utils.enable( M, default_set = True, persistent = True )
ARKIT = set( importlib.import_module( M + '.services.faceservice' ).ARKIT_FACEUNITS )
ls = importlib.import_module( M + '.services.locationservice' ).LocationService

SRC, OUT = sys.argv[ sys.argv.index( '--' ) + 1: sys.argv.index( '--' ) + 3 ]
bpy.ops.wm.open_mainfile( filepath = SRC )

def coords( kb ):
	a = np.empty( len( kb.data ) * 3, np.float32 ); kb.data.foreach_get( 'co', a ); return a

for o in [ o for o in bpy.data.objects if o.type == 'MESH' ]:
	sk = o.data.shape_keys
	if sk:
		kbs = sk.key_blocks
		basis = coords( kbs[ 0 ] )
		for k in kbs:
			if k.name in ARKIT: k.value = 0
		mixk = o.shape_key_add( name = '__mix', from_mix = True ); mix = coords( mixk )
		keep = { k.name: mix + ( coords( k ) - coords( k.relative_key ) ) for k in kbs if k.name in ARKIT }
		o.active_shape_key_index = 0
		for k in list( sk.key_blocks )[ ::-1 ]: o.shape_key_remove( k )
		o.data.vertices.foreach_set( 'co', mix ); o.data.update()
		if keep:
			o.shape_key_add( name = 'Basis' )
			for n in sorted( keep ):
				k = o.shape_key_add( name = n ); k.data.foreach_set( 'co', keep[ n ] ); k.value = 0
	# maske: obriši vrhove koje maske skrivaju (pomoćna geometrija, tijelo ispod odjeće)
	masks = [ m for m in o.modifiers if m.type == 'MASK' ]
	if masks:
		keepv = np.ones( len( o.data.vertices ), bool )
		for m in masks:
			g = o.vertex_groups.get( m.vertex_group )
			inside = np.zeros( len( o.data.vertices ), bool )
			if g:
				for v in o.data.vertices:
					for e in v.groups:
						if e.group == g.index and e.weight > m.threshold: inside[ v.index ] = True
			keepv &= ( ~ inside ) if m.invert_vertex_group else inside
		bm = bmesh.new(); bm.from_mesh( o.data ); bm.verts.ensure_lookup_table()
		bmesh.ops.delete( bm, geom = [ bm.verts[ i ] for i in np.where( ~ keepv )[ 0 ] ], context = 'VERTS' )
		bm.to_mesh( o.data ); bm.free()
		for m in masks: o.modifiers.remove( m )
	print( 'MESH', o.name, len( o.data.vertices ), 'keys', len( o.data.shape_keys.key_blocks ) if o.data.shape_keys else 0 )

# plave oči
eyes = os.path.join( ls.get_user_data(), 'eyes/materials/' + os.environ.get( 'EYES', 'blue' ) + '_eye.png' )
for o in bpy.data.objects:
	if 'high-poly' in o.name:
		for slot in o.material_slots:
			for n in slot.material.node_tree.nodes:
				if n.type == 'TEX_IMAGE' and n.image: n.image = bpy.data.images.load( eyes )

# plava kosa
BLOND = { 'long01': 'hair/long01/joepal_long_01_blond/long01_diffuse_jpblond.png', 'ponytail01': 'hair/ponytail01/dariush086_ponytail01_gold/ponytail01_gold.png' }
for o in bpy.data.objects:
	for key, rel in BLOND.items():
		if key in o.name and o.type == 'MESH':
			for slot in o.material_slots:
				for n in slot.material.node_tree.nodes:
					if n.type == 'TEX_IMAGE' and n.image and 'diffuse' in n.image.name:
						n.image = bpy.data.images.load( os.path.join( ls.get_user_data(), rel ) )

for o in bpy.data.objects:
	if o.type == 'MESH':
		print( 'MAT', o.name, [ ( s.material.name, [ ( n.type, n.image.name if getattr( n, 'image', None ) else '' ) for n in s.material.node_tree.nodes if n.type in ( 'TEX_IMAGE', 'BSDF_PRINCIPLED' ) ] ) for s in o.material_slots if s.material ] )

bpy.ops.export_scene.gltf( filepath = OUT, export_format = 'GLB', export_skins = True, export_morph = True, export_morph_normal = True,
	export_animations = False, export_yup = True, export_apply = False, export_materials = 'EXPORT', export_image_format = 'AUTO',
	export_def_bones = False, export_all_influences = False )
print( 'EXPORTED', OUT, os.path.getsize( OUT ) // 1024, 'K' )

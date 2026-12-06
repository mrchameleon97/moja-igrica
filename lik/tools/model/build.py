# Izrada lika u MPFB-u (headless Blender): plavokosa žena ~21 god., ARKit izrazi lica, kostur, izvoz u glTF.
import bpy, os, sys, json, importlib, addon_utils
M = 'bl_ext.user_default.mpfb'
addon_utils.enable( M, default_set = True, persistent = True )
hs = importlib.import_module(M + '.services.humanservice').HumanService
fs = importlib.import_module(M + '.services.faceservice').FaceService
ls = importlib.import_module(M + '.services.locationservice').LocationService
es = importlib.import_module(M + '.services.exportservice').ExportService
hp = importlib.import_module(M + '.entities.objectproperties').HumanObjectProperties
ts = importlib.import_module(M + '.services.targetservice').TargetService

OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/out.glb'
D = ls.get_user_data()

for o in list(bpy.data.objects): bpy.data.objects.remove(o)

# 21 godina: dob 0.1875 = 11 g., 0.5 = 25 g.
age = 0.1875 + ( 21 - 11 ) / ( 25 - 11 ) * 0.3125
macro = {
	'gender': 0.0, 'age': age, 'muscle': 0.5, 'weight': 0.46, 'proportions': 1.0,
	'height': 0.62, 'cupsize': 0.72, 'firmness': 0.72,
	'race': { 'caucasian': 0.9, 'asian': 0.05, 'african': 0.05 }
}
body = hs.create_human( mask_helpers = True, detailed_helpers = True, extra_vertex_groups = True, feet_on_ground = True, scale = 0.1, macro_detail_dict = macro )
print( 'BODY', body.name, len( body.data.vertices ) )

# lice: malo finije crte (ciljevi su opcionalni; ako nema, preskoči)
try:
	face = json.loads( open( os.path.join( os.path.dirname( __file__ ), 'face.json' ) ).read() )
	for t, v in face.items():
		try: ts.bulk_load_targets( body, [ { 'target': t, 'value': v } ] )
		except Exception as e: print( 'face target fail', t, e )
except FileNotFoundError:
	pass

rig = hs.add_builtin_rig( body, 'default', import_weights = True )
print( 'RIG', rig.name, len( rig.data.bones ) )

def add( path, kind, mats = None ):
	f = os.path.join( D, path )
	o = hs.add_mhclo_asset( f, body, asset_type = kind, subdiv_levels = 0, material_type = 'MAKESKIN', alternative_materials = mats )
	print( 'ADD', kind, path, o.name if o else None )
	return o

add( 'eyes/high-poly/high-poly.mhclo', 'Eyes' ) if os.path.exists( os.path.join( D, 'eyes/high-poly/high-poly.mhclo' ) ) else None
for p, k in [ ( 'eyebrows/eyebrow010/eyebrow010.mhclo', 'Eyebrows' ), ( 'eyelashes/eyelashes02/eyelashes02.mhclo', 'Eyelashes' ),
		( 'teeth/teeth_base/teeth_base.mhclo', 'Teeth' ), ( 'tongue/tongue01/tongue01.mhclo', 'Tongue' ) ]:
	if os.path.exists( os.path.join( D, p ) ): add( p, k )
	else: print( 'MISSING', p )

HAIR = os.environ.get( 'HAIR', 'ponytail01' )
hair = add( f'hair/{HAIR}/{HAIR}.mhclo', 'Hair' )
CLOTHES = os.environ.get( 'CLOTHES', 'toigo_shift_dress,toigo_ballet_flats' ).split( ',' )
for p in [ f'clothes/{c}/{c}.mhclo' for c in CLOTHES ]:
	if os.path.exists( os.path.join( D, p ) ): add( p, 'Clothes' )
	else: print( 'MISSING', p )

hs.set_character_skin( os.path.join( D, 'skins/young_caucasian_female/young_caucasian_female.mhmat' ), body, skin_type = 'GAMEENGINE' )

# ARKit izrazi lica kao shape keyevi (treptanje, osmijeh, pogled...)
fs.load_targets( body, load_microsoft_visemes = False, load_arkit_faceunits = True )
fs.interpolate_targets( body )

bpy.ops.wm.save_as_mainfile( filepath = OUT.replace( '.glb', '.blend' ) )
for o in bpy.data.objects: print( 'OBJ', o.type, o.name, len( o.data.vertices ) if o.type == 'MESH' else '', [ m.type for m in o.modifiers ] if o.type == 'MESH' else '', len( o.data.shape_keys.key_blocks ) if o.type == 'MESH' and o.data.shape_keys else 0 )

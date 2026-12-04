// Lik: fotorealistični portret u stvarnom vremenu (three.js WebGPU + TSL).
import * as THREE from 'three/webgpu';
import {
	pass, mrt, output, normalView, velocity, packNormalToRGB, unpackRGBToNormal, sample, bumpMap, vec3, vec4, float, uniform, uv, mix, smoothstep, texture, mx_noise_float,
	mx_fractal_noise_float, normalize, positionLocal, length, screenUV, max, clamp, hash, time, dot, pow
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { buildHair } from './hair.js';

const params = new URLSearchParams( location.search );
const CAPTURE = params.has( 'capture' );
const SKIN_BUMP = params.has( 'bump' ) ? + params.get( 'bump' ) : 0.35;
const $ = id => document.getElementById( id );
const setLoad = ( p, t ) => { $( 'loadBar' ).style.width = ( p * 100 ).toFixed( 0 ) + '%'; if ( t ) $( 'loadText' ).textContent = t; };

const renderer = new THREE.WebGPURenderer( { antialias: false, forceWebGL: params.has( 'webgl' ) } );
const maxDPR = Math.min( devicePixelRatio || 1, params.has( 'dpr' ) ? + params.get( 'dpr' ) : 2 );
renderer.setPixelRatio( maxDPR );
renderer.setSize( innerWidth, innerHeight );
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = params.has( 'exp' ) ? + params.get( 'exp' ) : 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
$( 'app' ).appendChild( renderer.domElement );
await renderer.init();

// sigurnosna mreža: ako WebGPU javi grešku pri pokretanju (shader, uređaj), prebaci na WebGL2
const t0 = performance.now();
const toWebGL = why => {

	if ( params.has( 'webgl' ) || performance.now() - t0 > 20000 ) return;
	console.warn( 'WebGPU problem, prelazim na WebGL2:', why );
	location.replace( location.pathname + '?' + ( location.search.slice( 1 ) ? location.search.slice( 1 ) + '&' : '' ) + 'webgl' );

};

const dev = renderer.backend.device;
if ( dev ) {

	dev.addEventListener?.( 'uncapturederror', e => toWebGL( e.error?.message ) );
	dev.lost?.then( info => { if ( info.reason !== 'destroyed' ) toWebGL( info.message ); } );

}

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera( 22, innerWidth / innerHeight, 0.05, 60 );

setLoad( 0.1, 'Model i svjetlo…' );
const gl = new GLTFLoader().setMeshoptDecoder( MeshoptDecoder );
const [ gltf, hdr ] = await Promise.all( [ gl.loadAsync( 'assets/ona.glb' ), new HDRLoader().loadAsync( 'assets/studio.hdr' ) ] );
setLoad( 0.7, 'Pripremam…' );

hdr.mapping = THREE.EquirectangularReflectionMapping;
scene.environment = hdr;
scene.environmentIntensity = 0.38;
scene.environmentRotation.y = 2.2;
scene.background = new THREE.Color( 0x16120f );

const root = gltf.scene;
root.scale.setScalar( 1.08 ); // MPFB visina 1,57 m -> ~1,70 m
scene.add( root );
const meshes = {};
root.traverse( o => {

	if ( o.isMesh ) {

		meshes[ o.name ] = o;
		o.castShadow = true;
		o.receiveShadow = true;
		o.frustumCulled = false;

	}

} );

// --- poza: iz A-poze spusti ruke uz tijelo (rotacija u svjetskim koordinatama pretvorena u lokalnu)
const bones = {};
root.traverse( o => { if ( o.isBone ) bones[ o.name ] = o; } );
root.updateMatrixWorld( true );
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
function aim( bone, tip, dir, amount = 1 ) {

	// okreni kost tako da smjer bone->tip gleda prema dir
	bone.getWorldPosition( _a ); bones[ tip ].getWorldPosition( _b );
	const cur = _b.sub( _a ).normalize();
	_q.setFromUnitVectors( cur, dir.clone().normalize() );
	if ( amount < 1 ) _q.slerp( new THREE.Quaternion(), 1 - amount );
	bone.parent.getWorldQuaternion( _pq );
	const wq = bone.getWorldQuaternion( new THREE.Quaternion() );
	bone.quaternion.copy( _pq.clone().invert().multiply( _q ).multiply( wq ) );
	root.updateMatrixWorld( true );

}

for ( const s of [ 'L', 'R' ] ) {

	const x = s === 'L' ? 1 : - 1;
	aim( bones[ 'upperarm01' + s ], 'lowerarm01' + s, new THREE.Vector3( 0.13 * x, - 1, - 0.02 ) );
	aim( bones[ 'lowerarm01' + s ], 'wrist' + s, new THREE.Vector3( 0.06 * x, - 1, 0.22 ) );
	aim( bones[ 'wrist' + s ], 'finger3-1' + s, new THREE.Vector3( - 0.05 * x, - 1, 0.12 ) );

}

const rest = {};
for ( const [ n, b ] of Object.entries( bones ) ) rest[ n ] = b.quaternion.clone();

// --- izrazi lica (ARKit): Blender ih izvozi s težinom 1, pa sve na nulu; isti izraz na tijelu, obrvama, trepavicama, zubima...
const faceMeshes = [];
root.traverse( o => { if ( o.isMesh && o.morphTargetDictionary ) { o.morphTargetInfluences.fill( 0 ); faceMeshes.push( o ); } } );
function face( name, v ) {

	for ( const o of faceMeshes ) {

		const i = o.morphTargetDictionary[ name ];
		if ( i !== undefined ) o.morphTargetInfluences[ i ] = v;

	}

}

// smjer "naprijed" svake kosti u njenom lokalnom prostoru (u mirovanju lik gleda prema +z)
const FWD = new THREE.Vector3( 0, 0, 1 );
const fwdLocal = {};
for ( const n of [ 'neck01', 'neck02', 'head', 'eyeL', 'eyeR' ] ) fwdLocal[ n ] = FWD.clone().applyQuaternion( bones[ n ].getWorldQuaternion( new THREE.Quaternion() ).invert() );

// --- materijali
function physical( src, extra ) {

	const m = new THREE.MeshPhysicalNodeMaterial( { map: src.map, normalMap: src.normalMap || null, side: src.side } );
	Object.assign( m, extra );
	return m;

}

for ( const [ name, o ] of Object.entries( meshes ) ) {

	const src = o.material;
	const n = name.toLowerCase();
	if ( n === 'human' || n.includes( 'base' ) && ! n.includes( 'teeth' ) ) {

		// koža
		const m = physical( src, { roughness: 0.52, specularIntensity: 0.55, sheen: 0.25, sheenRoughness: 0.4, sheenColor: new THREE.Color( 0.9, 0.75, 0.7 ) } );
		// malo toplija, zdravija boja kože od izvorne (vrlo blijede) teksture
		m.colorNode = texture( src.map ).rgb.mul( vec3( 1.0, 0.9, 0.8 ) );
		// mikro detalj (pore) i varijacija hrapavosti
		const p = uv().mul( 520 );
		const pore = mx_noise_float( vec3( p, 0 ) ).mul( 0.5 ).add( 0.5 );
		m.roughnessNode = float( 0.5 ).add( pore.mul( 0.12 ) ).add( mx_noise_float( vec3( uv().mul( 40 ), 1 ) ).mul( 0.05 ) );
		// mikroreljef: pore i fine bore (bump iz šuma, bez dodatnih tekstura)
		const fine = mx_noise_float( vec3( uv().mul( 1400 ), 3 ) ).mul( 0.35 ).add( pore.mul( 0.65 ) );
		m.normalNode = bumpMap( fine, float( SKIN_BUMP ) );
		o.material = m;

	} else if ( n.includes( 'high-poly' ) ) {

		// očna jabučica: rožnica (prozirni dio teksture) se odbaci, sjaj daje clearcoat na samoj jabučici
		o.material = physical( src, { roughness: 0.3, alphaTest: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.9 } );
		o.castShadow = false;

	} else if ( n.includes( 'brow' ) || n.includes( 'lash' ) ) {

		// obrve tamnoplave, trepavice tamne; oblik iz alfe teksture
		const lash = n.includes( 'lash' );
		const m = new THREE.MeshPhysicalNodeMaterial( { roughness: 0.55, alphaHash: true, side: THREE.DoubleSide, specularIntensity: 0.3 } );
		m.colorNode = lash ? vec3( 0.035, 0.025, 0.02 ) : vec3( 0.36, 0.25, 0.15 ).mul( texture( src.map ).r.mul( 2.5 ).add( 0.55 ) );
		m.opacityNode = texture( src.map ).a.mul( lash ? 1.2 : 0.85 );
		o.material = m;
		o.castShadow = false;

	} else if ( n.includes( 'long01' ) ) {

		// kartice kose ostaju kao tamni "podsloj" ispod vlasi (da se ne vidi tjeme) i bacaju sjenu
		const m = physical( src, { roughness: 0.6, alphaHash: true, side: THREE.DoubleSide, specularIntensity: 0.15 } );
		m.colorNode = texture( src.map ).rgb.mul( vec3( 0.72, 0.5, 0.3 ) );
		m.opacityNode = texture( src.map ).a;
		o.material = m;

	} else if ( n.includes( 'dress' ) ) {

		o.material = physical( src, { roughness: 0.78, sheen: 0.8, sheenRoughness: 0.5, sheenColor: new THREE.Color( 0.6, 0.6, 0.6 ) } );

	} else if ( n.includes( 'teeth' ) || n.includes( 'tongue' ) ) {

		o.material = physical( src, { roughness: 0.25 } );

	} else {

		o.material = physical( src, { roughness: 0.6 } );

	}

}

// --- svjetla: glavno (toplo, meko), kontra (hladno, rub), punjenje dolazi iz HDR-a
const key = new THREE.DirectionalLight( 0xffeedd, 4.6 );
key.position.set( 1.6, 2.6, 2.2 );
key.castShadow = true;
key.shadow.mapSize.set( 2048, 2048 );
Object.assign( key.shadow.camera, { left: - 0.6, right: 0.6, top: 0.6, bottom: - 1.2, near: 0.5, far: 8 } );
key.shadow.bias = - 0.0004;
key.shadow.normalBias = 0.01;
key.shadow.radius = 4;
key.target.position.set( 0, 1.45, 0 );
const rim = new THREE.DirectionalLight( 0xcfe0ff, 2.6 );
rim.position.set( - 1.8, 2.2, - 2.4 );
rim.target.position.set( 0, 1.5, 0 );
scene.add( key, key.target, rim, rim.target );

// --- kosa iz pramenova
const hairN = params.has( 'hair' ) ? + params.get( 'hair' ) : 30000;
const hair = hairN > 0 ? buildHair( meshes.Humanlong01, { count: hairN, seg: 12, light: { key, rim } } ) : null;
if ( params.get( 'no' )?.includes( 'cards' ) ) meshes.Humanlong01.visible = false;

// --- kamera
const VIEWS = { face: { t: [ 0, 1.56, 0.05 ], d: 0.8 }, half: { t: [ 0, 1.3, 0 ], d: 2.7 }, full: { t: [ 0, 0.88, 0 ], d: 5.6 } };
const cam = { yaw: 0.25, pitch: 0.03, dist: VIEWS.face.d, target: new THREE.Vector3( ...VIEWS.face.t ), goal: { dist: VIEWS.face.d, target: new THREE.Vector3( ...VIEWS.face.t ) } };
function updateCamera( k = 1 ) {

	hair?.update( camera, renderer.domElement.height );

	cam.dist += ( cam.goal.dist - cam.dist ) * k;
	cam.target.lerp( cam.goal.target, k );
	const cp = Math.cos( cam.pitch );
	camera.position.set( cam.target.x + Math.sin( cam.yaw ) * cp * cam.dist, cam.target.y + Math.sin( cam.pitch ) * cam.dist, cam.target.z + Math.cos( cam.yaw ) * cp * cam.dist );
	camera.lookAt( cam.target );

}

function setView( v ) {

	cam.goal.dist = VIEWS[ v ].d;
	cam.goal.target.set( ...VIEWS[ v ].t );
	for ( const [ id, name ] of [ [ 'vFace', 'face' ], [ 'vHalf', 'half' ], [ 'vFull', 'full' ] ] ) $( id ).classList.toggle( 'on', name === v );

}

$( 'vFace' ).onclick = () => setView( 'face' );
$( 'vHalf' ).onclick = () => setView( 'half' );
$( 'vFull' ).onclick = () => setView( 'full' );
let lightMode = 0;
$( 'vLight' ).onclick = () => {

	lightMode = ( lightMode + 1 ) % 3;
	const a = [ [ 1.6, 2.6, 2.2 ], [ - 2.2, 2.0, 1.2 ], [ 0.4, 1.9, - 2.6 ] ][ lightMode ];
	key.position.set( ...a );

};

// dodir: povlačenje = okretanje, dva prsta = zum
const pointers = new Map();
let pinch0 = 0;
renderer.domElement.addEventListener( 'pointerdown', e => { pointers.set( e.pointerId, [ e.clientX, e.clientY ] ); renderer.domElement.setPointerCapture( e.pointerId ); } );
renderer.domElement.addEventListener( 'pointerup', e => { pointers.delete( e.pointerId ); pinch0 = 0; } );
renderer.domElement.addEventListener( 'pointercancel', e => { pointers.delete( e.pointerId ); pinch0 = 0; } );
renderer.domElement.addEventListener( 'pointermove', e => {

	if ( ! pointers.has( e.pointerId ) ) return;
	const [ x0, y0 ] = pointers.get( e.pointerId );
	pointers.set( e.pointerId, [ e.clientX, e.clientY ] );
	if ( pointers.size === 1 ) {

		cam.yaw -= ( e.clientX - x0 ) * 0.006;
		cam.pitch = THREE.MathUtils.clamp( cam.pitch + ( e.clientY - y0 ) * 0.004, - 0.5, 0.6 );

	} else if ( pointers.size === 2 ) {

		const [ a, b ] = [ ...pointers.values() ];
		const d = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
		if ( pinch0 ) cam.goal.dist = THREE.MathUtils.clamp( cam.goal.dist * pinch0 / d, 0.6, 7 );
		pinch0 = d;

	}

} );
addEventListener( 'wheel', e => { cam.goal.dist = THREE.MathUtils.clamp( cam.goal.dist * Math.exp( e.deltaY * 0.001 ), 0.6, 7 ); } );

// --- animacija: disanje, prebacivanje težine, glava i oči prate kameru (sa sakadama), treptanje, blagi osmijeh
const _w = new THREE.Quaternion(), _p = new THREE.Quaternion(), _d = new THREE.Quaternion(), _v = new THREE.Vector3(), _e = new THREE.Vector3();
function worldRot( name, axis, angle ) {

	// zakreni kost oko osi u svjetskim koordinatama (aditivno na trenutnu pozu)
	const b = bones[ name ];
	b.parent.getWorldQuaternion( _p );
	_d.setFromAxisAngle( axis, angle );
	b.quaternion.premultiply( _p.clone().invert().multiply( _d ).multiply( _p ) );

}

function lookAt( name, target, amount, maxAng ) {

	const b = bones[ name ];
	b.getWorldPosition( _v );
	const want = _e.copy( target ).sub( _v ).normalize();
	b.getWorldQuaternion( _w );
	const cur = fwdLocal[ name ].clone().applyQuaternion( _w );
	const ang = Math.min( cur.angleTo( want ), maxAng );
	if ( ang < 1e-5 ) return;
	const axis = cur.cross( want ).normalize();
	b.parent.getWorldQuaternion( _p );
	_d.setFromAxisAngle( axis, ang * amount );
	b.quaternion.premultiply( _p.clone().invert().multiply( _d ).multiply( _p ) );

}

const X = new THREE.Vector3( 1, 0, 0 ), Y = new THREE.Vector3( 0, 1, 0 ), Z = new THREE.Vector3( 0, 0, 1 );
const anim = { t: 0, blinkAt: 1.5, blink: - 1, sacc: new THREE.Vector3(), saccAt: 0.8, gaze: new THREE.Vector3(), head: new THREE.Vector3( 0, 1.6, 2 ), smile: 0.18, smileGoal: 0.18, moodAt: 3 };
const rnd = ( a, b ) => a + Math.random() * ( b - a );

function animate( dt ) {

	const A = anim;
	A.t += dt;
	const t = A.t;
	for ( const [ n, q ] of Object.entries( rest ) ) bones[ n ].quaternion.copy( q );

	// disanje (~15 udisaja u minuti) i spori pomak težine
	const br = Math.sin( t * 1.6 );
	const sway = Math.sin( t * 0.33 ) * 0.6 + Math.sin( t * 0.71 + 1 ) * 0.4;
	worldRot( 'root', Z, sway * 0.012 );
	worldRot( 'spine05', Z, - sway * 0.01 );
	worldRot( 'spine03', X, - br * 0.012 );
	worldRot( 'spine01', X, - br * 0.008 );
	for ( const s of [ 'L', 'R' ] ) {

		const x = s === 'L' ? 1 : - 1;
		worldRot( 'clavicle' + s, Z, br * 0.012 * x );
		worldRot( 'upperarm01' + s, Z, ( - br * 0.01 + sway * 0.01 ) * x );
		worldRot( 'lowerarm01' + s, X, - 0.02 - br * 0.01 );

	}

	// pogled: glava polako prati kameru, oči brže, uz male sakade
	A.saccAt -= dt;
	if ( A.saccAt < 0 ) {

		A.saccAt = Math.random() < 0.7 ? rnd( 0.4, 1.6 ) : rnd( 2, 4 );
		A.sacc.set( rnd( - 0.03, 0.03 ), rnd( - 0.02, 0.02 ), 0 );
		if ( ! CAPTURE && Math.random() < 0.08 ) A.sacc.set( rnd( - 0.25, 0.25 ), rnd( - 0.12, 0.06 ), 0 ); // pogled na trenutak ustranu

	}

	const target = camera.position.clone().add( A.sacc.clone().applyQuaternion( camera.quaternion ).multiplyScalar( camera.position.distanceTo( cam.target ) ) );
	A.gaze.lerp( target, 1 - Math.exp( - dt * 25 ) );
	A.head.lerp( target, 1 - Math.exp( - dt * 2.2 ) );
	lookAt( 'neck01', A.head, 0.25, 0.6 );
	lookAt( 'neck02', A.head, 0.3, 0.6 );
	lookAt( 'head', A.head, 0.6, 0.6 );
	worldRot( 'head', Z, Math.sin( t * 0.5 ) * 0.025 ); // blagi nagib
	lookAt( 'eyeL', A.gaze, 1, 0.45 );
	lookAt( 'eyeR', A.gaze, 1, 0.45 );

	// kapci prate pogled gore/dolje
	bones.head.getWorldQuaternion( _w );
	const up = _v.copy( A.gaze ).sub( bones.head.getWorldPosition( _e ) ).normalize().applyQuaternion( _w.invert() ).y;
	face( 'eyeLookDownLeft', THREE.MathUtils.clamp( - up * 2, 0, 0.6 ) ); face( 'eyeLookDownRight', THREE.MathUtils.clamp( - up * 2, 0, 0.6 ) );
	face( 'eyeLookUpLeft', THREE.MathUtils.clamp( up * 2, 0, 0.4 ) ); face( 'eyeLookUpRight', THREE.MathUtils.clamp( up * 2, 0, 0.4 ) );

	// treptanje: brzo zatvaranje, sporije otvaranje; ponekad dvostruko
	A.blinkAt -= dt;
	if ( A.blinkAt < 0 ) { A.blink = 0; A.blinkAt = Math.random() < 0.15 ? 0.32 : rnd( 2.2, 5.5 ); }
	let bl = 0;
	if ( A.blink >= 0 ) {

		A.blink += dt;
		const b = A.blink;
		bl = b < 0.07 ? b / 0.07 : b < 0.11 ? 1 : Math.max( 0, 1 - ( b - 0.11 ) / 0.16 );
		if ( b > 0.3 ) A.blink = - 1;

	}

	face( 'eyeBlinkLeft', Math.min( 1, bl + 0.16 ) ); face( 'eyeBlinkRight', Math.min( 1, bl + 0.16 ) );

	// raspoloženje: blagi osmijeh koji se mijenja
	A.moodAt -= dt;
	if ( A.moodAt < 0 ) { A.moodAt = rnd( 3, 7 ); A.smileGoal = Math.random() < 0.3 ? rnd( 0.45, 0.65 ) : rnd( 0.1, 0.25 ); }
	A.smile += ( A.smileGoal - A.smile ) * ( 1 - Math.exp( - dt * 1.5 ) );
	face( 'mouthSmileLeft', A.smile ); face( 'mouthSmileRight', A.smile * 0.92 );
	face( 'cheekSquintLeft', A.smile * 0.35 ); face( 'cheekSquintRight', A.smile * 0.3 );
	face( 'eyeSquintLeft', A.smile * 0.2 ); face( 'eyeSquintRight', A.smile * 0.2 );
	face( 'browInnerUp', 0.08 + Math.max( 0, Math.sin( t * 0.4 ) ) * 0.12 );
	face( 'mouthClose', 0.0 ); face( 'jawOpen', 0.015 + br * 0.008 );

}

// --- post: TRAA (glatki rubovi kose), blagi bloom, vinjeta
const pipeline = new THREE.RenderPipeline( renderer );
const scenePass = pass( scene, camera );
const off = params.get( 'no' ) || '';
scenePass.setMRT( mrt( { output, normal: packNormalToRGB( normalView ), velocity } ) );
scenePass.getTexture( 'normal' ).type = THREE.UnsignedByteType;
const col = scenePass.getTextureNode( 'output' );
const depth = scenePass.getTextureNode( 'depth' );
let lit = col;
if ( ! off.includes( 'ao' ) ) {

	// GTAO: kontaktne sjene (kutovi očiju, nosnice, usne, pazuh, ispod kose)
	const aoPass = ao( depth, sample( c => unpackRGBToNormal( scenePass.getTextureNode( 'normal' ).sample( c ) ) ), camera );
	aoPass.resolutionScale = 0.5;
	aoPass.radius.value = 0.07;
	aoPass.thickness.value = 0.04;
	aoPass.samples.value = 12;
	lit = vec4( col.rgb.mul( mix( float( 1 ), aoPass.getTextureNode().r, 0.8 ) ), 1 );

}

const aa = off.includes( 'aa' ) ? lit : traa( lit, depth, scenePass.getTextureNode( 'velocity' ), camera );
const bl = bloom( aa, 0.12, 0.4, 1.2 );
const vig = smoothstep( 1.25, 0.35, length( screenUV.sub( 0.5 ).mul( vec3( 1.0, 1.25, 0 ).xy ) ) );
const grain = hash( screenUV.x.mul( 1931.7 ).add( screenUV.y.mul( 7919.3 ) ).add( time.mul( 61.1 ) ) ).sub( 0.5 ).mul( 0.012 );
pipeline.outputNode = vec4( aa.rgb.add( bl.rgb ).mul( mix( 0.55, 1.0, vig ) ).add( grain ), 1 );

addEventListener( 'resize', () => {

	renderer.setSize( innerWidth, innerHeight );
	camera.aspect = innerWidth / innerHeight;
	camera.updateProjectionMatrix();

} );

updateCamera();
await renderer.compileAsync( scene, camera );
setLoad( 1 );
$( 'loading' ).classList.add( 'hidden' );
$( 'ui' ).classList.remove( 'hidden' );
$( 'dbg' ).textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

const clock = new THREE.Timer();
let fpsT = 0, fpsN = 0;
window.__lik = { hair, fwdLocal, anim, face, animate, bones, rest, THREE, renderer, scene, camera, root, meshes, cam, setView, updateCamera, key, rim };
window.__capture = async ( frames = 1 ) => {

	for ( let i = 0; i < frames; i ++ ) {

		updateCamera( 1 );
		animate( 1 / 30 );
		pipeline.render();

	}

	await renderer.backend.device?.queue.onSubmittedWorkDone?.();

};

renderer.setAnimationLoop( () => {

	clock.update();
	const dt = Math.min( clock.getDelta(), 0.05 );
	updateCamera( 1 - Math.exp( - dt * 6 ) );
	if ( CAPTURE ) return;
	animate( dt );
	pipeline.render();
	fpsN ++; fpsT += dt;
	if ( fpsT > 1 ) { $( 'dbg' ).textContent = ( renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2' ) + ' · ' + Math.round( fpsN / fpsT ) + ' fps'; fpsN = 0; fpsT = 0; }

} );

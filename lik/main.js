// Lik: fotorealistični portret u stvarnom vremenu (three.js WebGPU + TSL).
import * as THREE from 'three/webgpu';
import {
	pass, mrt, output, normalView, velocity, packNormalToRGB, unpackRGBToNormal, sample, bumpMap, vec3, vec4, float, uniform, uv, mix, smoothstep, texture, mx_noise_float,
	mx_fractal_noise_float, normalize, positionLocal, length, screenUV, max, clamp, hash, time, dot, pow, normalWorld, positionWorld, cameraPosition, luminance
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { buildHair } from './hair.js';
import { buildFaceMask } from './skin.js';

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
scene.environmentIntensity = 0.26;
scene.environmentRotation.y = 2.2;
scene.background = new THREE.Color( 0x16120f );

const root = gltf.scene;
{

	// visina ~1,72 m (MPFB daje nešto nižu figuru)
	const h0 = new THREE.Box3().setFromObject( root ).max.y;
	root.scale.setScalar( 1.72 / h0 );

}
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

// opuštene šake: prsti blago savijeni prema dlanu (os savijanja = linija zglobova kažiprst-mali prst,
// smjer se bira tako da vrh prsta ide prema tijelu, jer su dlanovi okrenuti prema bedrima)
{

	const rotW = ( b, axis, ang ) => {

		b.parent.getWorldQuaternion( _pq );
		b.quaternion.premultiply( _pq.clone().invert().multiply( new THREE.Quaternion().setFromAxisAngle( axis, ang ) ).multiply( _pq ) );
		root.updateMatrixWorld( true );

	};

	for ( const s of [ 'L', 'R' ] ) {

		const across = bones[ 'finger5-1' + s ].getWorldPosition( new THREE.Vector3() ).sub( bones[ 'finger2-1' + s ].getWorldPosition( new THREE.Vector3() ) ).normalize();
		// predznak: probna rotacija vrha srednjeg prsta
		const tip = bones[ 'finger3-3' + s ], x0 = Math.abs( tip.getWorldPosition( new THREE.Vector3() ).x );
		rotW( bones[ 'finger3-1' + s ], across, 0.3 );
		const x1 = Math.abs( tip.getWorldPosition( new THREE.Vector3() ).x );
		rotW( bones[ 'finger3-1' + s ], across, - 0.3 );
		const sign = x1 < x0 ? 1 : - 1;
		for ( const [ f, k ] of [ [ 2, 0.8 ], [ 3, 0.9 ], [ 4, 1.0 ], [ 5, 1.15 ] ] ) {

			rotW( bones[ `finger${ f }-1${ s }` ], across, sign * 0.22 * k );
			rotW( bones[ `finger${ f }-2${ s }` ], across, sign * 0.38 * k );
			rotW( bones[ `finger${ f }-3${ s }` ], across, sign * 0.25 * k );

		}

		rotW( bones[ 'finger1-2' + s ], across, sign * 0.12 );
		rotW( bones[ 'finger1-3' + s ], across, sign * 0.18 );

	}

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
const skinKeyDir = uniform( new THREE.Vector3( 0.5, 0.6, 0.6 ).normalize() ), skinRimDir = uniform( new THREE.Vector3( - 0.5, 0.5, - 0.6 ).normalize() );
const skinKeyCol = uniform( new THREE.Color( 1, 0.93, 0.87 ).multiplyScalar( 4.6 ) ), skinRimCol = uniform( new THREE.Color( 0.8, 0.88, 1 ).multiplyScalar( 2.6 ) );
const faceMask = buildFaceMask( meshes.Human, bones.eyeL.getWorldPosition( new THREE.Vector3() ).y );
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
		const m = physical( src, { roughness: 0.5, specularIntensity: 0.5, sheen: 0.18, sheenRoughness: 0.45, sheenColor: new THREE.Color( 0.9, 0.72, 0.66 ) } );
		const mask = texture( faceMask.tex, uv() );
		const lips = mask.r.mul( smoothstep( 0.03, 0.09, texture( src.map ).r.sub( texture( src.map ).g ) ) );
		const blood = mask.g, oily = mask.b;
		// boja: toplija od izvorne blijede teksture, prokrvljenost (nos, obrazi, uši), blage mrlje (melanin/hemoglobin)
		const mottle = mx_noise_float( vec3( uv().mul( 90 ), 7 ) ).mul( 0.5 ).add( 0.5 );
		let alb = texture( src.map ).rgb.mul( vec3( 1.0, 0.89, 0.79 ) );
		alb = mix( alb, alb.mul( vec3( 1.06, 0.8, 0.76 ) ), blood.mul( 0.75 ) );
		alb = alb.mul( mix( vec3( 1.02, 0.97, 0.96 ), vec3( 0.97, 1.0, 1.01 ), mottle ) );
		alb = mix( alb, alb.mul( vec3( 1.05, 0.86, 0.86 ) ), lips.mul( 0.5 ) );
		m.colorNode = alb;
		// hrapavost: pore + T-zona sjajnija + vlažne usne
		const p = uv().mul( 520 );
		const pore = mx_noise_float( vec3( p, 0 ) ).mul( 0.5 ).add( 0.5 );
		m.roughnessNode = float( 0.52 ).add( pore.mul( 0.14 ) ).add( mx_noise_float( vec3( uv().mul( 40 ), 1 ) ).mul( 0.05 ) ).sub( oily.mul( 0.12 ) ).sub( lips.mul( 0.3 ) );
		m.specularIntensityNode = float( 0.5 ).add( lips.mul( 0.4 ) ).add( oily.mul( 0.15 ) );
		// mikroreljef: pore i fine bore (bump iz šuma), usne glatke
		const fine = mx_noise_float( vec3( uv().mul( 1100 ), 3 ) ).mul( 0.3 ).add( pore.mul( 0.7 ) );
		m.normalNode = bumpMap( fine.mul( lips.oneMinus() ), float( SKIN_BUMP ) );
		// raspršenje svjetla ispod kože (aproksimacija): crvenkasto svjetlo "omota" preko granice svjetla i sjene,
		// a tanka mjesta (uši, nosnice) propuštaju kontra svjetlo
		const NdL = dot( normalWorld, skinKeyDir );
		const wrap = max( float( 0 ), NdL.add( 0.55 ).div( 1.55 ) ).sub( max( float( 0 ), NdL ) );
		const V = normalize( cameraPosition.sub( positionWorld ) );
		const back = pow( max( float( 0 ), dot( V, skinRimDir.negate() ) ), 4 ).mul( blood );
		m.emissiveNode = alb.mul( vec3( 1.0, 0.32, 0.18 ) ).mul( wrap.mul( skinKeyCol ).mul( 0.35 ).add( back.mul( skinRimCol ).mul( 0.5 ) ) );
		o.material = m;

	} else if ( n.includes( 'high-poly' ) ) {

		// očna jabučica: rožnica (prozirni dio teksture) se odbaci, sjaj daje clearcoat na samoj jabučici
		const m = physical( src, { roughness: 0.3, alphaTest: 0.5, clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 0.9 } );
		// bjeloočnica nije bijela papirnata: blago siva/topla, a prema kapcima tamni (sjena kapaka i trepavica)
		const facing = smoothstep( 0.15, 0.8, normalView.z );
		const tex = texture( src.map );
		const sclera = smoothstep( 0.55, 0.75, luminance( tex.rgb ) );
		m.colorNode = vec4( tex.rgb.mul( mix( vec3( 1 ), vec3( 0.86, 0.82, 0.8 ), sclera ) ).mul( mix( 0.32, 1.0, facing ) ), tex.a ); // alfa: rožnica se odbacuje
		o.material = m;
		o.castShadow = false;

	} else if ( n.includes( 'brow' ) || n.includes( 'lash' ) ) {

		// obrve tamnoplave, trepavice tamne; oblik iz alfe teksture
		const lash = n.includes( 'lash' );
		const m = new THREE.MeshPhysicalNodeMaterial( { roughness: 0.55, alphaHash: true, side: THREE.DoubleSide, specularIntensity: 0.3 } );
		m.colorNode = lash ? vec3( 0.035, 0.025, 0.02 ) : vec3( 0.36, 0.25, 0.15 ).mul( texture( src.map ).r.mul( 2.5 ).add( 0.55 ) );
		m.opacityNode = texture( src.map ).a.mul( lash ? 1.2 : 0.85 );
		o.material = m;
		o.castShadow = false;

	} else if ( /long01|ponytail|hair|bob/.test( n ) ) {

		// kartice kose ostaju kao tamni "podsloj" ispod vlasi (da se ne vidi tjeme) i bacaju sjenu
		const m = physical( src, { roughness: 0.6, alphaHash: true, side: THREE.DoubleSide, specularIntensity: 0.15 } );
		m.colorNode = vec3( 0.5, 0.37, 0.2 ).mul( texture( src.map ).rgb.dot( vec3( 0.3, 0.55, 0.15 ) ).mul( 1.6 ) );
		m.opacityNode = texture( src.map ).a;
		o.material = m;

	} else if ( n.includes( 'dress' ) ) {

		// haljina: tamnoplava tkanina, nabori iz svjetline izvorne teksture, baršunasti sjaj
		const m = physical( src, { roughness: 0.72, sheen: 1, sheenRoughness: 0.35, sheenColor: new THREE.Color( 0.32, 0.38, 0.55 ) } );
		const lum = luminance( texture( src.map ).rgb );
		m.colorNode = vec3( 0.022, 0.03, 0.065 ).mul( lum.mul( 0.9 ).add( 0.85 ) ); // nabori iz teksture samo blago (pečeni za drugi oblik tijela)
		m.normalNode = bumpMap( mx_noise_float( vec3( uv().mul( 900 ), 2 ) ), float( 0.15 ) );
		o.material = m;

	} else if ( n.includes( 'teeth' ) || n.includes( 'tongue' ) ) {

		const m = physical( src, { roughness: 0.3, specularIntensity: 0.5 } );
		// zubi: svjetliji i topliji (izvorna tekstura je siva); jezik ostaje kakav jest
		if ( n.includes( 'teeth' ) ) m.colorNode = vec4( texture( src.map ).rgb.mul( vec3( 1.35, 1.28, 1.15 ) ).min( vec3( 0.92, 0.88, 0.8 ) ), 1 );
		o.material = m;

	} else {

		o.material = physical( src, { roughness: 0.6 } );

	}

}

// --- svjetla: glavno (toplo, meko), kontra (hladno, rub), punjenje dolazi iz HDR-a
const key = new THREE.DirectionalLight( 0xffeedd, 4.6 );
key.position.set( 1.6, 2.6, 2.2 );
key.castShadow = true;
key.shadow.mapSize.set( 2048, 2048 );
Object.assign( key.shadow.camera, { left: - 1.1, right: 1.1, top: 1.3, bottom: - 1.3, near: 0.5, far: 9 } );
key.shadow.bias = - 0.0004;
key.shadow.normalBias = 0.01;
key.shadow.radius = 4;
key.target.position.set( 0, 1.45, 0 );
const rim = new THREE.DirectionalLight( 0xcfe0ff, 2.6 );
rim.position.set( - 1.8, 2.2, - 2.4 );
rim.target.position.set( 0, 1.5, 0 );
scene.add( key, key.target, rim, rim.target );
const keyOffset = key.position.clone().sub( new THREE.Vector3( 0, 1.0, 0 ) ), rimOffset = rim.position.clone().sub( new THREE.Vector3( 0, 1.4, 0 ) );

// --- pod: tamni studijski pod koji se gubi u pozadini
const floor = new THREE.Mesh( new THREE.CircleGeometry( 40, 64 ), new THREE.MeshLambertNodeMaterial( { color: 0x1a1512 } ) );
floor.rotation.x = - Math.PI / 2;
floor.receiveShadow = true;
scene.add( floor );
scene.fog = new THREE.Fog( 0x16120f, 4, 11 );

// --- kosa iz pramenova
const hairN = params.has( 'hair' ) ? + params.get( 'hair' ) : 30000;
const hairCards = Object.values( meshes ).find( o => /long01|ponytail|hair|bob/i.test( o.name ) );
const hair = hairN > 0 ? buildHair( hairCards, { count: hairN, seg: 12, light: { key, rim } } ) : null;
if ( params.get( 'no' )?.includes( 'cards' ) ) hairCards.visible = false;

// --- kamera
const eyeY = bones.eyeL.getWorldPosition( new THREE.Vector3() ).y;
const VIEWS = { face: { t: [ 0, eyeY - 0.01, 0.05 ], d: 0.8 }, half: { t: [ 0, eyeY - 0.28, 0 ], d: 2.7 }, full: { t: [ 0, 0.9, 0 ], d: 5.6 } };
const cam = { yaw: 0.25, pitch: 0.03, dist: VIEWS.face.d, target: new THREE.Vector3( ...VIEWS.face.t ), goal: { dist: VIEWS.face.d, target: new THREE.Vector3( ...VIEWS.face.t ) } };
function updateCamera( k = 1 ) {

	hair?.update( camera, renderer.domElement.height );

	cam.dist += ( cam.goal.dist - cam.dist ) * k;
	const goal = cam.goal.target.clone();
	goal.x += ch.pos.x; goal.z += ch.pos.z;
	cam.target.lerp( goal, k );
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
	keyOffset.set( a[ 0 ], a[ 1 ] - 1.0, a[ 2 ] );

};

// emocije, hodanje (joystick), šetnja
document.querySelectorAll( '#emo button' ).forEach( b => b.onclick = () => setEmotion( b.dataset.e ) );
$( 'vWalk' ).onclick = () => {

	const on = $( 'joy' ).classList.toggle( 'hidden' ) === false;
	$( 'vWalk' ).classList.toggle( 'on', on );
	if ( on ) { setView( 'full' ); ch.auto = false; $( 'vAuto' ).classList.remove( 'on' ); }

};

$( 'vAuto' ).onclick = () => {

	ch.auto = ! ch.auto;
	$( 'vAuto' ).classList.toggle( 'on', ch.auto );
	if ( ch.auto ) setView( 'full' );

};

{

	const joy = $( 'joy' ), knob = $( 'joyK' );
	let id = null;
	const move = e => {

		const r = joy.getBoundingClientRect();
		let x = ( e.clientX - r.left - r.width / 2 ) / ( r.width / 2 ), y = ( e.clientY - r.top - r.height / 2 ) / ( r.height / 2 );
		const l = Math.hypot( x, y );
		if ( l > 1 ) { x /= l; y /= l; }
		knob.style.transform = `translate(${ x * 36 }px, ${ y * 36 }px)`;
		ch.input.set( x, - y );

	};

	joy.addEventListener( 'pointerdown', e => { id = e.pointerId; joy.setPointerCapture( id ); move( e ); e.stopPropagation(); } );
	joy.addEventListener( 'pointermove', e => { if ( e.pointerId === id ) move( e ); } );
	const end = e => { if ( e.pointerId !== id ) return; id = null; ch.input.set( 0, 0 ); knob.style.transform = ''; };
	joy.addEventListener( 'pointerup', end );
	joy.addEventListener( 'pointercancel', end );

}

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

// --- animacija: disanje, prebacivanje težine, hod, glava i oči (sakade), treptanje, emocije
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

// izrazi se zbrajaju po kadru (mirovanje + emocija), pa se primijene odjednom
const F = {};
const addF = ( n, v ) => { F[ n ] = ( F[ n ] || 0 ) + v; };
function applyFace() {

	for ( const o of faceMeshes ) o.morphTargetInfluences.fill( 0 );
	for ( const [ n, v ] of Object.entries( F ) ) { face( n, THREE.MathUtils.clamp( v, 0, n.startsWith( 'eyeBlink' ) ? 1 : 1.8 ) ); delete F[ n ]; }

}

// emocije: kombinacije ARKit izraza + držanje glave (nagib naprijed, bočni nagib) i pogled
const LR = ( n, v ) => ( { [ n + 'Left' ]: v, [ n + 'Right' ]: v } );
const EMO = {
	mir: { f: {} },
	sreca: { f: { ...LR( 'mouthSmile', 0.8 ), ...LR( 'cheekSquint', 0.55 ), ...LR( 'eyeSquint', 0.35 ), ...LR( 'mouthDimple', 0.25 ), browInnerUp: 0.1 }, tilt: 0.04 },
	smijeh: { f: { ...LR( 'mouthSmile', 1 ), jawOpen: 0.24, ...LR( 'mouthUpperUp', 0.2 ), ...LR( 'cheekSquint', 0.6 ), ...LR( 'eyeSquint', 0.35 ), ...LR( 'mouthStretch', 0.15 ), browInnerUp: 0.15 }, laugh: 1, pitch: - 0.08 },
	iznenadenje: { f: { browInnerUp: 0.9, ...LR( 'browOuterUp', 0.85 ), ...LR( 'eyeWide', 0.75 ), jawOpen: 0.32, mouthFunnel: 0.25 }, pitch: - 0.05 },
	tuga: { f: { browInnerUp: 0.75, ...LR( 'mouthFrown', 0.6 ), ...LR( 'mouthPress', 0.2 ), mouthShrugLower: 0.35, ...LR( 'eyeSquint', 0.15 ), ...LR( 'eyeBlink', 0.18 ) }, pitch: 0.14, gazeDown: 0.25 },
	ljutnja: { f: { ...LR( 'browDown', 1 ), ...LR( 'eyeSquint', 0.5 ), ...LR( 'noseSneer', 0.55 ), ...LR( 'mouthPress', 0.65 ), ...LR( 'mouthFrown', 0.45 ), mouthRollLower: 0.2, jawForward: 0.12 }, pitch: 0.06 },
	namig: { f: { eyeBlinkLeft: 1, mouthSmileRight: 0.7, mouthSmileLeft: 0.35, cheekSquintLeft: 0.55, eyeSquintRight: 0.2, browOuterUpRight: 0.35, browDownLeft: 0.3 }, tilt: 0.12 },
	sramezljivo: { f: { ...LR( 'mouthSmile', 0.4 ), ...LR( 'mouthPress', 0.2 ), ...LR( 'eyeSquint', 0.15 ), browInnerUp: 0.3 }, pitch: 0.16, tilt: - 0.1, gazeDown: 0.35 },
	gadenje: { f: { ...LR( 'noseSneer', 0.75 ), ...LR( 'mouthUpperUp', 0.5 ), ...LR( 'browDown', 0.45 ), ...LR( 'eyeSquint', 0.35 ), mouthShrugUpper: 0.3, mouthLeft: 0.2 }, tilt: - 0.06, pitch: - 0.04 },
	poljubac: { f: { mouthPucker: 0.95, mouthFunnel: 0.2, ...LR( 'eyeBlink', 0.55 ), browInnerUp: 0.2 }, pitch: - 0.03, tilt: 0.08 },
};
let EMO_GAIN = params.has( 'emo' ) ? + params.get( 'emo' ) : 1.5;
const emo = { name: 'mir', w: {}, pitch: 0, tilt: 0, gazeDown: 0, laugh: 0, amount: 0 };
function setEmotion( n ) {

	emo.name = emo.name === n ? 'mir' : n;
	document.querySelectorAll( '#emo button' ).forEach( b => b.classList.toggle( 'on', b.dataset.e === emo.name ) );

}

// --- hod: ciklus hoda po fazi (0 = dodir pete), krivulje kuka, koljena i gležnja iz biomehanike hoda
const curve = keys => c => {

	c -= Math.floor( c );
	for ( let i = 1; i < keys.length; i ++ ) if ( c <= keys[ i ][ 0 ] ) {

		const [ c0, v0 ] = keys[ i - 1 ], [ c1, v1 ] = keys[ i ];
		const f = ( c - c0 ) / ( c1 - c0 );
		return v0 + ( v1 - v0 ) * ( 0.5 - 0.5 * Math.cos( f * Math.PI ) );

	}

	return keys[ 0 ][ 1 ];

};
const HIP = curve( [ [ 0, 0.36 ], [ 0.15, 0.3 ], [ 0.5, - 0.2 ], [ 0.6, - 0.22 ], [ 0.75, 0.12 ], [ 0.88, 0.4 ], [ 1, 0.36 ] ] );
const KNEE = curve( [ [ 0, 0.05 ], [ 0.15, 0.26 ], [ 0.4, 0.07 ], [ 0.56, 0.3 ], [ 0.72, 1.0 ], [ 0.86, 0.45 ], [ 0.97, 0.04 ], [ 1, 0.05 ] ] );
const ANKLE = curve( [ [ 0, 0.06 ], [ 0.08, - 0.12 ], [ 0.4, 0.12 ], [ 0.6, - 0.38 ], [ 0.72, 0.05 ], [ 0.9, 0.08 ], [ 1, 0.06 ] ] );
const footRestY = Math.min( bones.footL.getWorldPosition( new THREE.Vector3() ).y, bones.footR.getWorldPosition( new THREE.Vector3() ).y );
const ch = { pos: new THREE.Vector3(), heading: 0, speed: 0, phase: 0, W: 0, input: new THREE.Vector2(), auto: false, yOff: 0 };
const keysDown = new Set();
addEventListener( 'keydown', e => keysDown.add( e.code ) );
addEventListener( 'keyup', e => keysDown.delete( e.code ) );

const X = new THREE.Vector3( 1, 0, 0 ), Y = new THREE.Vector3( 0, 1, 0 ), Z = new THREE.Vector3( 0, 0, 1 );
const Xh = new THREE.Vector3(), Zh = new THREE.Vector3();
const anim = { t: 0, blinkAt: 1.5, blink: - 1, sacc: new THREE.Vector3(), saccAt: 0.8, gaze: new THREE.Vector3(), head: new THREE.Vector3( 0, 1.6, 2 ), smile: 0.18, smileGoal: 0.18, moodAt: 3 };
const rnd = ( a, b ) => a + Math.random() * ( b - a );

function locomotion( dt ) {

	// ulaz: joystick / tipke (u odnosu na kameru) ili automatska šetnja po krugu
	let ix = ch.input.x, iy = ch.input.y;
	if ( keysDown.has( 'KeyW' ) || keysDown.has( 'ArrowUp' ) ) iy += 1;
	if ( keysDown.has( 'KeyS' ) || keysDown.has( 'ArrowDown' ) ) iy -= 1;
	if ( keysDown.has( 'KeyA' ) || keysDown.has( 'ArrowLeft' ) ) ix -= 1;
	if ( keysDown.has( 'KeyD' ) || keysDown.has( 'ArrowRight' ) ) ix += 1;
	const dir = new THREE.Vector3();
	let want = Math.min( 1, Math.hypot( ix, iy ) );
	if ( want > 0.05 ) {

		const fwd = new THREE.Vector3( - Math.sin( cam.yaw ), 0, - Math.cos( cam.yaw ) ), right = new THREE.Vector3( Math.cos( cam.yaw ), 0, - Math.sin( cam.yaw ) );
		dir.addScaledVector( fwd, iy ).addScaledVector( right, ix ).normalize();

	} else if ( ch.auto ) {

		const R = 2.2, p = ch.pos.clone().setY( 0 );
		const r = p.length() || 1e-3;
		dir.set( - p.z, 0, p.x ).normalize().addScaledVector( p.normalize(), ( R - r ) / R * - 1.5 ).normalize();
		want = 0.85;

	}

	const targetSpeed = want * 1.25;
	ch.speed += ( targetSpeed - ch.speed ) * ( 1 - Math.exp( - dt * 3 ) );
	if ( want > 0.05 ) {

		const th = Math.atan2( dir.x, dir.z );
		let dh = th - ch.heading;
		dh = Math.atan2( Math.sin( dh ), Math.cos( dh ) );
		ch.heading += dh * ( 1 - Math.exp( - dt * 4 ) );

	}

	ch.pos.x += Math.sin( ch.heading ) * ch.speed * dt;
	ch.pos.z += Math.cos( ch.heading ) * ch.speed * dt;
	ch.W += ( ( ch.speed > 0.08 ? 1 : 0 ) - ch.W ) * ( 1 - Math.exp( - dt * 5 ) );
	// kadenca: ~1,35 m po ciklusu (dva koraka) pri normalnom hodu
	ch.phase += ch.speed / 1.35 * dt;

}

function animate( dt ) {

	const A = anim;
	A.t += dt;
	const t = A.t;
	for ( const [ n, q ] of Object.entries( rest ) ) bones[ n ].quaternion.copy( q );
	locomotion( dt );
	root.rotation.y = ch.heading;
	root.position.set( ch.pos.x, 0, ch.pos.z );
	Xh.set( 1, 0, 0 ).applyAxisAngle( Y, ch.heading );
	Zh.set( 0, 0, 1 ).applyAxisAngle( Y, ch.heading );
	const W = ch.W, idle = 1 - W;

	// disanje (~15 udisaja u minuti) i spori pomak težine u mirovanju
	const br = Math.sin( t * 1.6 );
	const sway = ( Math.sin( t * 0.33 ) * 0.6 + Math.sin( t * 0.71 + 1 ) * 0.4 ) * idle;
	worldRot( 'root', Zh, sway * 0.012 );
	worldRot( 'spine05', Zh, - sway * 0.01 );

	// hod
	if ( W > 0.001 ) {

		const cL = ch.phase, cR = ch.phase + 0.5;
		const hL = HIP( cL ), hR = HIP( cR );
		const st = Math.sin( 2 * Math.PI * ( cL - 0.05 ) ); // + lijeva noga nosi težinu
		worldRot( 'root', Y, - 0.09 * ( hL - hR ) * W ); // zdjelica prati nogu naprijed
		worldRot( 'root', Zh, 0.07 * st * W ); // kuk se podiže na strani oslonca
		worldRot( 'root', Xh, 0.03 * W ); // blagi nagib naprijed
		worldRot( 'spine04', Zh, - 0.05 * st * W );
		worldRot( 'spine03', Y, 0.06 * ( hL - hR ) * W );
		worldRot( 'spine01', Y, 0.05 * ( hL - hR ) * W );
		worldRot( 'spine01', Xh, - 0.02 * W );
		for ( const [ s, c, sgn ] of [ [ 'L', cL, 1 ], [ 'R', cR, - 1 ] ] ) {

			worldRot( 'upperleg01' + s, Xh, - HIP( c ) * W );
			worldRot( 'upperleg01' + s, Zh, sgn * 0.03 * W ); // noge malo prema sredini (hod "po liniji")
			worldRot( 'lowerleg01' + s, Xh, KNEE( c ) * W );
			worldRot( 'foot' + s, Xh, - ANKLE( c ) * W );
			// ruke njišu suprotno od noge iste strane
			const arm = HIP( c + 0.5 ) - 0.02;
			worldRot( 'upperarm01' + s, Xh, - ( arm > 0 ? arm * 0.6 : arm * 0.35 ) * W ); // naprijed više nego natrag
			worldRot( 'upperarm01' + s, Zh, sgn * 0.06 * W );
			worldRot( 'lowerarm01' + s, Xh, ( - 0.18 - Math.max( 0, arm ) * 0.5 ) * W );

		}

		root.position.addScaledVector( Xh, 0.025 * st * W ); // bočni pomak prema nozi oslonca

	}

	worldRot( 'spine03', Xh, - br * 0.012 );
	worldRot( 'spine01', Xh, - br * 0.008 );
	for ( const s of [ 'L', 'R' ] ) {

		const x = s === 'L' ? 1 : - 1;
		worldRot( 'clavicle' + s, Zh, br * 0.012 * x );
		worldRot( 'upperarm01' + s, Zh, ( - br * 0.01 + sway * 0.01 ) * x * idle );
		worldRot( 'lowerarm01' + s, Xh, ( - 0.02 - br * 0.01 ) * idle );

	}

	// stopala na podu: spusti/podigni cijelo tijelo tako da niži gležanj bude na visini mirovanja
	root.updateMatrixWorld( true );
	const ankle = Math.min( bones.footL.getWorldPosition( _v ).y, bones.footR.getWorldPosition( _e ).y );
	ch.yOff += ( ( footRestY - ankle ) - ch.yOff ) * ( 1 - Math.exp( - dt * 20 ) );
	root.position.y = ch.yOff;

	// emocija: glatki prijelaz težina izraza
	const E = EMO[ emo.name ];
	const kE = 1 - Math.exp( - dt * 6 );
	for ( const n of new Set( [ ...Object.keys( emo.w ), ...Object.keys( E.f ) ] ) ) emo.w[ n ] = ( emo.w[ n ] || 0 ) + ( ( E.f[ n ] || 0 ) - ( emo.w[ n ] || 0 ) ) * kE;
	emo.pitch += ( ( E.pitch || 0 ) - emo.pitch ) * kE;
	emo.tilt += ( ( E.tilt || 0 ) - emo.tilt ) * kE;
	emo.gazeDown += ( ( E.gazeDown || 0 ) - emo.gazeDown ) * kE;
	emo.laugh += ( ( E.laugh || 0 ) - emo.laugh ) * kE;
	emo.amount += ( ( emo.name === 'mir' ? 0 : 1 ) - emo.amount ) * kE;

	// pogled: glava polako prati kameru (u hodu gleda naprijed), oči brže, uz male sakade
	A.saccAt -= dt;
	if ( A.saccAt < 0 ) {

		A.saccAt = Math.random() < 0.7 ? rnd( 0.4, 1.6 ) : rnd( 2, 4 );
		A.sacc.set( rnd( - 0.03, 0.03 ), rnd( - 0.02, 0.02 ), 0 );
		if ( ! CAPTURE && Math.random() < 0.08 ) A.sacc.set( rnd( - 0.25, 0.25 ), rnd( - 0.12, 0.06 ), 0 ); // pogled na trenutak ustranu

	}

	const eyeP = bones.head.getWorldPosition( new THREE.Vector3() );
	let target = camera.position.clone().add( A.sacc.clone().applyQuaternion( camera.quaternion ).multiplyScalar( camera.position.distanceTo( cam.target ) ) );
	const toCam = target.clone().sub( eyeP ).setY( 0 ).normalize();
	const ahead = eyeP.clone().addScaledVector( Zh, 4 ).setY( eyeP.y - 0.4 );
	// kamera iza leđa ili hod: gleda naprijed
	const camFront = THREE.MathUtils.smoothstep( toCam.dot( Zh ), - 0.1, 0.35 ) * ( 1 - W * 0.85 );
	target = ahead.lerp( target, camFront );
	target.y -= emo.gazeDown * eyeP.distanceTo( target );
	if ( ! A.started ) { A.started = true; A.gaze.copy( target ); A.head.copy( target ); }
	A.gaze.lerp( target, 1 - Math.exp( - dt * 25 ) );
	A.head.lerp( target, 1 - Math.exp( - dt * 2.2 ) );
	lookAt( 'neck01', A.head, 0.25, 0.6 );
	lookAt( 'neck02', A.head, 0.3, 0.6 );
	lookAt( 'head', A.head, 0.6, 0.6 );
	const laughBob = emo.laugh * ( Math.sin( t * 13 ) * 0.5 + 0.5 );
	worldRot( 'neck02', Xh, emo.pitch * 0.5 );
	worldRot( 'head', Xh, emo.pitch * 0.5 - laughBob * 0.05 );
	worldRot( 'head', Zh, Math.sin( t * 0.5 ) * 0.025 + emo.tilt );
	lookAt( 'eyeL', A.gaze, 1, 0.45 );
	lookAt( 'eyeR', A.gaze, 1, 0.45 );
	worldRot( 'spine01', Xh, - laughBob * 0.03 );

	// kapci prate pogled gore/dolje
	bones.head.getWorldQuaternion( _w );
	const up = _v.copy( A.gaze ).sub( bones.head.getWorldPosition( _e ) ).normalize().applyQuaternion( _w.invert() ).y;
	addF( 'eyeLookDownLeft', THREE.MathUtils.clamp( - up * 2, 0, 0.6 ) ); addF( 'eyeLookDownRight', THREE.MathUtils.clamp( - up * 2, 0, 0.6 ) );
	addF( 'eyeLookUpLeft', THREE.MathUtils.clamp( up * 2, 0, 0.4 ) ); addF( 'eyeLookUpRight', THREE.MathUtils.clamp( up * 2, 0, 0.4 ) );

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

	addF( 'eyeBlinkLeft', bl + 0.1 ); addF( 'eyeBlinkRight', bl + 0.1 );

	// raspoloženje u mirovanju: blagi osmijeh koji se mijenja (slabi kad je uključena emocija)
	A.moodAt -= dt;
	if ( A.moodAt < 0 ) { A.moodAt = rnd( 3, 7 ); A.smileGoal = Math.random() < 0.3 ? rnd( 0.45, 0.65 ) : rnd( 0.1, 0.25 ); }
	A.smile += ( A.smileGoal - A.smile ) * ( 1 - Math.exp( - dt * 1.5 ) );
	const sm = A.smile * ( 1 - emo.amount );
	addF( 'mouthSmileLeft', sm ); addF( 'mouthSmileRight', sm * 0.92 );
	addF( 'cheekSquintLeft', sm * 0.35 ); addF( 'cheekSquintRight', sm * 0.3 );
	addF( 'eyeSquintLeft', sm * 0.2 ); addF( 'eyeSquintRight', sm * 0.2 );
	addF( 'browInnerUp', ( 0.08 + Math.max( 0, Math.sin( t * 0.4 ) ) * 0.12 ) * ( 1 - emo.amount ) );
	addF( 'jawOpen', emo.laugh * ( Math.sin( t * 13 ) * 0.5 + 0.5 ) * 0.12 );
	addF( 'mouthClose', 0.0 );
	for ( const [ n, v ] of Object.entries( emo.w ) ) addF( n, v * EMO_GAIN );
	applyFace();

	// svjetlo i sjena prate lik
	key.target.position.set( ch.pos.x, 1.0, ch.pos.z );
	key.position.copy( key.target.position ).add( keyOffset );
	rim.target.position.set( ch.pos.x, 1.4, ch.pos.z );
	rim.position.copy( rim.target.position ).add( rimOffset );
	skinKeyDir.value.copy( keyOffset ).normalize();
	skinRimDir.value.copy( rimOffset ).normalize();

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
$( 'emo' ).classList.remove( 'hidden' );
$( 'dbg' ).textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

const clock = new THREE.Timer();
let fpsT = 0, fpsN = 0;
window.__lik = { faceMask, ch, emo, setEmotion, EMO, hair, fwdLocal, anim, face, animate, bones, rest, THREE, renderer, scene, camera, root, meshes, cam, setView, updateCamera, key, rim };
window.__capture = async ( frames = 1 ) => {

	for ( let i = 0; i < frames; i ++ ) {

		animate( 1 / 30 );
		updateCamera( 1 );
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

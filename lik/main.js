// Lik na otoku: fotorealistični lik (three.js WebGPU + TSL) s mocap animacijama na malom otoku.
import * as THREE from 'three/webgpu';
import {
	pass, mrt, output, normalView, velocity, packNormalToRGB, unpackRGBToNormal, sample, bumpMap, vec3, vec4, float, uniform, uv, mix, smoothstep, texture, mx_noise_float,
	mx_fractal_noise_float, normalize, positionLocal, length, screenUV, max, clamp, hash, time, dot, pow, normalWorld, positionWorld, cameraPosition, luminance
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { buildHair } from './hair.js';
import { buildFaceMask } from './skin.js';
import { prepareSwimsuit, swimsuitNodes } from './swim.js';
import { loadAnims } from './anim.js';
import { createIsland, SUN_DIR, CLEARING } from './island.js';

const params = new URLSearchParams( location.search );
// izbor lika (izbornik ga pamti, ?lik=on|ona ima prednost)
const LIKOVI = {
	ona: { glb: 'assets/ona.glb', h: 1.72, suit: 'bikini', hairCol: { root: [ 0.34, 0.2, 0.08 ], mid: [ 0.5, 0.33, 0.14 ], tip: [ 0.66, 0.48, 0.25 ] }, cardCol: [ 0.5, 0.37, 0.2 ], brow: [ 0.36, 0.25, 0.15 ] },
	on: { glb: 'assets/on.glb', h: 1.83, suit: 'trunks', armSpread: 0.09, heelOff: - 0.004, swingClear: 0.016, minFeet: 0.16, hairCol: { root: [ 0.016, 0.0095, 0.006 ], mid: [ 0.028, 0.017, 0.01 ], tip: [ 0.042, 0.026, 0.015 ], spec: 0.07 }, cardCol: [ 0.03, 0.019, 0.012 ], brow: [ 0.05, 0.032, 0.02 ] },
};
const LIK_ID = LIKOVI[ params.get( 'lik' ) ] ? params.get( 'lik' ) : LIKOVI[ safeGet( 'lik' ) ] ? safeGet( 'lik' ) : 'ona';
const LIK = LIKOVI[ LIK_ID ];
if ( params.has( 'spread' ) ) LIK.legSpread = + params.get( 'spread' ); // za provjere
for ( const k of [ 'heelOff', 'omaxToe', 'minFeet' ] ) if ( params.has( k ) ) LIK[ k ] = + params.get( k ); // za provjere
if ( params.has( 'lag' ) ) { const [ w, r ] = params.get( 'lag' ).split( ',' ).map( Number ); LIK.strideLag = { walk: w, run: r }; }
function safeGet( k ) { try { return localStorage.getItem( k ); } catch ( e ) { return null; } }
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
const camera = new THREE.PerspectiveCamera( 24, innerWidth / innerHeight, 0.05, 900 );
const LITE = params.has( 'lite' ) || /iPhone|iPad|Android/i.test( navigator.userAgent );

setLoad( 0.05, 'Otok, model i animacije…' );
const gl = new GLTFLoader().setMeshoptDecoder( MeshoptDecoder );
let nLoaded = 0;
const tick = () => setLoad( 0.05 + 0.6 * Math.min( 1, ++ nLoaded / 26 ) );
const [ gltf, island, clips ] = await Promise.all( [
	gl.loadAsync( LIK.glb ).then( g => { tick(); return g; } ),
	createIsland( renderer, scene, { onProgress: tick, lite: LITE } ),
	loadAnims( 'assets/anim' )
] );
setLoad( 0.7, 'Pripremam…' );


const root = gltf.scene;
{

	// visina ~1,72 m (ona) / 1,83 m (on); MPFB daje nešto nižu figuru
	const h0 = new THREE.Box3().setFromObject( root ).max.y;
	root.scale.setScalar( LIK.h / h0 );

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
// mocap je prenesen na ženski model. Za drugi model se položaj korijena računa po kadru tako da sredina kukova
// bude tamo gdje je kod ženskog modela, uvećano omjerom duljina nogu (k): p' = k·(p + Q·hipF) − Q·hip, gdje je Q zakret
// korijena u kadru, a hip/hipF sredina zglobova kukova u prostoru kosti korijena (kod modela se razlikuju, pa bi
// samo skaliranje p dalo krivu visinu u pregibu). Brzine hoda se skaliraju s k. Za ženski model k = 1.
{

	const W = n => bones[ n ].getWorldPosition( new THREE.Vector3() );
	const leg = ( W( 'upperleg01L' ).distanceTo( W( 'lowerleg01L' ) ) + W( 'lowerleg01L' ).distanceTo( W( 'footL' ) ) ) / root.scale.x;
	const REF = { leg: 0.82189, hip: new THREE.Vector3( - 0.00015, 0.08661, 0.01986 ) }; // ženski model (ona.glb)
	const k = leg / REF.leg;
	if ( Math.abs( k - 1 ) > 0.002 ) {

		const hip = bones.root.worldToLocal( W( 'upperleg01L' ).add( W( 'upperleg01R' ) ).multiplyScalar( 0.5 ) );
		const q = new THREE.Quaternion(), a = new THREE.Vector3(), b = new THREE.Vector3();
		for ( const c of Object.values( clips ) ) {

			const v = c.tracks.find( t => t.name === 'root.position' ).values, Q = c.tracks.find( t => t.name === 'root.quaternion' ).values;
			for ( let i = 0, j = 0; i < v.length; i += 3, j += 4 ) {

				q.fromArray( Q, j );
				a.copy( REF.hip ).applyQuaternion( q ); b.copy( hip ).applyQuaternion( q );
				v[ i ] *= k; v[ i + 1 ] = k * ( v[ i + 1 ] + a.y ) - b.y; v[ i + 2 ] *= k; // vodoravno samo omjer (zakret zdjelice bi mijenjao brzinu stopala)

			}

			c.userData = { ...c.userData, speed: c.userData.speed * k };

		}

		// visina po kadru: niži gležanj mora biti jednako visoko (× k) kao kod ženskog modela u istom kadru (anim_ref.json),
		// inače stopalo u stajanju lebdi ili u hodu zapinje (omjer bedra i potkoljenice nije isti); razlika se zagladi
		const ref = await fetch( 'assets/anim_ref.json' ).then( r => r.json() ).catch( () => null );
		if ( ref ) {

			const saved = Object.values( bones ).map( b => [ b, b.position.clone(), b.quaternion.clone() ] );
			// zakreti: klipovi su apsolutni lokalni zakreti kostiju ženskog kostura. Kosti drugog modela u mirovanju stoje
			// drukčije (kralježnica do 16°, kukovi i ramena do 10°), pa bi isti lokalni zakreti savili leđa i odveli ruke
			// unatrag. Zato se po kadru računa svjetski zakret kosti ženskog kostura (Wf) i prenese: trup, vrat, glava i
			// ključne kosti zadrže vlastito držanje (Wm = Wf·Wf0⁻¹·Wm0), nadlaktice, podlaktice i bedra smjer kosti (gledaju kamo i
			// kod nje), a potkoljenica i stopalo lokalnu razliku od mirovanja (inače bi preuzeli njezin položaj koljena prema unutra)
			if ( ref.rest ) {

				const order = []; bones.root.traverse( o => { if ( o.isBone ) order.push( o ); } );
				const RF = {}, RM = {}, F0 = {}, M0 = {}, C = {}, PF = {}, PM = {}, G = {}, X = {}, E = {};
				const animated = new Set( Object.values( clips )[ 0 ].tracks.map( t => t.name.split( '.' )[ 0 ] ) );
				// smjer uda: od zgloba do sljedećeg animiranog zgloba (bedro ima dvije kosti; druga je kod njega drukčije nagnuta)
				const chordEnd = bn => { let c = bn; do { c = c.children.find( o => o.isBone ); } while ( c && ! animated.has( c.name ) ); return c; };
				const Yv = new THREE.Vector3( 0, 1, 0 ), a = new THREE.Vector3(), b = new THREE.Vector3(), S = new THREE.Quaternion();
				// položaj potomka u mirovanju (potomci još nisu obrađeni u petlji): od roditelja niz lanac
				const wpos = ( e, P, W0, R, male ) => {

					const ch = []; for ( let c = e; ! P[ c.name ]; c = c.parent ) ch.unshift( c );
					const p = P[ ch[ 0 ].parent.name ].clone(), q = W0[ ch[ 0 ].parent.name ].clone();
					for ( const c of ch ) {

						const t = male ? c.position.clone() : new THREE.Vector3().fromArray( ref.restT[ c.name ] );
						p.add( t.applyQuaternion( q ) );
						q.multiply( male ? c.quaternion : ( ref.rest[ c.name ] ? new THREE.Quaternion().fromArray( ref.rest[ c.name ] ) : c.quaternion ) );

					}

					return p;

				};
				for ( const bn of order ) {

					const n = bn.name, pn = bn.parent.isBone ? bn.parent.name : null;
					RF[ n ] = ref.rest[ n ] ? new THREE.Quaternion().fromArray( ref.rest[ n ] ) : bn.quaternion.clone();
					RM[ n ] = bn.quaternion.clone();
					F0[ n ] = pn ? F0[ pn ].clone().multiply( RF[ n ] ) : RF[ n ].clone();
					M0[ n ] = pn ? M0[ pn ].clone().multiply( RM[ n ] ) : RM[ n ].clone();
					const tf = ref.restT?.[ n ] ? new THREE.Vector3().fromArray( ref.restT[ n ] ) : bn.position.clone();
					PF[ n ] = pn ? tf.applyQuaternion( F0[ pn ] ).add( PF[ pn ] ) : new THREE.Vector3();
					PM[ n ] = pn ? bn.position.clone().applyQuaternion( M0[ pn ] ).add( PM[ pn ] ) : new THREE.Vector3();
					if ( n === 'root' ) C[ n ] = new THREE.Quaternion();
					else if ( /^(lowerleg|foot|toe)/.test( n ) ) {

						C[ n ] = null; // lokalno: koljeno i stopalo savijaju se kao kod nje, ali iz vlastitog oblika noge
						// potkoljenica: muška u mirovanju stoji ~7° prema van u odnosu na bedro, pa bi stopala stajala
						// dvostruko šire od kukova. Stalni zakret X (u kosti) poravna joj smjer s njezinim u mirovanju
						const e = /^lowerleg01/.test( n ) && ref.restT && chordEnd( bn );
						if ( e ) {

							const g = G[ pn ].clone().multiply( RM[ n ] ), gi = g.clone().invert();
							a.copy( wpos( e, PM, M0, RM, true ) ).sub( PM[ n ] ).applyQuaternion( M0[ n ].clone().invert() ).applyQuaternion( g ).normalize();
							b.copy( wpos( e, PF, F0, RF, false ) ).sub( PF[ n ] ).normalize();
							X[ n ] = gi.multiply( S.setFromUnitVectors( a, b ) ).multiply( g );

						}

					}
					else if ( /^(spine|neck|head|clavicle)/.test( n ) ) C[ n ] = F0[ n ].clone().invert().multiply( M0[ n ] );
					else {

						const e = ref.restT && chordEnd( bn );
						if ( e ) { a.copy( wpos( e, PM, M0, RM, true ) ).sub( PM[ n ] ).normalize(); b.copy( wpos( e, PF, F0, RF, false ) ).sub( PF[ n ] ).normalize(); }
						else { a.copy( Yv ).applyQuaternion( M0[ n ] ); b.copy( Yv ).applyQuaternion( F0[ n ] ); }
						C[ n ] = F0[ n ].clone().invert().multiply( S.setFromUnitVectors( a, b ) ).multiply( M0[ n ] );

					}

					G[ n ] = C[ n ] && animated.has( n ) ? F0[ n ].clone().multiply( C[ n ] ) : ( pn ? G[ pn ].clone() : new THREE.Quaternion() ).multiply( RM[ n ] );
					if ( X[ n ] ) G[ n ].multiply( X[ n ] );
					// dodatni zakret koji kost nasljeđuje od X pretka (u vlastitom okviru); neanimirane kosti ga samo prenose
					if ( ! animated.has( n ) && pn && E[ pn ] ) E[ n ] = RM[ n ].clone().invert().multiply( E[ pn ] ).multiply( RM[ n ] );
					else if ( X[ n ] ) E[ n ] = X[ n ];

				}

				const Wf = {}, Wm = {}, ql = new THREE.Quaternion(), qi = new THREE.Quaternion(), _xi = new THREE.Quaternion();
				for ( const c of Object.values( clips ) ) {

					const T = {};
					for ( const t of c.tracks ) if ( t.name.endsWith( '.quaternion' ) ) T[ t.name.slice( 0, - 11 ) ] = t.values;
					const M = T.root.length / 4;
					for ( let i = 0; i < M; i ++ ) {

						for ( const bn of order ) {

							const n = bn.name, pn = bn.parent.isBone ? bn.parent.name : null, v = T[ n ];
							ql.copy( v ? ql.fromArray( v, i * 4 ) : RF[ n ] );
							Wf[ n ] = ( Wf[ n ] || new THREE.Quaternion() ).copy( pn ? Wf[ pn ] : qi.identity() ).multiply( ql );
							if ( v ) {

								if ( C[ n ] ) {

									Wm[ n ] = ( Wm[ n ] || new THREE.Quaternion() ).copy( Wf[ n ] ).multiply( C[ n ] );
									qi.copy( pn ? Wm[ pn ] : qi.identity() ).invert().multiply( Wm[ n ] ).normalize().toArray( v, i * 4 );

								} else {

									qi.copy( RF[ n ] ).invert().premultiply( RM[ n ] ).multiply( ql ); // RM·RF⁻¹·q
									if ( E[ pn ] ) qi.premultiply( _xi.copy( E[ pn ] ).invert() ); // dijete zadrži dosadašnji svjetski zakret
									if ( X[ n ] ) qi.multiply( X[ n ] );
									qi.normalize().toArray( v, i * 4 );
									Wm[ n ] = ( Wm[ n ] || new THREE.Quaternion() ).copy( Wm[ pn ] ).multiply( qi );

								}

							} else Wm[ n ] = ( Wm[ n ] || new THREE.Quaternion() ).copy( pn ? Wm[ pn ] : qi.identity() ).multiply( RM[ n ] );

						}

					}

				}

			}

			// hod i trčanje: manje njihanja kukovima (bočni pomak i zakret zdjelice) – ženski stil hoda
			for ( const n of [ 'walk', 'run' ] ) {

				const c = clips[ n ], Q = c.tracks.find( t => t.name === 'root.quaternion' ).values, P = c.tracks.find( t => t.name === 'root.position' ).values;
				const m = new THREE.Quaternion( 0, 0, 0, 0 ), q = new THREE.Quaternion(), q0 = new THREE.Quaternion().fromArray( Q, 0 ), I = new THREE.Quaternion();
				let mx = 0;
				for ( let i = 0; i < Q.length / 4; i ++ ) { q.fromArray( Q, i * 4 ); const sg = q.dot( q0 ) < 0 ? - 1 : 1; m.x += q.x * sg; m.y += q.y * sg; m.z += q.z * sg; m.w += q.w * sg; mx += P[ i * 3 ]; }
				m.normalize(); mx /= Q.length / 4;
				const mi = m.clone().invert();
				for ( let i = 0; i < Q.length / 4; i ++ ) {

					q.fromArray( Q, i * 4 ).premultiply( mi );
					I.identity().slerp( q, 0.65 ).premultiply( m ).toArray( Q, i * 4 );
					P[ i * 3 ] = mx + ( P[ i * 3 ] - mx ) * 0.6;

				}

			}

			const y0 = W( 'footL' ).y, fL = bones.footL, fR = bones.footR, p = new THREE.Vector3();
			for ( const [ n, c ] of Object.entries( clips ) ) {

				const R = ref.clips[ n ], N = c.userData.frames;
				if ( ! R || R.length !== N ) continue;
				const mx = new THREE.AnimationMixer( root ), ac = mx.clipAction( c ), d = new Float32Array( N );
				ac.play();
				for ( let i = 0; i < N; i ++ ) {

					mx.setTime( i / 30 );
					fL.updateWorldMatrix( true, false ); fR.updateWorldMatrix( true, false );
					const low = Math.min( p.setFromMatrixPosition( fL.matrixWorld ).y, p.setFromMatrixPosition( fR.matrixWorld ).y ) - y0;
					d[ i ] = k * R[ i ] / 10000 - low / root.scale.x;

				}

				ac.stop(); mx.uncacheRoot( root );
				const v = c.tracks.find( t => t.name === 'root.position' ).values, loop = c.userData.loop;
				for ( let i = 0; i < v.length / 3; i ++ ) {

					let sum = 0, w = 0;
					for ( let o = - 3; o <= 3; o ++ ) { let j = i + o; if ( loop ) j = ( ( j % N ) + N ) % N; else if ( j < 0 || j >= N ) continue; const g = 4 - Math.abs( o ); sum += d[ j ] * g; w += g; }
					v[ i * 3 + 1 ] += sum / w;

				}

			}

			// brzina hoda i trčanja: stopalo u osloncu mora mirovati, pa se brzina mjeri iz njegova pomaka unatrag
			// (medijan po kadrovima dodira) i usporedi s istom mjerom na ženskom modelu (STANCE)
			const STANCE = { walk: 1.17295, run: 2.53339 }, q = new THREE.Vector3();
			for ( const n of [ 'walk', 'run' ] ) {

				const c = clips[ n ], N = c.userData.frames, mx = new THREE.AnimationMixer( root ), ac = mx.clipAction( c ), P = [], dz = [];
				ac.play();
				for ( let i = 0; i <= N; i ++ ) {

					mx.setTime( i / 30 );
					fL.updateWorldMatrix( true, false ); fR.updateWorldMatrix( true, false );
					P.push( [ p.setFromMatrixPosition( fL.matrixWorld ).clone(), q.setFromMatrixPosition( fR.matrixWorld ).clone() ] );

				}

				ac.stop(); mx.uncacheRoot( root );
				for ( let i = 0; i < N; i ++ ) {

					const s = P[ i ][ 0 ].y < P[ i ][ 1 ].y ? 0 : 1;
					if ( P[ i ][ s ].y < y0 + 0.01 && P[ i + 1 ][ s ].y < y0 + 0.01 ) dz.push( - ( P[ i + 1 ][ s ].z - P[ i ][ s ].z ) * 30 / root.scale.x );

				}

				dz.sort( ( a, b ) => a - b );
				if ( dz.length > 4 ) c.userData = { ...c.userData, speed: c.userData.speed / k * dz[ dz.length >> 1 ] / STANCE[ n ] * ( LIK.strideLag?.[ n ] ?? 1 ) };

			}

			for ( const [ b, pp, q ] of saved ) { b.position.copy( pp ); b.quaternion.copy( q ); }
			root.updateMatrixWorld( true );

		}

	}

}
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
		// prsti skupljeni (u modelu su rašireni): kažiprst, prstenjak i mali prst se 75 % približe srednjem,
		// palac se primakne kažiprstu
		const P = n => bones[ n + s ].getWorldPosition( new THREE.Vector3() );
		const hand = P( 'finger3-1' ).sub( P( 'wrist' ) ).normalize(), nrm = new THREE.Vector3().crossVectors( across, hand ).normalize();
		const flat = v => v.addScaledVector( nrm, - v.dot( nrm ) ).normalize();
		const d3 = flat( P( 'finger3-2' ).sub( P( 'finger3-1' ) ) );
		for ( const f of [ 2, 4, 5 ] ) {

			const df = flat( P( `finger${ f }-2` ).sub( P( `finger${ f }-1` ) ) );
			const a = Math.atan2( new THREE.Vector3().crossVectors( df, d3 ).dot( nrm ), df.dot( d3 ) );
			rotW( bones[ `finger${ f }-1${ s }` ], nrm, a * ( f === 5 ? 0.65 : 0.75 ) );

		}

		{

			const dt = P( 'finger1-2' ).sub( P( 'finger1-1' ) ).normalize(), di = P( 'finger2-2' ).sub( P( 'finger2-1' ) ).normalize();
			rotW( bones[ 'finger1-1' + s ], new THREE.Vector3().crossVectors( dt, di ).normalize(), dt.angleTo( di ) * 0.55 );

		}

		for ( const [ f, k ] of [ [ 2, 0.8 ], [ 3, 0.9 ], [ 4, 1.0 ], [ 5, 1.15 ] ] ) {

			// opuštena šaka: najviše savijena u zglobu uz dlan, vrhovi gotovo ravni (inače izgleda kao kandža)
			rotW( bones[ `finger${ f }-1${ s }` ], across, sign * 0.36 * k );
			rotW( bones[ `finger${ f }-2${ s }` ], across, sign * 0.34 * k );
			rotW( bones[ `finger${ f }-3${ s }` ], across, sign * 0.12 * k );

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
prepareSwimsuit( meshes.Human, root, clips.idle, LIK.suit );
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
		let alb = texture( src.map ).rgb.mul( vec3( 1.0, 0.91, 0.84 ) );
		alb = mix( alb, alb.mul( vec3( 1.05, 0.82, 0.8 ) ), blood.mul( 0.6 ) );
		alb = alb.mul( mix( vec3( 1.02, 0.97, 0.96 ), vec3( 0.97, 1.0, 1.01 ), mottle ) );
		alb = mix( alb, alb.mul( vec3( 1.05, 0.86, 0.86 ) ), lips.mul( 0.5 ) );
		// kupaći kostim: tamnoplava elastična tkanina (pletivo iz šuma) s tankim bijelim obrubom
		const suit = swimsuitNodes( LIK.suit ), S = suit.mask;
		const knit = mx_noise_float( vec3( uv().mul( 1400 ), 9 ) ).mul( 0.5 ).add( 0.5 );
		const fabric = mix( vec3( 0.014, 0.05, 0.11 ), vec3( 0.8, 0.8, 0.78 ), suit.trim ).mul( knit.mul( 0.16 ).add( 0.92 ) );
		m.colorNode = mix( alb, fabric, S );
		// hrapavost: pore + T-zona sjajnija + vlažne usne
		const p = uv().mul( 520 );
		const pore = mx_noise_float( vec3( p, 0 ) ).mul( 0.5 ).add( 0.5 );
		m.roughnessNode = mix( float( 0.52 ).add( pore.mul( 0.14 ) ).add( mx_noise_float( vec3( uv().mul( 40 ), 1 ) ).mul( 0.05 ) ).sub( oily.mul( 0.12 ) ).sub( lips.mul( 0.3 ) ), float( 0.68 ), S );
		m.specularIntensityNode = mix( float( 0.5 ).add( lips.mul( 0.4 ) ).add( oily.mul( 0.15 ) ), float( 0.3 ), S );
		m.sheenNode = mix( vec3( 0.9, 0.72, 0.66 ).mul( 0.18 ), vec3( 0.3, 0.42, 0.6 ).mul( 0.25 ), S );
		// mikroreljef: pore i fine bore (bump iz šuma), usne glatke
		const fine = mx_noise_float( vec3( uv().mul( 1100 ), 3 ) ).mul( 0.3 ).add( pore.mul( 0.7 ) );
		m.normalNode = bumpMap( mix( fine.mul( lips.oneMinus() ), knit.mul( 0.35 ), S ), float( SKIN_BUMP ) );
		// raspršenje svjetla ispod kože (aproksimacija): crvenkasto svjetlo "omota" preko granice svjetla i sjene,
		// a tanka mjesta (uši, nosnice) propuštaju kontra svjetlo
		const NdL = dot( normalWorld, skinKeyDir );
		const wrap = max( float( 0 ), NdL.add( 0.55 ).div( 1.55 ) ).sub( max( float( 0 ), NdL ) );
		const V = normalize( cameraPosition.sub( positionWorld ) );
		const back = pow( max( float( 0 ), dot( V, skinRimDir.negate() ) ), 4 ).mul( blood );
		m.emissiveNode = alb.mul( vec3( 1.0, 0.32, 0.18 ) ).mul( wrap.mul( skinKeyCol ).mul( 0.35 ).add( back.mul( skinRimCol ).mul( 0.5 ) ) ).mul( S.oneMinus() ).add( fabric.mul( S ).mul( 0.9 ) ); // tkanina: rasipanje svjetla posvjetljuje sjene u pregibima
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
		m.colorNode = lash ? vec3( 0.035, 0.025, 0.02 ) : vec3( ...LIK.brow ).mul( texture( src.map ).r.mul( 2.5 ).add( 0.55 ) );
		m.opacityNode = texture( src.map ).a.mul( lash ? 1.2 : 0.85 );
		o.material = m;
		o.castShadow = false;

	} else if ( /long01|ponytail|hair|bob|short0/.test( n ) ) {

		// kartice kose ostaju kao tamni "podsloj" ispod vlasi (da se ne vidi tjeme) i bacaju sjenu
		const m = physical( src, { roughness: 0.6, alphaHash: true, side: THREE.DoubleSide, specularIntensity: 0.15 } );
		m.colorNode = vec3( ...LIK.cardCol ).mul( texture( src.map ).rgb.dot( vec3( 0.3, 0.55, 0.15 ) ).mul( 1.6 ) );
		m.opacityNode = texture( src.map ).a;
		o.material = m;

	} else if ( n.includes( 'dress' ) ) {

		// haljina: tamnoplava tkanina, nabori iz svjetline izvorne teksture, baršunasti sjaj
		const m = physical( src, { roughness: 0.75, sheen: 0.55, sheenRoughness: 0.4, sheenColor: new THREE.Color( 0.22, 0.27, 0.4 ) } );
		const lum = luminance( texture( src.map ).rgb );
		m.colorNode = vec3( 0.045, 0.06, 0.12 ).mul( lum.mul( 0.9 ).add( 0.85 ) ); // nabori iz teksture samo blago (pečeni za drugi oblik tijela)
		m.normalNode = bumpMap( mx_noise_float( vec3( uv().mul( 900 ), 2 ) ), float( 0.15 ) );
		o.material = m;

	} else if ( n.includes( 'casualsuit' ) ) {

		// bijela pamučna majica + traperice (jedan mesh): dio se prepozna po boji teksture (traper je plav)
		const m = physical( src, { roughness: 0.88, sheenRoughness: 0.6 } );
		const tex = texture( src.map ).rgb;
		const tee = smoothstep( 0.1, 0.03, tex.b.sub( tex.r ) );
		m.colorNode = mix( tex.mul( vec3( 0.95, 1.0, 1.06 ) ), tex.mul( vec3( 0.86, 0.85, 0.83 ) ), tee );
		m.sheenNode = mix( vec3( 0.12, 0.15, 0.22 ), vec3( 0.32, 0.32, 0.33 ), tee );
		m.roughnessNode = mix( float( 0.92 ), float( 0.85 ), tee );
		o.material = m;

	} else if ( n.includes( 'shoes' ) ) {

		o.material = physical( src, { roughness: 0.55, specularIntensity: 0.4 } );

	} else if ( n.includes( 'teeth' ) || n.includes( 'tongue' ) ) {

		const m = physical( src, { roughness: 0.3, specularIntensity: 0.5 } );
		// zubi: svjetliji i topliji (izvorna tekstura je siva); jezik ostaje kakav jest
		if ( n.includes( 'teeth' ) ) m.colorNode = vec4( texture( src.map ).rgb.mul( vec3( 1.35, 1.28, 1.15 ) ).min( vec3( 0.92, 0.88, 0.8 ) ), 1 );
		o.material = m;

	} else {

		o.material = physical( src, { roughness: 0.6 } );

	}

}

// --- svjetla: sunce (sjena prati lik) + slabo hladno punjenje s neba sa suprotne strane (za kosu i kožu)
const key = island.sun;
const rim = new THREE.DirectionalLight( 0xbcd3ff, 0.5 );
scene.add( rim, rim.target );
const rimOffset = new THREE.Vector3( - SUN_DIR.x, 0.45, - SUN_DIR.z ).normalize().multiplyScalar( 5 );
skinKeyCol.value.copy( island.sunColor ).multiplyScalar( key.intensity );
skinRimCol.value.set( 0.7, 0.82, 1 ).multiplyScalar( 0.9 );

// --- kosa iz pramenova
const hairN = params.has( 'hair' ) ? + params.get( 'hair' ) : 30000;
const hairCards = Object.values( meshes ).find( o => /long01|ponytail|hair|bob|short0/i.test( o.name ) );
const hair = hairN > 0 ? buildHair( hairCards, { count: hairN, seg: 12, light: { key, rim }, colors: LIK.hairCol } ) : null;
if ( hair ) {

	hair.keyCol.value.copy( island.sunColor ).multiplyScalar( key.intensity * 0.6 );
	hair.rimCol.value.set( 0.6, 0.72, 0.95 ).multiplyScalar( 0.9 );
	hair.ambient.value.set( 0.2, 0.22, 0.26 );

}

if ( params.get( 'no' )?.includes( 'cards' ) ) hairCards.visible = false;

// --- lik i kretanje
const ch = { focus: new THREE.Vector3( CLEARING.x, 0, CLEARING.z ), pos: new THREE.Vector3( CLEARING.x, 0, CLEARING.z ), y: 0, heading: 0, speed: 0, turn: 0, input: new THREE.Vector2(), auto: false, run: false, wp: 0, follow: false };
ch.y = island.groundAt( ch.pos.x, ch.pos.z );
const keysDown = new Set();
addEventListener( 'keydown', e => keysDown.add( e.code ) );
addEventListener( 'keyup', e => keysDown.delete( e.code ) );

// --- kamera iz trećeg lica (prati lik, ne ulazi u tlo)
const eyeY = bones.eyeL.getWorldPosition( new THREE.Vector3() ).y;
const VIEWS = { face: { t: [ 0, eyeY - 0.01, 0.05 ], d: 0.85, k: 1 }, half: { t: [ 0, eyeY - 0.28, 0 ], d: 2.7, k: 0.6 }, full: { t: [ 0, 0.95, 0 ], d: 5.8 }, far: { t: [ 0, 1.1, 0 ], d: 11 } };
const cam = { yaw: 0.25, pitch: 0.03, dist: VIEWS.face.d, target: new THREE.Vector3( ...VIEWS.face.t ), goal: { dist: VIEWS.face.d, target: new THREE.Vector3( ...VIEWS.face.t ), k: 1 }, touchT: 0, k: 1 };
const eyeMid = new THREE.Vector3(); // oči: u mirovanju modela / trenutno (zaglađeno)
const _ct = new THREE.Vector3();
function updateCamera( k = 1 ) {

	hair?.update( camera, renderer.domElement.height );
	cam.dist += ( cam.goal.dist - cam.dist ) * k;
	_ct.copy( cam.goal.target ).add( ch.focus ); _ct.y += ch.y;
	// bliski pogledi prate oči (mocap poza pomiče glavu u odnosu na model u mirovanju)
	cam.k += ( cam.goal.k - cam.k ) * k;
	if ( eyeMid.lengthSq() > 0 ) {

		_ct.x += ( eyeMid.x - ch.focus.x ) * cam.k;
		_ct.z += ( eyeMid.z - ch.focus.z ) * cam.k;
		_ct.y += ( eyeMid.y - eyeY - ch.y ) * cam.k;

	}
	cam.target.lerp( _ct, k );
	const cp = Math.cos( cam.pitch );
	camera.position.set( cam.target.x + Math.sin( cam.yaw ) * cp * cam.dist, cam.target.y + Math.sin( cam.pitch ) * cam.dist, cam.target.z + Math.cos( cam.yaw ) * cp * cam.dist );
	const g = island.groundAt( camera.position.x, camera.position.z ) + 0.25;
	if ( camera.position.y < g ) camera.position.y = g;
	camera.lookAt( cam.target );

}

function setView( v ) {

	cam.goal.dist = VIEWS[ v ].d;
	cam.goal.k = VIEWS[ v ].k || 0;
	cam.goal.target.set( ...VIEWS[ v ].t );
	for ( const [ id, name ] of [ [ 'vFace', 'face' ], [ 'vHalf', 'half' ], [ 'vFull', 'full' ], [ 'vFar', 'far' ] ] ) $( id ).classList.toggle( 'on', name === v );

}

$( 'vFace' ).onclick = () => setView( 'face' );
$( 'vHalf' ).onclick = () => setView( 'half' );
$( 'vFull' ).onclick = () => setView( 'full' );
$( 'vFar' ).onclick = () => setView( 'far' );

// izbornik: pogledi, način kretanja, pokreti (mocap), izrazi lica
const menu = $( 'menu' ), menuBtn = $( 'menuBtn' );
const openMenu = o => { menu.classList.toggle( 'closed', ! o ); menuBtn.classList.toggle( 'open', o ); };
menuBtn.onclick = e => { e.stopPropagation(); openMenu( menu.classList.contains( 'closed' ) ); };
document.querySelectorAll( '#emo button' ).forEach( b => b.onclick = () => setEmotion( b.dataset.e ) );
document.querySelectorAll( '#act button' ).forEach( b => b.onclick = () => { startEmote( b.dataset.a ); openMenu( false ); } );
// način kretanja: upravljanje joystickom (zadano) ili samostalna šetnja; kamera u oba slučaja ide iza leđa
function setMode( auto ) {

	ch.auto = auto; ch.follow = true;
	$( 'vAuto' ).classList.toggle( 'on', auto );
	$( 'vWalk' ).classList.toggle( 'on', ! auto );
	$( 'joy' ).classList.toggle( 'hidden', auto );
	if ( cam.goal.dist < 2 ) setView( 'full' );

}

// izbor lika: zapamti i učitaj stranicu iznova s drugim likom (sve se priprema iz modela pri učitavanju)
document.querySelectorAll( '#lik button' ).forEach( b => {

	b.classList.toggle( 'on', b.dataset.l === LIK_ID );
	b.onclick = () => {

		if ( b.dataset.l === LIK_ID ) { openMenu( false ); return; }
		try { localStorage.setItem( 'lik', b.dataset.l ); } catch ( e ) { /* privatni način: samo URL */ }
		const q = new URLSearchParams( location.search ); q.set( 'lik', b.dataset.l );
		location.search = q.toString();

	};

} );
// tekstovi u muškom rodu
if ( LIK_ID === 'on' ) {

	$( 'vAuto' ).textContent = '🚶‍♂️ Sam šeta';
	const T = { bow: '🙇‍♂️ Naklon', dance: '🕺 Pleši' };
	document.querySelectorAll( '#act button' ).forEach( b => { if ( T[ b.dataset.a ] ) b.textContent = T[ b.dataset.a ]; } );

}

$( 'vWalk' ).onclick = () => { setMode( false ); openMenu( false ); };
$( 'vAuto' ).onclick = () => { setMode( true ); openMenu( false ); };

{

	const joy = $( 'joy' ), knob = $( 'joyK' );
	let id = null;
	const move = e => {

		const r = joy.getBoundingClientRect();
		let x = ( e.clientX - r.left - r.width / 2 ) / ( r.width / 2 ), y = ( e.clientY - r.top - r.height / 2 ) / ( r.height / 2 );
		const l = Math.hypot( x, y );
		if ( l > 1 ) { x /= l; y /= l; }
		knob.style.transform = `translate(${ x * 40 }px, ${ y * 40 }px) scale(1.06)`;
		joy.classList.toggle( 'run', l > 0.8 );
		ch.input.set( x, - y );

	};

	joy.addEventListener( 'pointerdown', e => { id = e.pointerId; joy.setPointerCapture( id ); joy.classList.add( 'active' ); openMenu( false ); move( e ); e.stopPropagation(); } );
	joy.addEventListener( 'pointermove', e => { if ( e.pointerId === id ) move( e ); } );
	const end = e => { if ( e.pointerId !== id ) return; id = null; knob.style.transform = ''; joy.classList.remove( 'active', 'run' ); ch.input.set( 0, 0 ); };
	joy.addEventListener( 'pointerup', end );
	joy.addEventListener( 'pointercancel', end );

}

// dodir: povlačenje = okretanje, dva prsta = zum
const pointers = new Map();
let pinch0 = 0;
renderer.domElement.addEventListener( 'pointerdown', e => { openMenu( false ); pointers.set( e.pointerId, [ e.clientX, e.clientY ] ); renderer.domElement.setPointerCapture( e.pointerId ); } );
renderer.domElement.addEventListener( 'pointerup', e => { pointers.delete( e.pointerId ); pinch0 = 0; } );
renderer.domElement.addEventListener( 'pointercancel', e => { pointers.delete( e.pointerId ); pinch0 = 0; } );
renderer.domElement.addEventListener( 'pointermove', e => {

	if ( ! pointers.has( e.pointerId ) ) return;
	const [ x0, y0 ] = pointers.get( e.pointerId );
	pointers.set( e.pointerId, [ e.clientX, e.clientY ] );
	cam.touchT = 2;
	if ( pointers.size === 1 ) {

		cam.yaw -= ( e.clientX - x0 ) * 0.006;
		cam.pitch = THREE.MathUtils.clamp( cam.pitch + ( e.clientY - y0 ) * 0.004, - 0.45, 1.1 );

	} else if ( pointers.size === 2 ) {

		const [ a, b ] = [ ...pointers.values() ];
		const d = Math.hypot( a[ 0 ] - b[ 0 ], a[ 1 ] - b[ 1 ] );
		if ( pinch0 ) cam.goal.dist = THREE.MathUtils.clamp( cam.goal.dist * pinch0 / d, 0.6, 18 );
		pinch0 = d;

	}

} );
addEventListener( 'wheel', e => { cam.goal.dist = THREE.MathUtils.clamp( cam.goal.dist * Math.exp( e.deltaY * 0.001 ), 0.6, 18 ); } );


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

// --- mocap animacije: miješanje stajanja, hoda i trčanja po brzini (s usklađenom fazom koraka) + jednokratni pokreti
// three.js mixer upisuje vrijednost u kost samo ako se promijenila od prošlog kadra. Ovdje se kosti svaki kadar
// vraćaju u mirovanje (pa se na mocap dodaju disanje, pogled, IK), pa bi nepomične kosti (podlaktice u stajanju)
// svaki drugi kadar ostale u mirovanju i treperile – zato se vrijednost upisuje uvijek
{

	const PM = THREE.PropertyMixer.prototype, apply0 = PM.apply;
	PM.apply = function ( accuIndex ) {

		apply0.call( this, accuIndex );
		this.binding.setValue( this.buffer, accuIndex * this.valueSize + this.valueSize );

	};

}
const mixer = new THREE.AnimationMixer( root );
const KS = root.scale.x;
const act = {};
for ( const [ n, c ] of Object.entries( clips ) ) {

	const a = mixer.clipAction( c );
	if ( ! c.userData.loop ) { a.setLoop( THREE.LoopOnce ); a.clampWhenFinished = true; }
	act[ n ] = a;

}

const V_WALK = clips.walk.userData.speed * KS, V_RUN = clips.run.userData.speed * KS;
for ( const n of [ 'idle', 'walk', 'run' ] ) { act[ n ].play(); act[ n ].setEffectiveWeight( 0 ); }
act.walk.timeScale = act.run.timeScale = 0; // vrijeme hoda i trčanja postavlja faza koraka
const focusOff = new THREE.Vector2();
const loco = { phase: 0, idleW: 1, walkW: 0, runW: 0, turnStep: 0 };
const emote = { name: null, w: 0, t: 0, out: false, fix: null };
const _fx = new THREE.Vector3();
function emoteRootAt( clip, time ) {

	const tp = clip.tracks.find( k => k.name === 'root.position' ), tq = clip.tracks.find( k => k.name === 'root.quaternion' );
	const p = new THREE.Vector3().fromArray( tp.createInterpolant().evaluate( time ) );
	const q = new THREE.Quaternion().fromArray( tq.createInterpolant().evaluate( time ) );
	const d = q.multiply( new THREE.Quaternion().fromArray( tq.values, 0 ).invert() );
	return { p, dx: p.x - tp.values[ 0 ], dz: p.z - tp.values[ 2 ], yaw: Math.atan2( Math.sin( 2 * Math.atan2( d.y, d.w ) ), Math.cos( 2 * Math.atan2( d.y, d.w ) ) ) };

}
function startEmote( n ) {

	if ( emote.name && emote.name !== n ) { act[ emote.name ].stop(); act[ emote.name ].paused = false; }
	if ( emote.fix ) emote.w = 0; // prethodni pokret je već predan liku
	emote.name = n; emote.t = 0; emote.out = false; emote.fix = null;
	act[ n ].paused = false;
	if ( ch.auto ) setMode( false );
	act[ n ].reset().play();
	act[ n ].setEffectiveWeight( emote.w );
	document.querySelectorAll( '#act button' ).forEach( b => b.classList.toggle( 'on', b.dataset.a === n ) );

}

// --- kretanje: ulaz → željena brzina i smjer, okretanje ograničene brzine, sudari, granica kopna
const X = new THREE.Vector3( 1, 0, 0 ), Y = new THREE.Vector3( 0, 1, 0 );
const Xh = new THREE.Vector3(), Zh = new THREE.Vector3();
const WP = [];
for ( let i = 0; i < 10; i ++ ) {

	const th = i / 10 * Math.PI * 2 - 1.6;
	let r = 15.5 + 3 * Math.sin( i * 2.3 );
	let x = CLEARING.x * 0.3 + Math.cos( th ) * r, z = Math.sin( th ) * r;
	while ( ! island.walkable( x * 1.08, z * 1.08 ) && r > 4 ) { r -= 0.5; x = Math.cos( th ) * r; z = Math.sin( th ) * r; }
	if ( island.colliders.every( ( [ cx, cz, cr ] ) => Math.hypot( x - cx, z - cz ) > cr + 1.2 ) ) WP.push( new THREE.Vector2( x, z ) );

}

function locomotion( dt ) {

	let ix = ch.input.x, iy = ch.input.y;
	if ( keysDown.has( 'KeyW' ) || keysDown.has( 'ArrowUp' ) ) iy += 1;
	if ( keysDown.has( 'KeyS' ) || keysDown.has( 'ArrowDown' ) ) iy -= 1;
	if ( keysDown.has( 'KeyA' ) || keysDown.has( 'ArrowLeft' ) ) ix -= 1;
	if ( keysDown.has( 'KeyD' ) || keysDown.has( 'ArrowRight' ) ) ix += 1;
	const shift = keysDown.has( 'ShiftLeft' ) || keysDown.has( 'ShiftRight' );
	const dir = new THREE.Vector3();
	let want = Math.min( 1, Math.hypot( ix, iy ) ), target = 0;
	if ( want > 0.08 ) {

		const fwd = new THREE.Vector3( - Math.sin( cam.yaw ), 0, - Math.cos( cam.yaw ) ), right = new THREE.Vector3( Math.cos( cam.yaw ), 0, - Math.sin( cam.yaw ) );
		dir.addScaledVector( fwd, iy ).addScaledVector( right, ix ).normalize();
		// joystick: do 3/4 hod (brzina raste), dalje trčanje; tipkovnica: hod, Shift = trčanje
		const keyb = ch.input.lengthSq() < 0.01;
		target = keyb ? ( shift ? V_RUN : V_WALK ) : want < 0.78 ? THREE.MathUtils.mapLinear( want, 0.08, 0.78, V_WALK * 0.6, V_WALK ) : THREE.MathUtils.mapLinear( want, 0.78, 1, V_WALK, V_RUN );
		if ( emote.name ) emote.out = true;

	} else if ( ch.auto && WP.length ) {

		const p = WP[ ch.wp % WP.length ];
		const dx = p.x - ch.pos.x, dz = p.y - ch.pos.z;
		if ( Math.hypot( dx, dz ) < 1.2 ) ch.wp ++;
		dir.set( dx, 0, dz ).normalize();
		want = 1; target = V_WALK * 0.92;

	}

	if ( emote.name && ! emote.out ) target = 0;
	// ubrzanje/kočenje; okretanje sporije pri većoj brzini
	ch.speed += ( target - ch.speed ) * ( 1 - Math.exp( - dt * ( target > ch.speed ? 2.5 : 4 ) ) );
	if ( ch.speed < 0.01 && target === 0 ) ch.speed = 0;
	let turn = 0;
	if ( want > 0.08 && target > 0 ) {

		const th = Math.atan2( dir.x, dir.z );
		let dh = th - ch.heading;
		dh = Math.atan2( Math.sin( dh ), Math.cos( dh ) );
		const maxRate = THREE.MathUtils.lerp( 3.8, 2.6, Math.min( 1, ch.speed / V_RUN ) );
		turn = THREE.MathUtils.clamp( dh * 5, - maxRate, maxRate );
		// iz mirovanja u obrnuti smjer: najprije se okreni pa kreni
		if ( Math.abs( dh ) > 1.8 && ch.speed < 0.6 ) ch.speed *= 0.9;

	}

	ch.turn += ( turn - ch.turn ) * ( 1 - Math.exp( - dt * 10 ) );
	ch.heading += ch.turn * dt;
	// pomak + granica kopna (klizi uz obalu) + stabla, stijene, grmlje
	const sx = Math.sin( ch.heading ) * ch.speed * dt, sz = Math.cos( ch.heading ) * ch.speed * dt;
	const nx = ch.pos.x + sx, nz = ch.pos.z + sz;
	if ( island.walkable( nx, nz ) ) ch.pos.set( nx, 0, nz );
	else if ( island.walkable( nx, ch.pos.z ) ) ch.pos.x = nx;
	else if ( island.walkable( ch.pos.x, nz ) ) ch.pos.z = nz;
	else ch.speed *= 0.5;
	for ( const [ cx, cz, cr ] of island.colliders ) {

		const dx = ch.pos.x - cx, dz = ch.pos.z - cz, d = Math.hypot( dx, dz ), r = cr + 0.28;
		if ( d < r && d > 1e-4 ) { ch.pos.x = cx + dx / d * r; ch.pos.z = cz + dz / d * r; }

	}

	// faza koraka: hod i trčanje počinju dodirom lijeve pete, pa se faze poklapaju
	const r = THREE.MathUtils.clamp( ( ch.speed - V_WALK ) / ( V_RUN - V_WALK ), 0, 1 );
	const cyc = THREE.MathUtils.lerp( ch.speed / V_WALK / clips.walk.duration, ch.speed / V_RUN / clips.run.duration, r );
	const m = THREE.MathUtils.smoothstep( ch.speed, 0.02, 0.5 );
	// okret u mjestu: koraci u mjestu (hod) dok se tijelo okreće, inače bi klizila kao na ledu
	const ts = THREE.MathUtils.smoothstep( Math.abs( ch.turn ), 0.7, 2.4 ) * ( 1 - m ) * 0.75;
	loco.turnStep += ( ts - loco.turnStep ) * ( 1 - Math.exp( - dt * 6 ) );
	// faza točno prati brzinu (bez klizanja stopala); korak u okretu ima svoj ritam
	loco.phase = ( loco.phase + ( cyc + loco.turnStep * 1.1 ) * dt ) % 1;
	const tsw = Math.min( loco.turnStep, 1 - m );
	loco.walkW = m * ( 1 - r ) + tsw; loco.runW = m * r; loco.idleW = 1 - m - tsw;

}

// noge na neravnom tlu: tijelo se spusti za niže stopalo, više stopalo se podigne (IK dviju kostiju)
const _h = new THREE.Vector3(), _k = new THREE.Vector3(), _ka = new THREE.Vector3(), _t = new THREE.Vector3(), _n = new THREE.Vector3(), _q2 = new THREE.Quaternion();
const footBase = {}, _fkq = new THREE.Quaternion();
function worldRotQ( b, q ) {

	b.parent.getWorldQuaternion( _p );
	b.quaternion.premultiply( _p.clone().invert().multiply( q ).multiply( _p ) );

}

function legIK( s, target ) {

	const hip = bones[ 'upperleg01' + s ], knee = bones[ 'lowerleg01' + s ], foot = bones[ 'foot' + s ];
	hip.getWorldPosition( _h ); knee.getWorldPosition( _k ); foot.getWorldPosition( _ka );
	if ( _ka.distanceToSquared( target ) < 1e-8 ) return;
	foot.getWorldQuaternion( _fkq ); // stopalo zadržava kut u prostoru (IK pomiče samo gležanj)
	_t.copy( target );
	const a = _k.distanceTo( _h ), b = _ka.distanceTo( _k );
	const c = THREE.MathUtils.clamp( _t.distanceTo( _h ), Math.abs( a - b ) + 1e-3, a + b - 1e-3 );
	const KH = _h.clone().sub( _k ), KA = _ka.clone().sub( _k );
	const cur = KH.angleTo( KA ), want = Math.acos( THREE.MathUtils.clamp( ( a * a + b * b - c * c ) / ( 2 * a * b ), - 1, 1 ) );
	_n.crossVectors( KA, KH );
	if ( _n.lengthSq() < 1e-10 ) _n.copy( Xh );
	_n.normalize();
	worldRotQ( knee, _q2.setFromAxisAngle( _n, cur - want ) );
	knee.updateMatrixWorld( true );
	foot.getWorldPosition( _ka );
	_q2.setFromUnitVectors( _ka.sub( _h ).normalize(), _t.clone().sub( _h ).normalize() );
	worldRotQ( hip, _q2 );
	hip.updateMatrixWorld( true );
	foot.parent.getWorldQuaternion( _p );
	foot.quaternion.copy( _p.invert().multiply( _fkq ) );
	foot.updateMatrixWorld( true );

}


const newFoot = () => ( { planted: false, w: 0, pos: new THREE.Vector3(), yaw: 0, prev: new THREE.Vector3(), pv: { on: false, w: 0, kind: '', i: - 1, p: new THREE.Vector3(), o: new THREE.Vector3() } } );
const feet = { L: newFoot(), R: newFoot() };
const _fz = new THREE.Vector3();
const footYaw = q => { _fz.copy( footFwd ).applyQuaternion( q ); return Math.atan2( _fz.x, _fz.z ); };
const _fa = new THREE.Vector3(), _fq = new THREE.Quaternion(), _fq2 = new THREE.Quaternion();
const _pT = new THREE.Vector3(), _pH = new THREE.Vector3(), _fb = new THREE.Vector3(), _hipP = new THREE.Vector3();
const LOCK_OFF = params.get( 'no' )?.includes( 'lock' ), SOLE_OFF = params.get( 'no' )?.includes( 'sole' );
const _ta = new THREE.Vector3(), _tb = new THREE.Vector3(), _tq = new THREE.Quaternion();
function rotToes( s, ang ) {

	bones[ 'toe5-1' + s ].getWorldPosition( _ta ); bones[ 'toe1-1' + s ].getWorldPosition( _tb );
	_ta.sub( _tb ).normalize();
	_tq.setFromAxisAngle( _ta, ang );
	for ( let k = 1; k <= 5; k ++ ) { const b = bones[ `toe${ k }-1${ s }` ]; worldRotQ( b, _tq ); b.updateMatrixWorld( true ); }

}
root.updateMatrixWorld( true );
const footRest = bones.footL.getWorldPosition( new THREE.Vector3() ).y - root.position.y; // visina gležnja u stajanju
const LEGLEN = bones.upperleg01L.getWorldPosition( new THREE.Vector3() ).distanceTo( bones.lowerleg01L.getWorldPosition( new THREE.Vector3() ) ) + bones.lowerleg01L.getWorldPosition( new THREE.Vector3() ).distanceTo( bones.footL.getWorldPosition( new THREE.Vector3() ) );
// smjer gležanj→prsti u lokalnom prostoru kosti stopala (za kut zakreta stopala)
const footFwd = bones[ 'toe3-1L' ].getWorldPosition( new THREE.Vector3() ).sub( bones.footL.getWorldPosition( new THREE.Vector3() ) ).applyQuaternion( bones.footL.getWorldQuaternion( new THREE.Quaternion() ).invert() ).normalize();
// taban: točke na donjoj strani stopala (iz mreže, u mirovanju) – po njima se stopalo stvarno postavlja na tlo
// (kost gležnja ne zna kad prsti ili peta uđu u tlo); prsti se savijaju kad se peta digne
const SOLE = {};
{

	const body = meshes.Human, g = body.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, sb = body.skeleton.bones;
	const v = new THREE.Vector3();
	for ( const s of [ 'L', 'R' ] ) {

		const cand = [];
		for ( let i = 0; i < g.attributes.position.count; i ++ ) {

			let bw = 0, bi = 0;
			for ( let k = 0; k < 4; k ++ ) { const w = sw.getComponent( i, k ); if ( w > bw ) { bw = w; bi = si.getComponent( i, k ); } }
			const n = sb[ bi ].name;
			if ( ! n.endsWith( s ) || ! /^(foot|toe)/.test( n ) ) continue;
			body.getVertexPosition( i, v ).applyMatrix4( body.matrixWorld );
			cand.push( [ i, v.y, v.x, v.z, n.startsWith( 'toe' ) ] );

		}

		const y0 = Math.min( ...cand.map( c => c[ 1 ] ) );
		// donja strana (peta/jastučići do 1,5 cm, prsti do 2,5 cm iznad najniže točke); u svakoj ćeliji od 1 cm
		// ostaje najniža točka
		const cell = new Map();
		for ( const c of cand ) {

			if ( c[ 1 ] > y0 + ( c[ 4 ] ? 0.025 : 0.015 ) ) continue;
			const k = Math.round( c[ 2 ] / 0.01 ) + ',' + Math.round( c[ 3 ] / 0.01 ) + ',' + c[ 4 ];
			const o = cell.get( k );
			if ( ! o || c[ 1 ] < o[ 1 ] ) cell.set( k, c );

		}

		const heel = [], toe = [];
		for ( const c of cell.values() ) ( c[ 4 ] ? toe : heel ).push( c[ 0 ] );
		SOLE[ s ] = { heel, toe, bend: 0 };

	}

	// predznak savijanja prstiju prema gore: os (palac → mali prst) × smjer prsta mora gledati gore
	for ( const s of [ 'L', 'R' ] ) {

		const ax = bones[ 'toe5-1' + s ].getWorldPosition( new THREE.Vector3() ).sub( bones[ 'toe1-1' + s ].getWorldPosition( new THREE.Vector3() ) );
		const d = bones[ 'toe3-3' + s ].getWorldPosition( new THREE.Vector3() ).sub( bones[ 'toe3-1' + s ].getWorldPosition( new THREE.Vector3() ) );
		SOLE[ s ].sign = ax.cross( d ).y > 0 ? 1 : - 1;

	}

}

const _sv = new THREE.Vector3();
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sm = new THREE.Vector3(), _sax = new THREE.Vector3(), _sq1 = new THREE.Quaternion(), _sq2 = new THREE.Quaternion();
function soleLow( s, which, out ) { // kao soleMin, uz položaj te točke u svijetu; vraća [visina, indeks vrha]

	const body = meshes.Human;
	let m = 9, mi = - 1;
	for ( const i of SOLE[ s ][ which ] ) {

		body.getVertexPosition( i, _sv ).applyMatrix4( body.matrixWorld );
		const h = _sv.y - island.groundAt( _sv.x, _sv.z );
		if ( h < m ) { m = h; mi = i; out.copy( _sv ); }

	}

	_sl[ 0 ] = m; _sl[ 1 ] = mi;
	return _sl;

}
const _sl = [ 0, - 1 ];
// točka oko koje se stopalo okreće: prsti – jastučić (os zglobova prstiju, savijanje prstiju je ne pomiče); peta – stalni vrh
function pivotPos( s, pv, out ) {

	if ( pv.kind === 'toe' ) return bones[ 'toe1-1' + s ].getWorldPosition( out ).add( bones[ 'toe5-1' + s ].getWorldPosition( _sv ) ).multiplyScalar( 0.5 );
	return meshes.Human.getVertexPosition( pv.i, out ).applyMatrix4( meshes.Human.matrixWorld );

}
function soleMin( s, which ) { // najniža točka tabana iznad tla (m)

	const body = meshes.Human;
	let m = 9;
	for ( const i of SOLE[ s ][ which ] ) {

		body.getVertexPosition( i, _sv ).applyMatrix4( body.matrixWorld );
		m = Math.min( m, _sv.y - island.groundAt( _sv.x, _sv.z ) );

	}

	return m;

}
// ruke i tijelo: šaka ne smije ući u bedro ni u trup (mocap glumica je drukčije građe, a ruke vise uz tijelo).
// Dio tijela = os između dviju kostiju s polumjerom ovisnim o visini i smjeru oko osi (iz mreže, 99. percentil);
// ako točka šake uđe u njega, nadlaktica se zakrene u ramenu toliko da šaka izađe (radi za sve animacije)
const PARTS = [
	{ s: 'L', a: 'upperleg01L', b: 'lowerleg01L', t0: - 0.4, t1: 1.1, grp: n => n.startsWith( 'upperleg' ) && n.endsWith( 'L' ) },
	{ s: 'R', a: 'upperleg01R', b: 'lowerleg01R', t0: - 0.4, t1: 1.1, grp: n => n.startsWith( 'upperleg' ) && n.endsWith( 'R' ) },
	{ s: '', a: 'spine04', b: 'spine01', t0: - 0.35, t1: 1.3, grp: n => /^(spine|breast|pelvis)/.test( n ) },
];
{

	const body = meshes.Human, g = body.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, sb = body.skeleton.bones;
	const v = new THREE.Vector3(), h = new THREE.Vector3(), k = new THREE.Vector3(), q = new THREE.Quaternion(), d = new THREE.Vector3();
	const dom = [];
	for ( let i = 0; i < g.attributes.position.count; i ++ ) {

		let bw = 0, bi = 0;
		for ( let j = 0; j < 4; j ++ ) { const w = sw.getComponent( i, j ); if ( w > bw ) { bw = w; bi = si.getComponent( i, j ); } }
		dom.push( sb[ bi ].name );

	}

	for ( const P of PARTS ) {

		const A = bones[ P.a ];
		A.getWorldPosition( h ); bones[ P.b ].getWorldPosition( k ); A.getWorldQuaternion( q ).invert();
		const ax = k.clone().sub( h ), len = ax.length(); ax.normalize();
		const NB = 16, NS = 12, bins = Array.from( { length: NB * NS }, () => [] );
		for ( let i = 0; i < dom.length; i ++ ) {

			if ( ! P.grp( dom[ i ] ) ) continue;
			body.getVertexPosition( i, v ).applyMatrix4( body.matrixWorld );
			const t = v.clone().sub( h ).dot( ax ) / len;
			d.copy( v ).sub( h ).addScaledVector( ax, - t * len );
			const r = d.length(); d.applyQuaternion( q );
			const tb = Math.floor( ( t - P.t0 ) / ( P.t1 - P.t0 ) * NB ), sc = ( Math.floor( ( Math.atan2( d.z, d.x ) + Math.PI ) / ( 2 * Math.PI ) * NS ) ) % NS;
			if ( tb >= 0 && tb < NB ) bins[ tb * NS + sc ].push( r );

		}

		const R = bins.map( b => { if ( ! b.length ) return 0; b.sort( ( x, y ) => x - y ); return b[ Math.min( b.length - 1, Math.floor( b.length * 0.99 ) ) ]; } );
		for ( let it = 0; it < 4; it ++ ) for ( let tb = 0; tb < NB; tb ++ ) for ( let sc = 0; sc < NS; sc ++ ) if ( ! R[ tb * NS + sc ] ) R[ tb * NS + sc ] = R[ Math.max( 0, tb - 1 ) * NS + sc ] || R[ Math.min( NB - 1, tb + 1 ) * NS + sc ] || 0;
		Object.assign( P, { R, NB, NS } );

	}

}

// točke šake s polumjerom (m)
// (točke šake s polumjerom u m; 'lowerarm01>wrist@0.5' = točka na pola podlaktice)
const HANDPTS = [ [ 'wrist', 0.026 ], [ 'finger3-1', 0.024 ], [ 'finger2-2', 0.012 ], [ 'finger4-2', 0.012 ], [ 'finger3-3', 0.01 ], [ 'finger1-3', 0.011 ],
	[ 'lowerarm01>wrist@0.45', 0.036 ], [ 'lowerarm01>wrist@0.75', 0.03 ] ].map( ( [ n, r ] ) => { const m = n.match( /^(.+)>(.+)@(.+)$/ ); return m ? [ m[ 1 ], r, m[ 2 ], + m[ 3 ] ] : [ n, r ]; } );
const _hp2 = new THREE.Vector3();
const handPt = ( b, s, b2, f, out ) => { bones[ b + s ].getWorldPosition( out ); if ( b2 ) out.lerp( bones[ b2 + s ].getWorldPosition( _hp2 ), f ); return out; };
const _hp = new THREE.Vector3(), _hh = new THREE.Vector3(), _hk = new THREE.Vector3(), _hd = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hs = new THREE.Vector3(), _hn = new THREE.Vector3(), _hx = new THREE.Vector3();
const COLL_OFF = params.get( 'no' )?.includes( 'coll' );
function partPen( P, p, rp, out ) { // dubina prodiranja točke p u dio tijela P, smjer izlaska u out

	const A = bones[ P.a ];
	A.getWorldPosition( _hh ); bones[ P.b ].getWorldPosition( _hk );
	const ax = _hk.sub( _hh ), len = ax.length(); ax.divideScalar( len );
	const t = _hd.copy( p ).sub( _hh ).dot( ax ) / len;
	if ( t < P.t0 || t > P.t1 ) return 0;
	_hd.copy( p ).sub( _hh ).addScaledVector( ax, - t * len );
	const dist = _hd.length();
	out.copy( _hd ).divideScalar( dist || 1 );
	_hx.copy( _hd ).applyQuaternion( A.getWorldQuaternion( _hq ).invert() );
	const fb = ( t - P.t0 ) / ( P.t1 - P.t0 ) * P.NB - 0.5, tb = THREE.MathUtils.clamp( Math.floor( fb ), 0, P.NB - 2 ), ft = THREE.MathUtils.clamp( fb - tb, 0, 1 );
	const fs = ( Math.atan2( _hx.z, _hx.x ) + Math.PI ) / ( 2 * Math.PI ) * P.NS - 0.5, sc = ( ( Math.floor( fs ) % P.NS ) + P.NS ) % P.NS, sc2 = ( sc + 1 ) % P.NS, fsf = fs - Math.floor( fs );
	const r = ( a, c ) => P.R[ a * P.NS + c ];
	const rad = THREE.MathUtils.lerp( THREE.MathUtils.lerp( r( tb, sc ), r( tb, sc2 ), fsf ), THREE.MathUtils.lerp( r( tb + 1, sc ), r( tb + 1, sc2 ), fsf ), ft );
	return rad + rp - dist;

}

const HCORR = { L: new THREE.Quaternion(), R: new THREE.Quaternion() };
const _hpush = new THREE.Vector3(), _hq0 = new THREE.Quaternion(), _hqa = new THREE.Quaternion(), _hpq = new THREE.Quaternion();
function handsOffBody( dt ) {

	for ( const s of [ 'L', 'R' ] ) {

		const ua = bones[ 'upperarm01' + s ], lat = s === 'L' ? 1 : - 1;
		_hq0.copy( ua.quaternion );
		for ( let it = 0; it < 3; it ++ ) {

			let best = 0;
			for ( const [ b, rp, b2, fr ] of HANDPTS ) for ( const P of PARTS ) {

				if ( P.s && P.s !== s ) continue;
				handPt( b, s, b2, fr, _hp );
				const pen = partPen( P, _hp, rp + 0.007, _hn );
				if ( pen > best ) {

					// izlaz samo prema van ili naprijed/natrag, nikad prema sredini tijela (u trup)
					_hn.setY( 0 );
					const m = _hn.dot( Xh ) * lat;
					if ( m < 0 ) _hn.addScaledVector( Xh, - m * lat );
					if ( _hn.lengthSq() < 1e-6 ) _hn.copy( Xh ).multiplyScalar( lat );
					best = pen; _hs.copy( _hp ); _hpush.copy( _hn ).normalize().multiplyScalar( pen );

				}

			}

			if ( best < 0.001 ) break;
			// zakret nadlaktice u ramenu: točka se pomakne za dubinu prodiranja
			ua.getWorldPosition( _hh );
			_hk.copy( _hs ).sub( _hh ).normalize();
			_hd.copy( _hs ).add( _hpush ).sub( _hh ).normalize();
			worldRotQ( ua, _hq.setFromUnitVectors( _hk, _hd ) );
			ua.updateMatrixWorld( true );

		}

		// željeni ispravak (u prostoru kosti) se glatko pretapa, da promjena dodirne točke ne trzne ruku
		// (ispravak raste odmah – ruka se u hodu brzo njiše; smanjuje se glatko)
		_hqa.copy( _hq0 ).invert().multiply( ua.quaternion );
		const angW = 2 * Math.acos( Math.min( 1, Math.abs( _hqa.w ) ) ), angC = 2 * Math.acos( Math.min( 1, Math.abs( HCORR[ s ].w ) ) );
		HCORR[ s ].slerp( _hqa, angW >= angC ? 1 : 1 - Math.exp( - dt * 12 ) );
		ua.quaternion.copy( _hq0 ).multiply( HCORR[ s ] );
		ua.updateMatrixWorld( true );

	}

}

const anim = { t: 0, blinkAt: 1.5, blink: - 1, sacc: new THREE.Vector3(), saccAt: 0.8, gaze: new THREE.Vector3(), head: new THREE.Vector3( 0, 1.6, 2 ), smile: 0.18, smileGoal: 0.18, moodAt: 3, lean: 0, footY: { L: 0, R: 0 }, hipFix: 0 };
const rnd = ( a, b ) => a + Math.random() * ( b - a );
const _gL = new THREE.Vector3(), _gR = new THREE.Vector3();

function animate( dt ) {

	const A = anim;
	A.t += dt;
	const t = A.t;
	for ( const [ n, q ] of Object.entries( rest ) ) bones[ n ].quaternion.copy( q );
	locomotion( dt );

	// težine: jednokratni pokret preuzima tijelo, kretanje dijeli ostatak
	if ( emote.name ) {

		const a = act[ emote.name ], dur = a.getClip().duration;
		emote.t += dt;
		if ( a.time > dur - 0.55 || ! a.isRunning() ) emote.out = true;
		if ( emote.out && ! emote.fix ) {

			// kraj pokreta: pomak i zaokret koje je pokret napravio (ples se kreće po čistini) prelaze na lik,
			// pa se ne vraća klizanjem na početno mjesto; poza se zamrzne dok se pretapa natrag
			const f = emoteRootAt( a.getClip(), a.time );
			a.paused = true;
			const wd = new THREE.Vector3( f.dx, 0, f.dz ).multiplyScalar( KS ).applyAxisAngle( Y, ch.heading );
			ch.pos.add( wd ); focusOff.x -= wd.x; focusOff.y -= wd.z;
			ch.heading += f.yaw;
			emote.fix = { P: f.p, D: new THREE.Vector3( f.dx, 0, f.dz ), yaw: f.yaw };

		}

		emote.w += ( ( emote.out ? 0 : 1 ) - emote.w ) * ( 1 - Math.exp( - dt * ( emote.out ? 4.5 : 5 ) ) );
		if ( emote.out && emote.w < 0.01 ) { a.stop(); a.paused = false; emote.name = null; emote.fix = null; emote.w = 0; document.querySelectorAll( '#act button' ).forEach( b => b.classList.remove( 'on' ) ); }
		else a.setEffectiveWeight( emote.w );

	}

	const E = 1 - emote.w;
	act.idle.setEffectiveWeight( loco.idleW * E );
	act.walk.setEffectiveWeight( loco.walkW * E );
	act.run.setEffectiveWeight( loco.runW * E );
	act.walk.time = loco.phase * clips.walk.duration;
	act.run.time = loco.phase * clips.run.duration;
	mixer.update( dt );
	if ( emote.fix ) {

		const f = emote.fix, w = emote.w;
		_fx.copy( f.P ).sub( f.D ).applyAxisAngle( Y, - f.yaw ).sub( f.P ).multiplyScalar( w );
		bones.root.position.add( _fx );
		bones.root.quaternion.premultiply( _q2.setFromAxisAngle( Y, - f.yaw * w ) );

	}

	// korijen: položaj na tlu + nagib u zavoj (centripetalno)
	ch.y += ( island.groundAt( ch.pos.x, ch.pos.z ) - ch.y ) * ( 1 - Math.exp( - dt * 12 ) );
	root.rotation.y = ch.heading;
	root.position.set( ch.pos.x, ch.y, ch.pos.z );
	Xh.set( 1, 0, 0 ).applyAxisAngle( Y, ch.heading );
	Zh.set( 0, 0, 1 ).applyAxisAngle( Y, ch.heading );
	A.lean += ( THREE.MathUtils.clamp( - ch.turn * ch.speed * 0.045, - 0.2, 0.2 ) - A.lean ) * ( 1 - Math.exp( - dt * 6 ) );
	worldRot( 'root', Zh, A.lean );
	worldRot( 'spine03', Zh, - A.lean * 0.4 );
	// širi stav (po želji; muški lik ga ne treba otkad potkoljenica preuzima njezin smjer – stopala su ispod kukova)
	if ( LIK.legSpread ) {

		// širi stav i korak (bedra su preuzela njezin kut prema unutra; muškarac hoda s razmaknutim stopalima)
		const sp = LIK.legSpread;
		worldRot( 'upperleg01L', Zh, sp ); worldRot( 'upperleg01R', Zh, - sp );

	}

	if ( LIK.armSpread ) {

		// u hodu ruke njišu uz tijelo, a ne prema sredini (šira ramena i trup nego kod nje)
		const sa = LIK.armSpread * Math.min( 1, ch.speed / 0.6 ) * ( 1 - ( emote.name ? emote.w : 0 ) );
		worldRot( 'upperarm01L', Zh, sa ); worldRot( 'upperarm01R', Zh, - sa );

	}

	// disanje (aditivno na mocap)
	const br = Math.sin( t * 1.6 ) * ( 1 - Math.min( 1, ch.speed ) * 0.5 );
	worldRot( 'spine03', Xh, - br * 0.012 );
	worldRot( 'spine01', Xh, - br * 0.008 );
	for ( const s of [ 'L', 'R' ] ) worldRot( 'clavicle' + s, Zh, br * 0.012 * ( s === 'L' ? 1 : - 1 ) );

	// stopala na terenu
	root.updateMatrixWorld( true );
	// kamera prati kukove (u plesu se lik pomiče od točke kretanja)
	bones.root.getWorldPosition( _t );
	// (zaglađen je samo odmak kukova od točke kretanja, pa kamera ne zaostaje pri trčanju)
	focusOff.x += ( _t.x - ch.pos.x - focusOff.x ) * ( 1 - Math.exp( - dt * 4 ) );
	focusOff.y += ( _t.z - ch.pos.z - focusOff.y ) * ( 1 - Math.exp( - dt * 4 ) );
	ch.focus.set( ch.pos.x + focusOff.x, 0, ch.pos.z + focusOff.y );
	bones.eyeL.getWorldPosition( _gL ); bones.eyeR.getWorldPosition( _gR );
	_gL.add( _gR ).multiplyScalar( 0.5 );
	if ( eyeMid.lengthSq() === 0 ) eyeMid.copy( _gL ); else eyeMid.lerp( _gL, 1 - Math.exp( - dt * 5 ) );
	const g0 = ch.y;
	bones.footL.getWorldPosition( _gL ); bones.footR.getWorldPosition( _gR );
	// stopalo u zamahu gleda i tlo malo ispred sebe: na uzbrdici se digne na vrijeme (inače prsti vuku po padini)
	const gAhead = ( g, f ) => { const a = 0.14 * ( 1 - f.w ) * Math.min( 1, ch.speed / 0.5 ); return Math.max( island.groundAt( g.x, g.z ), island.groundAt( g.x + Math.sin( ch.heading ) * a, g.z + Math.cos( ch.heading ) * a ) ); };
	const dL = gAhead( _gL, feet.L ) - g0, dR = gAhead( _gR, feet.R ) - g0;
	A.footY.L += ( THREE.MathUtils.clamp( dL, - 0.3, 0.3 ) - A.footY.L ) * ( 1 - Math.exp( - dt * 15 ) );
	A.footY.R += ( THREE.MathUtils.clamp( dR, - 0.3, 0.3 ) - A.footY.R ) * ( 1 - Math.exp( - dt * 15 ) );
	const drop = Math.min( 0, A.footY.L, A.footY.R ) - A.hipFix;
	if ( drop < - 0.003 ) { root.position.y += drop; root.updateMatrixWorld( true ); }
	// zaključavanje stopala: dok je stopalo na tlu (po visini u animaciji), stoji na mjestu u svijetu i ne klizi
	// (ostatak klizanja iz miješanja hoda, okreta i prijelaza); kod odraza se glatko pušta natrag animaciji
	let hipNeed = 0;
	for ( const s of [ 'L', 'R' ] ) {

		const f = feet[ s ], fb = bones[ 'foot' + s ];
		fb.getWorldPosition( _fa );
		const h = _fa.y - root.position.y;
		// brzina stopala iz animacije (u svijetu): zaključava se tek kad stvarno stoji
		const v = f.prev.lengthSq() ? Math.hypot( _fa.x - f.prev.x, _fa.z - f.prev.z ) / Math.max( dt, 1e-3 ) : 0;
		f.prev.copy( _fa );
		_fa.y += A.footY[ s ] - drop;
		const down = h < footRest + ( f.planted ? 0.016 : 0.01 ) && v < ( f.planted ? 1.2 : 0.5 );
		fb.getWorldQuaternion( _fq );
		const yaw = footYaw( _fq );
		// točka dodira dok stopalo nije cijelo na tlu: prsti pri odrazu (peta je već gore), peta pri doskoku.
		// Ta točka miruje u svijetu, a stopalo se okreće oko nje (gležanj se pomakne za razliku o)
		const pv = f.pv, lift = A.footY[ s ] - drop;
		const pivOK = ! LOCK_OFF && ! ( emote.name && emote.w > 0.3 ); // samo pri kretanju (u plesu se noge križaju)
		const hT = soleLow( s, 'toe', _pT )[ 0 ] + lift, [ hH0, iH ] = soleLow( s, 'heel', _pH ), hH = hH0 + lift;
		const toe = hT < hH, hLow = toe ? hT : hH;
		const hip = bones[ 'upperleg01' + s ].getWorldPosition( _hipP );
		if ( pv.on ) {

			// nova razlika: zaključana točka - ista točka stopala u animaciji (samo vodoravno)
			const m = pivotPos( s, pv, _pT ), hk = pv.kind === 'toe' ? hT : hH;
			pv.o.set( pv.p.x - m.x, 0, pv.p.z - m.z );
			// predaleko od animacije: točka se polako povuče za njom (umjesto naglog otpuštanja)
			const omax = pv.kind === 'toe' ? LIK.omaxToe ?? 0.1 : 0.04; // peta manje (pri doskoku u okretu bi inače stala na putanju druge noge)
			if ( pv.o.length() > omax ) pv.o.setLength( omax );
			// noga ne dosegne (ispružena pri odrazu): točka se pomakne točno toliko koliko treba
			for ( let it = 0; it < 6 && hip.distanceTo( _fb.copy( _fa ).add( pv.o ) ) > LEGLEN - 0.002; it ++ ) pv.o.multiplyScalar( 0.8 );
			pv.p.set( m.x + pv.o.x, pv.p.y, m.z + pv.o.z );
			if ( hk > 0.008 || ! pivOK ) pv.on = false;

		}

		if ( down && ! f.planted && f.w < 0.6 ) {

			// zaključa se točno ondje gdje se stopalo sada vidi (i odmah nakon otpuštanja: bez skoka, a mjesto je dosežno)
			_fb.copy( _fa ).addScaledVector( pv.o, pv.w );
			// visina iz tla ispod stopala (ne iz zamaha, koji na uzbrdici gleda tlo ispred sebe)
			_fb.y += THREE.MathUtils.clamp( island.groundAt( _fb.x, _fb.z ) - g0, - 0.3, 0.3 ) - A.footY[ s ];
			f.pos.lerpVectors( _fb, f.pos, f.w );
			if ( f.w < 0.05 ) f.yaw = yaw;
			f.planted = true; pv.on = false;
			// najmanji razmak od drugog stopala koje stoji (veća stopala bi se inače preklopila nakon okreta u mjestu)
			const o = feet[ s === 'L' ? 'R' : 'L' ];
			if ( LIK.minFeet && o.planted ) {

				_fb.subVectors( f.pos, o.pos ).setY( 0 );
				const d = _fb.length();
				if ( d < LIK.minFeet ) f.pos.addScaledVector( Xh, ( s === 'L' ? 1 : - 1 ) * ( LIK.minFeet - d ) );

			}

		}

		// zaključano mjesto predaleko od animacije (miješanje, okret): polako se povuče za njom
		_fb.subVectors( f.pos, _fa ); if ( _fb.length() > 0.18 ) f.pos.copy( _fa ).add( _fb.setLength( 0.18 ) );
		// otpusti i kad bi noga do zaključane točke morala biti potpuno ispružena (inače stopalo lebdi)
		// u jednokratnom pokretu (stoji na mjestu) noga koja je tek malo prekratka ne otpušta stopalo, nego se spuste kukovi
		const over = hip.distanceTo( f.pos ) - ( LEGLEN - 0.002 ), still = down && ( ( emote.name && emote.w > 0.3 ) || ( ch.speed < 0.05 && Math.abs( ch.turn ) < 0.2 ) );
		const reach = over > ( still ? 0.012 : 0 );
		// odraz: peta se već diže (u animaciji), a gležanj je još nisko (dulje stopalo, niži kukovi) – stopalo se pusti
		// i dalje se kotrlja preko prstiju, inače bi se okretalo oko zaključanog gležnja i prsti bi klizali unatrag
		const heelOff = LIK.heelOff !== undefined && f.planted && ! still && hH - hT > LIK.heelOff && v > 0.15; // na ravnom stopalu je peta ~1 cm niže od prstiju
		if ( still && f.planted && over > 0 && ! reach ) hipNeed = Math.max( hipNeed, over );
		if ( f.planted && ( ! down || reach || heelOff ) ) {

			f.planted = false; pv.w = 0;
			// odraz: prednji dio stopala još na tlu – od sada miruje on (ondje gdje je bio dok je stopalo bilo zaključano)
			if ( Math.min( hT, hH ) < 0.02 && pivOK ) { pv.on = true; pv.kind = 'toe'; pv.w = 1; pv.o.set( f.pos.x - _fa.x, 0, f.pos.z - _fa.z ); pv.p.copy( pivotPos( s, pv, _pT ) ).add( pv.o ); }

		}

		// doskok na petu (ili prste) prije nego stopalo stane cijelo
		if ( ! pv.on && ! f.planted && f.w < 0.3 && pv.w < 0.05 && hLow < 0.005 && pivOK ) { pv.on = true; pv.kind = toe ? 'toe' : 'heel'; pv.i = iH; pv.w = 1; pv.o.set( 0, 0, 0 ); pivotPos( s, pv, pv.p ); }
		// kad se odvoji od tla, razlika se glatko vraća animaciji (u zraku); dok stoji, ostaje (zaključano mjesto ju već sadrži)
		if ( ! pv.on && ! f.planted ) pv.w *= Math.exp( - dt * 12 );
		f.w += ( ( f.planted ? 1 : 0 ) - f.w ) * ( 1 - Math.exp( - dt * ( f.planted ? 30 : 16 ) ) );
		if ( LOCK_OFF ) f.w = 0;
		// zamah: stopalo koje se brzo giba naprijed ne smije strugati po tlu (muški model: dulje stopalo, niži zamah)
		if ( LIK.swingClear && ! f.planted ) {

			// i na kraju odraza preko prstiju: kad noga već brzo ide naprijed, prsti se odlijepe (inače vuku po tlu)
			const sw = THREE.MathUtils.smoothstep( v, 0.5, 1.2 ) * ( 1 - f.w ) * ( pv.on ? THREE.MathUtils.smoothstep( v, 1.5, 2.1 ) : 1 - pv.w );
			if ( hLow < LIK.swingClear ) _fa.y += ( LIK.swingClear - hLow ) * sw;

		}

		legIK( s, _fa.addScaledVector( pv.o, pv.w ).lerp( f.pos, f.w ) );
		if ( f.w > 0.01 ) {

			// smjer stopala ostaje dok se tijelo okreće iznad njega (nagib ostaje animaciji: peta-prsti)
			let dy = f.yaw - yaw; dy = Math.atan2( Math.sin( dy ), Math.cos( dy ) );
			worldRotQ( fb, _fq2.setFromAxisAngle( Y, dy * f.w ) );
			fb.updateMatrixWorld( true );

		}

		if ( ! SOLE_OFF ) {

			// nagib terena: stopalo na tlu prati nagib ispod pete i prstiju (i bočno). Animacija je s ravnog poda, pa bi
			// na uzbrdici prsti ušli u tlo i stopalo bi se diglo (peta u zraku), a na nizbrdici bi visjeli prsti
			const wS = f.w;
			if ( wS > 0.01 ) {

				// smjer stopala od gležnja prema prstima; točke tla ispod pete (iza gležnja) i ispod jastučića prstiju
				fb.getWorldPosition( _pH ); bones[ 'toe3-1' + s ].getWorldPosition( _pT );
				_sa.subVectors( _pT, _pH ).setY( 0 );
				const len = _sa.length();
				if ( len > 0.05 ) {

					_sa.divideScalar( len );
					_pH.addScaledVector( _sa, - 0.05 ); _pT.addScaledVector( _sa, 0.01 );
					const span = len + 0.06;
					const pitch = THREE.MathUtils.clamp( Math.atan2( island.groundAt( _pT.x, _pT.z ) - island.groundAt( _pH.x, _pH.z ), span ), - 0.6, 0.6 );
					_sb.set( _sa.z, 0, - _sa.x ); _sm.addVectors( _pH, _pT ).multiplyScalar( 0.5 );
					const roll = THREE.MathUtils.clamp( Math.atan2( island.groundAt( _sm.x + _sb.x * 0.04, _sm.z + _sb.z * 0.04 ) - island.groundAt( _sm.x - _sb.x * 0.04, _sm.z - _sb.z * 0.04 ), 0.08 ), - 0.4, 0.4 );
					_sq1.setFromAxisAngle( _sax.crossVectors( _sa, Y ).normalize(), pitch * wS );
					_sq2.setFromAxisAngle( _sax.crossVectors( _sb, Y ).normalize(), roll * wS );
					// okret oko točke ispod sredine tabana (ne oko gležnja), da se taban vodoravno ne pomakne
					_sq1.multiply( _sq2 );
					fb.getWorldPosition( _fa ); _sm.y = island.groundAt( _sm.x, _sm.z );
					_sax.subVectors( _sm, _fa ); _sb.copy( _sax ).applyQuaternion( _sq1 ).sub( _sax );
					worldRotQ( fb, _sq1 );
					fb.updateMatrixWorld( true );
					if ( _sb.x * _sb.x + _sb.z * _sb.z > 1e-8 ) { _fa.x -= _sb.x; _fa.z -= _sb.z; legIK( s, _fa ); }

				}

			}

			// stopalo (peta i jastučići): ništa ispod tla; zaključano stopalo dotiče tlo (ne lebdi)
			const so = SOLE[ s ];
			const hh = soleMin( s, 'heel' );
			const dyF = hh < 0 ? - hh : - Math.min( hh, 0.03 ) * f.w;
			if ( Math.abs( dyF ) > 0.0005 ) {

				fb.getWorldPosition( _fa ); _fa.y += dyF;
				legIK( s, _fa );

			}

			// stopalo bi trebalo stajati, a ne dosegne tlo (noga ispružena): kukovi se spuste (vidi hipFix)
			if ( down ) { const left = soleMin( s, 'heel' ); if ( left > 0.0015 ) hipNeed = Math.max( hipNeed, left ); }

			// prsti: kad se peta digne, prsti ostaju na tlu (savijaju se u zglobu) umjesto da uđu u tlo
			let bend = 0, ht = soleMin( s, 'toe' );
			for ( let it = 0; it < 3 && ht < - 0.001 && bend < 0.9; it ++ ) {

				const more = Math.min( 0.9 - bend, Math.atan2( - ht, 0.045 ) );
				bend += more; rotToes( s, so.sign * more );
				ht = soleMin( s, 'toe' );

			}

			// na prstima (ples): ako ni najveće savijanje nije dovoljno, digne se cijelo stopalo
			if ( ht < - 0.001 ) { fb.getWorldPosition( _fa ); _fa.y -= ht; legIK( s, _fa ); }
			// kad prsti odu s tla, ne vraćaju se naglo nego se glatko ispravljaju
			const keep = so.bend * Math.exp( - dt * 9 );
			if ( keep > bend ) { rotToes( s, so.sign * ( keep - bend ) ); bend = keep; }
			so.bend = bend;

		}

	}

	// spuštanje kukova: raste za koliko stopalo ne dosegne tlo, a polako se vraća (do 3 cm)
	A.hipFix = THREE.MathUtils.clamp( hipNeed > 0 ? A.hipFix + hipNeed * ( 1 - Math.exp( - dt * 8 ) ) : A.hipFix - dt * 0.01, 0, 0.03 );

	if ( ! COLL_OFF ) handsOffBody( dt );

	// emocija: glatki prijelaz težina izraza
	const EM = EMO[ emo.name ];
	const kE = 1 - Math.exp( - dt * 6 );
	for ( const n of new Set( [ ...Object.keys( emo.w ), ...Object.keys( EM.f ) ] ) ) emo.w[ n ] = ( emo.w[ n ] || 0 ) + ( ( EM.f[ n ] || 0 ) - ( emo.w[ n ] || 0 ) ) * kE;
	emo.pitch += ( ( EM.pitch || 0 ) - emo.pitch ) * kE;
	emo.tilt += ( ( EM.tilt || 0 ) - emo.tilt ) * kE;
	emo.gazeDown += ( ( EM.gazeDown || 0 ) - emo.gazeDown ) * kE;
	emo.laugh += ( ( EM.laugh || 0 ) - emo.laugh ) * kE;
	emo.amount += ( ( emo.name === 'mir' ? 0 : 1 ) - emo.amount ) * kE;

	// pogled: glava prati kameru kad je ispred lica (u hodu gleda naprijed), oči brže, uz sakade
	A.saccAt -= dt;
	if ( A.saccAt < 0 ) {

		A.saccAt = Math.random() < 0.7 ? rnd( 0.4, 1.6 ) : rnd( 2, 4 );
		A.sacc.set( rnd( - 0.03, 0.03 ), rnd( - 0.02, 0.02 ), 0 );
		if ( ! CAPTURE && Math.random() < 0.08 ) A.sacc.set( rnd( - 0.25, 0.25 ), rnd( - 0.12, 0.06 ), 0 );

	}

	root.updateMatrixWorld( true );
	const eyeP = bones.head.getWorldPosition( new THREE.Vector3() );
	let target = camera.position.clone().add( A.sacc.clone().applyQuaternion( camera.quaternion ).multiplyScalar( camera.position.distanceTo( cam.target ) ) );
	const toCam = target.clone().sub( eyeP ).setY( 0 ).normalize();
	const ahead = eyeP.clone().addScaledVector( Zh, 4 ).setY( eyeP.y - 0.35 );
	const moving = Math.min( 1, ch.speed / 0.6 );
	const camFront = THREE.MathUtils.smoothstep( toCam.dot( Zh ), - 0.1, 0.35 ) * ( 1 - moving * 0.85 ) * ( 1 - THREE.MathUtils.smoothstep( camera.position.distanceTo( eyeP ), 6, 14 ) );
	target = ahead.lerp( target, camFront );
	target.y -= emo.gazeDown * eyeP.distanceTo( target );
	if ( ! A.started ) { A.started = true; A.gaze.copy( target ); A.head.copy( target ); }
	A.gaze.lerp( target, 1 - Math.exp( - dt * 25 ) );
	A.head.lerp( target, 1 - Math.exp( - dt * 2.2 ) );
	const look = 1 - emote.w * 0.85; // pokret (naklon, ples) vodi glavu sam
	lookAt( 'neck01', A.head, 0.25 * look, 0.6 );
	lookAt( 'neck02', A.head, 0.3 * look, 0.6 );
	lookAt( 'head', A.head, 0.6 * look, 0.6 );
	const laughBob = emo.laugh * ( Math.sin( t * 13 ) * 0.5 + 0.5 );
	worldRot( 'neck02', Xh, emo.pitch * 0.5 );
	worldRot( 'head', Xh, emo.pitch * 0.5 - laughBob * 0.05 );
	worldRot( 'head', Zh, ( Math.sin( t * 0.5 ) * 0.025 + emo.tilt ) * look );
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
	// na suncu malo zaškilji
	addF( 'eyeSquintLeft', 0.12 ); addF( 'eyeSquintRight', 0.12 );

	// raspoloženje: blagi osmijeh koji se mijenja (slabi kad je uključena emocija); veseli pokreti = osmijeh
	A.moodAt -= dt;
	if ( A.moodAt < 0 ) { A.moodAt = rnd( 3, 7 ); A.smileGoal = Math.random() < 0.3 ? rnd( 0.45, 0.65 ) : rnd( 0.15, 0.3 ); }
	const happy = emote.name && emote.name !== 'bow' ? 0.5 * emote.w : 0;
	A.smile += ( Math.max( A.smileGoal, happy ) - A.smile ) * ( 1 - Math.exp( - dt * 1.5 ) );
	const sm = A.smile * ( 1 - emo.amount );
	addF( 'mouthSmileLeft', sm ); addF( 'mouthSmileRight', sm * 0.92 );
	addF( 'cheekSquintLeft', sm * 0.35 ); addF( 'cheekSquintRight', sm * 0.3 );
	addF( 'eyeSquintLeft', sm * 0.2 ); addF( 'eyeSquintRight', sm * 0.2 );
	addF( 'browInnerUp', ( 0.08 + Math.max( 0, Math.sin( t * 0.4 ) ) * 0.12 ) * ( 1 - emo.amount ) );
	addF( 'jawOpen', emo.laugh * ( Math.sin( t * 13 ) * 0.5 + 0.5 ) * 0.12 + Math.min( 1, ch.speed / V_RUN ) * 0.08 ); // u trčanju diše na usta
	for ( const [ n, v ] of Object.entries( emo.w ) ) addF( n, v * EMO_GAIN );
	applyFace();

	// kamera: u hodu s joystickom polako ide iza leđa (osim dok je korisnik okreće)
	cam.touchT -= dt;
	if ( ch.follow && ch.speed > 0.3 && cam.touchT < 0 && pointers.size === 0 ) {

		let dy = ch.heading + Math.PI - cam.yaw;
		dy = Math.atan2( Math.sin( dy ), Math.cos( dy ) );
		cam.yaw += dy * ( 1 - Math.exp( - dt * 0.9 * Math.min( 1, ch.speed ) ) );

	}

	// sunce i punjenje prate lik (sjena visoke rezolucije oko nje)
	_t.set( ch.pos.x, ch.y + 1, ch.pos.z );
	island.update( _t, camera );
	rim.target.position.copy( _t );
	rim.position.copy( _t ).add( rimOffset );
	skinKeyDir.value.copy( SUN_DIR );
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
const bl = off.includes( 'bloom' ) ? vec3( 0 ) : bloom( aa, 0.12, 0.4, 1.2 );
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
$( 'menuBtn' ).classList.remove( 'hidden' );
$( 'menu' ).classList.remove( 'hidden' );
if ( ! CAPTURE ) { setView( 'full' ); setMode( false ); } // zadano: cijela, hodanje joystickom
$( 'dbg' ).textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

const clock = new THREE.Timer();
let fpsT = 0, fpsN = 0;
window.__lik = { PARTS, partPen, SOLE, soleMin, feet, setMode, openMenu, island, act, loco, emote, startEmote, mixer, clips, faceMask, ch, emo, setEmotion, EMO, hair, fwdLocal, anim, face, animate, bones, rest, THREE, renderer, scene, camera, root, meshes, cam, setView, updateCamera, key, rim };
window.__capture = async ( frames = 1 ) => {

	for ( let i = 0; i < frames; i ++ ) {

		animate( 1 / 30 );
		updateCamera( 1 );
		window.__camHook?.( camera ); // alati za provjeru (lupa) postavljaju kameru sami
		pipeline.render();

	}

	await renderer.backend.device?.queue.onSubmittedWorkDone?.();

};

window.__render = async ( n = 1 ) => { // iscrtaj bez pomaka vremena (alati za provjeru)

	for ( let i = 0; i < n; i ++ ) { updateCamera( 1 ); window.__camHook?.( camera ); pipeline.render(); }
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

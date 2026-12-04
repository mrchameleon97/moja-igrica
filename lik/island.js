// Mali otok (~50 m): teren iz visinskog polja s fotoskeniranim slojevima (pijesak, trava, zemlja, stijena),
// more s valovima i prozirnošću, nebo iz HDR fotografije (Poly Haven, CC0), drvo, grmlje, stijene i mol.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, vec4, float, texture, uniform, positionWorld, positionWorldDirection, positionLocal, normalLocal, cameraPosition,
	normalize, dot, max, min, pow, exp, exp2, mix, smoothstep, reflect, time, sin, cos, length, abs, clamp, atan, asin, fract, PI,
	viewportSharedTexture, viewportDepthTexture, screenUV, perspectiveDepthToViewZ, positionView, cameraNear, cameraFar,
	cameraViewMatrix, mx_noise_float, fog, uv, attribute, instancedBufferAttribute
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// --- nebo: boja (gama 2,2) + pojačanje u f-stopovima; slika ide od zenita do 9,75° ispod horizonta
const GAIN = 17, SKY_SPAN = 568 / 1024 * 180;
const SUN_TEX_AZ = ( 0.5947 - 0.5 ) * Math.PI * 2, SUN_EL = THREE.MathUtils.degToRad( 48 );
const SUN_AZ = THREE.MathUtils.degToRad( 62 ); // sunce sprijeda-desno od početnog pogleda
const ROT = SUN_AZ - SUN_TEX_AZ;
export const SUN_DIR = new THREE.Vector3( Math.cos( SUN_AZ ) * Math.cos( SUN_EL ), Math.sin( SUN_EL ), Math.sin( SUN_AZ ) * Math.cos( SUN_EL ) );

function skyNode( tex, clampMax ) {

	return Fn( ( [ dirIn ] ) => {

		const d = normalize( dirIn );
		const u = fract( atan( d.z, d.x ).sub( ROT ).div( PI.mul( 2 ) ).add( 0.5 ) );
		const el = asin( clamp( d.y, - 1, 1 ) ).mul( 180 / Math.PI );
		const v = clamp( float( 1 ).sub( float( 90 ).sub( el ).div( SKY_SPAN ) ), 0.002, 0.998 );
		const s = texture( tex.rgb, vec2( u, v ) ).level( 0 );
		const g = texture( tex.gain, vec2( u, v ) ).level( 0 ).r;
		return pow( s.rgb, vec3( 2.2 ) ).mul( exp2( g.mul( GAIN ) ) ).min( vec3( clampMax ) );

	} );

}

// --- visinsko polje
const SIZE = 120, GRID = 300, N = GRID + 1, CELL = SIZE / GRID, X0 = - SIZE / 2, Z0 = - SIZE / 2;
const hash2 = ( i, j ) => { let h = ( Math.imul( i, 374761393 ) + Math.imul( j, 668265263 ) ) | 0; h = Math.imul( h ^ ( h >>> 13 ), 1274126177 ); return ( ( h ^ ( h >>> 16 ) ) >>> 0 ) / 4294967296; };
function vnoise( x, z ) {

	const i = Math.floor( x ), j = Math.floor( z ), fx = x - i, fz = z - j;
	const u = fx * fx * ( 3 - 2 * fx ), v = fz * fz * ( 3 - 2 * fz );
	const a = hash2( i, j ), b = hash2( i + 1, j ), c = hash2( i, j + 1 ), d = hash2( i + 1, j + 1 );
	return ( a + ( b - a ) * u + ( c - a ) * v + ( a - b - c + d ) * u * v ) * 2 - 1;

}

const fbm = ( x, z, o = 4 ) => { let s = 0, a = 0.5, f = 1; for ( let k = 0; k < o; k ++ ) { s += a * vnoise( x * f + k * 17.3, z * f - k * 9.1 ); f *= 2; a *= 0.5; } return s; };
const ss = ( a, b, x ) => { const t = Math.min( 1, Math.max( 0, ( x - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };
export const CLEARING = { x: 1.5, z: - 11, r: 4.5 }; // ravna čistina (početak, ples)
const HILL = { x: - 5, z: 8, h: 4.2, s: 7.5 };
function islandR( th ) {

	const c = Math.cos( th ), s = Math.sin( th );
	return 25 + 4.5 * vnoise( c * 1.6 + 3, s * 1.6 + 7 ) + 1.8 * vnoise( c * 4 + 11, s * 4 - 3 );

}

function shape( x, z ) {

	const r = Math.hypot( x, z ), d = r / islandR( Math.atan2( z, x ) );
	let h = 2.0 * ss( 1.0, 0.55, d ) + 0.75 * ss( 1.03, 0.8, d ) - 0.4;
	h -= 5 * ss( 1.0, 1.7, d ) + 5 * ss( 1.7, 2.6, d );
	const land = ss( 1.02, 0.7, d );
	h += HILL.h * Math.exp( - ( ( x - HILL.x ) ** 2 + ( z - HILL.z ) ** 2 ) / ( 2 * HILL.s ** 2 ) ) * land;
	h += ( 0.45 * fbm( x / 9, z / 9 ) + 0.06 * vnoise( x / 1.7, z / 1.7 ) ) * land;
	h += 0.25 * fbm( x / 5 + 40, z / 5 ) * ( 1 - land ); // valoviti pijesak pod morem
	return h;

}

const H = new Float32Array( N * N );
{

	const c0 = shape( CLEARING.x, CLEARING.z );
	for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

		const x = X0 + i * CELL, z = Z0 + j * CELL;
		let h = shape( x, z );
		const f = ss( CLEARING.r + 2.5, CLEARING.r - 1, Math.hypot( x - CLEARING.x, z - CLEARING.z ) );
		H[ j * N + i ] = h + ( c0 + 0.02 * vnoise( x * 2, z * 2 ) - h ) * f;

	}

}

// slojevi tla (i gustoća trave) računaju se ovdje, pa trava raste točno gdje je travnato tlo
export function beachAt( x, z, h = heightAt( x, z ) ) { return ss( 1.2, 0.8, h + 0.3 * fbm( x / 4 + 9, z / 4, 3 ) ); }
export function dirtAt( x, z ) {

	const p = ss( 0.3, 0.55, fbm( x / 5 + 31, z / 5 - 7, 5 ) ) * 0.85;
	const c = ss( CLEARING.r - 0.5, CLEARING.r - 3, Math.hypot( x - CLEARING.x, z - CLEARING.z ) + 1.2 * fbm( x, z, 3 ) ) * 0.8;
	return Math.max( p, c );

}

export const grassAt = ( x, z ) => { const h = heightAt( x, z ); return h < 0.3 ? 0 : ( 1 - beachAt( x, z, h ) ) * ( 1 - dirtAt( x, z ) * 0.95 ); };

// visina točno po trokutima mreže (lik stoji na onome što se vidi)
export function heightAt( x, z ) {

	const gx = ( x - X0 ) / CELL, gz = ( z - Z0 ) / CELL;
	if ( gx < 0 || gz < 0 || gx >= GRID || gz >= GRID ) return - 10;
	const i = Math.floor( gx ), j = Math.floor( gz ), fx = gx - i, fz = gz - j;
	const a = H[ j * N + i ], b = H[ j * N + i + 1 ], c = H[ ( j + 1 ) * N + i ], d = H[ ( j + 1 ) * N + i + 1 ];
	return fx + fz < 1 ? a + ( b - a ) * fx + ( c - a ) * fz : d + ( c - d ) * ( 1 - fx ) + ( b - d ) * ( 1 - fz );

}

export function normalAt( x, z, out = new THREE.Vector3() ) {

	const e = 0.25;
	return out.set( heightAt( x - e, z ) - heightAt( x + e, z ), 2 * e, heightAt( x, z - e ) - heightAt( x, z + e ) ).normalize();

}

// --- teren
function terrainMesh( tex, sunDir ) {

	const geo = new THREE.BufferGeometry();
	const pos = new Float32Array( N * N * 3 ), nor = new Float32Array( N * N * 3 ), lay = new Float32Array( N * N * 2 );
	const n = new THREE.Vector3();
	for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

		const k = j * N + i, x = X0 + i * CELL, z = Z0 + j * CELL;
		pos[ k * 3 ] = x; pos[ k * 3 + 1 ] = H[ k ]; pos[ k * 3 + 2 ] = z;
		const hl = H[ j * N + Math.max( 0, i - 1 ) ], hr = H[ j * N + Math.min( N - 1, i + 1 ) ];
		const hd = H[ Math.max( 0, j - 1 ) * N + i ], hu = H[ Math.min( N - 1, j + 1 ) * N + i ];
		n.set( hl - hr, 2 * CELL, hd - hu ).normalize();
		nor[ k * 3 ] = n.x; nor[ k * 3 + 1 ] = n.y; nor[ k * 3 + 2 ] = n.z;
		lay[ k * 2 ] = beachAt( x, z, H[ k ] ); lay[ k * 2 + 1 ] = dirtAt( x, z );

	}

	const idx = new Uint32Array( GRID * GRID * 6 );
	let o = 0;
	for ( let j = 0; j < GRID; j ++ ) for ( let i = 0; i < GRID; i ++ ) {

		const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
		idx[ o ++ ] = a; idx[ o ++ ] = c; idx[ o ++ ] = b;
		idx[ o ++ ] = b; idx[ o ++ ] = c; idx[ o ++ ] = d;

	}

	geo.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	geo.setAttribute( 'normal', new THREE.BufferAttribute( nor, 3 ) );
	geo.setAttribute( 'layer', new THREE.BufferAttribute( lay, 2 ) );
	geo.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	geo.computeBoundingSphere();

	const mat = new THREE.MeshStandardNodeMaterial( { roughness: 1, metalness: 0 } );
	const wp = positionWorld, Ng = normalize( normalLocal ), y = wp.y;
	const n1 = mx_noise_float( wp.xz.mul( 0.07 ) ), n2 = mx_noise_float( wp.xz.mul( 0.21 ).add( 17.3 ) ), n3 = mx_noise_float( wp.xz.mul( 0.5 ).add( 5.1 ) );
	const slope = float( 1 ).sub( Ng.y );
	const layA = attribute( 'layer', 'vec2' );
	const beach = layA.x.add( n3.mul( 0.06 ) ).clamp( 0, 1 ), dirt = layA.y.add( n3.mul( 0.08 ) ).clamp( 0, 1 );
	const wRock = smoothstep( 0.2, 0.38, slope.add( n2.mul( 0.08 ) ) );
	const wSand = beach;
	const wSoil = float( 1 ).sub( beach ).mul( dirt ).mul( 0.95 );
	const wGrass = float( 1 ).sub( beach ).mul( float( 1 ).sub( dirt.mul( 0.9 ) ) );

	const prep = t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
	const smp = ( name, tile, p = wp.xz ) => [ texture( prep( tex[ name ].a ), p.div( tile ) ), texture( prep( tex[ name ].n ), p.div( tile ) ) ];
	const [ sA, sN ] = smp( 'sand', 2.6 );
	const [ oA, oN ] = smp( 'soil', 2.4 );
	const [ gA, gN ] = smp( 'grass', 2.0 );
	// stijena triplanarno
	const b4 = pow( abs( Ng ), vec3( 4 ) );
	const bl = b4.div( b4.x.add( b4.y ).add( b4.z ) );
	const rock = ( k, p ) => texture( prep( tex.rock[ k ] ), p.div( 3.0 ) );
	const rA = rock( 'a', wp.zy ).mul( bl.x ).add( rock( 'a', wp.xz ).mul( bl.y ) ).add( rock( 'a', wp.xy ).mul( bl.z ) );
	const rNy = rock( 'n', wp.xz );

	// miješanje po visini zrnaca (trava "proviruje" kroz zemlju, pijesak se uvlači među travu)
	const tS = wSand.add( sA.a.mul( 0.4 ) ), tO = wSoil.add( oA.a.mul( 0.5 ) ), tG = wGrass.add( gA.a.mul( 0.5 ) ), tR = wRock.mul( 1.2 ).add( rA.a.mul( 0.6 ) );
	const m = max( max( tS, tO ), max( tG, tR ) ).sub( 0.22 );
	const bS = max( tS.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wSand ) );
	const bO = max( tO.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wSoil ) );
	const bG = max( tG.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wGrass ) );
	const bR = max( tR.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wRock ) );
	const sum = bS.add( bO ).add( bG ).add( bR ).add( 1e-4 );
	const albedo0 = sA.rgb.mul( bS ).add( oA.rgb.mul( bO ) ).add( gA.rgb.mul( bG ) ).add( rA.rgb.mul( bR ) ).div( sum );
	const tn = ( nn, k ) => nn.rg.mul( 2 ).sub( 1 ).mul( vec2( k, - k ) );
	const tY = tn( sN, 1.0 ).mul( bS ).add( tn( oN, 1.0 ).mul( bO ) ).add( tn( gN, 0.9 ).mul( bG ) ).add( tn( rNy, 1.3 ).mul( bR ) ).div( sum );
	const nW = normalize( vec3( tY.x.add( Ng.x ), Ng.y, tY.y.add( Ng.z ) ) );
	const rough0 = sN.b.mul( bS ).add( oN.b.mul( bO ) ).add( gN.b.mul( bG ) ).add( rNy.b.mul( bR ) ).div( sum );
	const ao = sN.a.mul( bS ).add( oN.a.mul( bO ) ).add( gN.a.mul( bG ) ).add( rNy.a.mul( bR ) ).div( sum );
	const macro = mx_noise_float( wp.xz.mul( 0.03 ) ).mul( 0.5 ).add( mx_noise_float( wp.xz.mul( 0.13 ) ).mul( 0.25 ) );
	const lush = mix( vec3( 1 ), mix( vec3( 0.82, 1.0, 0.62 ), vec3( 0.95, 0.98, 0.78 ), n1.mul( 0.5 ).add( 0.5 ) ), bG.div( sum ) );
	// mokri pijesak uz more (zapljuskivanje)
	const wave = mx_noise_float( vec2( wp.x.mul( 0.2 ).add( wp.z.mul( 0.13 ) ), time.mul( 0.3 ) ) ).mul( 0.1 );
	const wet = smoothstep( 0.45, 0.02, y.sub( wave ) );
	mat.colorNode = albedo0.mul( macro.mul( 0.3 ).add( 1 ) ).mul( lush ).mul( mix( float( 1 ), float( 0.55 ), wet ) );
	mat.normalNode = normalize( cameraViewMatrix.mul( vec4( nW, 0 ) ).xyz );
	mat.roughnessNode = mix( rough0, float( 0.15 ), wet.mul( smoothstep( - 0.6, 0.2, y ) ) );
	mat.aoNode = ao;
	// svjetlosna mreža (kaustike) na dnu plićaka
	mat.emissiveNode = Fn( () => {

		const depth = wp.y.negate();
		const p = wp.xz.mul( 0.6 );
		const c1 = mx_noise_float( vec3( p, time.mul( 0.35 ) ) ).abs(), c2 = mx_noise_float( vec3( p.mul( 1.37 ).add( 3.1 ), time.mul( 0.29 ) ) ).abs();
		const c = pow( float( 1 ).sub( min( c1, c2 ) ), 12 );
		const k = smoothstep( 0.05, 0.5, depth ).mul( smoothstep( 6, 1, depth ) );
		return vec3( 1.0, 0.95, 0.85 ).mul( c ).mul( k ).mul( sunDir.y * 1.6 ).mul( mat.colorNode );

	} )();

	const mesh = new THREE.Mesh( geo, mat );
	mesh.receiveShadow = true;
	mesh.name = 'teren';
	return mesh;

}

// --- more
const WAVES = [ [ 2.1, 7.0, 0.035 ], [ 2.6, 4.3, 0.024 ], [ 1.6, 2.6, 0.016 ], [ 3.0, 1.7, 0.01 ], [ 1.1, 1.1, 0.007 ], [ 3.5, 0.72, 0.0045 ], [ 2.2, 0.45, 0.003 ], [ 0.6, 0.3, 0.002 ] ];
function waterMesh( skyAt, sunCol, L ) {

	const mat = new THREE.MeshBasicNodeMaterial( { transparent: true, depthWrite: true } );
	const wp = positionWorld, V = normalize( cameraPosition.sub( wp ) ), dist = length( cameraPosition.sub( wp ) );
	let gx = float( 0 ), gz = float( 0 );
	for ( const [ a, len, amp ] of WAVES ) {

		const k = 2 * Math.PI / len, w = Math.sqrt( 9.81 * k ), dx = Math.cos( a ), dz = Math.sin( a );
		const ph = wp.x.mul( dx * k ).add( wp.z.mul( dz * k ) ).sub( time.mul( w ) );
		const c = cos( ph ).mul( amp * k ).mul( smoothstep( len * 200, len * 30, dist ) );
		gx = gx.add( c.mul( dx ) ); gz = gz.add( c.mul( dz ) );

	}

	const rip = mx_noise_float( vec3( wp.xz.mul( 2.1 ), time.mul( 0.7 ) ) ).mul( 0.04 ).mul( smoothstep( 30, 3, dist ) );
	const Nw = normalize( vec3( gx.negate().add( rip ), 1, gz.negate().sub( rip ) ) );

	// dubina iza površine (dubinski spremnik), lom svjetla
	const refrUV = screenUV.add( Nw.xz.mul( 0.03 ).div( max( dist.mul( 0.08 ), 1 ) ) );
	const sceneZ = perspectiveDepthToViewZ( viewportDepthTexture( refrUV ), cameraNear, cameraFar );
	const sceneZ0 = perspectiveDepthToViewZ( viewportDepthTexture( screenUV ), cameraNear, cameraFar );
	const valid = smoothstep( - 0.05, 0.1, positionView.z.sub( sceneZ ) );
	const uvR = mix( screenUV, refrUV, valid );
	const thick = mix( max( positionView.z.sub( sceneZ0 ), 0 ), max( positionView.z.sub( sceneZ ), 0 ), valid );
	const depthV = thick.mul( abs( V.y ).max( 0.08 ) );
	const behind = viewportSharedTexture( uvR ).rgb;
	const trans = exp( vec3( 0.38, 0.075, 0.06 ).mul( thick ).negate() );
	const scatter = vec3( 0.01, 0.075, 0.085 ).mul( sunCol.mul( 0.1 ).add( 0.25 ) );
	const under = behind.mul( trans ).add( scatter.mul( float( 1 ).sub( exp( thick.mul( - 0.25 ) ) ) ) );
	const NdV = max( dot( Nw, V ), 0 );
	const fresnel = float( 0.02 ).add( pow( float( 1 ).sub( NdV ), 5 ).mul( 0.98 ) );
	const R0 = reflect( V.negate(), Nw );
	const R = vec3( R0.x, abs( R0.y ), R0.z );
	const refl = skyAt( R );
	const RdL = max( dot( R, L ), 0 );
	const spec = pow( RdL, 1800 ).mul( 25 ).add( pow( RdL, 200 ).mul( 0.15 ) );
	// pjena uz obalu
	const fn = mx_noise_float( vec3( wp.xz.mul( 0.9 ), time.mul( 0.4 ) ) ).mul( 0.5 ).add( 0.5 );
	const fn2 = mx_noise_float( vec3( wp.xz.mul( 4.2 ), time.mul( 0.9 ) ) ).mul( 0.5 ).add( 0.5 );
	const foam = smoothstep( 0.22, 0.0, depthV.sub( fn.mul( 0.1 ) ) ).mul( smoothstep( 0.35, 0.65, fn2.add( fn.mul( 0.3 ) ) ) ).mul( smoothstep( 50, 8, dist ) );
	const col = mix( under, refl, fresnel ).add( sunCol.mul( spec ).mul( float( 1 ).sub( foam ) ) );
	const foamCol = vec3( 0.95, 0.95, 0.92 ).mul( sunCol.mul( 0.1 ).add( 0.5 ) );
	mat.colorNode = vec4( mix( behind, mix( col, foamCol, foam.mul( 0.8 ) ), smoothstep( 0.0, 0.05, depthV ) ), 1 );
	const mesh = new THREE.Mesh( new THREE.PlaneGeometry( 4000, 4000 ).rotateX( - Math.PI / 2 ), mat );
	mesh.renderOrder = 5;
	mesh.name = 'more';
	return mesh;

}

// --- trava: pojedinačne vlati po komadima 8×8 m, njihanje na vjetru, svjetlo kroz vlat kad je sunce iza
function bladeGeometry() {

	const levels = [ 0, 0.25, 0.5, 0.72, 0.88 ], pos = [], idx = [];
	for ( const t of levels ) { const w = Math.pow( 1 - t, 0.7 ) * 0.5; pos.push( - w, t, 0, w, t, 0 ); }
	pos.push( 0, 1, 0 );
	for ( let i = 0; i < levels.length - 1; i ++ ) { const a = i * 2; idx.push( a, a + 1, a + 2, a + 1, a + 3, a + 2 ); }
	const last = ( levels.length - 1 ) * 2;
	idx.push( last, last + 1, last + 2 );
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.setIndex( idx );
	return g;

}

function createGrass( sunColor, L, density ) {

	const CH = 8, base = bladeGeometry(), group = new THREE.Group(), rand = mulberry( 77 );
	const m = new THREE.MeshLambertNodeMaterial( { side: THREE.DoubleSide } );
	const A = attribute( 'iA', 'vec4' ), B = attribute( 'iB', 'vec4' ); // (x, y, z, kut), (visina, širina, savijanje, slučajno)
	const root = A.xyz, t = positionLocal.y;
	const dist = length( cameraPosition.xz.sub( root.xz ) );
	const hgt = B.x.mul( smoothstep( 38, 26, dist ) );
	const gust = mx_noise_float( vec3( root.xz.mul( 0.08 ).sub( vec2( time.mul( 0.3 ), time.mul( 0.15 ) ) ), 0 ) ).mul( 0.5 ).add( 0.5 );
	const sway = sin( time.mul( 2.3 ).add( root.x.mul( 0.6 ) ).add( root.z.mul( 0.4 ) ).add( B.w.mul( 6.28 ) ) ).mul( 0.25 );
	const bend = B.z.add( gust.mul( 0.45 ).add( sway.mul( 0.35 ) ) );
	const tt = t.mul( t ), ca = cos( A.w ), sa = sin( A.w );
	const lx = positionLocal.x.mul( B.y ), fwd = bend.mul( tt ).mul( hgt );
	const up = t.mul( hgt ).mul( float( 1 ).sub( bend.mul( tt ).mul( 0.25 ) ) );
	const push = gust.mul( 0.3 ).mul( tt ).mul( hgt );
	m.positionNode = vec3( root.x.add( lx.mul( ca ) ).add( fwd.mul( sa ) ).add( push.mul( 0.8 ) ), root.y.add( up ), root.z.sub( lx.mul( sa ) ).add( fwd.mul( ca ) ).add( push.mul( 0.6 ) ) );
	const r = B.w;
	const baseC = mix( vec3( 0.035, 0.05, 0.015 ), vec3( 0.05, 0.055, 0.02 ), r );
	const tipC = mix( vec3( 0.3, 0.38, 0.11 ), vec3( 0.46, 0.44, 0.2 ), r.mul( r ) );
	m.colorNode = mix( baseC, tipC, smoothstep( 0.0, 0.9, t ) );
	m.emissiveNode = Fn( () => {

		const V = normalize( cameraPosition.sub( root ) );
		const back = pow( max( dot( V.negate(), L ), 0 ), 3 );
		return tipC.mul( vec3( sunColor.r, sunColor.g, sunColor.b ) ).mul( back.mul( 1.2 ).add( 0.04 ) ).mul( t );

	} )();
	m.aoNode = mix( float( 0.3 ), float( 1 ), t );
	for ( let cz = - 32; cz < 32; cz += CH ) for ( let cx = - 32; cx < 32; cx += CH ) {

		const target = CH * CH * density;
		const Av = new Float32Array( target * 4 ), Bv = new Float32Array( target * 4 );
		let n = 0;
		for ( let k = 0; k < target * 2 && n < target; k ++ ) {

			const x = cx + rand() * CH, z = cz + rand() * CH, g = grassAt( x, z );
			if ( rand() > g * 1.15 ) continue;
			Av.set( [ x, heightAt( x, z ) - 0.02, z, rand() * 6.283 ], n * 4 );
			const q = rand();
			Bv.set( [ ( 0.07 + q * q * 0.22 ) * ( 0.55 + g * 0.6 ), 0.012 + rand() * 0.01, ( rand() - 0.3 ) * 0.5, rand() ], n * 4 );
			n ++;

		}

		if ( n < 10 ) continue;
		const geo = new THREE.InstancedBufferGeometry();
		geo.index = base.index;
		geo.setAttribute( 'position', base.getAttribute( 'position' ) );
		geo.instanceCount = n;
		geo.setAttribute( 'iA', new THREE.InstancedBufferAttribute( Av.slice( 0, n * 4 ), 4 ) );
		geo.setAttribute( 'iB', new THREE.InstancedBufferAttribute( Bv.slice( 0, n * 4 ), 4 ) );
		const cy = heightAt( cx + CH / 2, cz + CH / 2 );
		geo.boundingSphere = new THREE.Sphere( new THREE.Vector3( cx + CH / 2, cy, cz + CH / 2 ), CH * 0.75 + 3 );
		const mesh = new THREE.Mesh( geo, m );
		mesh.receiveShadow = true;
		mesh.userData.c = new THREE.Vector2( cx + CH / 2, cz + CH / 2 );
		group.add( mesh );

	}

	group.userData.update = cam => { for ( const c of group.children ) c.visible = Math.hypot( c.userData.c.x - cam.position.x, c.userData.c.y - cam.position.z ) < 44; };
	return group;

}

// --- modeli (Poly Haven, CC0)
const gltfLoader = new GLTFLoader().setMeshoptDecoder( MeshoptDecoder );
function release( root ) {

	// dekodirana slika ne treba nakon slanja na GPU (memorija na iPhoneu)
	const bySource = new Map();
	root.traverse( o => {

		for ( const m of o.material ? [ o.material ].flat() : [] ) for ( const k in m ) {

			const t = m[ k ];
			if ( ! t?.isTexture || typeof t.image?.close !== 'function' ) continue;
			if ( ! bySource.has( t.source ) ) bySource.set( t.source, new Set() );
			bySource.get( t.source ).add( t );

		}

	} );
	for ( const [ source, texs ] of bySource ) {

		const pending = new Set( texs );
		for ( const t of texs ) t.onUpdate = () => { t.onUpdate = null; pending.delete( t ); if ( pending.size === 0 ) source.data?.close(); };

	}

	return root;

}

const loadModel = name => gltfLoader.loadAsync( `../assets/models/${name}.glb` ).then( g => release( g.scene ) );

function leafify( src, sunCol, L ) {

	const m = new THREE.MeshStandardNodeMaterial( { roughness: 0.75, metalness: 0, alphaTest: 0.45, side: THREE.DoubleSide } );
	m.map = src.map; m.normalMap = src.normalMap; m.roughnessMap = src.roughnessMap; m.alphaMap = src.alphaMap;
	m.positionNode = Fn( () => {

		const p = positionLocal.toVar();
		const h = max( p.y.sub( 0.6 ), 0 );
		const ph = time.mul( 1.2 ).add( positionWorld.x.mul( 0.35 ) ).add( positionWorld.z.mul( 0.27 ) );
		const sway = sin( ph ).mul( 0.5 ).add( sin( ph.mul( 2.7 ).add( 1.3 ) ).mul( 0.25 ) );
		const flutter = sin( time.mul( 8 ).add( positionWorld.x.mul( 4.1 ) ).add( positionWorld.y.mul( 3.3 ) ) ).mul( 0.01 );
		p.x.addAssign( sway.mul( h ).mul( 0.015 ).add( flutter ) );
		p.z.addAssign( sway.mul( h ).mul( 0.009 ).add( flutter ) );
		return p;

	} )();
	m.emissiveNode = Fn( () => {

		const V = normalize( cameraPosition.sub( positionWorld ) );
		const back = pow( max( dot( V.negate(), L ), 0 ), 4 );
		const alb = src.map ? texture( src.map, uv() ).rgb : vec3( 0.3, 0.35, 0.15 );
		return alb.mul( sunCol ).mul( back.mul( 0.5 ).add( 0.02 ) );

	} )();
	return m;

}

function instances( root, mats, { cast = true, leaves } = {} ) {

	const g = new THREE.Group();
	root.updateMatrixWorld( true );
	const m4 = new THREE.Matrix4();
	root.traverse( o => {

		if ( ! o.isMesh ) return;
		let mat = o.material;
		if ( leaves && /leaves|leaf/i.test( mat.name ) ) mat = leaves( mat );
		else if ( mat.transparent && mat.alphaTest === 0 ) { mat.transparent = false; mat.alphaTest = 0.5; }
		const im = new THREE.InstancedMesh( o.geometry, mat, mats.length );
		mats.forEach( ( M, i ) => im.setMatrixAt( i, m4.multiplyMatrices( M, o.matrixWorld ) ) );
		im.castShadow = cast; im.receiveShadow = true;
		im.computeBoundingSphere();
		g.add( im );

	} );
	return g;

}

const trs = ( x, y, z, ry = 0, s = 1, rx = 0, rz = 0 ) => new THREE.Matrix4().compose( new THREE.Vector3( x, y, z ), new THREE.Quaternion().setFromEuler( new THREE.Euler( rx, ry, rz, 'YXZ' ) ), new THREE.Vector3( s, s, s ) );

function mulberry( a ) {

	return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul( a ^ a >>> 15, 1 | a ); t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t; return ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296; };

}

export async function createIsland( renderer, scene, { onProgress, lite = false } = {} ) {

	const texLoader = new THREE.TextureLoader();
	const loadTex = async ( url, srgb ) => { const t = await texLoader.loadAsync( url ); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; onProgress?.(); return t; };
	const skyTex = { rgb: await loadTex( 'assets/nebo.webp' ), gain: await loadTex( 'assets/nebo_g.webp' ) };
	for ( const t of [ skyTex.rgb, skyTex.gain ] ) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; }
	const tex = {};
	await Promise.all( [ 'sand', 'soil', 'grass', 'rock' ].map( async n => { tex[ n ] = { a: await loadTex( `../assets/tex/${n}_a.webp`, true ), n: await loadTex( `../assets/tex/${n}_n.webp` ) }; } ) );

	// nebo, okolinsko svjetlo, sunce, magla
	const skyAt = skyNode( skyTex, 3000 );
	const skyBg = uniform( 0.85 );
	scene.backgroundNode = skyAt( positionWorldDirection ).mul( skyBg );
	const envScene = new THREE.Scene();
	envScene.backgroundNode = skyNode( skyTex, 12 )( positionWorldDirection );
	const ground = new THREE.Mesh( new THREE.CircleGeometry( 500, 32 ).rotateX( - Math.PI / 2 ), new THREE.MeshBasicNodeMaterial( { color: new THREE.Color( 0.16, 0.15, 0.11 ) } ) );
	ground.position.y = - 2;
	envScene.add( ground );
	const cubeRT = new THREE.CubeRenderTarget( 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } );
	const cubeCam = new THREE.CubeCamera( 0.5, 2000, cubeRT );
	cubeCam.position.set( 0, 1, 0 );
	envScene.add( cubeCam );
	cubeCam.update( renderer, envScene );
	scene.environment = cubeRT.texture;
	scene.environmentIntensity = 0.5;

	const sunColor = new THREE.Color( 1.0, 0.95, 0.88 );
	const SUN_I = 5.5;
	const sun = new THREE.DirectionalLight( sunColor, SUN_I );
	sun.castShadow = true;
	sun.shadow.mapSize.set( lite ? 2048 : 4096, lite ? 2048 : 4096 );
	const S = 9;
	Object.assign( sun.shadow.camera, { left: - S, right: S, top: S, bottom: - S, near: 1, far: 80 } );
	sun.shadow.bias = - 0.0003;
	sun.shadow.normalBias = 0.02;
	scene.add( sun, sun.target );
	scene.add( new THREE.HemisphereLight( 0x9fb4d0, 0x6b5a40, 0.35 ) ); // odbijeno svjetlo s tla (donje plohe)
	const L = vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z ), sunCol = vec3( sunColor.r, sunColor.g, sunColor.b ).mul( SUN_I );

	const fogColor = Fn( () => { const d = normalize( positionWorld.sub( cameraPosition ) ).toVar(); d.y.assign( max( d.y.mul( 0.3 ), 0.01 ) ); return skyAt( d ).mul( 0.6 ); } )();
	const fogF = Fn( () => { const dist = length( positionWorld.sub( cameraPosition ) ); return float( 1 ).sub( exp( dist.mul( - 0.0004 ) ) ).add( smoothstep( 200, 1500, dist ).mul( 0.7 ) ).clamp( 0, 1 ); } )();
	if ( ! new URLSearchParams( location.search ).get( 'no' )?.includes( 'fog' ) ) scene.fogNode = fog( fogColor, fogF );

	const terrain = terrainMesh( tex, SUN_DIR );
	scene.add( terrain );
	const grass = createGrass( sunColor, L, lite ? 30 : 60 );
	scene.add( grass );
	const sea = waterMesh( skyAt, sunCol, L );
	scene.add( sea );
	// tamno dno daleko od otoka (ispod mreže terena)
	const deep = new THREE.Mesh( new THREE.CircleGeometry( 1500, 32 ).rotateX( - Math.PI / 2 ), new THREE.MeshBasicNodeMaterial( { color: new THREE.Color( 0.05, 0.07, 0.07 ) } ) );
	deep.position.y = - 10.5;
	scene.add( deep );

	// --- raslinje i predmeti
	const colliders = []; // [x, z, r]
	const leaves = src => leafify( src, sunCol, L );
	const rand = mulberry( 7 );
	const names = [ 'island_tree_01', 'shrub_02', 'shrub_04', 'shrub_sorrel_01', 'boulder_01', 'coast_land_rocks_03', 'modular_wooden_pier', 'stone_fire_pit', 'wooden_barrels_01', 'wooden_crate_01', 'wooden_lantern_01', 'sand_rocks_small_01' ];
	const models = {};
	await Promise.all( names.map( n => loadModel( n ).then( m => { models[ n ] = m; onProgress?.(); } ) ) );
	const place = ( name, list, opts ) => { const g = instances( models[ name ], list, opts ); scene.add( g ); return g; };
	const at = ( x, z, dy = 0 ) => heightAt( x, z ) + dy;

	const trees = [ [ - 7, 10, 0.4, 1.25 ], [ 1, 12.5, 2.3, 1.1 ], [ - 13, 3, 4.1, 1.2 ], [ 9, 4, 5.6, 1.0 ] ];
	place( 'island_tree_01', trees.map( ( [ x, z, r, s ] ) => trs( x, at( x, z, - 0.15 ), z, r, s ) ), { leaves } );
	for ( const [ x, z ] of trees ) colliders.push( [ x, z, 0.55 ] );

	// grmlje po travi (ne na čistini i ne na plaži)
	const shrubs = { shrub_02: [], shrub_04: [], shrub_sorrel_01: [] };
	const keys = Object.keys( shrubs );
	for ( let t = 0, made = 0; made < 34 && t < 2000; t ++ ) {

		const x = ( rand() - 0.5 ) * 50, z = ( rand() - 0.5 ) * 50, h = heightAt( x, z );
		if ( h < 1.2 || Math.hypot( x - CLEARING.x, z - CLEARING.z ) < CLEARING.r + 3.5 || normalAt( x, z ).y < 0.9 ) continue;
		const k = keys[ made % 3 ], s = k === 'shrub_sorrel_01' ? 0.8 + rand() * 0.5 : 0.7 + rand() * 0.6;
		shrubs[ k ].push( trs( x, h - 0.05, z, rand() * 6.28, s ) );
		if ( k !== 'shrub_sorrel_01' ) colliders.push( [ x, z, 0.45 * s ] );
		made ++;

	}

	for ( const k of keys ) place( k, shrubs[ k ], { leaves, cast: k !== 'shrub_sorrel_01' } );

	const boulders = [ [ - 10, - 2, 0.7 ], [ - 1.5, 6, 0.5 ], [ 6.5, - 3, 0.45 ], [ 14, 9, 0.6 ] ];
	place( 'boulder_01', boulders.map( ( [ x, z, s ] ) => trs( x, at( x, z, - 0.15 * s ), z, x * 1.7, s ) ) );
	for ( const [ x, z, s ] of boulders ) colliders.push( [ x, z, 1.1 * s ] );
	// stijene na obali (ulaze u more)
	const rocks = [];
	for ( const th of [ 0.3, 1.9, 2.9, 4.0, 5.4 ] ) {

		const R = islandR( th ) * 1.0, x = Math.cos( th ) * R, z = Math.sin( th ) * R;
		rocks.push( trs( x, at( x, z, - 0.4 ), z, th + 1.2, 0.55 + rand() * 0.2 ) );
		colliders.push( [ x, z, 2.2 ] );

	}

	place( 'coast_land_rocks_03', rocks );
	const pebble = [];
	for ( let i = 0; i < 14; i ++ ) { const th = rand() * 6.28, R = islandR( th ) * ( 0.88 + rand() * 0.1 ); pebble.push( trs( Math.cos( th ) * R, at( Math.cos( th ) * R, Math.sin( th ) * R, - 0.05 ), Math.sin( th ) * R, rand() * 6.28, 0.6 + rand() * 0.5 ) ); }
	place( 'sand_rocks_small_01', pebble, { cast: false } );

	// kutak uz čistinu: ognjište, bačve, sanduk, fenjer
	const C = CLEARING;
	place( 'stone_fire_pit', [ trs( C.x + 2.6, at( C.x + 2.6, C.z + 2.2 ), C.z + 2.2, 0, 1 ) ] );
	colliders.push( [ C.x + 2.6, C.z + 2.2, 0.75 ] );
	place( 'wooden_barrels_01', [ trs( C.x - 4.4, at( C.x - 4.4, C.z + 1.5 ), C.z + 1.5, 0.6, 1 ) ] );
	colliders.push( [ C.x - 4.4, C.z + 1.5, 0.9 ] );
	place( 'wooden_crate_01', [ trs( C.x - 3.6, at( C.x - 3.6, C.z - 0.4 ), C.z - 0.4, 0.3, 1.1 ) ] );
	colliders.push( [ C.x - 3.6, C.z - 0.4, 0.45 ] );
	place( 'wooden_lantern_01', [ trs( C.x - 3.6, at( C.x - 3.6, C.z - 0.4, 0.55 ), C.z - 0.4, 0.8, 1.1 ) ] );

	// mol: od plaže prema moru (prema -z), visina hodanja iz zraka bačenih na njegove daske
	const pier = models.modular_wooden_pier;
	pier.rotation.y = Math.PI;
	pier.updateMatrixWorld( true );
	const pb = new THREE.Box3().setFromObject( pier );
	let shoreZ = - 10;
	while ( heightAt( 7, shoreZ ) > 0.2 && shoreZ > - 40 ) shoreZ -= 0.25;
	const px = 7 - ( pb.min.x + pb.max.x ) / 2, pz = shoreZ + 2.6 - pb.max.z;
	pier.position.set( px, - 0.05, pz );
	pier.traverse( o => { if ( o.isMesh ) { o.castShadow = true; o.receiveShadow = true; } } );
	scene.add( pier );
	pier.updateMatrixWorld( true );
	const deck = { box: new THREE.Box3().setFromObject( pier ), step: 0.2, h: null, nx: 0, nz: 0 };
	{

		const b = deck.box, ray = new THREE.Raycaster();
		deck.nx = Math.ceil( ( b.max.x - b.min.x ) / deck.step ) + 1; deck.nz = Math.ceil( ( b.max.z - b.min.z ) / deck.step ) + 1;
		deck.h = new Float32Array( deck.nx * deck.nz ).fill( - 99 );
		const down = new THREE.Vector3( 0, - 1, 0 ), o = new THREE.Vector3();
		for ( let j = 0; j < deck.nz; j ++ ) for ( let i = 0; i < deck.nx; i ++ ) {

			o.set( b.min.x + i * deck.step, b.max.y + 1, b.min.z + j * deck.step );
			ray.set( o, down );
			const hit = ray.intersectObject( pier, true )[ 0 ];
			if ( hit && hit.face && hit.face.normal.clone().transformDirection( hit.object.matrixWorld ).y > 0.7 ) deck.h[ j * deck.nx + i ] = hit.point.y;

		}

	}

	const deckAt = ( x, z ) => {

		const b = deck.box;
		if ( x < b.min.x || x > b.max.x || z < b.min.z || z > b.max.z ) return - 99;
		const i = Math.round( ( x - b.min.x ) / deck.step ), j = Math.round( ( z - b.min.z ) / deck.step );
		return deck.h[ j * deck.nx + i ];

	};

	// tlo za hodanje: teren ili daske mola (ako su iznad terena)
	const groundAt = ( x, z ) => { const t = heightAt( x, z ), d = deckAt( x, z ); return d > t - 0.3 && d > - 50 ? Math.max( d, t ) : t; };
	const walkable = ( x, z ) => heightAt( x, z ) > - 0.12 || deckAt( x, z ) > - 50;

	// sjena prati lik
	const update = ( focus, camera ) => {

		if ( camera ) grass.userData.update( camera );
		sun.target.position.copy( focus );
		sun.position.copy( focus ).addScaledVector( SUN_DIR, 40 );

	};

	return { grass, sun, sunColor, skyAt, skyBg, terrain, sea, groundAt, walkable, colliders, update, deckAt, pierBox: deck.box };

}

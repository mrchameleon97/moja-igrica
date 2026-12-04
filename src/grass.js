// Suha mediteranska trava: pojedinačne vlati (instancirano po komadima 12×12 m), njihanje na vjetru,
// svjetlo kroz vlat kad je sunce iza, nestaje s udaljenošću.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, vec4, float, positionLocal, instancedBufferAttribute, time, sin, cos, mix, smoothstep, cameraPosition,
	normalize, dot, max, pow, length, mx_noise_float, vec2, cameraViewMatrix, uniform, attribute
} from 'three/tsl';
import { X0, Z0, SIZE, N, CELL } from './world.js';
import { mulberry32 } from './noise.js';
import { SUN_DIR } from './sky.js';
import { wind } from './props.js';

const CHUNK = 12;
export const grassRange = uniform( 48 );

function bladeGeometry() {

	const levels = [ 0, 0.22, 0.45, 0.68, 0.86 ];
	const pos = [], idx = [];
	for ( const t of levels ) {

		const w = Math.pow( 1 - t, 0.7 ) * 0.5;
		pos.push( - w, t, 0, w, t, 0 );

	}

	pos.push( 0, 1, 0 );
	for ( let i = 0; i < levels.length - 1; i ++ ) {

		const a = i * 2;
		idx.push( a, a + 1, a + 2, a + 1, a + 3, a + 2 );

	}

	const last = ( levels.length - 1 ) * 2;
	idx.push( last, last + 1, last + 2 );
	const g = new THREE.BufferGeometry();
	g.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	g.setIndex( idx );
	return g;

}

export function createGrass( world, heightAt, sunColor, { density = 30 } = {} ) {

	const { G } = world;
	const grassAt = ( x, z ) => {

		const fx = ( x - X0 ) / CELL, fz = ( z - Z0 ) / CELL;
		const i = Math.max( 0, Math.min( N - 1, Math.round( fx ) ) ), j = Math.max( 0, Math.min( N - 1, Math.round( fz ) ) );
		return G[ j * N + i ];

	};

	const base = bladeGeometry();
	const group = new THREE.Group();
	const rand = mulberry32( 77 );

	// zajednički materijal; podaci instanci se mijenjaju po komadu
	// jedan materijal za sve komade; podaci instanci su atributi geometrije (iA, iB)
	const makeMaterial = () => {

		const m = new THREE.MeshLambertNodeMaterial( { side: THREE.DoubleSide } );
		const A = attribute( 'iA', 'vec4' ); // x, y, z, kut
		const B = attribute( 'iB', 'vec4' ); // visina, širina, savijanje, nasumično
		const root = A.xyz;
		const t = positionLocal.y;
		const dist = length( cameraPosition.xz.sub( root.xz ) );
		const fade = smoothstep( grassRange, grassRange.mul( 0.72 ), dist );
		const hgt = B.x.mul( fade );
		// vjetar: valovi koji prelaze preko livade + sitno treperenje
		const gust = mx_noise_float( vec3( root.xz.mul( 0.07 ).sub( vec2( time.mul( 0.25 ), time.mul( 0.12 ) ) ), 0 ) ).mul( 0.5 ).add( 0.5 );
		const sway = sin( time.mul( 2.1 ).add( root.x.mul( 0.6 ) ).add( root.z.mul( 0.4 ) ).add( B.w.mul( 6.28 ) ) ).mul( 0.25 );
		const bend = B.z.add( gust.mul( 0.55 ).add( sway.mul( 0.4 ) ).mul( wind ) );
		const tt = t.mul( t );
		const ca = cos( A.w ), sa = sin( A.w );
		const lx = positionLocal.x.mul( B.y );
		const fwd = bend.mul( tt ).mul( hgt );
		const up = t.mul( hgt ).mul( float( 1 ).sub( bend.mul( tt ).mul( 0.25 ) ) );
		// lokalno: x (širina), up, fwd (savijanje) -> zakreni oko y
		const wx = lx.mul( ca ).add( fwd.mul( sa ) );
		const wz = lx.mul( sa ).negate().add( fwd.mul( ca ) );
		// sve vlati malo naginju niz vjetar
		const windDir = vec2( 0.8, 0.6 );
		const push = gust.mul( 0.35 ).mul( wind ).mul( tt ).mul( hgt );
		m.positionNode = vec3( root.x.add( wx ).add( windDir.x.mul( push ) ), root.y.add( up ), root.z.add( wz ).add( windDir.y.mul( push ) ) );

		// boja: tamna olivna baza -> zlatni vrh, uz varijacije
		const r = B.w;
		const baseC = mix( vec3( 0.09, 0.085, 0.035 ), vec3( 0.06, 0.08, 0.03 ), r );
		const tipC = mix( vec3( 0.62, 0.5, 0.26 ), vec3( 0.42, 0.44, 0.2 ), r.mul( r ) );
		const col = mix( baseC, tipC, smoothstep( 0.0, 0.85, t ) );
		m.colorNode = col;
		// normala: stvarna normala vlati (nisko sunce lijepo ocrta vlati); Lambert bez zrcalnog odsjaja,
		// jer Fresnel pod kosim kutom odbija nebo i vlati pobijele
		const L = vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z );
		m.emissiveNode = Fn( () => {

			const V = normalize( cameraPosition.sub( root ) );
			const back = pow( max( dot( V.negate(), L ), 0 ), 3 );
			return tipC.mul( vec3( sunColor.r, sunColor.g, sunColor.b ) ).mul( back.mul( 1.1 ).add( 0.03 ) ).mul( t );

		} )();
		m.aoNode = mix( float( 0.25 ), float( 1 ), t );
		return m;

	};

	const material = makeMaterial();
	let total = 0;
	for ( let cz = Z0; cz < Z0 + SIZE; cz += CHUNK ) for ( let cx = X0; cx < X0 + SIZE; cx += CHUNK ) {

		// koliko trave ima u komadu
		let gsum = 0;
		for ( let s = 0; s < 16; s ++ ) gsum += grassAt( cx + ( s % 4 + 0.5 ) * CHUNK / 4, cz + ( Math.floor( s / 4 ) + 0.5 ) * CHUNK / 4 );
		if ( gsum < 0.05 ) continue;
		const target = Math.round( CHUNK * CHUNK * density * gsum / 16 * 1.25 );
		const A = new Float32Array( target * 4 ), Bv = new Float32Array( target * 4 );
		let n = 0;
		for ( let k = 0; k < target * 2 && n < target; k ++ ) {

			const x = cx + rand() * CHUNK, z = cz + rand() * CHUNK;
			const g = grassAt( x, z );
			if ( rand() > g ) continue;
			const y = heightAt( x, z );
			if ( y < 0.4 ) continue;
			A[ n * 4 ] = x; A[ n * 4 + 1 ] = y - 0.03; A[ n * 4 + 2 ] = z; A[ n * 4 + 3 ] = rand() * Math.PI * 2;
			const r = rand();
			Bv[ n * 4 ] = ( 0.28 + r * r * 0.55 ) * ( 0.6 + g * 0.5 );
			Bv[ n * 4 + 1 ] = 0.022 + rand() * 0.018;
			Bv[ n * 4 + 2 ] = ( rand() - 0.3 ) * 0.5;
			Bv[ n * 4 + 3 ] = rand();
			n ++;

		}

		if ( ! n ) continue;
		const geo = new THREE.InstancedBufferGeometry();
		geo.index = base.index;
		geo.setAttribute( 'position', base.getAttribute( 'position' ) );
		geo.instanceCount = n;
		geo.setAttribute( 'iA', new THREE.InstancedBufferAttribute( A.slice( 0, n * 4 ), 4 ) );
		geo.setAttribute( 'iB', new THREE.InstancedBufferAttribute( Bv.slice( 0, n * 4 ), 4 ) );
		const mesh = new THREE.Mesh( geo, material );
		const cyAvg = heightAt( cx + CHUNK / 2, cz + CHUNK / 2 );
		geo.boundingSphere = new THREE.Sphere( new THREE.Vector3( cx + CHUNK / 2, cyAvg, cz + CHUNK / 2 ), CHUNK * 0.8 + 4 );
		geo.boundingBox = new THREE.Box3( new THREE.Vector3( cx, cyAvg - 8, cz ), new THREE.Vector3( cx + CHUNK, cyAvg + 8, cz + CHUNK ) );
		mesh.receiveShadow = true;
		mesh.castShadow = false;
		mesh.userData.center = new THREE.Vector2( cx + CHUNK / 2, cz + CHUNK / 2 );
		group.add( mesh );
		total += n;

	}

	group.userData.total = total;
	group.userData.update = camera => {

		const r = grassRange.value + CHUNK;
		for ( const m of group.children ) m.visible = Math.hypot( m.userData.center.x - camera.position.x, m.userData.center.y - camera.position.z ) < r;

	};

	return group;

}

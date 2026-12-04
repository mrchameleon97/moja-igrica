// Teren uvale: mreža 650² (0.4 m), pet fotoskeniranih slojeva miješanih po visini zrnaca,
// triplanarna stijena na strminama, mokra obala, kaustike pod vodom.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, vec4, float, texture, positionWorld, normalLocal, smoothstep, mix, max, min, sqrt, abs, pow,
	normalize, cameraViewMatrix, time, mx_noise_float, mx_worley_noise_float, attribute, clamp, dot, uniform
} from 'three/tsl';
import { X0, Z0, N, CELL } from './world.js';
import { SUN_DIR } from './sky.js';

export const waterLevel = uniform( 0 );

const LAYERS = [
	// ime, veličina pločice (m), jačina normale
	[ 'pebbles', 1.25, 1.2 ],
	[ 'sand', 2.6, 1.0 ],
	[ 'soil', 2.4, 1.0 ],
	[ 'grass', 2.2, 0.9 ],
	[ 'rock', 3.2, 1.3 ]
];

export async function loadGroundTextures( base, onEach ) {

	const loader = new THREE.TextureLoader();
	const out = {};
	await Promise.all( LAYERS.map( async ( [ name ] ) => {

		const [ a, n ] = await Promise.all( [ loader.loadAsync( `${base}${name}_a.webp` ), loader.loadAsync( `${base}${name}_n.webp` ) ] );
		a.colorSpace = THREE.SRGBColorSpace;
		n.colorSpace = THREE.NoColorSpace;
		// bez okretanja (isto ponašanje za kopiranje u polje tekstura na WebGPU i WebGL)
		a.flipY = n.flipY = false;
		a.generateMipmaps = n.generateMipmaps = false;
		a.minFilter = n.minFilter = THREE.LinearFilter;
		out[ name ] = { a, n };
		onEach?.();

	} ) );
	return out;

}

// Slojevi se slažu u polja tekstura (2048² i 1024²): 4 teksture umjesto 10, jer shader smije
// imati najviše 16 tekstura (WebGPU i WebGL na mobitelima), a sjene i okolina trebaju svoje.
const GROUPS = { big: [ 'pebbles', 'soil' ], small: [ 'sand', 'grass', 'rock' ] };

export function packGroundTextures( renderer, tex ) {

	const isGPU = renderer.backend.isWebGPUBackend === true;
	const out = { layer: {} };
	for ( const [ g, names ] of Object.entries( GROUPS ) ) {

		out[ g ] = {};
		for ( const key of [ 'a', 'n' ] ) {

			const { width: w, height: h } = tex[ names[ 0 ] ][ key ].image;
			const arr = new THREE.DataArrayTexture( new Uint8Array( w * h * 4 * names.length ), w, h, names.length );
			arr.colorSpace = key === 'a' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
			arr.wrapS = arr.wrapT = THREE.RepeatWrapping;
			arr.magFilter = THREE.LinearFilter;
			arr.minFilter = THREE.LinearMipmapLinearFilter;
			arr.generateMipmaps = true;
			arr.anisotropy = 8;
			arr.flipY = false;
			arr.premultiplyAlpha = false;
			arr.needsUpdate = true;
			renderer.initTexture( arr );
			arr.image.data = null; // nule su poslužile samo za alokaciju
			names.forEach( ( name, i ) => {

				const src = tex[ name ][ key ];
				if ( isGPU ) renderer.initTexture( src );
				renderer.copyTextureToTexture( src, arr, null, new THREE.Vector3( 0, 0, i ) );
				src.dispose();
				tex[ name ][ key ] = null; // izvorna slika više ne treba
				out.layer[ name ] = [ g, i ];

			} );
			out[ g ][ key ] = arr;

		}

	}

	return out;

}

export function createTerrain( world, tex ) {

	const { H, S, B, G } = world;
	const geo = new THREE.BufferGeometry();
	const pos = new Float32Array( N * N * 3 );
	const nor = new Float32Array( N * N * 3 );
	const shore = new Float32Array( N * N * 3 );
	for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

		const k = j * N + i;
		pos[ k * 3 ] = X0 + i * CELL;
		pos[ k * 3 + 1 ] = H[ k ];
		pos[ k * 3 + 2 ] = Z0 + j * CELL;
		const hl = H[ j * N + Math.max( 0, i - 1 ) ], hr = H[ j * N + Math.min( N - 1, i + 1 ) ];
		const hd = H[ Math.max( 0, j - 1 ) * N + i ], hu = H[ Math.min( N - 1, j + 1 ) * N + i ];
		const nx = hl - hr, nz = hd - hu, ny = 2 * CELL;
		const l = Math.hypot( nx, ny, nz );
		nor[ k * 3 ] = nx / l;
		nor[ k * 3 + 1 ] = ny / l;
		nor[ k * 3 + 2 ] = nz / l;
		shore[ k * 3 ] = S[ k ];
		shore[ k * 3 + 1 ] = B[ k ];
		shore[ k * 3 + 2 ] = G[ k ];

	}

	const idx = new Uint32Array( ( N - 1 ) * ( N - 1 ) * 6 );
	let o = 0;
	for ( let j = 0; j < N - 1; j ++ ) for ( let i = 0; i < N - 1; i ++ ) {

		const a = j * N + i, b = a + 1, c = a + N, d = c + 1;
		idx[ o ++ ] = a; idx[ o ++ ] = c; idx[ o ++ ] = b;
		idx[ o ++ ] = b; idx[ o ++ ] = c; idx[ o ++ ] = d;

	}

	geo.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	geo.setAttribute( 'normal', new THREE.BufferAttribute( nor, 3 ) );
	geo.setAttribute( 'shore', new THREE.BufferAttribute( shore, 3 ) );
	geo.setIndex( new THREE.BufferAttribute( idx, 1 ) );
	geo.computeBoundingSphere();

	const mat = new THREE.MeshStandardNodeMaterial( { roughness: 1, metalness: 0 } );
	const shoreAttr = attribute( 'shore', 'vec3' );

	// Sve je izraz (bez Fn) pa se zajednički dijelovi grafa izračunaju jednom.
	const wp = positionWorld;
	const Ng = normalize( normalLocal );
	const s = shoreAttr.x, bw = shoreAttr.y;
	const y = wp.y;

	// --- maske slojeva
	const n1 = mx_noise_float( wp.xz.mul( 0.045 ) );
	const n2 = mx_noise_float( wp.xz.mul( 0.13 ).add( 17.3 ) );
	const slope = float( 1 ).sub( Ng.y );
	const wPebble = bw.mul( smoothstep( 13.5, 9.5, s.add( n2.mul( 2.5 ) ) ) ).mul( smoothstep( - 9, - 4, s ) );
	const wSand = smoothstep( - 0.6, - 2.4, y ).mul( float( 1 ).sub( wPebble ) ).add( float( 1 ).sub( bw ).mul( smoothstep( 1.5, - 1.0, s ) ).mul( 0.4 ) );
	const land = smoothstep( 0.5, 3.0, s ).mul( float( 1 ).sub( wPebble ) );
	const wGrass = land.mul( shoreAttr.z ).mul( 1.1 );
	const wSoil = land.mul( float( 1 ).sub( wGrass ) ).mul( 0.9 ).add( 0.02 );
	const wRock = smoothstep( 0.22, 0.42, slope.add( n2.mul( 0.08 ) ) ).add( float( 1 ).sub( bw ).mul( smoothstep( 7, 1, s ) ).mul( smoothstep( - 0.5, 0.5, s ) ) ).clamp( 0, 1 );

	const smp = ( name, tile ) => {

		const uv = wp.xz.div( tile );
		const [ g, i ] = tex.layer[ name ];
		return [ texture( tex[ g ].a, uv ).depth( i ), texture( tex[ g ].n, uv ).depth( i ) ];

	};

	const [ pA, pN ] = smp( 'pebbles', LAYERS[ 0 ][ 1 ] );
	const [ sA, sN ] = smp( 'sand', LAYERS[ 1 ][ 1 ] );
	const [ oA, oN ] = smp( 'soil', LAYERS[ 2 ][ 1 ] );
	const [ gA, gN ] = smp( 'grass', LAYERS[ 3 ][ 1 ] );

	// stijena triplanarno
	const b4 = pow( abs( Ng ), vec3( 4 ) );
	const blend = b4.div( b4.x.add( b4.y ).add( b4.z ) );
	const rt = LAYERS[ 4 ][ 1 ];
	const [ rg, ri ] = tex.layer.rock;
	const rock = ( k, uv ) => texture( tex[ rg ][ k ], uv ).depth( ri );
	const rAx = rock( 'a', wp.zy.div( rt ) ), rAy = rock( 'a', wp.xz.div( rt ) ), rAz = rock( 'a', wp.xy.div( rt ) );
	const rNx = rock( 'n', wp.zy.div( rt ) ), rNy = rock( 'n', wp.xz.div( rt ) ), rNz = rock( 'n', wp.xy.div( rt ) );
	const rA = rAx.mul( blend.x ).add( rAy.mul( blend.y ) ).add( rAz.mul( blend.z ) );

	// --- miješanje po visini (oblutci "proviruju" kroz pijesak itd.)
	const tP = wPebble.add( pA.a.mul( 0.6 ) );
	const tS = wSand.add( sA.a.mul( 0.4 ) );
	const tO = wSoil.add( oA.a.mul( 0.5 ) );
	const tG = wGrass.add( gA.a.mul( 0.5 ) );
	const tR = wRock.mul( 1.2 ).add( rA.a.mul( 0.6 ) );
	const m = max( max( max( tP, tS ), max( tO, tG ) ), tR ).sub( 0.22 );
	const bP = max( tP.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wPebble ) );
	const bS = max( tS.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wSand ) );
	const bO = max( tO.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wSoil ) );
	const bG = max( tG.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wGrass ) );
	const bR = max( tR.sub( m ), 0 ).mul( smoothstep( 0, 0.05, wRock ) );
	const sum = bP.add( bS ).add( bO ).add( bG ).add( bR ).add( 1e-4 );

	const albedo0 = pA.rgb.mul( bP ).add( sA.rgb.mul( bS ) ).add( oA.rgb.mul( bO ) ).add( gA.rgb.mul( bG ) ).add( rA.rgb.mul( bR ) ).div( sum );

	// tangentne normale planarnih slojeva (xz projekcija, UDN)
	// (slike nisu okrenute: v raste prema dolje u slici, pa zelenom kanalu treba suprotni predznak)
	const tn = ( n, k ) => n.rg.mul( 2 ).sub( 1 ).mul( vec2( k, - k ) );
	const tY = tn( pN, 1.2 ).mul( bP ).add( tn( sN, 1.0 ).mul( bS ) ).add( tn( oN, 1.0 ).mul( bO ) ).add( tn( gN, 0.9 ).mul( bG ) ).add( tn( rNy, 1.3 ).mul( bR.mul( blend.y ) ) ).div( sum );
	const nPlanar = vec3( tY.x.add( Ng.x ), Ng.y, tY.y.add( Ng.z ) );
	const tx = tn( rNx, 1.3 ), tz = tn( rNz, 1.3 );
	const nX = vec3( Ng.x, tx.y.add( Ng.y ), tx.x.add( Ng.z ) );
	const nZ = vec3( tz.x.add( Ng.x ), tz.y.add( Ng.y ), Ng.z );
	const rockSide = bR.div( sum ).mul( float( 1 ).sub( blend.y ) );
	const nW = normalize( nPlanar.mul( float( 1 ).sub( rockSide ) ).add( nX.mul( blend.x.mul( rockSide ) ) ).add( nZ.mul( blend.z.mul( rockSide ) ) ) );

	const rough0 = pN.b.mul( bP ).add( sN.b.mul( bS ) ).add( oN.b.mul( bO ) ).add( gN.b.mul( bG ) ).add( rNy.b.mul( bR ) ).div( sum );
	const ao = pN.a.mul( bP ).add( sN.a.mul( bS ) ).add( oN.a.mul( bO ) ).add( gN.a.mul( bG ) ).add( rNy.a.mul( bR ) ).div( sum );

	// makro varijacija boje (razbija ponavljanje pločica)
	const macro = mx_noise_float( wp.xz.mul( 0.021 ) ).mul( 0.5 ).add( mx_noise_float( wp.xz.mul( 0.11 ) ).mul( 0.25 ) );
	const warm = mix( vec3( 1 ), vec3( 1.06, 1.0, 0.9 ), n1.mul( 0.5 ).add( 0.5 ).mul( bG.div( sum ) ) );

	// mokro: tamnije i sjajnije uz rub mora, pod morem potpuno
	const wave = mx_noise_float( vec2( wp.x.mul( 0.15 ), time.mul( 0.25 ) ) ).mul( 0.12 );
	const wet = smoothstep( 0.55, 0.05, y.sub( waterLevel ).sub( wave ) );
	const albedo = albedo0.mul( macro.mul( 0.32 ).add( 1 ) ).mul( warm ).mul( mix( float( 1 ), float( 0.52 ), wet ) );
	const rough = mix( rough0, float( 0.12 ), wet.mul( smoothstep( 0.0, 0.5, y.sub( waterLevel ).add( 0.4 ) ) ) );

	const surf = { albedo, nW, rough, ao };
	const tdbg = new URLSearchParams( location.search ).get( 'tdbg' ) || '';
	mat.colorNode = tdbg.includes( 'gray' ) ? vec3( 0.3 ) : surf.albedo;
	if ( ! tdbg.includes( 'nonorm' ) ) mat.normalNode = normalize( cameraViewMatrix.mul( vec4( surf.nW, 0 ) ).xyz );
	if ( ! tdbg.includes( 'norough' ) ) mat.roughnessNode = surf.rough;
	if ( ! tdbg.includes( 'noao' ) ) mat.aoNode = surf.ao;

	// kaustike: svjetlosna mreža na dnu, jača u plićaku
	if ( ! tdbg.includes( 'noemi' ) ) mat.emissiveNode = Fn( () => {

		const wp = positionWorld;
		const depth = waterLevel.sub( wp.y );
		const p = wp.xz.mul( 0.55 );
		const c1 = mx_worley_noise_float( vec3( p, time.mul( 0.35 ) ) );
		const c2 = mx_worley_noise_float( vec3( p.mul( 1.37 ).add( 3.1 ), time.mul( 0.29 ) ) );
		const c = pow( float( 1 ).sub( min( c1, c2 ) ), 9 );
		const k = smoothstep( 0.05, 0.6, depth ).mul( smoothstep( 9, 1.5, depth ) );
		const sunUp = max( dot( vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z ), vec3( 0, 1, 0 ) ), 0 ).add( 0.25 );
		return vec3( 1.0, 0.82, 0.6 ).mul( c ).mul( k ).mul( sunUp ).mul( 2.2 ).mul( surf.albedo );

	} )();

	const mesh = new THREE.Mesh( geo, mat );
	mesh.receiveShadow = true;
	mesh.castShadow = true;
	return mesh;

}

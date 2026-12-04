// Teren (chunkovi s LOD-om), more s planarnim refleksijama i drveće po chunkovima.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, float, color, mix, smoothstep, positionWorld, positionLocal, sqrt, max, dot,
	mx_noise_float, mx_noise_vec3, mx_fractal_noise_float, texture, time, normalize, transformNormalToView, length,
	cameraPosition, sin, hash, instanceIndex, reflector, pow, attribute
} from 'three/tsl';
import { WORLD_SIZE, GRID, N, CELL, HALF, SEA_FLOOR } from './terrainGen.js';
import { mulberry32, createNoise2D } from './noise.js';
import { SUN_DIR } from './sky.js';

export const CHUNKS = 8;
const CHUNK_CELLS = GRID / CHUNKS; // 128
const CHUNK_SIZE = CHUNK_CELLS * CELL;
const LOD_STEPS = [ 1, 2, 4, 8 ];
const LOD_DIST = [ 0, 480, 1000, 1700 ];

export const SUN = vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z );

// ---------------------------------------------------------------- teksture

function makeTerrainTexture( tex ) {

	const t = new THREE.DataTexture( tex, N, N, THREE.RGBAFormat, THREE.UnsignedByteType );
	t.magFilter = THREE.LinearFilter;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.generateMipmaps = true;
	t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
	t.colorSpace = THREE.NoColorSpace;
	t.needsUpdate = true;
	return t;

}

function makeDepthTexture( heights ) {

	// pola rezolucije je dovoljno za boju mora
	const M = ( N - 1 ) / 2 + 1;
	const data = new Uint8Array( M * M * 4 );
	for ( let j = 0; j < M; j ++ ) for ( let i = 0; i < M; i ++ ) {

		const h = heights[ ( j * 2 ) * N + i * 2 ];
		const k = j * M + i;
		data[ k * 4 ] = Math.round( Math.max( 0, Math.min( 1, ( h - SEA_FLOOR ) / 60 ) ) * 255 );
		data[ k * 4 + 3 ] = 255;

	}

	const t = new THREE.DataTexture( data, M, M, THREE.RGBAFormat, THREE.UnsignedByteType );
	t.magFilter = t.minFilter = THREE.LinearFilter;
	t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
	t.colorSpace = THREE.NoColorSpace;
	t.needsUpdate = true;
	return t;

}

// UV u teksturi terena za svjetsku poziciju (središta texela)
const terrainUV = xz => xz.add( HALF ).div( CELL ).add( 0.5 ).div( N );

// ---------------------------------------------------------------- teren

function chunkGeometry( heights, normals, ci, cj, step ) {

	const S = CHUNK_CELLS / step;
	const V = S + 1;
	const skirt = 4 * V;
	const pos = new Float32Array( ( V * V + skirt ) * 3 );
	const nor = new Float32Array( ( V * V + skirt ) * 3 );
	const cx = - HALF + ( ci + 0.5 ) * CHUNK_SIZE, cz = - HALF + ( cj + 0.5 ) * CHUNK_SIZE;
	const i0 = ci * CHUNK_CELLS, j0 = cj * CHUNK_CELLS;

	const put = ( idx, gi, gj, drop ) => {

		const k = gj * N + gi;
		pos[ idx * 3 ] = - HALF + gi * CELL - cx;
		pos[ idx * 3 + 1 ] = heights[ k ] - drop;
		pos[ idx * 3 + 2 ] = - HALF + gj * CELL - cz;
		nor[ idx * 3 ] = normals[ k * 3 ]; nor[ idx * 3 + 1 ] = normals[ k * 3 + 1 ]; nor[ idx * 3 + 2 ] = normals[ k * 3 + 2 ];

	};

	for ( let y = 0; y < V; y ++ ) for ( let x = 0; x < V; x ++ ) put( y * V + x, i0 + x * step, j0 + y * step, 0 );

	const idx = [];
	for ( let y = 0; y < S; y ++ ) for ( let x = 0; x < S; x ++ ) {

		const a = y * V + x, b = a + 1, c = a + V, d = c + 1;
		idx.push( a, c, b, b, c, d );

	}

	// skirt: rub koji visi prema dolje i skriva pukotine između razina detalja
	const drop = step * CELL * 2 + 3;
	let s = V * V;
	const edges = [
		Array.from( { length: V }, ( _, x ) => x ), // gornji
		Array.from( { length: V }, ( _, x ) => S * V + x ), // donji
		Array.from( { length: V }, ( _, y ) => y * V ), // lijevi
		Array.from( { length: V }, ( _, y ) => y * V + S ) // desni
	];
	for ( const edge of edges ) {

		const start = s;
		for ( const e of edge ) {

			const x = e % V, y = ( e / V ) | 0;
			put( s ++, i0 + x * step, j0 + y * step, drop );

		}

		for ( let k = 0; k < V - 1; k ++ ) {

			const a = edge[ k ], b = edge[ k + 1 ], c = start + k, d = start + k + 1;
			idx.push( a, b, c, b, d, c, a, c, b, b, c, d ); // obje strane

		}

	}

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	geo.setAttribute( 'normal', new THREE.BufferAttribute( nor, 3 ) );
	geo.setIndex( idx );
	geo.computeBoundingSphere();
	geo.computeBoundingBox();
	return geo;

}

function terrainMaterial( terrainTex ) {

	const mat = new THREE.MeshStandardNodeMaterial( { roughness: 0.92, metalness: 0 } );

	const data = texture( terrainTex, terrainUV( positionWorld.xz ) );
	const nxz = data.rg.mul( 2 ).sub( 1 );
	const baseN = vec3( nxz.x, sqrt( max( float( 0.02 ), float( 1 ).sub( dot( nxz, nxz ) ) ) ), nxz.y );
	const ao = data.b.mul( 1.15 );
	const flow = data.a;

	// koliko je točka stjenovita (nagib + visina)
	const rockAmtNode = Fn( () => {

		const h = positionWorld.y;
		const n1 = mx_noise_float( positionWorld.xz.mul( 0.012 ) );
		const n2 = mx_noise_float( positionWorld.xz.mul( 0.09 ) );
		const steep = smoothstep( 0.84, 0.66, baseN.y.add( n2.mul( 0.05 ) ) );
		const high = smoothstep( 120, 165, h.add( n1.mul( 25 ) ) );
		return max( steep, high.mul( 0.85 ) );

	} );

	mat.colorNode = Fn( () => {

		const p = positionWorld;
		const h = p.y;
		const up = baseN.y;
		const n1 = mx_noise_float( p.xz.mul( 0.012 ) );
		const n2 = mx_noise_float( p.xz.mul( 0.09 ) );
		const n3 = mx_noise_float( p.xz.mul( 0.6 ) );

		// trava: livade, suhe mrlje, bujnija u jarugama
		const grass = mix( color( 0x3a6a26 ), color( 0x86a845 ), n1.mul( 0.5 ).add( 0.5 ).add( n2.mul( 0.18 ) ).clamp( 0, 1 ) ).toVar();
		grass.assign( mix( grass, color( 0xb4a45c ), smoothstep( 0.3, 0.75, n1.add( n2.mul( 0.3 ) ) ).mul( 0.55 ) ) );
		grass.assign( mix( grass, color( 0x234a18 ), flow.mul( 0.7 ) ) );
		grass.assign( grass.mul( n3.mul( 0.08 ).add( 1 ) ) );

		// stijena: slojevi sedimenta + tamne mokre pruge niz jaruge
		const r3 = mx_fractal_noise_float( p.mul( 0.045 ), 4, 2.0, 0.55 ); // 3D: radi i na okomitim liticama
		const r4 = mx_noise_float( p.mul( 0.35 ) );
		const strata = sin( h.mul( 1.1 ).add( r3.mul( 9 ) ) ).mul( 0.5 ).add( 0.5 );
		const tone = r3.mul( 0.5 ).add( 0.5 ).add( strata.mul( 0.12 ) ).add( r4.mul( 0.1 ) ).clamp( 0, 1 );
		const rock = mix( color( 0x51473f ), color( 0x9c8f82 ), tone ).toVar();
		rock.assign( mix( rock, color( 0x86684f ), smoothstep( 0.25, 0.75, n1.add( r4.mul( 0.2 ) ) ).mul( 0.3 ) ) ); // toplije žile
		rock.assign( rock.mul( mix( float( 1 ), float( 0.6 ), flow ) ) );

		// sipar / zemlja na prijelazu
		const scree = mix( color( 0x7d6d5c ), color( 0x6a5a48 ), n3.mul( 0.5 ).add( 0.5 ) );

		const c = grass.toVar();
		const rockAmt = rockAmtNode();
		c.assign( mix( c, scree, smoothstep( 0.9, 0.78, up ).mul( 0.6 ) ) );
		c.assign( mix( c, rock, rockAmt ) );

		// riječna korita u nizinama: šljunak
		c.assign( mix( c, color( 0x9a8d75 ), smoothstep( 0.55, 0.95, flow ).mul( smoothstep( 40, 8, h ) ).mul( 0.7 ) ) );

		// plaža i morsko dno
		const sand = mix( color( 0xd2bf95 ), color( 0xc4ad82 ), n2.mul( 0.5 ).add( 0.5 ) );
		c.assign( mix( sand, c, smoothstep( 2.0, 6.0, h.add( n2.mul( 1.8 ) ) ) ) );
		c.assign( mix( color( 0xa28a64 ), c, smoothstep( 0.0, 0.9, h ) ) );
		c.assign( mix( color( 0xc9b48a ), c, smoothstep( - 0.6, 0.0, h ) ) );

		// snijeg na vrhovima i u zaklonjenim jarugama
		const snowLine = float( 172 ).sub( flow.mul( 25 ) ).add( n1.mul( 16 ) ).add( n3.mul( 3 ) );
		const snowAmt = smoothstep( snowLine, snowLine.add( 14 ), h ).mul( smoothstep( 0.5, 0.72, up ) );
		c.assign( mix( c, color( 0xf3f6fb ), snowAmt ) );

		return c.mul( mix( float( 1 ), ao.clamp( 0, 1.1 ), 0.55 ) );

	} )();

	mat.aoNode = ao.clamp( 0.2, 1 );

	mat.roughnessNode = Fn( () => {

		const h = positionWorld.y;
		const wet = smoothstep( 1.2, 0.0, h ).mul( smoothstep( - 1.0, 0.0, h ) );
		return mix( mix( float( 0.95 ), float( 0.7 ), flow.mul( 0.6 ) ), float( 0.62 ), wet );

	} )();

	// mikro-reljef: šum perturbira normalu, jače na stijeni; blijedi s udaljenošću
	mat.normalNode = Fn( () => {

		const dist = length( positionWorld.sub( cameraPosition ) );
		const fade = smoothstep( 700, 40, dist );
		const rockAmt = rockAmtNode();
		const d1 = mx_noise_vec3( positionWorld.mul( 0.22 ) );
		const d2 = mx_noise_vec3( positionWorld.mul( 1.1 ) );
		const strength = mix( float( 0.12 ), float( 0.55 ), rockAmt ).mul( fade );
		const pert = d1.mul( 0.7 ).add( d2.mul( 0.35 ).mul( smoothstep( 160, 20, dist ) ) ).mul( strength );
		return transformNormalToView( normalize( baseN.add( vec3( pert.x, 0, pert.z ) ) ) );

	} )();

	return mat;

}

export function createTerrain( heights, tex ) {

	// normale iz teksture (8 bita) za vrhove: isti izvor kao u shaderu
	const normals = new Float32Array( N * N * 3 );
	for ( let k = 0; k < N * N; k ++ ) {

		const x = tex[ k * 4 ] / 127.5 - 1, z = tex[ k * 4 + 1 ] / 127.5 - 1;
		normals[ k * 3 ] = x;
		normals[ k * 3 + 1 ] = Math.sqrt( Math.max( 0.02, 1 - x * x - z * z ) );
		normals[ k * 3 + 2 ] = z;

	}

	const terrainTex = makeTerrainTexture( tex );
	const mat = terrainMaterial( terrainTex );
	const group = new THREE.Group();
	const lods = [];

	for ( let cj = 0; cj < CHUNKS; cj ++ ) for ( let ci = 0; ci < CHUNKS; ci ++ ) {

		const lod = new THREE.LOD();
		lod.autoUpdate = false; // ažuriramo ručno glavnom kamerom (i sjene i refleksija koriste istu razinu)
		lod.position.set( - HALF + ( ci + 0.5 ) * CHUNK_SIZE, 0, - HALF + ( cj + 0.5 ) * CHUNK_SIZE );
		LOD_STEPS.forEach( ( step, li ) => {

			const mesh = new THREE.Mesh( chunkGeometry( heights, normals, ci, cj, step ), mat );
			mesh.castShadow = true;
			mesh.receiveShadow = true;
			lod.addLevel( mesh, LOD_DIST[ li ], 40 );

		} );
		group.add( lod );
		lods.push( lod );

	}

	group.userData.update = camera => {

		for ( const lod of lods ) lod.update( camera );

	};

	group.userData.terrainTex = terrainTex;
	return group;

}

// ---------------------------------------------------------------- more

export function createWater( heights, { reflections = true } = {} ) {

	const depthTex = makeDepthTexture( heights );
	const M = ( N - 1 ) / 2 + 1;
	const mat = new THREE.MeshStandardNodeMaterial( { metalness: 0, roughness: 0.05 } );
	mat.envMapIntensity = reflections ? 0.0 : 1.0;

	const depthNode = Fn( () => {

		const uvW = positionWorld.xz.add( HALF ).div( CELL * 2 ).add( 0.5 ).div( M );
		return texture( depthTex, uvW ).r.mul( 60 ).add( SEA_FLOOR ).negate();

	} );

	// valovi: nagib površine iz više slojeva šuma
	const slopeNode = Fn( () => {

		const p = positionWorld.xz;
		const dist = length( positionWorld.sub( cameraPosition ) );
		const fade = smoothstep( 2200, 60, dist );
		const n1 = mx_noise_vec3( vec3( p.mul( 0.022 ), time.mul( 0.22 ) ) );
		const n2 = mx_noise_vec3( vec3( p.mul( 0.09 ).add( vec2( time.mul( 0.25 ), 0 ) ), time.mul( 0.45 ) ) );
		const n3 = mx_noise_vec3( vec3( p.mul( 0.38 ).sub( vec2( 0, time.mul( 0.5 ) ) ), time.mul( 0.8 ) ) );
		return n1.xy.mul( 0.22 ).add( n2.xy.mul( 0.14 ) ).add( n3.xy.mul( 0.07 ).mul( smoothstep( 400, 40, dist ) ) ).mul( fade );

	} );

	const slope = slopeNode();
	const waterN = normalize( vec3( slope.x, 1, slope.y ) );
	mat.normalNode = transformNormalToView( waterN );

	const foamNode = Fn( () => {

		const depth = depthNode();
		const p = positionWorld.xz;
		const nz = mx_noise_float( vec3( p.mul( 0.09 ), time.mul( 0.4 ) ) );
		const edgeFoam = smoothstep( 1.1, 0.15, depth.add( nz.mul( 0.5 ) ) );
		const waveLine = sin( depth.mul( 2.2 ).sub( time.mul( 1.4 ) ).add( nz.mul( 3 ) ) ).mul( 0.5 ).add( 0.5 );
		const waves = smoothstep( 0.84, 0.97, waveLine ).mul( smoothstep( 4.0, 0.6, depth ) );
		return max( edgeFoam, waves.mul( 0.7 ) ).mul( smoothstep( - 0.3, 0.2, depth ) ).clamp( 0, 0.9 );

	} );

	const foam = foamNode();
	const viewDir = normalize( cameraPosition.sub( positionWorld ) );
	const fresnel = float( 0.02 ).add( pow( float( 1 ).sub( max( dot( viewDir, waterN ), 0 ) ), 5 ).mul( 0.98 ) ).toVar();

	mat.colorNode = Fn( () => {

		const depth = depthNode();
		const c = mix( color( 0x3fd0c0 ), color( 0x138299 ), smoothstep( 0.5, 7, depth ) ).toVar();
		c.assign( mix( c, color( 0x062a45 ), smoothstep( 6, 34, depth ) ) );
		c.assign( mix( color( 0xd8c9a0 ), c, smoothstep( 0.0, 1.4, depth ) ) );
		const body = reflections ? c.mul( float( 1 ).sub( fresnel.mul( 0.85 ) ) ) : c;
		return mix( body, vec3( 0.95, 0.97, 1.0 ), foam );

	} )();

	mat.roughnessNode = mix( float( 0.04 ), float( 0.6 ), foam );

	const geo = new THREE.PlaneGeometry( 16000, 16000, 1, 1 );
	const mesh = new THREE.Mesh( geo, mat );
	mesh.rotation.x = - Math.PI / 2;
	mesh.receiveShadow = true;

	if ( reflections ) {

		const refl = reflector( { resolutionScale: 0.5, bounces: false } );
		refl.uvNode = refl.uvNode.add( slope.mul( 0.06 ) );
		mesh.add( refl.target );
		// refleksija ulazi kao emisija (već je osvijetljena scena)
		mat.emissiveNode = refl.rgb.mul( fresnel.mul( 0.9 ).add( 0.06 ) ).mul( float( 1 ).sub( foam ) );
		mesh.userData.reflector = refl;

	}

	return mesh;

}

// ---------------------------------------------------------------- drveće

function mergeParts( parts, rand ) {

	let count = 0;
	for ( const p of parts ) count += ( p.geo.index ? p.geo.index.count : p.geo.attributes.position.count );
	const pos = new Float32Array( count * 3 ), col = new Float32Array( count * 3 ), leaf = new Float32Array( count );
	let o = 0;
	for ( const { geo, color: c, isLeaf, jitter = 0, aoTop = 1, centerY = 0 } of parts ) {

		const g = geo.index ? geo.toNonIndexed() : geo;
		const a = g.attributes.position;
		// jitter po vrhu (dijeljeni vrhovi pomiču se jednako, pa nema rupa)
		const jit = new Map();
		for ( let i = 0; i < a.count; i ++ ) {

			let x = a.getX( i ), y = a.getY( i ), z = a.getZ( i );
			if ( jitter > 0 ) {

				const key = `${x.toFixed( 3 )},${y.toFixed( 3 )},${z.toFixed( 3 )}`;
				if ( ! jit.has( key ) ) jit.set( key, [ ( rand() - 0.5 ) * jitter, ( rand() - 0.5 ) * jitter * 0.6, ( rand() - 0.5 ) * jitter ] );
				const j = jit.get( key );
				x += j[ 0 ]; y += j[ 1 ]; z += j[ 2 ];

			}

			pos[ ( o + i ) * 3 ] = x; pos[ ( o + i ) * 3 + 1 ] = y; pos[ ( o + i ) * 3 + 2 ] = z;
			// AO: unutrašnjost krošnje i donji dio tamniji
			const r = Math.hypot( x, z );
			const occ = isLeaf ? Math.min( 1, 0.45 + r * 0.16 + ( y - centerY ) * 0.06 * aoTop ) : 0.6;
			const tri = Math.floor( i / 3 );
			const v = ( 0.88 + 0.24 * ( ( Math.sin( ( tri + o ) * 12.9898 ) * 43758.5453 ) % 1 + 1 ) % 1 ) * Math.max( 0.35, occ );
			col[ ( o + i ) * 3 ] = c.r * v; col[ ( o + i ) * 3 + 1 ] = c.g * v; col[ ( o + i ) * 3 + 2 ] = c.b * v;
			leaf[ o + i ] = isLeaf ? 1 : 0;

		}

		o += a.count;

	}

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	geo.setAttribute( 'color', new THREE.BufferAttribute( col, 3 ) );
	geo.setAttribute( 'leaf', new THREE.BufferAttribute( leaf, 1 ) );
	geo.computeVertexNormals();
	return geo;

}

function pineGeometry( rand ) {

	const parts = [ { geo: new THREE.CylinderGeometry( 0.28, 0.5, 5, 6 ).translate( 0, 2.5, 0 ), color: new THREE.Color( 0x4a3426 ) } ];
	const tiers = 5;
	for ( let t = 0; t < tiers; t ++ ) {

		const k = t / ( tiers - 1 );
		const r = 3.6 * ( 1 - k * 0.72 );
		const hgt = 4.2 - k * 1.2;
		const y = 3.2 + t * 2.15 + hgt / 2;
		const g = new THREE.ConeGeometry( r, hgt, 9, 2, true ).translate( 0, y, 0 ).rotateY( t * 0.7 );
		parts.push( { geo: g, color: new THREE.Color( 0x2c5426 ).offsetHSL( 0.005 * t, 0, 0.012 * t ), isLeaf: true, jitter: 0.55, centerY: y } );

	}

	return mergeParts( parts, rand );

}

function broadleafGeometry( rand ) {

	const parts = [
		{ geo: new THREE.CylinderGeometry( 0.28, 0.55, 5, 6 ).translate( 0, 2.5, 0 ), color: new THREE.Color( 0x5e4230 ) },
		{ geo: new THREE.CylinderGeometry( 0.12, 0.22, 3, 5 ).rotateZ( 0.7 ).translate( 0.9, 5.4, 0 ), color: new THREE.Color( 0x5e4230 ) }
	];
	const blobs = [ [ 0, 7.2, 0, 3.3 ], [ 2.0, 8.0, 0.9, 2.5 ], [ - 1.7, 7.6, - 1.1, 2.4 ], [ 0.4, 9.4, - 0.6, 2.2 ], [ - 0.6, 6.6, 1.8, 2.1 ] ];
	const base = new THREE.Color( 0x4c7a2a );
	for ( const [ x, y, z, r ] of blobs ) {

		parts.push( {
			geo: new THREE.IcosahedronGeometry( r, 1 ).translate( x, y, z ),
			color: base.clone().offsetHSL( ( rand() - 0.5 ) * 0.03, 0, ( rand() - 0.5 ) * 0.06 ),
			isLeaf: true, jitter: 0.5, centerY: 7.5
		} );

	}

	return mergeParts( parts, rand );

}

function treeMaterial() {

	const mat = new THREE.MeshStandardNodeMaterial( { vertexColors: true, roughness: 0.8, metalness: 0 } );
	const leaf = attribute( 'leaf' );
	mat.positionNode = Fn( () => {

		const phase = hash( instanceIndex ).mul( 6.283 );
		const bend = positionLocal.y.mul( positionLocal.y ).mul( 0.003 );
		const sway = sin( time.mul( 1.2 ).add( phase ) ).add( sin( time.mul( 2.9 ).add( phase.mul( 1.7 ) ) ).mul( 0.3 ) );
		return positionLocal.add( vec3( sway.mul( bend ), 0, sway.mul( bend ).mul( 0.5 ) ) );

	} )();

	// lišće propušta svjetlo kad je sunce iza krošnje
	mat.emissiveNode = Fn( () => {

		const toCam = normalize( positionWorld.sub( cameraPosition ) );
		const back = pow( max( dot( toCam, SUN ), 0 ), 5 );
		return vec3( 0.55, 0.62, 0.15 ).mul( back ).mul( leaf ).mul( 0.35 );

	} )();
	return mat;

}

export function createTrees( heightAt, tex ) {

	const rand = mulberry32( 99 );
	const forest = createNoise2D( 5 );
	const sets = [ [], [] ]; // [borovi, listopadno]
	const max = [ 9000, 6000 ];

	for ( let t = 0; t < 240000 && ( sets[ 0 ].length < max[ 0 ] || sets[ 1 ].length < max[ 1 ] ); t ++ ) {

		const x = ( rand() - 0.5 ) * WORLD_SIZE * 0.92;
		const z = ( rand() - 0.5 ) * WORLD_SIZE * 0.92;
		const h = heightAt( x, z );
		if ( h < 4.5 || h > 155 ) continue;
		const gi = Math.round( ( x + HALF ) / CELL ), gj = Math.round( ( z + HALF ) / CELL );
		const k = gj * N + gi;
		const nx = tex[ k * 4 ] / 127.5 - 1, nz = tex[ k * 4 + 1 ] / 127.5 - 1;
		const up = Math.sqrt( Math.max( 0, 1 - nx * nx - nz * nz ) );
		if ( up < 0.86 ) continue;
		if ( tex[ k * 4 + 2 ] / 255 * 1.15 > 1.0 ) continue; // ne na oštrim grebenima
		const flow = tex[ k * 4 + 3 ] / 255;
		const f = forest( x * 0.005, z * 0.005 ) + flow * 0.5 + forest( x * 0.03, z * 0.03 ) * 0.25;
		if ( f < - 0.05 + rand() * 0.25 ) continue;
		const type = h > 60 || ( h > 22 && rand() < 0.45 ) ? 0 : 1;
		if ( sets[ type ].length < max[ type ] ) sets[ type ].push( [ x, h - 0.5, z ] );

	}

	const group = new THREE.Group();
	const geos = [ pineGeometry( rand ), broadleafGeometry( rand ) ];
	const mat = treeMaterial();
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
	const c = new THREE.Color();
	const meshes = [];

	for ( let type = 0; type < 2; type ++ ) {

		// razvrstaj u chunkove radi odbacivanja izvan pogleda
		const buckets = Array.from( { length: CHUNKS * CHUNKS }, () => [] );
		for ( const tr of sets[ type ] ) {

			const ci = Math.min( CHUNKS - 1, Math.max( 0, Math.floor( ( tr[ 0 ] + HALF ) / CHUNK_SIZE ) ) );
			const cj = Math.min( CHUNKS - 1, Math.max( 0, Math.floor( ( tr[ 2 ] + HALF ) / CHUNK_SIZE ) ) );
			buckets[ cj * CHUNKS + ci ].push( tr );

		}

		for ( const list of buckets ) {

			if ( list.length === 0 ) continue;
			const inst = new THREE.InstancedMesh( geos[ type ], mat, list.length );
			list.forEach( ( [ x, y, z ], i ) => {

				const sc = 0.65 + rand() * 0.6;
				e.set( ( rand() - 0.5 ) * 0.1, rand() * Math.PI * 2, ( rand() - 0.5 ) * 0.1 );
				q.setFromEuler( e );
				s.set( sc, sc * ( 0.85 + rand() * 0.35 ), sc );
				m.compose( p.set( x, y, z ), q, s );
				inst.setMatrixAt( i, m );
				const v = 0.8 + rand() * 0.35;
				c.setRGB( v * ( 0.95 + rand() * 0.15 ), v, v * ( 0.85 + rand() * 0.15 ) );
				inst.setColorAt( i, c );

			} );
			inst.castShadow = true;
			inst.receiveShadow = true;
			inst.computeBoundingSphere();
			group.add( inst );
			meshes.push( inst );

		}

	}

	// daleke skupine drveća se ne crtaju (magla ih ionako skriva)
	group.userData.update = camera => {

		for ( const inst of meshes ) {

			const bs = inst.boundingSphere;
			inst.visible = bs.center.distanceTo( camera.position ) - bs.radius < 1300;

		}

	};

	group.userData.count = sets[ 0 ].length + sets[ 1 ].length;
	return group;

}


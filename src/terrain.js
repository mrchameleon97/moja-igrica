// Teren, more i drveće.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, float, color, mix, smoothstep, positionWorld, positionLocal, normalWorld,
	mx_noise_float, mx_noise_vec3, texture, time, normalize, transformNormalToView, length,
	cameraPosition, sin, hash, instanceIndex, max
} from 'three/tsl';
import { WORLD_SIZE, GRID, HALF, SEA_FLOOR } from './heightfield.js';
import { mulberry32, createNoise2D } from './noise.js';

// ---------------------------------------------------------------- Teren

export function createTerrain( heights ) {

	const N = GRID + 1;
	const geo = new THREE.PlaneGeometry( WORLD_SIZE, WORLD_SIZE, GRID, GRID );
	geo.rotateX( - Math.PI / 2 );
	const pos = geo.attributes.position;
	// Nakon rotacije: red iy -> z = -HALF + iy*CELL, stupac ix -> x = -HALF + ix*CELL (isti raspored kao mreža visina).
	for ( let k = 0; k < pos.count; k ++ ) pos.setY( k, heights[ k ] );
	geo.computeVertexNormals();
	geo.computeBoundingSphere();

	const mat = new THREE.MeshStandardNodeMaterial( { roughness: 0.92, metalness: 0 } );

	mat.colorNode = Fn( () => {

		const p = positionWorld;
		const h = p.y;
		const up = normalWorld.y;
		const n1 = mx_noise_float( p.xz.mul( 0.018 ) ); // krupne mrlje
		const n2 = mx_noise_float( p.xz.mul( 0.21 ) ); // sitni detalj
		const n3 = mx_noise_float( p.xz.mul( 1.3 ) );

		const sand = color( 0xe2cda0 );
		const wetSand = color( 0xa48c66 );
		const seabed = color( 0xcbb58b );
		const grassA = color( 0x6f9a3c );
		const grassB = color( 0x3f6d2a );
		const dryGrass = color( 0xa3a050 );
		const rockA = color( 0x857a70 );
		const rockB = color( 0x5c534d );
		const snow = color( 0xf4f6fb );

		const grass = mix( grassB, grassA, n1.mul( 0.5 ).add( 0.5 ).add( n2.mul( 0.15 ) ).clamp( 0, 1 ) ).toVar();
		grass.assign( mix( grass, dryGrass, smoothstep( 0.35, 0.8, n1 ).mul( 0.6 ) ) );

		const rock = mix( rockB, rockA, n2.mul( 0.5 ).add( 0.5 ).add( n3.mul( 0.2 ) ).clamp( 0, 1 ) );

		const c = grass.toVar();
		// plaža
		c.assign( mix( sand, c, smoothstep( 2.2, 6.5, h.add( n2.mul( 1.6 ) ) ) ) );
		c.assign( mix( wetSand, c, smoothstep( 0.0, 0.9, h ) ) );
		c.assign( mix( seabed, c, smoothstep( - 0.5, 0.0, h ) ) );
		// stijene na strminama i visoko
		const rockAmt = smoothstep( 0.86, 0.68, up.add( n2.mul( 0.06 ) ) ).max( smoothstep( 110, 150, h.add( n1.mul( 20 ) ) ) );
		c.assign( mix( c, rock, rockAmt ) );
		// snijeg na vrhovima, samo na blažim nagibima
		const snowAmt = smoothstep( 165, 190, h.add( n1.mul( 18 ) ).add( n3.mul( 3 ) ) ).mul( smoothstep( 0.55, 0.75, up ) );
		c.assign( mix( c, snow, snowAmt ) );
		// suptilna varijacija svjetline
		return c.mul( n3.mul( 0.06 ).add( 1 ) );

	} )();

	mat.roughnessNode = Fn( () => {

		const h = positionWorld.y;
		// mokri pijesak je sjajniji, snijeg malo sjajniji
		const wet = smoothstep( 1.2, 0.0, h ).mul( smoothstep( - 1.0, 0.0, h ) );
		return mix( float( 0.93 ), float( 0.45 ), wet );

	} )();

	const mesh = new THREE.Mesh( geo, mat );
	mesh.receiveShadow = true;
	mesh.castShadow = true;
	return mesh;

}

// ---------------------------------------------------------------- More

function createDepthTexture( heights ) {

	const N = GRID + 1;
	const data = new Uint8Array( N * N * 4 );
	for ( let k = 0; k < N * N; k ++ ) {

		const v = Math.max( 0, Math.min( 1, ( heights[ k ] - SEA_FLOOR ) / 60 ) );
		data[ k * 4 ] = Math.round( v * 255 );
		data[ k * 4 + 3 ] = 255;

	}

	const tex = new THREE.DataTexture( data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType );
	tex.magFilter = THREE.LinearFilter;
	tex.minFilter = THREE.LinearFilter;
	tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
	tex.colorSpace = THREE.NoColorSpace;
	tex.needsUpdate = true;
	return tex;

}

export function createWater( heights ) {

	const depthTex = createDepthTexture( heights );
	const mat = new THREE.MeshStandardNodeMaterial( { metalness: 0, roughness: 0.05 } );

	const depthNode = Fn( () => {

		const uvW = positionWorld.xz.add( HALF ).div( WORLD_SIZE );
		const groundH = texture( depthTex, uvW ).r.mul( 60 ).add( SEA_FLOOR );
		return groundH.negate(); // dubina ispod površine

	} );

	mat.colorNode = Fn( () => {

		const depth = depthNode().toVar();
		const p = positionWorld.xz;
		const shallow = color( 0x47d6c4 );
		const mid = color( 0x1789a3 );
		const deep = color( 0x07324f );
		const c = mix( shallow, mid, smoothstep( 0.5, 7, depth ) ).toVar();
		c.assign( mix( c, deep, smoothstep( 6, 32, depth ) ) );
		// prozirnost uz samu obalu (vidi se pijesak)
		c.assign( mix( color( 0xd8c9a0 ), c, smoothstep( 0.0, 1.4, depth ) ) );

		// pjena: rub obale + valovi koji putuju prema obali
		const nz = mx_noise_float( vec3( p.mul( 0.09 ), time.mul( 0.4 ) ) );
		const edgeFoam = smoothstep( 1.1, 0.15, depth.add( nz.mul( 0.5 ) ) );
		const waveLine = sin( depth.mul( 2.2 ).sub( time.mul( 1.6 ) ).add( nz.mul( 3 ) ) ).mul( 0.5 ).add( 0.5 );
		const waves = smoothstep( 0.82, 0.97, waveLine ).mul( smoothstep( 4.0, 0.6, depth ) );
		const foam = max( edgeFoam, waves.mul( 0.75 ) ).mul( smoothstep( - 0.3, 0.2, depth ) );
		return mix( c, vec3( 0.95, 0.97, 1.0 ), foam.clamp( 0, 0.9 ) );

	} )();

	mat.roughnessNode = Fn( () => {

		const depth = depthNode();
		return mix( float( 0.5 ), float( 0.045 ), smoothstep( 0.2, 2.5, depth ) );

	} )();

	mat.normalNode = Fn( () => {

		const p = positionWorld.xz;
		const dist = length( positionWorld.sub( cameraPosition ) );
		const fade = smoothstep( 1800, 60, dist );
		const n1 = mx_noise_vec3( vec3( p.mul( 0.028 ), time.mul( 0.3 ) ) );
		const n2 = mx_noise_vec3( vec3( p.mul( 0.11 ).add( vec2( time.mul( 0.35 ), 0 ) ), time.mul( 0.55 ) ) );
		const n3 = mx_noise_vec3( vec3( p.mul( 0.45 ).sub( vec2( 0, time.mul( 0.6 ) ) ), time.mul( 0.9 ) ) );
		const slope = n1.xy.mul( 0.32 ).add( n2.xy.mul( 0.2 ) ).add( n3.xy.mul( 0.09 ).mul( smoothstep( 400, 40, dist ) ) ).mul( fade );
		return transformNormalToView( normalize( vec3( slope.x, 1, slope.y ) ) );

	} )();

	const geo = new THREE.PlaneGeometry( 16000, 16000, 1, 1 );
	geo.rotateX( - Math.PI / 2 );
	const mesh = new THREE.Mesh( geo, mat );
	mesh.receiveShadow = true;
	return mesh;

}

// ---------------------------------------------------------------- Drveće

function mergeNonIndexed( parts ) {

	let count = 0;
	for ( const p of parts ) count += p.geo.attributes.position.count;
	const pos = new Float32Array( count * 3 );
	const col = new Float32Array( count * 3 );
	let o = 0;
	for ( const { geo, color: c } of parts ) {

		const g = geo.index ? geo.toNonIndexed() : geo;
		const a = g.attributes.position;
		for ( let i = 0; i < a.count; i ++ ) {

			pos[ ( o + i ) * 3 ] = a.getX( i );
			pos[ ( o + i ) * 3 + 1 ] = a.getY( i );
			pos[ ( o + i ) * 3 + 2 ] = a.getZ( i );
			// mala varijacija boje po trokutu za "low-poly" izgled
			const tri = Math.floor( i / 3 );
			const v = 0.9 + 0.2 * ( ( Math.sin( tri * 12.9898 + o ) * 43758.5453 ) % 1 + 1 ) % 1;
			col[ ( o + i ) * 3 ] = c.r * v;
			col[ ( o + i ) * 3 + 1 ] = c.g * v;
			col[ ( o + i ) * 3 + 2 ] = c.b * v;

		}

		o += a.count;

	}

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.BufferAttribute( pos, 3 ) );
	geo.setAttribute( 'color', new THREE.BufferAttribute( col, 3 ) );
	geo.computeVertexNormals(); // ne-indeksirano -> plošne normale
	return geo;

}

function pineGeometry() {

	const trunk = new THREE.CylinderGeometry( 0.35, 0.5, 4, 6 ).translate( 0, 2, 0 );
	const c1 = new THREE.ConeGeometry( 3.4, 6, 7 ).translate( 0, 6, 0 );
	const c2 = new THREE.ConeGeometry( 2.7, 5, 7 ).translate( 0, 9, 0 ).rotateY( 0.4 );
	const c3 = new THREE.ConeGeometry( 1.8, 4, 7 ).translate( 0, 11.8, 0 ).rotateY( 0.9 );
	const green = new THREE.Color( 0x2f5e2c );
	return mergeNonIndexed( [
		{ geo: trunk, color: new THREE.Color( 0x5a4030 ) },
		{ geo: c1, color: green },
		{ geo: c2, color: green.clone().offsetHSL( 0.01, 0, 0.03 ) },
		{ geo: c3, color: green.clone().offsetHSL( 0.02, 0, 0.06 ) }
	] );

}

function broadleafGeometry() {

	const trunk = new THREE.CylinderGeometry( 0.3, 0.55, 4.5, 6 ).translate( 0, 2.2, 0 );
	const b1 = new THREE.IcosahedronGeometry( 3.2, 0 ).translate( 0, 6.5, 0 );
	const b2 = new THREE.IcosahedronGeometry( 2.3, 0 ).translate( 1.6, 7.6, 0.8 );
	const b3 = new THREE.IcosahedronGeometry( 2.1, 0 ).translate( - 1.4, 7.2, - 1.0 );
	const g = new THREE.Color( 0x4f7f2e );
	return mergeNonIndexed( [
		{ geo: trunk, color: new THREE.Color( 0x6a4a35 ) },
		{ geo: b1, color: g },
		{ geo: b2, color: g.clone().offsetHSL( 0.02, 0.05, 0.04 ) },
		{ geo: b3, color: g.clone().offsetHSL( - 0.01, 0, - 0.02 ) }
	] );

}

function treeMaterial() {

	const mat = new THREE.MeshStandardNodeMaterial( { vertexColors: true, roughness: 0.85, metalness: 0 } );
	// Njihanje na vjetru: jače pri vrhu, svaka instanca ima svoju fazu.
	mat.positionNode = Fn( () => {

		const phase = hash( instanceIndex ).mul( 6.283 );
		const bend = positionLocal.y.mul( positionLocal.y ).mul( 0.0035 );
		const sway = sin( time.mul( 1.3 ).add( phase ) ).add( sin( time.mul( 2.7 ).add( phase.mul( 1.7 ) ) ).mul( 0.35 ) );
		return positionLocal.add( vec3( sway.mul( bend ), 0, sway.mul( bend ).mul( 0.5 ) ) );

	} )();
	return mat;

}

export function createTrees( heightAt ) {

	const rand = mulberry32( 99 );
	const forest = createNoise2D( 5 );
	const pines = [], broad = [];
	const tries = 60000;
	const maxPines = 3200, maxBroad = 2200;

	for ( let t = 0; t < tries && ( pines.length < maxPines || broad.length < maxBroad ); t ++ ) {

		const x = ( rand() - 0.5 ) * WORLD_SIZE * 0.9;
		const z = ( rand() - 0.5 ) * WORLD_SIZE * 0.9;
		const h = heightAt( x, z );
		if ( h < 4.5 || h > 150 ) continue;
		const sx = heightAt( x + 3, z ) - heightAt( x - 3, z );
		const sz = heightAt( x, z + 3 ) - heightAt( x, z - 3 );
		const slope = Math.hypot( sx, sz ) / 6;
		if ( slope > 0.75 ) continue;
		const f = forest( x * 0.006, z * 0.006 );
		if ( f < - 0.15 + rand() * 0.2 ) continue;
		const usePine = h > 55 || ( h > 20 && rand() < 0.5 );
		( usePine ? pines : broad ).push( [ x, h - 0.6, z ] );

	}

	const group = new THREE.Group();
	const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
	const e = new THREE.Euler();
	const c = new THREE.Color();

	for ( const [ list, geo, max ] of [ [ pines, pineGeometry(), maxPines ], [ broad, broadleafGeometry(), maxBroad ] ] ) {

		const n = Math.min( list.length, max );
		const inst = new THREE.InstancedMesh( geo, treeMaterial(), n );
		for ( let i = 0; i < n; i ++ ) {

			const [ x, y, z ] = list[ i ];
			const sc = 0.7 + rand() * 0.8;
			e.set( ( rand() - 0.5 ) * 0.12, rand() * Math.PI * 2, ( rand() - 0.5 ) * 0.12 );
			q.setFromEuler( e );
			s.set( sc, sc * ( 0.85 + rand() * 0.35 ), sc );
			m.compose( p.set( x, y, z ), q, s );
			inst.setMatrixAt( i, m );
			c.setRGB( 0.85 + rand() * 0.3, 0.85 + rand() * 0.3, 0.8 + rand() * 0.2 );
			inst.setColorAt( i, c );

		}

		inst.castShadow = true;
		inst.receiveShadow = true;
		inst.computeBoundingSphere();
		group.add( inst );

	}

	return group;

}


// Oblaci, lebdeće čestice (osjećaj brzine) i iskre.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, float, uv, texture, smoothstep, length, positionView, instancedBufferAttribute,
	instancedDynamicBufferAttribute, cameraPosition, mod, mix, dot, normalize, max, pow, hash,
	vec2, vec4, cameraViewMatrix
} from 'three/tsl';
import { mulberry32 } from './noise.js';
import { cumulusData } from './cloudTex.js';
import { SUN_DIR } from './sky.js';

// Atlas 2x2 s četiri različita kumulusa.
function cumulusAtlas() {

	const S = 256, A = S * 2;
	const atlas = new Uint8Array( A * A * 4 );
	for ( let v = 0; v < 4; v ++ ) {

		const d = cumulusData( S, 3 + v );
		const ox = ( v % 2 ) * S, oy = ( v >> 1 ) * S;
		for ( let j = 0; j < S; j ++ ) atlas.set( d.subarray( j * S * 4, ( j + 1 ) * S * 4 ), ( ( oy + j ) * A + ox ) * 4 );

	}

	const t = new THREE.DataTexture( atlas, A, A, THREE.RGBAFormat, THREE.UnsignedByteType );
	t.magFilter = THREE.LinearFilter;
	t.minFilter = THREE.LinearMipmapLinearFilter;
	t.generateMipmaps = true;
	t.colorSpace = THREE.NoColorSpace;
	t.needsUpdate = true;
	return t;

}

export function createClouds( scene, heightAt ) {

	const rand = mulberry32( 77 );
	const clusters = [];
	for ( let k = 0; k < 30; k ++ ) {

		const cx = ( rand() - 0.5 ) * 2400;
		const cz = ( rand() - 0.5 ) * 2400;
		const cy = Math.max( 190, heightAt( cx, cz ) + 70 ) + rand() * 110;
		const n = 3 + Math.floor( rand() * 4 );
		const big = 0.9 + rand() * 0.8;
		for ( let i = 0; i < n; i ++ ) {

			const s = ( 100 + rand() * 90 ) * big;
			clusters.push( [ cx + ( rand() - 0.5 ) * 160 * big, cy + ( rand() - 0.4 ) * 18, cz + ( rand() - 0.5 ) * 110 * big, s ] );

		}

	}

	const count = clusters.length;
	const arr = new Float32Array( count * 4 );
	const attr = new THREE.InstancedBufferAttribute( arr, 4 ).setUsage( THREE.DynamicDrawUsage );
	const inst = instancedDynamicBufferAttribute( attr );
	const tex = cumulusAtlas();

	const mat = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false } );
	mat.positionNode = inst.xyz;
	mat.scaleNode = vec2( inst.w, inst.w.mul( 0.7 ) );

	// zrcaljenje po instanci radi raznolikosti
	const seedH = hash( inst.w.mul( 13.7 ).add( inst.x ) );
	const flip = seedH.greaterThan( 0.5 );
	const cell = hash( inst.z.mul( 7.3 ).add( inst.w ) ).mul( 4 ).floor();
	const cuv = Fn( () => {

		const u = uv().toVar();
		u.x.assign( flip.select( float( 1 ).sub( u.x ), u.x ) );
		u.assign( u.mul( 0.996 ).add( 0.002 ) ); // bez krvarenja susjednih ćelija
		return u.add( vec2( cell.mod( 2 ), cell.div( 2 ).floor() ) ).mul( 0.5 );

	} )();

	mat.colorNode = Fn( () => {

		const e = 1.5 / 512;
		const hC = texture( tex, cuv ).r;
		const hx = texture( tex, cuv.add( vec2( e, 0 ) ) ).r.sub( texture( tex, cuv.sub( vec2( e, 0 ) ) ).r );
		const hy = texture( tex, cuv.add( vec2( 0, e ) ) ).r.sub( texture( tex, cuv.sub( vec2( 0, e ) ) ).r );
		const fx = flip.select( hx.negate(), hx );
		const n = normalize( vec3( fx.negate().mul( 5 ), hy.negate().mul( 5 ), 1 ) );
		const sunV = normalize( cameraViewMatrix.mul( vec4( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z, 0 ) ).xyz );
		const diff = dot( n, sunV ).mul( 0.5 ).add( 0.5 );
		const lit = vec3( 1.2, 1.0, 0.84 );
		const shadow = vec3( 0.46, 0.5, 0.64 );
		const col = mix( shadow, lit, diff.mul( 0.75 ).add( hC.mul( 0.25 ) ) ).toVar();
		// srebrni rub kad je sunce iza oblaka
		const behind = max( sunV.z.negate(), 0 );
		const thin = float( 1 ).sub( texture( tex, cuv ).a );
		col.addAssign( vec3( 1.3, 0.8, 0.45 ).mul( thin.mul( thin ) ).mul( behind ).mul( 0.9 ) );
		// tamnija, hladnija baza
		col.mulAssign( mix( 0.72, 1.0, smoothstep( 0.2, 0.55, uv().y ) ) );
		return col;

	} )();

	mat.opacityNode = Fn( () => {

		const a = texture( tex, cuv ).a;
		const d = length( positionView );
		return a.mul( smoothstep( 8, 70, d ) ).mul( 0.92 );

	} )();

	const sprite = new THREE.Sprite( mat );
	sprite.count = count;
	sprite.frustumCulled = false;
	sprite.renderOrder = 2;
	scene.add( sprite );

	// sortiranje od najdaljeg prema najbližem (prozirnost)
	const order = clusters.map( ( c, i ) => i );
	const dist = new Float32Array( count );
	let frame = 0;
	sprite.userData.update = camera => {

		if ( frame ++ % 6 !== 0 ) return;
		const p = camera.position;
		for ( let i = 0; i < count; i ++ ) {

			const c = clusters[ i ];
			dist[ i ] = ( c[ 0 ] - p.x ) ** 2 + ( c[ 1 ] - p.y ) ** 2 + ( c[ 2 ] - p.z ) ** 2;

		}

		order.sort( ( a, b ) => dist[ b ] - dist[ a ] );
		for ( let i = 0; i < count; i ++ ) {

			const c = clusters[ order[ i ] ];
			arr[ i * 4 ] = c[ 0 ]; arr[ i * 4 + 1 ] = c[ 1 ]; arr[ i * 4 + 2 ] = c[ 2 ]; arr[ i * 4 + 3 ] = c[ 3 ];

		}

		attr.needsUpdate = true;

	};

	return sprite;

}

export function createMotes( scene ) {

	const N = 420, BOX = 90;
	const rand = mulberry32( 11 );
	const arr = new Float32Array( N * 3 );
	for ( let i = 0; i < arr.length; i ++ ) arr[ i ] = rand() * BOX;
	const attr = new THREE.InstancedBufferAttribute( arr, 3 );
	const base = instancedBufferAttribute( attr );

	const mat = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } );
	const rel = mod( base.sub( cameraPosition ), BOX ).sub( BOX / 2 );
	mat.positionNode = cameraPosition.add( rel );
	mat.scaleNode = float( 0.2 );
	mat.colorNode = vec3( 1.6, 1.15, 0.7 );
	mat.opacityNode = Fn( () => {

		const d = length( uv().sub( 0.5 ) ).mul( 2 );
		const soft = smoothstep( 1, 0, d );
		return soft.mul( smoothstep( BOX * 0.45, BOX * 0.12, length( rel ) ) ).mul( 0.7 );

	} )();

	const sprite = new THREE.Sprite( mat );
	sprite.count = N;
	sprite.frustumCulled = false;
	scene.add( sprite );
	return sprite;

}

export class Sparks {

	constructor( scene, max = 600 ) {

		this.max = max;
		this.pos = new Float32Array( max * 4 ); // xyz + veličina
		this.col = new Float32Array( max * 4 ); // rgb + alfa
		this.vel = new Float32Array( max * 3 );
		this.life = new Float32Array( max );
		this.ttl = new Float32Array( max );
		this.next = 0;

		this.posAttr = new THREE.InstancedBufferAttribute( this.pos, 4 ).setUsage( THREE.DynamicDrawUsage );
		this.colAttr = new THREE.InstancedBufferAttribute( this.col, 4 ).setUsage( THREE.DynamicDrawUsage );
		const p = instancedDynamicBufferAttribute( this.posAttr );
		const c = instancedDynamicBufferAttribute( this.colAttr );

		const mat = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } );
		mat.positionNode = p.xyz;
		mat.scaleNode = p.w;
		mat.colorNode = c.rgb;
		mat.opacityNode = Fn( () => {

			const d = length( uv().sub( 0.5 ) ).mul( 2 );
			return smoothstep( 1, 0.1, d ).mul( c.a );

		} )();

		this.sprite = new THREE.Sprite( mat );
		this.sprite.count = max;
		this.sprite.frustumCulled = false;
		scene.add( this.sprite );
		this.rand = mulberry32( 5 );

	}

	burst( origin, n, { speed = 30, color = [ 3, 1.8, 0.7 ], size = 0.9, life = 1.3, spread = 1, inherit = null } = {} ) {

		const r = this.rand;
		for ( let k = 0; k < n; k ++ ) {

			const i = this.next;
			this.next = ( this.next + 1 ) % this.max;
			let x = r() * 2 - 1, y = r() * 2 - 1, z = r() * 2 - 1;
			const l = Math.hypot( x, y, z ) || 1;
			const s = speed * ( 0.3 + r() * 0.7 ) / l * spread;
			this.vel[ i * 3 ] = x * s + ( inherit ? inherit.x : 0 );
			this.vel[ i * 3 + 1 ] = y * s + ( inherit ? inherit.y : 0 );
			this.vel[ i * 3 + 2 ] = z * s + ( inherit ? inherit.z : 0 );
			this.pos[ i * 4 ] = origin.x; this.pos[ i * 4 + 1 ] = origin.y; this.pos[ i * 4 + 2 ] = origin.z;
			this.pos[ i * 4 + 3 ] = size * ( 0.6 + r() * 0.8 );
			const v = 0.7 + r() * 0.6;
			this.col[ i * 4 ] = color[ 0 ] * v; this.col[ i * 4 + 1 ] = color[ 1 ] * v; this.col[ i * 4 + 2 ] = color[ 2 ] * v;
			this.ttl[ i ] = this.life[ i ] = life * ( 0.6 + r() * 0.6 );

		}

	}

	update( dt ) {

		const drag = Math.exp( - dt * 2.2 );
		for ( let i = 0; i < this.max; i ++ ) {

			if ( this.life[ i ] <= 0 ) {

				this.col[ i * 4 + 3 ] = 0;
				this.pos[ i * 4 + 3 ] = 0;
				continue;

			}

			this.life[ i ] -= dt;
			this.vel[ i * 3 ] *= drag; this.vel[ i * 3 + 1 ] = this.vel[ i * 3 + 1 ] * drag - 9 * dt; this.vel[ i * 3 + 2 ] *= drag;
			this.pos[ i * 4 ] += this.vel[ i * 3 ] * dt;
			this.pos[ i * 4 + 1 ] += this.vel[ i * 3 + 1 ] * dt;
			this.pos[ i * 4 + 2 ] += this.vel[ i * 3 + 2 ] * dt;
			const t = Math.max( 0, this.life[ i ] / this.ttl[ i ] );
			this.col[ i * 4 + 3 ] = t * t;

		}

		this.posAttr.needsUpdate = true;
		this.colAttr.needsUpdate = true;

	}

}


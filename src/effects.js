// Oblaci, lebdeće čestice (osjećaj brzine) i iskre.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, float, uv, texture, smoothstep, length, positionView, instancedBufferAttribute,
	instancedDynamicBufferAttribute, cameraPosition, mod, mix, dot, normalize, max, pow, hash, instanceIndex
} from 'three/tsl';
import { mulberry32 } from './noise.js';
import { SUN_DIR } from './sky.js';

function puffTexture() {

	const c = document.createElement( 'canvas' );
	c.width = c.height = 128;
	const g = c.getContext( '2d' );
	const rand = mulberry32( 3 );
	for ( let i = 0; i < 26; i ++ ) {

		const r = 18 + rand() * 30;
		const x = 64 + ( rand() - 0.5 ) * ( 100 - r * 1.4 );
		const y = 64 + ( rand() - 0.5 ) * ( 90 - r * 1.4 );
		const grd = g.createRadialGradient( x, y, 0, x, y, r );
		grd.addColorStop( 0, 'rgba(255,255,255,0.22)' );
		grd.addColorStop( 1, 'rgba(255,255,255,0)' );
		g.fillStyle = grd;
		g.fillRect( 0, 0, 128, 128 );

	}

	const t = new THREE.CanvasTexture( c );
	t.colorSpace = THREE.NoColorSpace;
	return t;

}

export function createClouds( scene, heightAt ) {

	const rand = mulberry32( 77 );
	const data = [];
	for ( let k = 0; k < 34; k ++ ) {

		const cx = ( rand() - 0.5 ) * 2300;
		const cz = ( rand() - 0.5 ) * 2300;
		const cy = Math.max( 170, heightAt( cx, cz ) + 60 ) + rand() * 90;
		const n = 7 + Math.floor( rand() * 9 );
		for ( let i = 0; i < n; i ++ ) {

			const s = 45 + rand() * 75;
			data.push( cx + ( rand() - 0.5 ) * 140, cy + ( rand() - 0.3 ) * 28, cz + ( rand() - 0.5 ) * 90, s );

		}

	}

	const count = data.length / 4;
	const attr = new THREE.InstancedBufferAttribute( new Float32Array( data ), 4 );
	const inst = instancedBufferAttribute( attr );
	const tex = puffTexture();

	const mat = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false } );
	mat.positionNode = inst.xyz;
	mat.scaleNode = inst.w;
	mat.rotationNode = hash( instanceIndex ).mul( 6.28 );

	const center = inst.xyz;
	mat.colorNode = Fn( () => {

		const toC = normalize( center.sub( cameraPosition ) );
		const backlit = pow( max( dot( toC, vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z ) ), 0 ), 10 );
		const shade = mix( vec3( 0.42, 0.42, 0.55 ), vec3( 0.95, 0.82, 0.72 ), uv().y.mul( 0.8 ).add( 0.2 ) );
		return shade.add( vec3( 0.6, 0.35, 0.15 ).mul( backlit ).mul( 0.35 ) );

	} )();

	mat.opacityNode = Fn( () => {

		const a = texture( tex, uv() ).a;
		const d = length( positionView );
		return a.mul( smoothstep( 6, 55, d ) ).mul( 0.95 );

	} )();

	const sprite = new THREE.Sprite( mat );
	sprite.count = count;
	sprite.frustumCulled = false;
	sprite.renderOrder = 2;
	scene.add( sprite );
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


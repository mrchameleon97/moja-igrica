// Lampioni za mirni let: lebde iznad otoka, a kad proletiš pokraj njih upale se i odlete u nebo.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, float, uv, length, smoothstep, time, hash, instanceIndex, positionLocal, mix, color,
	instancedDynamicBufferAttribute, sin
} from 'three/tsl';
import { mulberry32 } from './noise.js';
import { HALF } from './terrainGen.js';

export const LANTERN_COUNT = 36;
const PICKUP = 17;

function paperGeometry() {

	const prof = [ [ 0.5, 0 ], [ 0.62, 0.35 ], [ 0.74, 1.0 ], [ 0.76, 1.5 ], [ 0.66, 2.05 ], [ 0.4, 2.35 ], [ 0.0, 2.45 ] ]
		.map( ( [ r, y ] ) => new THREE.Vector2( r * 1.25, y * 1.25 ) );
	const g = new THREE.LatheGeometry( prof, 18 );
	return g;

}

export class Lanterns {

	constructor( scene, heightAt ) {

		this.heightAt = heightAt;
		this.items = [];
		const rand = mulberry32( 2026 );

		// raspored: kopno ili lagune, razmaknuto, iznad okolnih vrhova
		let tries = 0;
		while ( this.items.length < LANTERN_COUNT && tries ++ < 20000 ) {

			const x = ( rand() - 0.5 ) * HALF * 1.6, z = ( rand() - 0.5 ) * HALF * 1.6;
			const g = heightAt( x, z );
			if ( g < - 6 ) continue; // ne nad dubokim morem
			if ( this.items.some( it => Math.hypot( it.home.x - x, it.home.z - z ) < 140 ) ) continue;
			let around = g;
			for ( let a = 0; a < 8; a ++ ) around = Math.max( around, heightAt( x + Math.cos( a ) * 35, z + Math.sin( a ) * 35 ) );
			const y = Math.max( around + 16, Math.max( g, 0 ) + 22 + rand() * 30 );
			this.items.push( { home: new THREE.Vector3( x, y, z ), pos: new THREE.Vector3( x, y, z ), lit: false, t: 0, phase: rand() * 6.28, gone: false } );

		}

		this.count = this.items.length;

		// --- papir (instancirano)
		this.glow = new Float32Array( this.count );
		this.glowAttr = new THREE.InstancedBufferAttribute( this.glow, 1 ).setUsage( THREE.DynamicDrawUsage );
		const glowNode = instancedDynamicBufferAttribute( this.glowAttr );

		const mat = new THREE.MeshStandardNodeMaterial( { side: THREE.DoubleSide, roughness: 0.8 } );
		mat.colorNode = color( 0xf6d7a6 );
		mat.emissiveNode = Fn( () => {

			const flick = sin( time.mul( 9 ).add( hash( instanceIndex ).mul( 40 ) ) ).mul( 0.06 ).add( sin( time.mul( 23.0 ).add( hash( instanceIndex ) ) ).mul( 0.04 ) ).add( 1 );
			const h = positionLocal.y.div( 3.1 );
			const grad = mix( float( 1.6 ), float( 0.55 ), smoothstep( 0.0, 1.0, h ) ); // plamen je dolje
			return vec3( 1.0, 0.45, 0.14 ).mul( glowNode.mul( 3.2 ).add( 0.08 ) ).mul( grad ).mul( flick );

		} )();

		this.mesh = new THREE.InstancedMesh( paperGeometry(), mat, this.count );
		this.mesh.instanceMatrix.setUsage( THREE.DynamicDrawUsage );
		this.mesh.frustumCulled = false;
		scene.add( this.mesh );

		// --- aureola (instancirani sprite, aditivno)
		this.halo = new Float32Array( this.count * 4 );
		this.haloAttr = new THREE.InstancedBufferAttribute( this.halo, 4 ).setUsage( THREE.DynamicDrawUsage );
		const haloNode = instancedDynamicBufferAttribute( this.haloAttr );
		const hm = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } );
		hm.positionNode = haloNode.xyz;
		hm.scaleNode = float( 14 );
		hm.colorNode = vec3( 1.0, 0.55, 0.22 );
		hm.opacityNode = Fn( () => {

			const d = length( uv().sub( 0.5 ) ).mul( 2 );
			const core = smoothstep( 1, 0, d );
			return core.mul( core ).mul( haloNode.w );

		} )();
		this.haloSprite = new THREE.Sprite( hm );
		this.haloSprite.count = this.count;
		this.haloSprite.frustumCulled = false;
		scene.add( this.haloSprite );

		this.m = new THREE.Matrix4();
		this.q = new THREE.Quaternion();
		this.e = new THREE.Euler();
		this.s = new THREE.Vector3( 1, 1, 1 );
		this.update( 0, null );

	}

	// lit: popis indeksa koji su već upaljeni (spremljeni napredak) – oni su već odletjeli
	reset( litList = [] ) {

		const set = new Set( litList );
		this.items.forEach( ( it, i ) => {

			it.pos.copy( it.home );
			it.lit = set.has( i );
			it.gone = it.lit;
			it.t = 0;

		} );

	}

	get litCount() {

		return this.items.filter( it => it.lit ).length;

	}

	litIndices() {

		return this.items.map( ( it, i ) => it.lit ? i : - 1 ).filter( i => i >= 0 );

	}

	nearestUnlit( p ) {

		let best = null, bd = Infinity;
		for ( const it of this.items ) {

			if ( it.lit ) continue;
			const d = it.pos.distanceToSquared( p );
			if ( d < bd ) {

				bd = d;
				best = it;

			}

		}

		return best;

	}

	// vraća upaljeni lampion ako je igrač dovoljno blizu
	check( p ) {

		for ( const it of this.items ) {

			if ( ! it.lit && it.pos.distanceTo( p ) < PICKUP ) {

				it.lit = true;
				it.t = 0;
				return it;

			}

		}

		return null;

	}

	update( dt, camera ) {

		const T = performance.now() * 0.001;
		this.items.forEach( ( it, i ) => {

			let glow, halo, scale = 1;
			if ( it.gone ) {

				scale = 0;
				glow = 0;
				halo = 0;

			} else if ( ! it.lit ) {

				it.pos.set( it.home.x, it.home.y + Math.sin( T * 0.8 + it.phase ) * 0.7, it.home.z );
				glow = 0.12;
				halo = 0.28;

			} else {

				it.t += dt;
				// paljenje pa polagano dizanje s laganim zanošenjem
				const rise = Math.min( 3.2, it.t * 0.6 );
				it.pos.y += rise * dt;
				it.pos.x += Math.sin( it.t * 0.3 + it.phase ) * 0.6 * dt;
				it.pos.z += Math.cos( it.t * 0.25 + it.phase ) * 0.6 * dt;
				const flash = Math.max( 0, 1 - it.t * 1.5 );
				glow = Math.min( 1, it.t * 2 ) + flash * 1.5;
				const fade = it.t > 70 ? Math.max( 0, 1 - ( it.t - 70 ) / 10 ) : 1;
				glow *= fade;
				halo = ( 0.9 + flash ) * fade;
				if ( fade <= 0 ) it.gone = true;

			}

			this.e.set( Math.sin( T * 0.7 + it.phase ) * 0.06, it.phase, Math.cos( T * 0.6 + it.phase ) * 0.06 );
			this.q.setFromEuler( this.e );
			this.s.setScalar( scale );
			this.m.compose( it.pos, this.q, this.s );
			this.mesh.setMatrixAt( i, this.m );
			this.glow[ i ] = glow;
			this.halo[ i * 4 ] = it.pos.x;
			this.halo[ i * 4 + 1 ] = it.pos.y + 1.4;
			this.halo[ i * 4 + 2 ] = it.pos.z;
			this.halo[ i * 4 + 3 ] = halo;

		} );

		this.mesh.instanceMatrix.needsUpdate = true;
		this.glowAttr.needsUpdate = true;
		this.haloAttr.needsUpdate = true;

	}

	setVisible( v ) {

		this.mesh.visible = v;
		this.haloSprite.visible = v;

	}

}

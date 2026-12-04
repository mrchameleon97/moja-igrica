// Stvari starog mornara: rasporedi, svjetlucanje izdaleka, podizanje kad ih nađeš. Vatra za kraj.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, float, uv, time, sin, exp, abs, max, uniform, smoothstep, length, mix, hash, instanceIndex,
	instancedBufferAttribute, positionLocal
} from 'three/tsl';
import { loadModel } from './props.js';

const PICK = 1.9;

function glintMaterial() {

	const m = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false } );
	const amt = uniform( 1 );
	const phase = uniform( 0 );
	m.colorNode = Fn( () => {

		const p = uv().sub( 0.5 ).mul( 2 );
		const ax = abs( p.x ), ay = abs( p.y );
		const star = max( exp( ax.mul( - 26 ) ).mul( exp( ay.mul( - 2.6 ) ) ), exp( ay.mul( - 26 ) ).mul( exp( ax.mul( - 2.6 ) ) ) );
		const core = exp( length( p ).mul( - 9 ) );
		const tw = sin( time.mul( 2.3 ).add( phase ) ).mul( 0.5 ).add( 0.5 );
		const k = star.mul( tw.mul( 0.8 ).add( 0.2 ) ).add( core.mul( 0.8 ) ).mul( amt );
		return vec3( 1.0, 0.86, 0.6 ).mul( k ).mul( 6 );

	} )();
	m.userData.amt = amt;
	m.userData.phase = phase;
	return m;

}

export class Items {

	constructor( scene, layout, walk ) {

		this.scene = scene;
		this.layout = layout;
		this.walk = walk;
		this.items = [];
		this.found = new Set();

	}

	async load( onEach ) {

		await Promise.all( this.layout.items.map( async ( def, i ) => {

			const root = await loadModel( def.id );
			root.traverse( o => {

				if ( o.isMesh ) {

					o.castShadow = true;
					o.receiveShadow = true;

				}

			} );
			const group = new THREE.Group();
			root.scale.setScalar( def.s );
			const box = new THREE.Box3().setFromObject( root );
			root.position.y = - box.min.y;
			group.add( root );
			const ground = this.walk.at( def.x, def.z );
			group.position.set( def.x, ground + 0.01, def.z );
			group.rotation.y = i * 2.4;
			this.scene.add( group );

			const glint = new THREE.Sprite( glintMaterial() );
			glint.material.userData.phase.value = i * 1.7;
			glint.scale.setScalar( 0.9 );
			glint.position.set( def.x, ground + ( box.max.y - box.min.y ) + 0.35, def.z );
			glint.renderOrder = 20;
			this.scene.add( glint );

			this.items[ i ] = { def, group, root, glint, ground, t: - 1, height: box.max.y - box.min.y };
			onEach?.();

		} ) );

	}

	reset( foundIds ) {

		this.found = new Set( foundIds );
		for ( const it of this.items ) {

			const got = this.found.has( it.def.id );
			it.group.visible = ! got;
			it.glint.visible = ! got;
			it.t = - 1;
			it.root.scale.setScalar( it.def.s );
			it.group.position.y = it.ground + 0.01;

		}

	}

	get count() {

		return this.found.size;

	}

	update( dt, cam, playerPos ) {

		let picked = null;
		for ( const it of this.items ) {

			if ( it.t >= 0 ) {

				// animacija podizanja: lagano se digne, zavrti i nestane u iskri
				it.t += dt;
				const k = Math.min( 1, it.t / 1.6 );
				it.group.position.y = it.ground + 0.01 + Math.sin( k * Math.PI * 0.5 ) * 0.9;
				it.group.rotation.y += dt * ( 1 + k * 5 );
				it.root.scale.setScalar( it.def.s * ( 1 - k * k ) + 0.0001 );
				it.glint.position.y = it.group.position.y + it.height * ( 1 - k ) + 0.2;
				it.glint.material.userData.amt.value = 1 + Math.sin( k * Math.PI ) * 3;
				it.glint.scale.setScalar( 0.9 + k * 1.6 );
				if ( k >= 1 ) {

					it.group.visible = false;
					it.glint.visible = false;
					it.t = - 1;

				}

				continue;

			}

			if ( ! it.group.visible ) continue;
			const d = Math.hypot( playerPos.x - it.def.x, playerPos.z - it.def.z );
			// svjetlucanje se vidi izdaleka, blizu se smiri da se vidi predmet
			it.glint.material.userData.amt.value = THREE.MathUtils.smoothstep( d, 1.5, 6 ) * 0.9 + 0.1;
			const camD = cam.position.distanceTo( it.glint.position );
			it.glint.scale.setScalar( 0.6 + Math.min( camD, 60 ) * 0.035 );
			if ( d < PICK && Math.abs( playerPos.y - it.ground ) < 2.6 ) {

				this.found.add( it.def.id );
				it.t = 0;
				picked = it.def;

			}

		}

		return picked;

	}

}

// Vatra u ognjištu: plamenovi (instancirani spriteovi) + toplo treperavo svjetlo
export class Fire {

	constructor( scene, x, y, z ) {

		this.level = 0;
		this.light = new THREE.PointLight( 0xff8a3a, 0, 22, 1.6 );
		this.light.position.set( x, y + 0.7, z );
		scene.add( this.light );

		const COUNT = 46;
		const seeds = new Float32Array( COUNT * 4 );
		for ( let i = 0; i < COUNT; i ++ ) {

			seeds[ i * 4 ] = ( Math.random() - 0.5 ) * 0.7;
			seeds[ i * 4 + 1 ] = ( Math.random() - 0.5 ) * 0.7;
			seeds[ i * 4 + 2 ] = Math.random();
			seeds[ i * 4 + 3 ] = 0.6 + Math.random() * 0.8;

		}

		const attr = new THREE.InstancedBufferAttribute( seeds, 4 );
		const S = instancedBufferAttribute( attr );
		this.amt = uniform( 0 );
		const m = new THREE.SpriteNodeMaterial( { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } );
		const life = time.mul( S.w ).add( S.z ).fract();
		m.positionNode = vec3( float( x ).add( S.x.mul( float( 1 ).sub( life ) ) ), float( y + 0.25 ).add( life.mul( 1.3 ) ), float( z ).add( S.y.mul( float( 1 ).sub( life ) ) ) );
		m.scaleNode = float( 0.55 ).mul( float( 1 ).sub( life.mul( 0.7 ) ) ).mul( this.amt.min( 1 ) );
		m.colorNode = Fn( () => {

			const d = length( uv().sub( 0.5 ) ).mul( 2 );
			const shape = smoothstep( 1, 0.1, d );
			const c = mix( vec3( 1.0, 0.75, 0.35 ), vec3( 0.9, 0.22, 0.04 ), life );
			return c.mul( shape.mul( shape ) ).mul( float( 1 ).sub( life ) ).mul( 3.2 ).mul( this.amt );

		} )();
		const spr = new THREE.Sprite( m );
		spr.count = COUNT;
		spr.frustumCulled = false;
		scene.add( spr );
		this.sprite = spr;

	}

	update( dt, on ) {

		this.level += ( ( on ? 1 : 0 ) - this.level ) * ( 1 - Math.exp( - dt * 0.6 ) );
		const t = performance.now() * 0.001;
		const flick = 0.8 + Math.sin( t * 11 ) * 0.08 + Math.sin( t * 23.7 ) * 0.06 + Math.random() * 0.08;
		this.light.intensity = this.level * 14 * flick;
		this.amt.value = this.level;
		this.sprite.visible = this.level > 0.01;

	}

}

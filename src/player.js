// Jedrilica: model, arkadni model leta i svjetlosni tragovi s vrhova krila.
import * as THREE from 'three/webgpu';
import { Fn, vec3, vec4, pow, float, uniform, attribute, smoothstep, length, positionWorld, cameraPosition } from 'three/tsl';
import { buildGlider } from './gliderModel.js';

// Profili leta: mirni (opušteno razgledavanje) i izazov (vrata na vrijeme).
export const FLIGHT = {
	calm: { base: 40, min: 26, max: 90, roll: 0.95, yawK: 0.85, pitch: 0.62, pitchResp: 1.7, rollResp: 2.2, energy: 22, drag: 0.5 },
	challenge: { base: 58, min: 34, max: 150, roll: 1.15, yawK: 1.05, pitch: 0.8, pitchResp: 2.4, rollResp: 3.2, energy: 34, drag: 0.45 }
};

export class Glider {

	constructor( scene ) {

		this.group = new THREE.Group();
		this.model = new THREE.Group();
		this.group.add( this.model );

		const { group, tips, glow } = buildGlider();
		this.model.add( group );
		this.tips = tips;
		this.glow = glow;

		scene.add( this.group );

		this.trails = this.tips.map( () => new Trail( scene, 16 ) );

		this.pos = new THREE.Vector3();
		this.forward = new THREE.Vector3( 0, 0, - 1 );
		this.cfg = FLIGHT.calm;
		this.reset();

	}

	reset( pos = new THREE.Vector3( 0, 95, 1080 ), yaw = 0 ) {

		this.pos.copy( pos );
		this.yaw = yaw;
		this.pitch = 0;
		this.roll = 0;
		this.speed = this.cfg.base;
		this.boost = 0;
		this.alive = true;
		this.group.visible = true;
		this.update( 0, 0, 0, null );
		for ( const t of this.trails ) t.reset( this.tipWorld( this.trails.indexOf( t ) ) );

	}

	tipWorld( i, target = new THREE.Vector3() ) {

		return this.tips[ i ].getWorldPosition( target );

	}

	// ix: -1 lijevo .. 1 desno, iy: -1 dolje .. 1 gore
	update( dt, ix, iy, world ) {

		if ( this.alive && dt > 0 ) {

			const c = this.cfg;
			const targetRoll = - ix * c.roll;
			this.roll += ( targetRoll - this.roll ) * Math.min( 1, dt * c.rollResp );
			this.yaw += this.roll * dt * c.yawK;

			let targetPitch = iy * c.pitch;
			// pomoć pri tlu: ne dopušta poniranje u teren
			if ( world && world.minPitch !== undefined ) targetPitch = Math.max( targetPitch, world.minPitch );
			if ( world ) {

				// meki strop i povratak prema središtu svijeta
				if ( this.pos.y > 380 ) targetPitch = Math.min( targetPitch, - 0.25 );
				const r = Math.hypot( this.pos.x, this.pos.z );
				if ( r > world.limit ) {

					const toCenter = Math.atan2( - this.pos.x, - this.pos.z );
					const want = toCenter + Math.PI; // yaw za smjer prema centru (naprijed je -Z)
					let d = want - this.yaw;
					d = Math.atan2( Math.sin( d ), Math.cos( d ) );
					this.yaw += d * Math.min( 1, dt * 0.9 * ( r - world.limit ) / 80 );

				}

			}

			this.pitch += ( targetPitch - this.pitch ) * Math.min( 1, dt * c.pitchResp );

			// energija: poniranje ubrzava, penjanje usporava
			this.speed += ( - Math.sin( this.pitch ) * c.energy + ( c.base - this.speed ) * c.drag ) * dt;
			this.boost = Math.max( 0, this.boost - dt * 0.6 );
			this.speed = THREE.MathUtils.clamp( this.speed, c.min, c.max );

		}

		const cp = Math.cos( this.pitch );
		this.forward.set( - Math.sin( this.yaw ) * cp, Math.sin( this.pitch ), - Math.cos( this.yaw ) * cp );

		if ( this.alive && dt > 0 ) {

			const v = this.speed + this.boost * 45;
			this.pos.addScaledVector( this.forward, v * dt );

		}

		this.group.position.copy( this.pos );
		this.group.rotation.set( this.pitch, this.yaw, this.roll, 'YXZ' );
		// sitno "disanje" modela
		const t = performance.now() * 0.001;
		this.model.position.y = Math.sin( t * 1.7 ) * 0.12;
		this.model.rotation.z = Math.sin( t * 1.1 ) * 0.03;
		this.group.updateMatrixWorld( true );

		this.glow.value = 1 + this.boost * 1.5;

	}

	get velocity() {

		return this.speed + this.boost * 45;

	}

	updateTrails( dt, cam ) {

		const p = new THREE.Vector3();
		const strength = 0.3 + Math.max( 0, Math.min( 1, ( this.velocity - 50 ) / 60 ) ) * 0.35 + this.boost * 0.7;
		this.trails.forEach( ( t, i ) => {

			if ( this.alive ) t.push( this.tipWorld( i, p ) );
			t.update( cam, strength, this.alive ? 1 : 0.92 );

		} );

	}

}

// Svjetleća vrpca okrenuta prema kameri.
class Trail {

	constructor( scene, n ) {

		this.n = n;
		this.points = Array.from( { length: n }, () => new THREE.Vector3() );
		this.alpha = 0;
		const pos = new Float32Array( n * 2 * 3 );
		const fade = new Float32Array( n * 2 );
		const idx = [];
		for ( let i = 0; i < n; i ++ ) {

			fade[ i * 2 ] = fade[ i * 2 + 1 ] = i / ( n - 1 );
			if ( i < n - 1 ) {

				const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
				idx.push( a, b, c, b, d, c );

			}

		}

		const geo = new THREE.BufferGeometry();
		this.posAttr = new THREE.BufferAttribute( pos, 3 ).setUsage( THREE.DynamicDrawUsage );
		geo.setAttribute( 'position', this.posAttr );
		geo.setAttribute( 'fade', new THREE.BufferAttribute( fade, 1 ) );
		geo.setIndex( idx );

		this.strength = uniform( 0.6 );
		const mat = new THREE.MeshBasicNodeMaterial( {
			transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false
		} );
		mat.colorNode = Fn( () => {

			const f = attribute( 'fade' );
			const nearCam = smoothstep( 2, 9, length( positionWorld.sub( cameraPosition ) ) );
			const a = pow( float( 1 ).sub( f ), 2.0 ).mul( this.strength ).mul( nearCam );
			return vec4( vec3( 1.4, 0.85, 0.45 ).mul( a ), 1 );

		} )();

		this.mesh = new THREE.Mesh( geo, mat );
		this.mesh.frustumCulled = false;
		scene.add( this.mesh );

	}

	reset( p ) {

		for ( const q of this.points ) q.copy( p );

	}

	push( p ) {

		const last = this.points.pop();
		last.copy( p );
		this.points.unshift( last );

	}

	update( cam, strength, decay ) {

		this.strength.value = strength;
		const pos = this.posAttr.array;
		const dir = new THREE.Vector3(), toCam = new THREE.Vector3(), side = new THREE.Vector3();
		for ( let i = 0; i < this.n; i ++ ) {

			const p = this.points[ i ];
			const q = this.points[ Math.min( this.n - 1, i + 1 ) ];
			dir.subVectors( p, q );
			if ( dir.lengthSq() < 1e-6 ) dir.set( 0, 0, 1 );
			toCam.subVectors( cam.position, p );
			side.crossVectors( dir, toCam ).normalize();
			const w = 0.2 * ( 1 - i / this.n ) + 0.03;
			pos[ i * 6 ] = p.x + side.x * w; pos[ i * 6 + 1 ] = p.y + side.y * w; pos[ i * 6 + 2 ] = p.z + side.z * w;
			pos[ i * 6 + 3 ] = p.x - side.x * w; pos[ i * 6 + 4 ] = p.y - side.y * w; pos[ i * 6 + 5 ] = p.z - side.z * w;

		}

		this.posAttr.needsUpdate = true;
		if ( decay < 1 ) {

			// nakon sudara rep se skuplja prema zadnjoj točki
			for ( let i = this.n - 1; i > 0; i -- ) this.points[ i ].lerp( this.points[ i - 1 ], 1 - decay );

		}

	}

}


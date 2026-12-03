// Jedrilica: model, arkadni model leta i svjetlosni tragovi s vrhova krila.
import * as THREE from 'three/webgpu';
import { Fn, vec3, vec4, pow, float, uniform, attribute } from 'three/tsl';

function buildGliderGeometry() {

	const V = ( x, y, z ) => [ x, y, z ];
	const tris = [];
	const cols = [];
	const ivory = [ 0.96, 0.93, 0.88 ];
	const dark = [ 0.22, 0.24, 0.3 ];
	const gold = [ 1.0, 0.72, 0.35 ];
	const add = ( a, b, c, col ) => {

		tris.push( ...a, ...b, ...c );
		cols.push( ...col, ...col, ...col );

	};

	// trup
	const N = V( 0, 0, - 3.3 ), T = V( 0, 0.5, - 0.3 ), B = V( 0, - 0.38, - 0.1 );
	const L = V( - 0.5, 0, - 0.2 ), R = V( 0.5, 0, - 0.2 ), E = V( 0, 0.12, 2.7 );
	add( N, T, R, ivory ); add( N, R, B, ivory ); add( N, B, L, ivory ); add( N, L, T, ivory );
	add( E, R, T, ivory ); add( E, B, R, ivory ); add( E, L, B, ivory ); add( E, T, L, ivory );
	// kokpit
	const C1 = V( 0, 0.42, - 1.2 ), C2 = V( - 0.28, 0.18, - 1.6 ), C3 = V( 0.28, 0.18, - 1.6 ), C4 = V( 0, 0.2, - 2.3 );
	add( C1, C2, C3, dark ); add( C4, C3, C2, dark );

	for ( const s of [ - 1, 1 ] ) {

		// krilo (zabačeno unatrag, blagi dihedral)
		const r0 = V( 0.35 * s, 0, - 1.0 ), r1 = V( 0.35 * s, 0, 1.4 );
		const t0 = V( 5.8 * s, 0.55, 0.9 ), t1 = V( 5.4 * s, 0.55, 1.55 );
		const m0 = V( 3.2 * s, 0.3, - 0.1 ), m1 = V( 3.0 * s, 0.3, 1.5 );
		add( r0, m0, r1, ivory ); add( m0, m1, r1, ivory );
		add( m0, t0, m1, ivory ); add( t0, t1, m1, gold );
		// rep
		add( V( 0.15 * s, 0.12, 1.9 ), V( 1.9 * s, 0.4, 3.0 ), V( 0.15 * s, 0.12, 2.9 ), ivory );

	}

	// okomito kormilo
	add( V( 0, 0.12, 1.7 ), V( 0, 1.3, 3.0 ), V( 0, 0.12, 2.85 ), gold );

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.Float32BufferAttribute( tris, 3 ) );
	geo.setAttribute( 'color', new THREE.Float32BufferAttribute( cols, 3 ) );
	geo.computeVertexNormals();
	return geo;

}

function buildGlowStrips() {

	const p = [];
	for ( const s of [ - 1, 1 ] ) {

		// tanka svjetleća traka po prednjem rubu krila
		const a = [ 0.4 * s, 0.02, - 1.0 ], b = [ 5.8 * s, 0.57, 0.9 ];
		const a2 = [ 0.4 * s, 0.02, - 0.82 ], b2 = [ 5.75 * s, 0.57, 1.02 ];
		p.push( ...a, ...b, ...a2, ...a2, ...b, ...b2 );

	}

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.Float32BufferAttribute( p, 3 ) );
	return geo;

}

export class Glider {

	constructor( scene ) {

		this.group = new THREE.Group();
		this.model = new THREE.Group();
		this.group.add( this.model );

		const mat = new THREE.MeshStandardNodeMaterial( { vertexColors: true, roughness: 0.55, metalness: 0.0, side: THREE.DoubleSide, envMapIntensity: 0.6 } );
		const body = new THREE.Mesh( buildGliderGeometry(), mat );
		body.castShadow = true;
		this.model.add( body );

		this.glow = uniform( 1 );
		const glowMat = new THREE.MeshBasicNodeMaterial( { side: THREE.DoubleSide, fog: false } );
		glowMat.colorNode = vec3( 3.2, 1.9, 0.9 ).mul( this.glow );
		this.model.add( new THREE.Mesh( buildGlowStrips(), glowMat ) );

		const tipGeo = new THREE.SphereGeometry( 0.16, 10, 8 );
		const tipMat = new THREE.MeshBasicNodeMaterial( { fog: false } );
		tipMat.colorNode = vec3( 6, 3.5, 1.6 ).mul( this.glow );
		this.tips = [ - 1, 1 ].map( s => {

			const m = new THREE.Mesh( tipGeo, tipMat );
			m.position.set( 5.75 * s, 0.56, 1.05 );
			this.model.add( m );
			return m;

		} );

		scene.add( this.group );

		this.trails = this.tips.map( () => new Trail( scene, 16 ) );

		this.pos = new THREE.Vector3();
		this.forward = new THREE.Vector3( 0, 0, - 1 );
		this.reset();

	}

	reset( pos = new THREE.Vector3( 0, 95, 1080 ), yaw = 0 ) {

		this.pos.copy( pos );
		this.yaw = yaw;
		this.pitch = 0;
		this.roll = 0;
		this.speed = 58;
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

			const targetRoll = - ix * 1.15;
			this.roll += ( targetRoll - this.roll ) * Math.min( 1, dt * 3.2 );
			this.yaw += this.roll * dt * 1.05;

			let targetPitch = iy * 0.8;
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

			this.pitch += ( targetPitch - this.pitch ) * Math.min( 1, dt * 2.4 );

			// energija: poniranje ubrzava, penjanje usporava
			const base = 58;
			this.speed += ( - Math.sin( this.pitch ) * 34 + ( base - this.speed ) * 0.45 ) * dt;
			this.boost = Math.max( 0, this.boost - dt * 0.6 );
			this.speed = THREE.MathUtils.clamp( this.speed, 34, 150 );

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
			const a = pow( float( 1 ).sub( f ), 2.0 ).mul( this.strength );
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


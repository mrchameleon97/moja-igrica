// Svjetlosna vrata: generiranje staze kroz arhipelag i detekcija prolaska.
import * as THREE from 'three/webgpu';
import { Fn, vec3, vec4, uv, length, smoothstep, time, mx_noise_float, uniform, pow, mix, positionLocal, atan, sin } from 'three/tsl';
import { mulberry32 } from './noise.js';

export const RING_RADIUS = 10;

class Ring {

	constructor( scene ) {

		this.group = new THREE.Group();
		this.level = uniform( 1 ); // 1 = aktivna, manje = buduća
		this.flash = uniform( 0 );

		const torusMat = new THREE.MeshBasicNodeMaterial( { fog: false } );
		torusMat.colorNode = Fn( () => {

			const a = atan( positionLocal.y, positionLocal.x );
			const band = sin( a.mul( 6 ).sub( time.mul( 3 ) ) ).mul( 0.5 ).add( 0.5 );
			const base = mix( vec3( 1.0, 0.55, 0.22 ), vec3( 1.0, 0.85, 0.5 ), band );
			return base.mul( this.level.mul( 3.2 ).add( 0.25 ) ).add( this.flash.mul( 8 ) );

		} )();
		this.torus = new THREE.Mesh( new THREE.TorusGeometry( RING_RADIUS, 0.55, 12, 64 ), torusMat );
		this.group.add( this.torus );

		const discMat = new THREE.MeshBasicNodeMaterial( {
			transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false
		} );
		discMat.colorNode = Fn( () => {

			const p = uv().sub( 0.5 ).mul( 2 );
			const r = length( p );
			const swirl = mx_noise_float( vec3( p.mul( 3.0 ), time.mul( 0.8 ) ) ).mul( 0.5 ).add( 0.5 );
			const edge = pow( r, 4 ).mul( 0.9 );
			const a = smoothstep( 1.0, 0.92, r ).mul( edge.add( swirl.mul( 0.12 ) ) ).mul( this.level.mul( 0.9 ).add( 0.1 ) );
			return vec4( vec3( 1.0, 0.7, 0.35 ).mul( a ).add( this.flash.mul( 0.8 ) ), 1 );

		} )();
		this.disc = new THREE.Mesh( new THREE.CircleGeometry( RING_RADIUS, 48 ), discMat );
		this.group.add( this.disc );

		// svjetlosni stup iznad aktivnih vrata (navigacija iz daljine)
		const beamMat = new THREE.MeshBasicNodeMaterial( {
			transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false
		} );
		beamMat.colorNode = Fn( () => {

			const v = uv().y;
			const a = smoothstep( 1, 0, v ).mul( smoothstep( 0, 0.03, v ) ).mul( 0.28 );
			const flick = mx_noise_float( vec3( v.mul( 8 ).sub( time.mul( 0.7 ) ), time.mul( 0.3 ), 0 ) ).mul( 0.25 ).add( 0.85 );
			return vec4( vec3( 1.0, 0.65, 0.3 ).mul( a ).mul( flick ).mul( this.level ), 1 );

		} )();
		this.beam = new THREE.Mesh( new THREE.CylinderGeometry( 1.6, 2.4, 500, 16, 1, true ).translate( 0, 250 + RING_RADIUS, 0 ), beamMat );
		this.group.add( this.beam );

		scene.add( this.group );
		this.normal = new THREE.Vector3();
		this.center = new THREE.Vector3();
		this.collected = false;

	}

	place( center, dir ) {

		this.center.copy( center );
		this.normal.copy( dir ).normalize();
		this.group.position.copy( center );
		const yaw = Math.atan2( - dir.x, - dir.z );
		this.group.rotation.set( 0, yaw, 0 );
		this.group.visible = true;
		this.collected = false;
		this.flash.value = 0;
		this.spawnT = 0;

	}

}

export class Course {

	constructor( scene, heightAt ) {

		this.scene = scene;
		this.heightAt = heightAt;
		this.rings = [ new Ring( scene ), new Ring( scene ), new Ring( scene ), new Ring( scene ) ];
		this.queue = [];
		this.rand = mulberry32( 1 );

	}

	reset( start, startDir, seed ) {

		this.rand = mulberry32( seed );
		this.lastPos = start.clone();
		this.lastHeading = Math.atan2( - startDir.x, - startDir.z );
		this.queue = [];
		this.fading = [];
		this.spawnLater = false;
		this.free = [ ...this.rings ];
		for ( const r of this.rings ) {

			r.group.visible = false;
			r.group.scale.setScalar( 1 );

		}
		for ( let i = 0; i < 3; i ++ ) this.spawn( i === 0 ? 170 : null );
		this.refreshLevels();

	}

	spawn( forcedDist = null ) {

		const r = this.rand;
		let heading = this.lastHeading + ( r() - 0.5 ) * 1.2;
		const rad = Math.hypot( this.lastPos.x, this.lastPos.z );
		if ( rad > 650 ) {

			// skreni prema središtu arhipelaga
			const toCenter = Math.atan2( this.lastPos.x, this.lastPos.z ); // yaw koji gleda prema (0,0)
			let d = toCenter - heading;
			d = Math.atan2( Math.sin( d ), Math.cos( d ) );
			heading += d * Math.min( 1, ( rad - 650 ) / 300 + 0.3 );

		}

		const dist = forcedDist ?? ( 170 + r() * 110 );
		const dir = new THREE.Vector3( - Math.sin( heading ), 0, - Math.cos( heading ) );
		const p = this.lastPos.clone().addScaledVector( dir, dist );

		// visina: iznad tla, a staza ne smije prolaziti kroz planinu
		let minY = 0;
		for ( let k = 1; k <= 30; k ++ ) {

			const q = this.lastPos.clone().lerp( p, k / 30 );
			// i malo bočno, jer igrač ne leti savršeno ravno
			for ( const off of [ - 25, 0, 25 ] ) {

				const h = this.heightAt( q.x + dir.z * off, q.z - dir.x * off );
				minY = Math.max( minY, h + 22 );

			}

		}

		const ground = Math.max( this.heightAt( p.x, p.z ), 0 );
		// glatka promjena visine od prethodnih vrata, ali uvijek iznad tla
		const wantY = this.lastPos.y + ( r() - 0.5 ) * 60;
		p.y = THREE.MathUtils.clamp( Math.max( wantY, ground + 18, minY ), 26, 300 );
		if ( forcedDist !== null ) p.y = Math.max( this.lastPos.y - 8, ground + 18, minY );

		const ring = this.free.shift();
		const travel = p.clone().sub( this.lastPos ).normalize();
		ring.place( p, travel );
		this.queue.push( ring );
		this.lastPos.copy( p );
		this.lastHeading = heading;

	}

	refreshLevels() {

		this.queue.forEach( ( ring, i ) => {

			ring.level.value = i === 0 ? 1 : 0.18 / i;
			ring.beam.visible = i === 0;

		} );

	}

	get active() {

		return this.queue[ 0 ];

	}

	// vraća vrata ako je igrač upravo prošao kroz aktivna
	check( prev, cur ) {

		const ring = this.queue[ 0 ];
		if ( ! ring ) return null;
		const a = prev.clone().sub( ring.center ).dot( ring.normal );
		const b = cur.clone().sub( ring.center ).dot( ring.normal );
		if ( a <= 0 && b > 0 ) {

			const t = a / ( a - b );
			const hit = prev.clone().lerp( cur, t );
			if ( hit.distanceTo( ring.center ) < RING_RADIUS + 0.8 ) {

				this.queue.shift();
				ring.collected = true;
				ring.collectT = 0;
				this.fading = this.fading || [];
				this.fading.push( ring );
				this.spawnLater = true;
				return ring;

			}

		}

		return null;

	}

	update( dt ) {

		if ( this.fading ) {

			for ( const ring of [ ...this.fading ] ) {

				ring.collectT += dt;
				const t = ring.collectT;
				ring.flash.value = Math.max( 0, 1 - t * 2 );
				ring.group.scale.setScalar( 1 + t * 1.6 );
				ring.level.value = Math.max( 0, 1 - t * 2.5 );
				ring.beam.visible = false;
				if ( t > 0.6 ) {

					ring.group.visible = false;
					ring.group.scale.setScalar( 1 );
					this.fading.splice( this.fading.indexOf( ring ), 1 );
					this.free.push( ring );

				}

			}

		}

		if ( this.spawnLater && this.free.length > 0 ) {

			this.spawnLater = false;
			this.spawn();
			this.refreshLevels();

		}

		for ( const ring of this.queue ) {

			ring.spawnT = Math.min( 1, ( ring.spawnT ?? 1 ) + dt * 1.5 );
			const s = 0.3 + 0.7 * ( 1 - Math.pow( 1 - ring.spawnT, 3 ) );
			ring.group.scale.setScalar( s );

		}

	}

}


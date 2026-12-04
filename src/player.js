// Kretanje u prvom licu: lijeva polovica ekrana = hodanje (plutajući joystick), desna = pogled.
// Tipkovnica (WASD/strelice) + povlačenje mišem na računalu.
import * as THREE from 'three/webgpu';

export const store = {
	get( k ) {

		try {

			return localStorage.getItem( k );

		} catch ( e ) {

			return null;

		}

	},
	set( k, v ) {

		try {

			localStorage.setItem( k, v );

		} catch ( e ) { /* bez spremanja */ }

	}
};

export class Controls {

	constructor( el, stickEl, knobEl ) {

		this.el = el;
		this.stick = stickEl;
		this.knob = knobEl;
		this.move = { x: 0, y: 0 };
		this.raw = { x: 0, y: 0 };
		this.look = { x: 0, y: 0 }; // nakupljeni pomak pogleda (px)
		this.movePtr = null;
		this.lookPtr = null;
		this.origin = { x: 0, y: 0 };
		this.last = { x: 0, y: 0 };
		this.keys = new Set();
		this.enabled = false;
		this.sens = parseFloat( store.get( 'uvala.sens' ) || '1' );

		el.addEventListener( 'pointerdown', e => this.down( e ) );
		window.addEventListener( 'pointermove', e => this.moveEv( e ) );
		window.addEventListener( 'pointerup', e => this.up( e ) );
		window.addEventListener( 'pointercancel', e => this.up( e ) );
		window.addEventListener( 'keydown', e => this.keys.add( e.code ) );
		window.addEventListener( 'keyup', e => this.keys.delete( e.code ) );
		window.addEventListener( 'blur', () => this.keys.clear() );
		el.addEventListener( 'touchmove', e => e.preventDefault(), { passive: false } );

	}

	get radius() {

		return Math.min( 80, Math.min( innerWidth, innerHeight ) * 0.15 );

	}

	down( e ) {

		if ( ! this.enabled ) return;
		const leftSide = e.clientX < innerWidth * 0.45 && e.pointerType !== 'mouse';
		if ( leftSide && this.movePtr === null ) {

			this.movePtr = e.pointerId;
			this.origin.x = e.clientX;
			this.origin.y = e.clientY;
			this.raw.x = this.raw.y = 0;
			this.stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
			this.knob.style.transform = 'translate(0px, 0px)';
			this.stick.classList.add( 'on' );

		} else if ( this.lookPtr === null ) {

			this.lookPtr = e.pointerId;
			this.last.x = e.clientX;
			this.last.y = e.clientY;

		}

	}

	moveEv( e ) {

		if ( e.pointerId === this.movePtr ) {

			let dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y;
			const R = this.radius, len = Math.hypot( dx, dy );
			if ( len > R ) {

				const k = ( len - R ) / len;
				this.origin.x += dx * k;
				this.origin.y += dy * k;
				dx = e.clientX - this.origin.x;
				dy = e.clientY - this.origin.y;
				this.stick.style.transform = `translate(${this.origin.x}px, ${this.origin.y}px)`;

			}

			this.raw.x = dx / R;
			this.raw.y = dy / R;
			this.knob.style.transform = `translate(${dx}px, ${dy}px)`;

		} else if ( e.pointerId === this.lookPtr ) {

			this.look.x += e.clientX - this.last.x;
			this.look.y += e.clientY - this.last.y;
			this.last.x = e.clientX;
			this.last.y = e.clientY;

		}

	}

	up( e ) {

		if ( e.pointerId === this.movePtr ) {

			this.movePtr = null;
			this.raw.x = this.raw.y = 0;
			this.stick.classList.remove( 'on' );

		}

		if ( e.pointerId === this.lookPtr ) this.lookPtr = null;

	}

	release() {

		this.movePtr = this.lookPtr = null;
		this.raw.x = this.raw.y = 0;
		this.stick.classList.remove( 'on' );

	}

	update( dt ) {

		let tx = this.raw.x, ty = - this.raw.y;
		const k = this.keys;
		if ( k.has( 'KeyA' ) || k.has( 'ArrowLeft' ) ) tx = - 1;
		if ( k.has( 'KeyD' ) || k.has( 'ArrowRight' ) ) tx = 1;
		if ( k.has( 'KeyW' ) || k.has( 'ArrowUp' ) ) ty = 1;
		if ( k.has( 'KeyS' ) || k.has( 'ArrowDown' ) ) ty = - 1;
		const len = Math.hypot( tx, ty );
		if ( len > 1 ) {

			tx /= len;
			ty /= len;

		}

		const dead = v => Math.sign( v ) * Math.max( 0, Math.abs( v ) - 0.08 ) / 0.92;
		const s = 1 - Math.exp( - dt * 10 );
		this.move.x += ( dead( tx ) - this.move.x ) * s;
		this.move.y += ( dead( ty ) - this.move.y ) * s;

	}

	consumeLook() {

		const l = { x: this.look.x, y: this.look.y };
		this.look.x = this.look.y = 0;
		return l;

	}

}

export class Player {

	constructor( walk, camera ) {

		this.walk = walk;
		this.camera = camera;
		this.pos = new THREE.Vector3();
		this.ground = 0;
		this.eye = 1.62;
		this.yaw = 0;
		this.pitch = 0;
		this.yawV = 0;
		this.pitchV = 0;
		this.vel = new THREE.Vector2();
		this.stepPhase = 0;
		this.bob = 0;
		this.onStep = null; // ( brzina ) => void
		this.smoothY = 0;
		this.speedMul = 1;

	}

	place( x, z, yaw = 0 ) {

		this.pos.set( x, 0, z );
		this.ground = this.walk.footprint( x, z );
		this.smoothY = this.ground;
		this.yaw = yaw;
		this.pitch = - 0.04;
		this.vel.set( 0, 0 );
		this.apply( 0 );

	}

	canStand( x, z, from, d ) {

		const h = this.walk.footprint( x, z );
		if ( h < - 0.55 ) return null; // predubok more
		const up = h - from, down = from - h;
		if ( up > 0.38 + d * 0.9 ) return null; // previsoko (zid, stijena)
		if ( down > 0.7 + d * 1.6 ) return null; // provalija
		return h;

	}

	update( dt, controls, lookDelta ) {

		// pogled (s malo inercije za mekoću)
		const k = 0.0042 * controls.sens;
		this.yaw -= lookDelta.x * k;
		this.pitch = THREE.MathUtils.clamp( this.pitch - lookDelta.y * k, - 1.2, 1.2 );
		const kb = 0.035 * dt * 60;
		const keys = controls.keys;
		if ( keys.has( 'KeyQ' ) ) this.yaw += kb;
		if ( keys.has( 'KeyE' ) ) this.yaw -= kb;

		// hodanje
		const wade = this.ground < 0.05 ? THREE.MathUtils.clamp( 1 + this.ground * 0.9, 0.45, 1 ) : 1;
		const maxSpeed = 2.6 * this.speedMul * wade;
		const fx = - Math.sin( this.yaw ), fz = - Math.cos( this.yaw );
		const rx = Math.cos( this.yaw ), rz = - Math.sin( this.yaw );
		const tx = ( fx * controls.move.y + rx * controls.move.x ) * maxSpeed;
		const tz = ( fz * controls.move.y + rz * controls.move.x ) * maxSpeed;
		const a = 1 - Math.exp( - dt * 7 );
		this.vel.x += ( tx - this.vel.x ) * a;
		this.vel.y += ( tz - this.vel.y ) * a;

		let dx = this.vel.x * dt, dz = this.vel.y * dt;
		const dist = Math.hypot( dx, dz );
		const steps = Math.max( 1, Math.ceil( dist / 0.08 ) );
		dx /= steps;
		dz /= steps;
		const sd = dist / steps;
		for ( let i = 0; i < steps; i ++ ) {

			let h = this.canStand( this.pos.x + dx, this.pos.z + dz, this.ground, sd );
			if ( h !== null ) {

				this.pos.x += dx;
				this.pos.z += dz;
				this.ground = h;
				continue;

			}

			// klizanje uz prepreku
			h = this.canStand( this.pos.x + dx, this.pos.z, this.ground, Math.abs( dx ) );
			if ( h !== null && Math.abs( dx ) > 1e-5 ) {

				this.pos.x += dx;
				this.ground = h;
				this.vel.y *= 0.6;
				continue;

			}

			h = this.canStand( this.pos.x, this.pos.z + dz, this.ground, Math.abs( dz ) );
			if ( h !== null && Math.abs( dz ) > 1e-5 ) {

				this.pos.z += dz;
				this.ground = h;
				this.vel.x *= 0.6;
				continue;

			}

			this.vel.multiplyScalar( 0.5 );
			break;

		}

		// koraci i njihanje glave
		const sp = this.vel.length();
		if ( sp > 0.25 ) {

			const prev = this.stepPhase;
			this.stepPhase += dt * sp * 1.15;
			if ( Math.floor( prev ) !== Math.floor( this.stepPhase ) ) this.onStep?.( sp );

		}

		const bobTarget = Math.min( 1, sp / 2.2 );
		this.bob += ( bobTarget - this.bob ) * ( 1 - Math.exp( - dt * 6 ) );
		this.apply( dt );

	}

	apply( dt ) {

		// stepenice i kamenje: glava prati tlo mekano
		const s = dt > 0 ? 1 - Math.exp( - dt * 12 ) : 1;
		this.smoothY += ( this.ground - this.smoothY ) * s;
		const ph = this.stepPhase * Math.PI;
		const bobY = Math.abs( Math.sin( ph ) ) * 0.045 * this.bob;
		const bobX = Math.cos( ph ) * 0.02 * this.bob;
		const cam = this.camera;
		cam.position.set( this.pos.x, this.smoothY + this.eye + bobY - 0.02 * this.bob, this.pos.z );
		cam.rotation.set( this.pitch, this.yaw, Math.sin( ph ) * 0.004 * this.bob, 'YXZ' );
		cam.position.x += Math.cos( this.yaw ) * bobX;
		cam.position.z -= Math.sin( this.yaw ) * bobX;
		this.pos.y = this.smoothY;

	}

}

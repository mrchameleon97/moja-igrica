// Upravljanje: povuci prstom bilo gdje (virtualni joystick) ili tipkovnica.

// localStorage može biti nedostupan (privatni način, sandbox) pa ga omatamo.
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

		} catch ( e ) { /* nema spremanja */ }

	}
};
export class Input {

	constructor( el, stickEl, knobEl ) {

		this.ix = 0;
		this.iy = 0;
		this.invertY = store.get( 'krila.invertY' ) === '1';
		this.stick = stickEl;
		this.knob = knobEl;
		this.pointerId = null;
		this.origin = { x: 0, y: 0 };
		this.raw = { x: 0, y: 0 };
		this.keys = new Set();
		this.enabled = false;

		el.addEventListener( 'pointerdown', e => this.down( e ) );
		window.addEventListener( 'pointermove', e => this.move( e ) );
		window.addEventListener( 'pointerup', e => this.up( e ) );
		window.addEventListener( 'pointercancel', e => this.up( e ) );
		window.addEventListener( 'keydown', e => this.keys.add( e.code ) );
		window.addEventListener( 'keyup', e => this.keys.delete( e.code ) );
		// spriječi skrolanje/zumiranje na iOS-u
		el.addEventListener( 'touchmove', e => e.preventDefault(), { passive: false } );

	}

	get radius() {

		return Math.min( 90, Math.min( innerWidth, innerHeight ) * 0.16 );

	}

	down( e ) {

		if ( ! this.enabled || this.pointerId !== null ) return;
		this.pointerId = e.pointerId;
		this.origin.x = e.clientX;
		this.origin.y = e.clientY;
		this.raw.x = this.raw.y = 0;
		this.stick.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
		this.knob.style.transform = 'translate(0px, 0px)';
		this.stick.classList.add( 'on' );

	}

	move( e ) {

		if ( e.pointerId !== this.pointerId ) return;
		let dx = e.clientX - this.origin.x;
		let dy = e.clientY - this.origin.y;
		const R = this.radius;
		const len = Math.hypot( dx, dy );
		if ( len > R ) {

			// "plutajući" joystick: središte prati prst kad ode predaleko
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

	}

	up( e ) {

		if ( e.pointerId !== this.pointerId ) return;
		this.pointerId = null;
		this.raw.x = this.raw.y = 0;
		this.stick.classList.remove( 'on' );

	}

	setInvert( v ) {

		this.invertY = v;
		store.set( 'krila.invertY', v ? '1' : '0' );

	}

	update( dt ) {

		let tx = this.raw.x, ty = - this.raw.y;
		const k = this.keys;
		if ( k.has( 'ArrowLeft' ) || k.has( 'KeyA' ) ) tx = - 1;
		if ( k.has( 'ArrowRight' ) || k.has( 'KeyD' ) ) tx = 1;
		if ( k.has( 'ArrowUp' ) || k.has( 'KeyW' ) ) ty = 1;
		if ( k.has( 'ArrowDown' ) || k.has( 'KeyS' ) ) ty = - 1;
		if ( this.invertY ) ty = - ty;

		// mrtva zona + blaga krivulja za preciznost
		const shape = v => {

			const a = Math.max( 0, Math.abs( v ) - 0.06 ) / 0.94;
			return Math.sign( v ) * Math.min( 1, a * ( 0.55 + 0.45 * a ) );

		};

		const s = 1 - Math.exp( - dt * 14 );
		this.ix += ( shape( tx ) - this.ix ) * s;
		this.iy += ( shape( ty ) - this.iy ) * s;

	}

}

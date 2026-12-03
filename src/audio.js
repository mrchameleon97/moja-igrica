// Proceduralni zvuk: vjetar, ambijentalni pad, zvončići na vratima, sudar.
const SCALE = [ 0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28 ]; // pentatonika

export class GameAudio {

	constructor() {

		this.ctx = null;
		this.muted = false;

	}

	init() {

		if ( this.ctx ) {

			if ( this.ctx.state !== 'running' ) this.ctx.resume();
			return;

		}

		const AC = window.AudioContext || window.webkitAudioContext;
		if ( ! AC ) return;
		const ctx = this.ctx = new AC();

		this.master = ctx.createGain();
		this.master.gain.value = 0.9;
		const comp = ctx.createDynamicsCompressor();
		this.master.connect( comp ).connect( ctx.destination );

		// reverb iz generiranog impulsa
		this.reverb = ctx.createConvolver();
		this.reverb.buffer = this.impulse( 3.2, 2.6 );
		this.reverbGain = ctx.createGain();
		this.reverbGain.gain.value = 0.55;
		this.reverb.connect( this.reverbGain ).connect( this.master );

		// vjetar
		const noise = ctx.createBufferSource();
		noise.buffer = this.noiseBuffer( 4 );
		noise.loop = true;
		this.windFilter = ctx.createBiquadFilter();
		this.windFilter.type = 'bandpass';
		this.windFilter.Q.value = 0.7;
		this.windFilter.frequency.value = 500;
		this.windGain = ctx.createGain();
		this.windGain.gain.value = 0;
		noise.connect( this.windFilter ).connect( this.windGain ).connect( this.master );
		noise.start();

		this.startPad();

	}

	noiseBuffer( seconds ) {

		const ctx = this.ctx;
		const buf = ctx.createBuffer( 1, ctx.sampleRate * seconds, ctx.sampleRate );
		const d = buf.getChannelData( 0 );
		let last = 0;
		for ( let i = 0; i < d.length; i ++ ) {

			// "smeđi" šum, mekši od bijelog
			const w = Math.random() * 2 - 1;
			last = ( last + 0.03 * w ) / 1.03;
			d[ i ] = last * 3.2;

		}

		return buf;

	}

	impulse( seconds, decay ) {

		const ctx = this.ctx;
		const len = ctx.sampleRate * seconds;
		const buf = ctx.createBuffer( 2, len, ctx.sampleRate );
		for ( let c = 0; c < 2; c ++ ) {

			const d = buf.getChannelData( c );
			for ( let i = 0; i < len; i ++ ) d[ i ] = ( Math.random() * 2 - 1 ) * Math.pow( 1 - i / len, decay );

		}

		return buf;

	}

	startPad() {

		const ctx = this.ctx;
		this.padGain = ctx.createGain();
		this.padGain.gain.value = 0;
		const lp = ctx.createBiquadFilter();
		lp.type = 'lowpass';
		lp.frequency.value = 900;
		lp.Q.value = 0.3;
		this.padGain.connect( lp );
		lp.connect( this.master );
		lp.connect( this.reverb );

		const chords = [
			[ 50, 57, 62, 66, 69 ], // D
			[ 47, 54, 59, 62, 66 ], // Bm
			[ 43, 50, 55, 59, 62 ], // G
			[ 45, 52, 57, 61, 64 ] // A
		];
		const voices = chords[ 0 ].map( () => {

			const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
			o1.type = 'triangle'; o2.type = 'sine';
			o2.detune.value = 7;
			const g = ctx.createGain();
			g.gain.value = 0.05;
			o1.connect( g ); o2.connect( g );
			g.connect( this.padGain );
			o1.start(); o2.start();
			return [ o1, o2 ];

		} );

		const midi = m => 440 * Math.pow( 2, ( m - 69 ) / 12 );
		let k = 0;
		const step = () => {

			const ch = chords[ k % chords.length ];
			const t = ctx.currentTime;
			voices.forEach( ( [ a, b ], i ) => {

				a.frequency.setTargetAtTime( midi( ch[ i ] ), t, 1.2 );
				b.frequency.setTargetAtTime( midi( ch[ i ] + 12 ), t, 1.2 );

			} );
			k ++;

		};

		step();
		this.padTimer = setInterval( step, 9000 );

	}

	setPlaying( on, kind = 'calm' ) {

		if ( ! this.ctx ) return;
		this.padGain.gain.setTargetAtTime( on ? ( kind === 'calm' ? 0.75 : 0.5 ) : 0.35, this.ctx.currentTime, 1.5 );

	}

	setWind( speed, active, calm = false ) {

		if ( ! this.ctx ) return;
		const t = this.ctx.currentTime;
		const k = Math.min( 1, Math.max( 0, ( speed - 30 ) / 110 ) );
		const g = active ? 0.06 + k * 0.32 : 0.03;
		this.windGain.gain.setTargetAtTime( calm ? g * 0.55 : g, t, 0.3 );
		this.windFilter.frequency.setTargetAtTime( 350 + k * 1300, t, 0.3 );

	}

	chime( combo ) {

		if ( ! this.ctx ) return;
		const ctx = this.ctx, t = ctx.currentTime;
		const base = 74; // D5
		const notes = [ SCALE[ Math.min( combo, SCALE.length - 1 ) ], SCALE[ Math.min( combo + 2, SCALE.length - 1 ) ] ];
		notes.forEach( ( n, i ) => {

			const f = 440 * Math.pow( 2, ( base + n - 69 ) / 12 );
			for ( const [ mult, type, vol ] of [ [ 1, 'sine', 0.22 ], [ 2, 'sine', 0.06 ], [ 3.01, 'triangle', 0.025 ] ] ) {

				const o = ctx.createOscillator();
				o.type = type;
				o.frequency.value = f * mult;
				const g = ctx.createGain();
				const st = t + i * 0.09;
				g.gain.setValueAtTime( 0, st );
				g.gain.linearRampToValueAtTime( vol, st + 0.01 );
				g.gain.exponentialRampToValueAtTime( 0.0001, st + 1.6 );
				o.connect( g );
				g.connect( this.master );
				g.connect( this.reverb );
				o.start( st );
				o.stop( st + 1.7 );

			}

		} );

		this.whoosh();

	}

	// meki, niži zvon s dugim odjekom kad se upali lampion
	lantern( n ) {

		if ( ! this.ctx ) return;
		const ctx = this.ctx, t = ctx.currentTime;
		const notes = [ 62, 66, 69, 74, 78, 81, 86 ];
		const base = notes[ n % notes.length ];
		[ 0, 7, 12 ].forEach( ( iv, i ) => {

			const f = 440 * Math.pow( 2, ( base + iv - 69 ) / 12 );
			const o = ctx.createOscillator();
			o.type = i === 0 ? 'sine' : 'triangle';
			o.frequency.value = f;
			const g = ctx.createGain();
			const st = t + i * 0.14;
			g.gain.setValueAtTime( 0, st );
			g.gain.linearRampToValueAtTime( i === 0 ? 0.16 : 0.05, st + 0.04 );
			g.gain.exponentialRampToValueAtTime( 0.0001, st + 3.2 );
			o.connect( g );
			g.connect( this.master );
			g.connect( this.reverb );
			o.start( st );
			o.stop( st + 3.3 );

		} );

	}

	whoosh() {

		if ( ! this.ctx ) return;

		const ctx = this.ctx, t = ctx.currentTime;
		const src = ctx.createBufferSource();
		src.buffer = this.noiseBuffer( 1 );
		const f = ctx.createBiquadFilter();
		f.type = 'bandpass';
		f.Q.value = 1.5;
		f.frequency.setValueAtTime( 300, t );
		f.frequency.exponentialRampToValueAtTime( 2500, t + 0.35 );
		const g = ctx.createGain();
		g.gain.setValueAtTime( 0.0001, t );
		g.gain.exponentialRampToValueAtTime( 0.5, t + 0.08 );
		g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.6 );
		src.connect( f ).connect( g ).connect( this.master );
		src.start( t );
		src.stop( t + 0.7 );

	}

	crash() {

		if ( ! this.ctx ) return;
		const ctx = this.ctx, t = ctx.currentTime;
		const src = ctx.createBufferSource();
		src.buffer = this.noiseBuffer( 2 );
		const f = ctx.createBiquadFilter();
		f.type = 'lowpass';
		f.frequency.setValueAtTime( 3000, t );
		f.frequency.exponentialRampToValueAtTime( 120, t + 1.2 );
		const g = ctx.createGain();
		g.gain.setValueAtTime( 1.2, t );
		g.gain.exponentialRampToValueAtTime( 0.0001, t + 1.6 );
		src.connect( f ).connect( g );
		g.connect( this.master );
		g.connect( this.reverb );
		src.start( t );

		const o = ctx.createOscillator();
		o.frequency.setValueAtTime( 110, t );
		o.frequency.exponentialRampToValueAtTime( 32, t + 0.8 );
		const og = ctx.createGain();
		og.gain.setValueAtTime( 0.8, t );
		og.gain.exponentialRampToValueAtTime( 0.0001, t + 0.9 );
		o.connect( og ).connect( this.master );
		o.start( t );
		o.stop( t + 1 );

	}

	suspend() {

		if ( this.ctx && this.ctx.state === 'running' ) this.ctx.suspend();

	}

}

// Proceduralni zvuk uvale: valovi koji se lome o oblutke, cvrčci, vjetar, koraci, zvončić za pronađene stvari.
export class Ambience {

	constructor() {

		this.ctx = null;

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
		this.master.gain.value = 0;
		this.master.gain.setTargetAtTime( 0.9, ctx.currentTime, 1.5 );
		const comp = ctx.createDynamicsCompressor();
		this.master.connect( comp ).connect( ctx.destination );

		this.reverb = ctx.createConvolver();
		this.reverb.buffer = this.impulse( 2.6, 3 );
		const rg = ctx.createGain();
		rg.gain.value = 0.35;
		this.reverb.connect( rg ).connect( this.master );

		this.noise = this.noiseBuffer( 6, 'pink' );
		this.white = this.noiseBuffer( 3, 'white' );

		// --- more: stalni šum + valovi
		this.seaGain = ctx.createGain();
		this.seaGain.gain.value = 0.5;
		this.seaGain.connect( this.master );
		const wash = this.loop( this.noise );
		const lp = ctx.createBiquadFilter();
		lp.type = 'lowpass';
		lp.frequency.value = 380;
		const wg = ctx.createGain();
		wg.gain.value = 0.22;
		wash.connect( lp ).connect( wg ).connect( this.seaGain );
		this.scheduleWave( 0.5 );

		// --- vjetar
		const wn = this.loop( this.noise );
		this.windF = ctx.createBiquadFilter();
		this.windF.type = 'bandpass';
		this.windF.frequency.value = 420;
		this.windF.Q.value = 0.5;
		this.windGain = ctx.createGain();
		this.windGain.gain.value = 0.05;
		wn.connect( this.windF ).connect( this.windGain ).connect( this.master );
		this.windTimer = setInterval( () => {

			const t = ctx.currentTime;
			this.windGain.gain.setTargetAtTime( 0.025 + Math.random() * 0.06, t, 2.5 );
			this.windF.frequency.setTargetAtTime( 300 + Math.random() * 500, t, 2.5 );

		}, 3000 );

		// --- cvrčci
		this.cicadaGain = ctx.createGain();
		this.cicadaGain.gain.value = 0.0;
		this.cicadaGain.connect( this.master );
		this.cicadaLevel = 0.5;
		for ( let i = 0; i < 3; i ++ ) this.cicada( i );

		this.nextGull = ctx.currentTime + 8 + Math.random() * 10;
		this.gullTimer = setInterval( () => {

			if ( ctx.currentTime > this.nextGull ) {

				this.gull();
				this.nextGull = ctx.currentTime + 14 + Math.random() * 26;

			}

		}, 1000 );

	}

	noiseBuffer( seconds, kind ) {

		const ctx = this.ctx;
		const buf = ctx.createBuffer( 2, ctx.sampleRate * seconds, ctx.sampleRate );
		for ( let c = 0; c < 2; c ++ ) {

			const d = buf.getChannelData( c );
			let b0 = 0, b1 = 0, b2 = 0;
			for ( let i = 0; i < d.length; i ++ ) {

				const w = Math.random() * 2 - 1;
				if ( kind === 'pink' ) {

					b0 = 0.997 * b0 + w * 0.029591;
					b1 = 0.985 * b1 + w * 0.032534;
					b2 = 0.95 * b2 + w * 0.048056;
					d[ i ] = ( b0 + b1 + b2 + w * 0.05 ) * 2.2;

				} else d[ i ] = w * 0.5;

			}

		}

		return buf;

	}

	impulse( seconds, decay ) {

		const ctx = this.ctx, len = ctx.sampleRate * seconds;
		const buf = ctx.createBuffer( 2, len, ctx.sampleRate );
		for ( let c = 0; c < 2; c ++ ) {

			const d = buf.getChannelData( c );
			for ( let i = 0; i < len; i ++ ) d[ i ] = ( Math.random() * 2 - 1 ) * Math.pow( 1 - i / len, decay );

		}

		return buf;

	}

	loop( buf ) {

		const s = this.ctx.createBufferSource();
		s.buffer = buf;
		s.loop = true;
		s.loopStart = Math.random() * 2;
		s.start( 0, Math.random() * buf.duration );
		return s;

	}

	// jedan val: nadolazi, lomi se o oblutke (šuštanje kamenčića), povlači se
	scheduleWave( delay ) {

		const ctx = this.ctx;
		const t = ctx.currentTime + delay;
		const src = ctx.createBufferSource();
		src.buffer = this.noise;
		const f = ctx.createBiquadFilter();
		f.type = 'lowpass';
		f.frequency.setValueAtTime( 300, t );
		f.frequency.linearRampToValueAtTime( 1600 + Math.random() * 900, t + 1.4 );
		f.frequency.exponentialRampToValueAtTime( 500, t + 4.5 );
		const g = ctx.createGain();
		const peak = 0.5 + Math.random() * 0.4;
		g.gain.setValueAtTime( 0.0001, t );
		g.gain.exponentialRampToValueAtTime( peak, t + 1.3 );
		g.gain.exponentialRampToValueAtTime( peak * 0.35, t + 2.4 );
		g.gain.exponentialRampToValueAtTime( 0.0001, t + 6 );
		const pan = ctx.createStereoPanner();
		pan.pan.value = Math.random() * 1.2 - 0.6;
		src.connect( f ).connect( g ).connect( pan ).connect( this.seaGain );
		src.start( t, Math.random() * 3 );
		src.stop( t + 6.2 );

		// povlačenje: kotrljanje oblutaka (visoki pucketavi šum)
		const r = ctx.createBufferSource();
		r.buffer = this.white;
		const hp = ctx.createBiquadFilter();
		hp.type = 'bandpass';
		hp.frequency.value = 3200;
		hp.Q.value = 0.8;
		const am = ctx.createGain();
		am.gain.setValueAtTime( 0.0001, t + 2.0 );
		am.gain.exponentialRampToValueAtTime( 0.12 * peak, t + 2.6 );
		am.gain.exponentialRampToValueAtTime( 0.0001, t + 5.5 );
		r.connect( hp ).connect( am ).connect( pan );
		r.start( t + 2.0, Math.random() );
		r.stop( t + 5.6 );

		setTimeout( () => this.scheduleWave( 0.2 ), ( delay + 4.5 + Math.random() * 3.5 ) * 1000 );

	}

	cicada( i ) {

		const ctx = this.ctx;
		const src = this.loop( this.white );
		const bp = ctx.createBiquadFilter();
		bp.type = 'bandpass';
		bp.frequency.value = 4300 + i * 650;
		bp.Q.value = 6;
		const am = ctx.createGain();
		am.gain.value = 0;
		// brza amplitudna modulacija = "zujanje" cvrčka
		const lfo = ctx.createOscillator();
		lfo.frequency.value = 38 + i * 9;
		const lfoG = ctx.createGain();
		lfoG.gain.value = 0.5;
		lfo.connect( lfoG ).connect( am.gain );
		lfo.start();
		const env = ctx.createGain();
		env.gain.value = 0;
		const pan = ctx.createStereoPanner();
		pan.pan.value = [ - 0.7, 0.6, 0.1 ][ i ];
		src.connect( bp ).connect( am ).connect( env ).connect( pan ).connect( this.cicadaGain );
		const phrase = () => {

			const t = ctx.currentTime;
			const len = 4 + Math.random() * 8;
			env.gain.cancelScheduledValues( t );
			env.gain.setTargetAtTime( 0.35 + Math.random() * 0.3, t, 0.6 );
			env.gain.setTargetAtTime( 0, t + len, 0.8 );
			setTimeout( phrase, ( len + 2 + Math.random() * 6 ) * 1000 );

		};

		setTimeout( phrase, Math.random() * 4000 );

	}

	gull() {

		const ctx = this.ctx, t = ctx.currentTime;
		const pan = ctx.createStereoPanner();
		pan.pan.value = Math.random() * 1.6 - 0.8;
		const out = ctx.createGain();
		out.gain.value = 0.06;
		out.connect( pan ).connect( this.master );
		pan.connect( this.reverb );
		const n = 2 + Math.floor( Math.random() * 3 );
		for ( let k = 0; k < n; k ++ ) {

			const st = t + k * ( 0.32 + Math.random() * 0.1 );
			const o = ctx.createOscillator();
			o.type = 'sawtooth';
			const f0 = 1500 + Math.random() * 300;
			o.frequency.setValueAtTime( f0, st );
			o.frequency.exponentialRampToValueAtTime( f0 * 1.25, st + 0.06 );
			o.frequency.exponentialRampToValueAtTime( f0 * 0.62, st + 0.28 );
			const bp = ctx.createBiquadFilter();
			bp.type = 'bandpass';
			bp.frequency.value = 2200;
			bp.Q.value = 2;
			const g = ctx.createGain();
			g.gain.setValueAtTime( 0.0001, st );
			g.gain.exponentialRampToValueAtTime( 1, st + 0.03 );
			g.gain.exponentialRampToValueAtTime( 0.0001, st + 0.3 );
			o.connect( bp ).connect( g ).connect( out );
			o.start( st );
			o.stop( st + 0.32 );

		}

	}

	// glasnoća po mjestu: more glasnije uz obalu, cvrčci u travi i maslinama
	setPlace( shoreDist, night ) {

		if ( ! this.ctx ) return;
		const t = this.ctx.currentTime;
		const sea = Math.max( 0.12, Math.min( 1, 1 - shoreDist / 70 ) );
		this.seaGain.gain.setTargetAtTime( sea * 0.9, t, 0.8 );
		const cic = Math.max( 0, Math.min( 1, ( shoreDist - 6 ) / 30 ) ) * 0.8 + 0.15;
		this.cicadaGain.gain.setTargetAtTime( cic * 0.12 * ( 1 - night * 0.9 ), t, 1.2 );

	}

	step( surface, speed ) {

		if ( ! this.ctx ) return;
		const ctx = this.ctx, t = ctx.currentTime;
		const v = Math.min( 1, speed / 2.6 );
		const src = ctx.createBufferSource();
		src.buffer = this.white;
		const f = ctx.createBiquadFilter();
		const g = ctx.createGain();
		let dur = 0.12;
		if ( surface === 'wood' ) {

			f.type = 'lowpass';
			f.frequency.value = 600;
			g.gain.setValueAtTime( 0.0001, t );
			g.gain.exponentialRampToValueAtTime( 0.5 * v, t + 0.008 );
			g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.16 );
			dur = 0.18;
			const o = ctx.createOscillator();
			o.frequency.setValueAtTime( 140 + Math.random() * 30, t );
			o.frequency.exponentialRampToValueAtTime( 70, t + 0.12 );
			const og = ctx.createGain();
			og.gain.setValueAtTime( 0.25 * v, t );
			og.gain.exponentialRampToValueAtTime( 0.0001, t + 0.14 );
			o.connect( og ).connect( this.master );
			o.start( t );
			o.stop( t + 0.15 );

		} else if ( surface === 'pebbles' ) {

			// više kratkih "klikova" kamenčića
			f.type = 'bandpass';
			f.frequency.value = 2600 + Math.random() * 1500;
			f.Q.value = 0.9;
			g.gain.setValueAtTime( 0.0001, t );
			for ( let k = 0; k < 5; k ++ ) {

				const st = t + k * 0.022 + Math.random() * 0.015;
				g.gain.setValueAtTime( ( 0.25 + Math.random() * 0.3 ) * v, st );
				g.gain.exponentialRampToValueAtTime( 0.01, st + 0.018 );

			}

			g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.2 );
			dur = 0.22;

		} else if ( surface === 'water' ) {

			f.type = 'bandpass';
			f.frequency.value = 900;
			f.Q.value = 0.6;
			g.gain.setValueAtTime( 0.0001, t );
			g.gain.exponentialRampToValueAtTime( 0.35 * v, t + 0.05 );
			g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.4 );
			dur = 0.42;

		} else {

			// zemlja i trava: mekani šušanj
			f.type = 'bandpass';
			f.frequency.value = surface === 'grass' ? 2100 : 1100;
			f.Q.value = 0.7;
			g.gain.setValueAtTime( 0.0001, t );
			g.gain.exponentialRampToValueAtTime( 0.22 * v, t + 0.02 );
			g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.17 );
			dur = 0.2;

		}

		const pan = ctx.createStereoPanner();
		pan.pan.value = ( Math.random() - 0.5 ) * 0.2;
		src.connect( f ).connect( g ).connect( pan ).connect( this.master );
		src.start( t, Math.random() * 2 );
		src.stop( t + dur );

	}

	chime( n = 0 ) {

		if ( ! this.ctx ) return;
		const ctx = this.ctx, t = ctx.currentTime;
		const notes = [ 69, 72, 76, 79, 81, 84, 88 ];
		const base = notes[ n % notes.length ];
		[ 0, 4, 7, 12 ].forEach( ( iv, i ) => {

			const f = 440 * Math.pow( 2, ( base + iv - 69 ) / 12 );
			const o = ctx.createOscillator();
			o.type = 'sine';
			o.frequency.value = f;
			const g = ctx.createGain();
			const st = t + i * 0.11;
			g.gain.setValueAtTime( 0, st );
			g.gain.linearRampToValueAtTime( 0.09, st + 0.02 );
			g.gain.exponentialRampToValueAtTime( 0.0001, st + 2.8 );
			o.connect( g );
			g.connect( this.master );
			g.connect( this.reverb );
			o.start( st );
			o.stop( st + 3 );

		} );

	}

	// pucketanje vatre (za kraj)
	fire( on ) {

		if ( ! this.ctx || this.fireOn === on ) return;
		this.fireOn = on;
		const ctx = this.ctx;
		if ( on ) {

			const src = this.loop( this.noise );
			const lp = ctx.createBiquadFilter();
			lp.type = 'lowpass';
			lp.frequency.value = 900;
			this.fireGain = ctx.createGain();
			this.fireGain.gain.value = 0;
			this.fireGain.gain.setTargetAtTime( 0.12, ctx.currentTime, 2 );
			src.connect( lp ).connect( this.fireGain ).connect( this.master );
			this.crackle = setInterval( () => {

				if ( Math.random() < 0.5 ) return;
				const t = ctx.currentTime;
				const s = ctx.createBufferSource();
				s.buffer = this.white;
				const g = ctx.createGain();
				g.gain.setValueAtTime( 0.3 * Math.random(), t );
				g.gain.exponentialRampToValueAtTime( 0.0001, t + 0.03 );
				s.connect( g ).connect( this.master );
				s.start( t, Math.random() * 2 );
				s.stop( t + 0.04 );

			}, 90 );

		}

	}

	suspend() {

		if ( this.ctx && this.ctx.state === 'running' ) this.ctx.suspend();

	}

}

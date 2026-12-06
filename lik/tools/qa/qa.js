// QA lika: scenariji kretanja u pregledniku bez iscrtavanja, mjerenja na stvarnoj (CPU skiniranoj) mreži.
// node qa.js out.json [scenarij,...]
const { chromium } = require( 'playwright' );
const fs = require( 'fs' );
const ROOT = require( 'path' ).resolve( __dirname, '../../..' ); // korijen repozitorija (datoteke se poslužuju izravno, bez poslužitelja)
const [ , , out, only ] = process.argv;
const URL = process.env.URL || 'http://lik.local/lik/?capture&webgl&no=aa,ao,bloom&hair=0';

const SC = require( './scenarios.js' );
const { setup } = require( './qa_setup.js' );

function frame( dt ) {

	const L = window.__lik, Q = window.__qa, T = L.THREE;
	L.animate( dt );
	Q.skin();
	const P = Q.P, ground = ( x, z ) => L.island.groundAt( x, z );
	const r = { t: L.anim.t, speed: L.ch.speed, turn: L.ch.turn, heading: L.ch.heading, pos: [ L.ch.pos.x, L.ch.pos.z ] };
	// stopala: najniži vrh tabana iznad tla (sa predznakom), prodiranje prstiju/pete, klizanje vrhova u dodiru
	for ( const s of [ 'L', 'R' ] ) {

		let mn = 9, mi = - 1, nIn = 0, cx = 0, cz = 0, nc = 0, sl = 0, ns = 0;
		const prev = Q[ 'prev' + s ] || ( Q[ 'prev' + s ] = new Map() ), cur = new Map();
		for ( const i of Q.S[ 'foot' + s ] ) {

			const d = P[ i * 3 + 1 ] - ground( P[ i * 3 ], P[ i * 3 + 2 ] );
			if ( d < 0.004 ) {

				cur.set( i, [ P[ i * 3 ], P[ i * 3 + 2 ] ] );
				const o = prev.get( i ); if ( o ) { sl += Math.hypot( P[ i * 3 ] - o[ 0 ], P[ i * 3 + 2 ] - o[ 1 ] ); ns ++; }

			}

			if ( d < mn ) { mn = d; mi = i; }
			if ( d < - 0.005 ) nIn ++;
			if ( d < 0.006 ) { cx += P[ i * 3 ]; cz += P[ i * 3 + 2 ]; nc ++; }

		}

		Q[ 'prev' + s ] = cur;
		r[ 'slide' + s ] = ns >= 3 ? sl / ns / dt : null; // klizanje vrhova koji su na tlu u oba kadra [m/s]
		r[ 'clr' + s ] = mn; r[ 'nIn' + s ] = nIn; r[ 'nc' + s ] = nc;
		r[ 'cp' + s ] = nc ? [ cx / nc, cz / nc ] : null;
		r[ 'low' + s ] = mi >= 0 ? [ P[ mi * 3 ], P[ mi * 3 + 1 ], P[ mi * 3 + 2 ] ] : null;
		r[ 'lock' + s ] = L.feet[ s ].w;
		{ // peta / prednji dio stopala: najniža točka iznad tla (zaključano stopalo treba imati oboje na tlu)
			const fp = L.bones[ 'foot' + s ].getWorldPosition( new T.Vector3() ), tp = L.bones[ 'toe3-1' + s ].getWorldPosition( new T.Vector3() );
			const ax = tp.sub( fp ).setY( 0 ).normalize(); let t0 = 9, t1 = - 9; const tt = [];
			for ( const i of Q.S[ 'foot' + s ] ) { const t = ( P[ i * 3 ] - fp.x ) * ax.x + ( P[ i * 3 + 2 ] - fp.z ) * ax.z; tt.push( t ); t0 = Math.min( t0, t ); t1 = Math.max( t1, t ); }
			let hh = 9, ht = 9, k = 0;
			for ( const i of Q.S[ 'foot' + s ] ) { const t = ( tt[ k ++ ] - t0 ) / ( t1 - t0 ), d = P[ i * 3 + 1 ] - ground( P[ i * 3 ], P[ i * 3 + 2 ] ); if ( t < 0.25 ) hh = Math.min( hh, d ); else if ( t > 0.6 ) ht = Math.min( ht, d ); }
			r[ 'hh' + s ] = hh; r[ 'ht' + s ] = ht;
		}
		{ const pv = L.feet[ s ].pv; if ( pv ) r[ 'pv' + s ] = [ pv.on ? 1 : 0, pv.kind, + pv.w.toFixed( 2 ), + pv.o.length().toFixed( 3 ), L.feet[ s ].planted ? 1 : 0 ]; }

	}

	// samoprodiranje
	const pr = ( a, b ) => Q.pen( Q.S[ a ], Q.S[ b ] );
	r.pen = {
		handL_thighL: pr( 'handL', 'thighL' ), handR_thighR: pr( 'handR', 'thighR' ),
		handL_torso: pr( 'handL', 'torso' ), handR_torso: pr( 'handR', 'torso' ), farmL_torso: pr( 'farmL', 'torso' ), farmR_torso: pr( 'farmR', 'torso' ), farmL_thighL: pr( 'farmL', 'thighL' ), farmR_thighR: pr( 'farmR', 'thighR' ),
		armL_torso: pr( 'armL', 'torso' ), armR_torso: pr( 'armR', 'torso' ),
		thighL_thighR: pr( 'thighL', 'thighR' ), shinL_shinR: pr( 'shinL', 'shinR' ),
		footL_footR: pr( 'footL', 'footR' ), footL_shinR: pr( 'footL', 'shinR' ), footR_shinL: pr( 'footR', 'shinL' ),
	};
	// zglobovi (svijet) i kutna brzina kostiju (lokalno, rad/s)
	const J = {}, v = new T.Vector3();
	for ( const n of Q.KB ) { L.bones[ n ].getWorldPosition( v ); J[ n ] = [ + v.x.toFixed( 4 ), + v.y.toFixed( 4 ), + v.z.toFixed( 4 ) ]; }
	// vrh glave i nos (smjer glave): točke u prostoru kosti glave
	{ const hb = L.bones.head, sc = 1 / L.root.scale.x; J.headTop = hb.localToWorld( new T.Vector3( 0, 0.2 * sc, 0 ) ).toArray().map( v => + v.toFixed( 4 ) ); J.nose = hb.localToWorld( new T.Vector3( 0, 0.08 * sc, 0.1 * sc ) ).toArray().map( v => + v.toFixed( 4 ) ); }
	r.J = J;
	// presjek tijela po sredini (PROFIL=1): za svaki cm visine iznad tla najprednja i najstražnja točka trupa i glave
	// (po normali: površina okrenuta naprijed / natrag) unutar ±4 cm od sredine tijela (linija leđa, prsa, trbuha, stražnjice, potiljka i lica), u smjeru lika
	if ( window.__PROF ) {

		const h = L.ch.heading, fx = Math.sin( h ), fz = Math.cos( h ), lx = Math.cos( h ), lz = - Math.sin( h );
		const c = L.bones.root.getWorldPosition( new T.Vector3() ), g0 = ground( L.ch.pos.x, L.ch.pos.z );
		const cl = c.x * lx + c.z * lz, cf = c.x * fx + c.z * fz, fr = new Array( 200 ).fill( null ), bk = new Array( 200 ).fill( null );
		for ( const grp of [ 'torso', 'head' ] ) for ( const i of Q.S[ grp ] ) {

			const x = P[ i * 3 ], z = P[ i * 3 + 2 ];
			if ( Math.abs( x * lx + z * lz - cl ) > 0.04 ) continue;
			const k = Math.floor( ( P[ i * 3 + 1 ] - g0 ) * 100 ); if ( k < 0 || k >= 200 ) continue;
			const f = x * fx + z * fz - cf, nf = Q.Nn[ i * 3 ] * fx + Q.Nn[ i * 3 + 2 ] * fz; // površina gleda naprijed ili natrag
			if ( nf > 0.3 && ( fr[ k ] === null || f > fr[ k ] ) ) fr[ k ] = + f.toFixed( 4 );
			if ( nf < - 0.3 && ( bk[ k ] === null || f < bk[ k ] ) ) bk[ k ] = + f.toFixed( 4 );

		}

		r.prof = [ fr, bk ];

	}

	const av = {};
	for ( const [ n, b ] of Object.entries( L.bones ) ) {

		if ( /toe[2-5]|finger|eye|jaw|tongue|special|oris|levator|risorius|temporalis|orbicularis|cheek|nose|brow|lip|ear|tongue/.test( n ) ) continue;
		const q = b.getWorldQuaternion( new T.Quaternion() );
		if ( Q.qPrev[ n ] ) { const a = 2 * Math.acos( Math.min( 1, Math.abs( q.dot( Q.qPrev[ n ] ) ) ) ) / dt; if ( a > 2 ) av[ n ] = + a.toFixed( 2 ); }
		Q.qPrev[ n ] = q;

	}

	r.av = av;
	return r;

}

( async () => {

	const b = await chromium.launch( { args: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] } );
	const res = {};
	const names = only ? only.split( ',' ) : Object.keys( SC );
	for ( const name of names ) {

		const p = await b.newPage( { viewport: { width: 200, height: 200 } } );
		await p.route( 'http://lik.local/**', r => { const u = new globalThis.URL( r.request().url() ); let f = ROOT + decodeURIComponent( u.pathname ); if ( f.endsWith( '/' ) ) f += 'index.html'; if ( ! fs.existsSync( f ) ) return r.fulfill( { status: 404 } ); return r.fulfill( { path: f } ); } );
		p.on( 'pageerror', e => console.log( 'pageerror', e.message ) );
		await p.goto( URL );
		await p.waitForFunction( () => document.getElementById( 'loading' ).classList.contains( 'hidden' ), null, { timeout: 400000 } );
		await p.evaluate( `(${setup})()` );
		await p.evaluate( `window.__frame=${frame};window.__dbgF=[];window.__PROF=${ !! process.env.PROFIL }` );
		const sc = SC[ name ], dt = 1 / 30, fr = [];
		let ei = 0;
		const t0 = Date.now();
		for ( let k = 0; k * dt < sc.T; k ++ ) {

			let js = '';
			while ( ei < sc.ev.length && sc.ev[ ei ][ 0 ] <= k * dt ) js += sc.ev[ ei ++ ][ 1 ] + ';';
			fr.push( await p.evaluate( `(()=>{const L=window.__lik;${js};const r=window.__frame(${dt});r.dbg=(window.__dbgF||[]).splice(0);return r})()` ) );

		}

		res[ name ] = fr;
		console.log( name, fr.length, 'kadrova', ( ( Date.now() - t0 ) / 1000 ).toFixed( 1 ) + ' s' );
		await p.close();

	}

	fs.writeFileSync( out, JSON.stringify( res ) );
	await b.close();

} )().catch( e => { console.error( 'FAIL', e ); process.exit( 1 ); } );

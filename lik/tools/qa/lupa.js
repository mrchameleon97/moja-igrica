// Lupa: uvećani isječci dijelova tijela u zadanim trenucima scenarija.
// node lupa.js prefix scenarij 't1,t2,...' 'skupina:smjer,...'
//   skupine: footL footR handL handR thighL torso head ... (kao u qa.js) ili zbroj "footL+footR"
//   smjer: side (izvana), in (iznutra), front, back, top, low (nisko, uz tlo, sprijeda)
const { chromium } = require( 'playwright' );
const [ , , prefix, scName, times, shots ] = process.argv;
const SCS = require( './scenarios.js' );
const URL = process.env.URL || 'http://localhost:8766/lik/?capture&webgl&no=bloom';
const W = + ( process.env.W || 520 );

( async () => {

	const b = await chromium.launch( { args: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] } );
	const p = await b.newPage( { viewport: { width: W, height: W }, deviceScaleFactor: 1 } );
	p.on( 'pageerror', e => console.log( 'pageerror', e.message ) );
	await p.goto( URL );
	await p.waitForFunction( () => document.getElementById( 'loading' ).classList.contains( 'hidden' ), null, { timeout: 400000 } );
	await p.evaluate( `(${require( './qa_setup.js' ).setup})()` );
	await p.evaluate( () => { document.getElementById( 'menuBtn' ).style.display = 'none'; document.getElementById( 'dbg' ).style.display = 'none'; } );
	const sc = SCS[ scName ], dt = 1 / 30;
	const T = times.split( ',' ).map( Number ).sort( ( a, b ) => a - b );
	let ei = 0, k = 0, n = 0;
	for ( const tt of T ) {

		while ( k * dt < tt ) {

			let js = ''; while ( ei < sc.ev.length && sc.ev[ ei ][ 0 ] <= k * dt ) js += sc.ev[ ei ++ ][ 1 ] + ';';
			await p.evaluate( `(()=>{const L=window.__lik;${js};L.animate(${dt})})()` ); k ++;

		}

		for ( const shot of shots.split( ',' ) ) {

			const [ grp, dir ] = shot.split( ':' );
			await p.evaluate( ( [ grp, dir ] ) => {

				const L = window.__lik, Q = window.__qa, T = L.THREE;
				window.__camHook = cam => {

					Q.skin();
					const P = Q.P, ids = grp.split( '+' ).flatMap( g => Q.S[ g ] );
					const bb = new T.Box3(), v = new T.Vector3();
					for ( const i of ids ) bb.expandByPoint( v.set( P[ i * 3 ], P[ i * 3 + 1 ], P[ i * 3 + 2 ] ) );
					const c = bb.getCenter( new T.Vector3() ), r = bb.getSize( new T.Vector3() ).length() * 0.5;
					const h = L.ch.heading, fw = new T.Vector3( Math.sin( h ), 0, Math.cos( h ) ), rt = new T.Vector3( Math.cos( h ), 0, - Math.sin( h ) );
					const side = /L/.test( grp ) ? 1 : - 1; // lijevo tijela = +x lika
					const d = { side: rt.clone().multiplyScalar( side ), in: rt.clone().multiplyScalar( - side ), front: fw.clone(), back: fw.clone().negate(), top: new T.Vector3( 0, 1, 0 ).addScaledVector( fw, 0.3 ), low: fw.clone().add( new T.Vector3( 0, 0.12, 0 ) ) }[ dir ].normalize();
					if ( dir !== 'top' && dir !== 'low' ) d.y += 0.25;
					d.normalize();
					const dist = r / Math.tan( cam.fov * Math.PI / 360 ) * 1.25;
					cam.position.copy( c ).addScaledVector( d, dist );
					cam.lookAt( c );

				};

			}, [ grp, dir ] );
			await p.evaluate( async () => { await window.__render( 6 ); } );
			const f = `${prefix}${n ++}_${tt}_${grp}_${dir}.png`;
			await p.screenshot( { path: f } );
			console.log( f );
		}

	}

	await b.close();

} )().catch( e => { console.error( 'FAIL', e ); process.exit( 1 ); } );

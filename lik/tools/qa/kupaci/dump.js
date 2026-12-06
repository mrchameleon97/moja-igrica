// izvoz mreže tijela: restP, armW, indeksi, položaj u stajanju (CPU skin) -> mesh.bin + mesh.json
const { chromium } = require( 'playwright' );
const fs = require( 'fs' );
( async () => {
	const b = await chromium.launch( { args: [ '--use-angle=swiftshader', '--enable-unsafe-swiftshader' ] } );
	const p = await b.newPage( { viewport: { width: 200, height: 200 } } );
	p.on( 'pageerror', e => console.log( 'pageerror', e.message ) );
	await p.goto( process.env.URL || 'http://localhost:8766/lik/?capture&webgl&no=aa,ao,bloom&hair=0' );
	await p.waitForFunction( () => document.getElementById( 'loading' ).classList.contains( 'hidden' ), null, { timeout: 400000 } );
	const r = await p.evaluate( () => {
		const L = window.__lik, T = L.THREE;
		for ( let k = 0; k < 90; k ++ ) L.animate( 1 / 30 );
		const body = L.meshes.Human, g = body.geometry;
		const R = g.attributes.restP.array, A = g.attributes.armW.array, idx = g.index.array;
		L.root.updateMatrixWorld( true );
		const n = g.attributes.position.count, P = new Float32Array( n * 3 ), v = new T.Vector3();
		for ( let i = 0; i < n; i ++ ) { body.getVertexPosition( i, v ); v.applyMatrix4( body.matrixWorld ); P[ i * 3 ] = v.x; P[ i * 3 + 1 ] = v.y; P[ i * 3 + 2 ] = v.z; }
		const names = body.skeleton.bones.map( b => b.name ), si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
		const B = new Int16Array( n ); // najjača kost
		for ( let i = 0; i < n; i ++ ) { let bw = - 1; for ( let k = 0; k < 4; k ++ ) { const w = sw.getComponent( i, k ); if ( w > bw ) { bw = w; B[ i ] = si.getComponent( i, k ); } } }
		const enc = a => btoa( String.fromCharCode( ...new Uint8Array( a.buffer.slice( 0 ) ) ) );
		const chunk = a => { const u = new Uint8Array( a.buffer, a.byteOffset, a.byteLength ); let s = ''; for ( let i = 0; i < u.length; i += 32768 ) s += String.fromCharCode( ...u.subarray( i, i + 32768 ) ); return btoa( s ); };
		return { n, nt: idx.length, R: chunk( new Float32Array( R ) ), A: chunk( new Float32Array( A ) ), I: chunk( new Uint32Array( idx ) ), P: chunk( P ), B: chunk( B ), names, scale: L.root.scale.x, heading: L.ch.heading, pos: [ L.ch.pos.x, L.ch.pos.y, L.ch.pos.z ] };
	} );
	for ( const k of [ 'R', 'A', 'I', 'P', 'B' ] ) fs.writeFileSync( k + '.bin', Buffer.from( r[ k ], 'base64' ) );
	fs.writeFileSync( 'mesh.json', JSON.stringify( { n: r.n, nt: r.nt, names: r.names, scale: r.scale, heading: r.heading, pos: r.pos } ) );
	console.log( r.n, r.nt, r.scale, r.heading, r.pos );
	await b.close();
} )();

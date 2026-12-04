// Maska lica za kožu: iz geometrije pronađe usne, vrh nosa, obraze, uši, čelo i bradu, i nacrta ih u
// malu teksturu u UV prostoru tijela (trokuti se rasteriziraju s težinama po udaljenosti u metrima).
//  R = usne (sjaj, vlažnost), G = prokrvljenost (nos, obrazi, uši, brada), B = masna T-zona
import * as THREE from 'three/webgpu';

export function buildFaceMask( body, eyeY, size = 256 ) {

	const g = body.geometry;
	const P = g.attributes.position, U = g.attributes.uv, I = g.index;
	body.updateMatrixWorld( true );
	const n = P.count;
	const W = new Float32Array( n * 3 );
	const v = new THREE.Vector3();
	for ( let i = 0; i < n; i ++ ) {

		body.getVertexPosition( i, v ); // s kostima (kvantizirane pozicije nisu u metrima)
		v.applyMatrix4( body.matrixWorld );
		W[ i * 3 ] = v.x; W[ i * 3 + 1 ] = v.y; W[ i * 3 + 2 ] = v.z;

	}

	// profil lica po sredini (x ~ 0): najistureniji z po visini
	const prof = new Map();
	for ( let i = 0; i < n; i ++ ) {

		const x = W[ i * 3 ], y = W[ i * 3 + 1 ], z = W[ i * 3 + 2 ];
		if ( Math.abs( x ) > 0.005 || y < eyeY - 0.16 || y > eyeY + 0.1 || z < 0 ) continue;
		const k = Math.round( y * 1000 );
		if ( ! prof.has( k ) || prof.get( k ) < z ) prof.set( k, z );

	}

	const prZ = y => { let best = - 1; for ( let d = 0; d < 4; d ++ ) for ( const s of [ - 1, 1 ] ) { const z = prof.get( Math.round( y * 1000 ) + d * s ); if ( z !== undefined ) best = Math.max( best, z ); } return best; };
	// vrh nosa: najistureniji ispod očiju
	let nose = [ eyeY - 0.04, - 1 ];
	for ( let y = eyeY - 0.07; y < eyeY - 0.005; y += 0.001 ) { const z = prZ( y ); if ( z > nose[ 1 ] ) nose = [ y, z ]; }
	// usne: dva maksimuma ispod nosa, usta između njih
	let upper = [ 0, - 1 ];
	for ( let y = nose[ 0 ] - 0.045; y < nose[ 0 ] - 0.018; y += 0.001 ) { const z = prZ( y ); if ( z > upper[ 1 ] ) upper = [ y, z ]; }
	let lower = [ 0, - 1 ];
	for ( let y = upper[ 0 ] - 0.03; y < upper[ 0 ] - 0.006; y += 0.001 ) { const z = prZ( y ); if ( z > lower[ 1 ] ) lower = [ y, z ]; }
	const mouthY = ( upper[ 0 ] + lower[ 0 ] ) / 2, mouthZ = Math.max( upper[ 1 ], lower[ 1 ] );
	let chin = [ 0, - 1 ];
	for ( let y = lower[ 0 ] - 0.06; y < lower[ 0 ] - 0.025; y += 0.001 ) { const z = prZ( y ); if ( z > chin[ 1 ] ) chin = [ y, z ]; }
	// uši: najveći |x| u visini očiju, iza očiju
	let ear = 0;
	for ( let i = 0; i < n; i ++ ) {

		const x = W[ i * 3 ], y = W[ i * 3 + 1 ], z = W[ i * 3 + 2 ];
		if ( Math.abs( y - ( eyeY - 0.02 ) ) < 0.03 && z < 0.07 && z > - 0.05 ) ear = Math.max( ear, Math.abs( x ) );

	}

	const L = { nose, upper, lower, mouthY, mouthZ, chin, ear };
	// težine po vrhu
	const gauss = ( d2, s ) => Math.exp( - d2 / ( 2 * s * s ) );
	const wR = new Float32Array( n ), wG = new Float32Array( n ), wB = new Float32Array( n );
	for ( let i = 0; i < n; i ++ ) {

		const x = W[ i * 3 ], y = W[ i * 3 + 1 ], z = W[ i * 3 + 2 ];
		if ( y < eyeY - 0.2 || y > eyeY + 0.15 ) continue;
		const front = z > 0.02;
		// usne: elipsa oko usta (široka, niska)
		if ( front ) wR[ i ] = gauss( ( x / 2.4 ) ** 2 + ( y - mouthY ) ** 2 + ( z - mouthZ ) ** 2 * 0.3, 0.0095 );
		// crvenilo: vrh nosa, obrazi, brada, uši
		let r = 0;
		if ( front ) {

			r += gauss( x * x + ( y - nose[ 0 ] ) ** 2 + ( z - nose[ 1 ] ) ** 2, 0.011 );
			r += 0.75 * gauss( ( Math.abs( x ) - 0.042 ) ** 2 + ( y - ( eyeY - 0.035 ) ) ** 2, 0.017 );
			r += 0.4 * gauss( x * x + ( y - chin[ 0 ] ) ** 2, 0.012 );

		}

		r += 0.9 * gauss( ( Math.abs( x ) - ear ) ** 2 * 4 + ( y - ( eyeY - 0.02 ) ) ** 2 * 0.6 + ( z - 0.01 ) ** 2 * 0.5, 0.013 );
		wG[ i ] = Math.min( 1, r );
		// T-zona: čelo, hrbat nosa, brada
		if ( front ) wB[ i ] = Math.min( 1, gauss( x * x * 0.5 + ( y - ( eyeY + 0.045 ) ) ** 2, 0.022 ) + gauss( x * x * 3 + ( y - ( eyeY + nose[ 0 ] ) / 2 ) ** 2 * 0.2, 0.01 ) * 0.8 + gauss( x * x + ( y - chin[ 0 ] ) ** 2, 0.012 ) * 0.5 );

	}

	// rasterizacija trokuta u UV teksturu
	const data = new Uint8Array( size * size * 4 );
	const acc = new Float32Array( size * size * 3 );
	for ( let t = 0; t < I.count; t += 3 ) {

		const a = I.getX( t ), b = I.getX( t + 1 ), c = I.getX( t + 2 );
		if ( wR[ a ] + wR[ b ] + wR[ c ] + wG[ a ] + wG[ b ] + wG[ c ] + wB[ a ] + wB[ b ] + wB[ c ] < 0.02 ) continue;
		const ax = U.getX( a ) * size, ay = U.getY( a ) * size, bx = U.getX( b ) * size, by = U.getY( b ) * size, cx = U.getX( c ) * size, cy = U.getY( c ) * size;
		const x0 = Math.max( 0, Math.floor( Math.min( ax, bx, cx ) ) ), x1 = Math.min( size - 1, Math.ceil( Math.max( ax, bx, cx ) ) );
		const y0 = Math.max( 0, Math.floor( Math.min( ay, by, cy ) ) ), y1 = Math.min( size - 1, Math.ceil( Math.max( ay, by, cy ) ) );
		const d = ( by - cy ) * ( ax - cx ) + ( cx - bx ) * ( ay - cy );
		if ( Math.abs( d ) < 1e-9 ) continue;
		for ( let py = y0; py <= y1; py ++ ) for ( let px = x0; px <= x1; px ++ ) {

			const u = px + 0.5, w = py + 0.5;
			let l0 = ( ( by - cy ) * ( u - cx ) + ( cx - bx ) * ( w - cy ) ) / d;
			let l1 = ( ( cy - ay ) * ( u - cx ) + ( ax - cx ) * ( w - cy ) ) / d;
			let l2 = 1 - l0 - l1;
			if ( l0 < - 0.15 || l1 < - 0.15 || l2 < - 0.15 ) continue; // malo preko ruba: bez rupa između trokuta
			l0 = Math.max( 0, l0 ); l1 = Math.max( 0, l1 ); l2 = Math.max( 0, l2 );
			const s = l0 + l1 + l2; l0 /= s; l1 /= s; l2 /= s;
			const k = ( py * size + px ) * 3;
			acc[ k ] = Math.max( acc[ k ], wR[ a ] * l0 + wR[ b ] * l1 + wR[ c ] * l2 );
			acc[ k + 1 ] = Math.max( acc[ k + 1 ], wG[ a ] * l0 + wG[ b ] * l1 + wG[ c ] * l2 );
			acc[ k + 2 ] = Math.max( acc[ k + 2 ], wB[ a ] * l0 + wB[ b ] * l1 + wB[ c ] * l2 );

		}

	}

	for ( let i = 0; i < size * size; i ++ ) {

		data[ i * 4 ] = Math.round( Math.min( 1, acc[ i * 3 ] ) * 255 );
		data[ i * 4 + 1 ] = Math.round( Math.min( 1, acc[ i * 3 + 1 ] ) * 255 );
		data[ i * 4 + 2 ] = Math.round( Math.min( 1, acc[ i * 3 + 2 ] ) * 255 );
		data[ i * 4 + 3 ] = 255;

	}

	const tex = new THREE.DataTexture( data, size, size, THREE.RGBAFormat );
	tex.magFilter = THREE.LinearFilter;
	tex.minFilter = THREE.LinearFilter;
	tex.generateMipmaps = false;
	tex.needsUpdate = true;
	return { tex, landmarks: L, data };

}

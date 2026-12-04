// Jednodijelni sportski kupaći kostim kao sloj materijala kože: priljubljena tkanina nema vlastitu debljinu,
// pa se crta na tijelu. Rubovi su analitički (iz položaja vrha u mirovanju, u metrima), pa su oštri po pikselu.
import * as THREE from 'three/webgpu';
import { attribute, abs, float, max, min, smoothstep, fwidth, mix } from 'three/tsl';

// u mirovanju: položaj svakog vrha (m, u prostoru lika) i koliko ga pomiču kosti ruku
export function prepareSwimsuit( body, root ) {

	const g = body.geometry, pa = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
	root.updateMatrixWorld( true );
	const inv = root.matrixWorld.clone().invert(), K = root.scale.x, v = new THREE.Vector3();
	const names = body.skeleton.bones.map( b => b.name );
	const n = pa.count, R = new Float32Array( n * 3 ), A = new Float32Array( n );
	for ( let i = 0; i < n; i ++ ) {

		body.getVertexPosition( i, v ); // s kostima u mirovanju
		v.applyMatrix4( body.matrixWorld ).applyMatrix4( inv ).multiplyScalar( K );
		R[ i * 3 ] = v.x; R[ i * 3 + 1 ] = v.y; R[ i * 3 + 2 ] = v.z;
		let a = 0;
		for ( let k = 0; k < 4; k ++ ) if ( /arm|wrist|finger|metacarpal|shoulder/.test( names[ si.getComponent( i, k ) ] ) ) a += sw.getComponent( i, k );
		A[ i ] = a;

	}

	g.setAttribute( 'restP', new THREE.BufferAttribute( R, 3 ) );
	g.setAttribute( 'armW', new THREE.BufferAttribute( A, 1 ) );
	// nagib polja ruba po površini (po vrhu, iz susjeda): d / nagib ≈ prava udaljenost do ruba za jednako širok obrub
	const D = new Float32Array( n );
	for ( let i = 0; i < n; i ++ ) D[ i ] = suitField( R[ i * 3 ], R[ i * 3 + 1 ], R[ i * 3 + 2 ], A[ i ] );
	const G = new Float32Array( n ).fill( 0.35 ), idx = g.index;
	for ( let t = 0; t < idx.count; t += 3 ) {

		const v3 = [ idx.getX( t ), idx.getX( t + 1 ), idx.getX( t + 2 ) ];
		for ( let k = 0; k < 3; k ++ ) {

			const i = v3[ k ], j = v3[ ( k + 1 ) % 3 ];
			const l = Math.hypot( R[ i * 3 ] - R[ j * 3 ], R[ i * 3 + 1 ] - R[ j * 3 + 1 ], R[ i * 3 + 2 ] - R[ j * 3 + 2 ] );
			if ( l < 1e-5 ) continue;
			const gr = Math.min( 3, Math.abs( D[ i ] - D[ j ] ) / l );
			if ( gr > G[ i ] ) G[ i ] = gr; if ( gr > G[ j ] ) G[ j ] = gr;

		}

	}

	g.setAttribute( 'suitG', new THREE.BufferAttribute( G, 1 ) );
	smoothUnderSuit( g, R );

}

// podstava kostima: vrh grudi se zamijeni plohom sfere prilagođene okolini, prepone se zagladi
// (Laplace), pa se normale ponovno izračunaju.
function smoothUnderSuit( g, R ) {

	const pa = g.attributes.position, na = g.attributes.normal, idx = g.index, n = pa.count;
	const S = ( e0, e1, v ) => THREE.MathUtils.smoothstep( v, Math.min( e0, e1 ), Math.max( e0, e1 ) ) * ( e0 > e1 ? - 1 : 1 ) + ( e0 > e1 ? 1 : 0 );
	const nb = Array.from( { length: n }, () => [] );
	for ( let t = 0; t < idx.count; t += 3 ) {

		const a = idx.getX( t ), b = idx.getX( t + 1 ), c = idx.getX( t + 2 );
		nb[ a ].push( b, c ); nb[ b ].push( a, c ); nb[ c ].push( a, b );

	}

	// geometrija se mijenja u izvornom prostoru mesha (u mirovanju kosti nisu u bind pozi, pa veza s R nije afina);
	// R (metri) služi samo za odabir područja
	const P = new Float32Array( n * 3 ), touched = new Uint8Array( n );
	for ( let i = 0; i < n; i ++ ) { P[ i * 3 ] = pa.getX( i ); P[ i * 3 + 1 ] = pa.getY( i ); P[ i * 3 + 2 ] = pa.getZ( i ); }
	const dist = ( i, c ) => Math.hypot( R[ i * 3 ] - c[ 0 ], R[ i * 3 + 1 ] - c[ 1 ], R[ i * 3 + 2 ] - c[ 2 ] );
	// grudi: sfera kroz prsten 2,2–4,5 cm oko vrha
	for ( const s of [ 1, - 1 ] ) {

		let best = - 1, bz = - 9;
		for ( let i = 0; i < n; i ++ ) { const x = R[ i * 3 ] * s, y = R[ i * 3 + 1 ], z = R[ i * 3 + 2 ]; if ( x > 0.05 && x < 0.15 && y > 1.12 && y < 1.32 && z > bz ) { bz = z; best = i; } }
		if ( best < 0 ) continue;
		const c = [ R[ best * 3 ], R[ best * 3 + 1 ], R[ best * 3 + 2 ] ];
		const A = [], B = [];
		for ( let i = 0; i < n; i ++ ) { const d = dist( i, c ); if ( d > 0.022 && d < 0.045 && R[ i * 3 + 2 ] > c[ 2 ] - 0.06 ) { A.push( [ 2 * P[ i * 3 ], 2 * P[ i * 3 + 1 ], 2 * P[ i * 3 + 2 ], 1 ] ); B.push( [ P[ i * 3 ] ** 2 + P[ i * 3 + 1 ] ** 2 + P[ i * 3 + 2 ] ** 2 ] ); } }
		const sol = lstsq( A, B ).map( r => r[ 0 ] ), C = sol.slice( 0, 3 ), rad = Math.sqrt( sol[ 3 ] + C[ 0 ] ** 2 + C[ 1 ] ** 2 + C[ 2 ] ** 2 );
		for ( let i = 0; i < n; i ++ ) {

			const d = dist( i, c ), w = S( 0.034, 0.016, d );
			if ( w <= 0 ) continue;
			const vx = P[ i * 3 ] - C[ 0 ], vy = P[ i * 3 + 1 ] - C[ 1 ], vz = P[ i * 3 + 2 ] - C[ 2 ], l = Math.hypot( vx, vy, vz );
			P[ i * 3 ] += ( C[ 0 ] + vx / l * rad - P[ i * 3 ] ) * w; P[ i * 3 + 1 ] += ( C[ 1 ] + vy / l * rad - P[ i * 3 + 1 ] ) * w; P[ i * 3 + 2 ] += ( C[ 2 ] + vz / l * rad - P[ i * 3 + 2 ] ) * w;
			touched[ i ] = 1;

		}

	}

	// prepone (samo prednja strana)
	const w = new Float32Array( n ), act = [];
	for ( let i = 0; i < n; i ++ ) {

		w[ i ] = S( 0.09, 0.04, dist( i, [ 0, 0.845, 0.05 ] ) ) * S( - 0.01, 0.025, R[ i * 3 + 2 ] );
		if ( w[ i ] > 0 ) { act.push( i ); touched[ i ] = 1; }

	}

	for ( let it = 0; it < 40; it ++ ) {

		const Q = P.slice();
		for ( const i of act ) {

			let sx = 0, sy = 0, sz = 0;
			for ( const j of nb[ i ] ) { sx += P[ j * 3 ]; sy += P[ j * 3 + 1 ]; sz += P[ j * 3 + 2 ]; }
			const k = nb[ i ].length, a = 0.5 * w[ i ];
			Q[ i * 3 ] += ( sx / k - P[ i * 3 ] ) * a; Q[ i * 3 + 1 ] += ( sy / k - P[ i * 3 + 1 ] ) * a; Q[ i * 3 + 2 ] += ( sz / k - P[ i * 3 + 2 ] ) * a;

		}

		P.set( Q );

	}

	// upis položaja + nove normale (zbroj normala susjednih trokuta; vrhovi na šavu UV-a dijele normalu po položaju)
	const v = new THREE.Vector3(), key = i => Math.round( R[ i * 3 ] * 2000 ) + ',' + Math.round( R[ i * 3 + 1 ] * 2000 ) + ',' + Math.round( R[ i * 3 + 2 ] * 2000 );
	const ring = new Uint8Array( n );
	for ( let i = 0; i < n; i ++ ) if ( touched[ i ] ) { ring[ i ] = 1; for ( const j of nb[ i ] ) ring[ j ] = 1; }
	const acc = new Map(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
	for ( let t = 0; t < idx.count; t += 3 ) {

		const a = idx.getX( t ), b = idx.getX( t + 1 ), c = idx.getX( t + 2 );
		if ( ! ( ring[ a ] || ring[ b ] || ring[ c ] ) ) continue;
		e1.set( P[ b * 3 ] - P[ a * 3 ], P[ b * 3 + 1 ] - P[ a * 3 + 1 ], P[ b * 3 + 2 ] - P[ a * 3 + 2 ] );
		e2.set( P[ c * 3 ] - P[ a * 3 ], P[ c * 3 + 1 ] - P[ a * 3 + 1 ], P[ c * 3 + 2 ] - P[ a * 3 + 2 ] );
		fn.crossVectors( e1, e2 );
		for ( const i of [ a, b, c ] ) { const k = key( i ); if ( ! acc.has( k ) ) acc.set( k, new THREE.Vector3() ); acc.get( k ).add( fn ); }

	}

	for ( let i = 0; i < n; i ++ ) {

		if ( ! touched[ i ] ) continue;
		pa.setXYZ( i, P[ i * 3 ], P[ i * 3 + 1 ], P[ i * 3 + 2 ] );
		const an = acc.get( key( i ) ).clone().normalize();
		if ( an.dot( v.set( na.getX( i ), na.getY( i ), na.getZ( i ) ) ) < 0 ) an.negate(); // namotaj trokuta
		na.setXYZ( i, an.x, an.y, an.z );

	}

	for ( const at of [ pa, na ] ) { if ( at.isInterleavedBufferAttribute ) at.data.needsUpdate = true; else at.needsUpdate = true; }

}

// najmanji kvadrati: X (m×k), Y (m×c) → k×c (normalne jednadžbe, Gauss)
function lstsq( X, Y ) {

	const k = X[ 0 ].length, c = Y[ 0 ].length;
	const A = Array.from( { length: k }, () => new Float64Array( k + c ) );
	for ( let r = 0; r < X.length; r ++ ) for ( let i = 0; i < k; i ++ ) { for ( let j = 0; j < k; j ++ ) A[ i ][ j ] += X[ r ][ i ] * X[ r ][ j ]; for ( let j = 0; j < c; j ++ ) A[ i ][ k + j ] += X[ r ][ i ] * Y[ r ][ j ]; }
	for ( let i = 0; i < k; i ++ ) {

		let p = i; for ( let r = i + 1; r < k; r ++ ) if ( Math.abs( A[ r ][ i ] ) > Math.abs( A[ p ][ i ] ) ) p = r;
		[ A[ i ], A[ p ] ] = [ A[ p ], A[ i ] ];
		for ( let r = 0; r < k; r ++ ) if ( r !== i ) { const f = A[ r ][ i ] / A[ i ][ i ]; for ( let j = i; j < k + c; j ++ ) A[ r ][ j ] -= f * A[ i ][ j ]; }

	}

	return A.map( ( row, i ) => Array.from( row.slice( k ), x => x / row[ i ] ) );

}

// isto polje u JS-u (za nagib po vrhu)
const ss = ( a, b, v ) => { const t = Math.min( 1, Math.max( 0, ( v - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };
function suitField( px, y, z, arm ) {

	const x = Math.abs( px ), CR = 0.822, front = ss( - 0.02, 0.03, z - 0.03 );
	const cutF = CR - 0.012 + ss( 0.035, 0.16, x ) * ( 1.0 - CR ), cutB = CR - 0.012 + ss( 0.035, 0.17, x ) * ( 0.905 - CR );
	const cut = cutB + ( cutF - cutB ) * front;
	const topF = 1.305 + ss( 0, 0.085, x ) * 0.055, topB = 1.17 + ss( 0.02, 0.09, x ) * 0.17;
	const top = Math.min( topB + ( topF - topB ) * front, 1.36 - ss( 0.085, 0.13, x ) * 0.075 );
	const bodyD = Math.min( y - cut, top - y );
	const strapD = Math.min( 0.017 - Math.abs( x - 0.092 ), 1.47 - y, y - 1.2 );
	return Math.min( Math.max( bodyD, strapD ), ( 0.45 - arm ) * 0.04 );

}

// TSL: { mask (0..1, kostim), trim (bijeli obrub uz rub) }
export function swimsuitNodes() {

	const p = attribute( 'restP', 'vec3' ), arm = attribute( 'armW', 'float' );
	const x = abs( p.x ), y = p.y, z = p.z;
	const CR = 0.822; // međunožje
	const front = smoothstep( - 0.02, 0.03, z.sub( 0.03 ) );
	// otvor za nogu: uz međunožje ravno (~7 cm), prema boku se diže; straga niže (pokriva stražnjicu)
	const cutF = float( CR - 0.012 ).add( smoothstep( 0.035, 0.16, x ).mul( 1.0 - CR ) );
	const cutB = float( CR - 0.012 ).add( smoothstep( 0.035, 0.17, x ).mul( 0.905 - CR ) );
	const cut = mix( cutB, cutF, front );
	// gornji rub: sprijeda okrugli izrez iznad grudi, straga izrez do sredine leđa, bočno ispod pazuha
	const topF = float( 1.305 ).add( smoothstep( 0, 0.085, x ).mul( 0.055 ) );
	const topB = float( 1.17 ).add( smoothstep( 0.02, 0.09, x ).mul( 0.17 ) );
	const top = min( mix( topB, topF, front ), float( 1.36 ).sub( smoothstep( 0.085, 0.13, x ).mul( 0.075 ) ) );
	const bodyD = min( y.sub( cut ), top.sub( y ) );
	// naramenice preko ramena
	const strapD = min( min( float( 0.017 ).sub( abs( x.sub( 0.092 ) ) ), float( 1.47 ).sub( y ) ), y.sub( 1.2 ) );
	const d = min( max( bodyD, strapD ), float( 0.45 ).sub( arm ).mul( 0.04 ) ); // > 0 = kostim (m do ruba)
	// d nije prava udaljenost po površini (npr. visina na vodoravnom ramenu): dijeli se nagibom po površini
	const dist = d.div( attribute( 'suitG', 'float' ) );
	const aa = fwidth( dist ).mul( 0.8 ).add( 0.0002 );
	const mask = smoothstep( aa.negate(), aa, dist );
	const trim = mask.mul( smoothstep( aa.negate(), aa, float( 0.004 ).sub( dist ) ) );
	return { mask, trim };

}

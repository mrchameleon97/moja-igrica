// Dvodijelni sportski kupaći (gornji dio s naramenicama + gaćice) kao sloj materijala kože: priljubljena tkanina
// nema vlastitu debljinu, pa se crta na tijelu. Rubovi su analitički (iz položaja vrha u mirovanju, u metrima), pa su oštri po pikselu.
import * as THREE from 'three/webgpu';
import { attribute, abs, atan, float, max, min, smoothstep, fwidth, mix } from 'three/tsl';

// koordinate kroja: položaj svakog vrha u mirovanju (m, u prostoru lika) i koliko ga pomiču kosti ruku. Na ramenima
// (iznad ~1,25 m) kroj slijedi kožu iz poze stajanja (idleClip): kosti ključne kosti i ramena pri spuštenim rukama
// pomaknu kožu bočno, pa bi ravna naramenica iz mirovanja u stajanju bila izlomljena.
export function prepareSwimsuit( body, root, idleClip, kind = 'bikini' ) {

	const g = body.geometry, pa = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
	const names = body.skeleton.bones.map( b => b.name );
	const n = pa.count, A = new Float32Array( n );
	for ( let i = 0; i < n; i ++ ) {

		let a = 0;
		for ( let k = 0; k < 4; k ++ ) if ( /arm|wrist|finger|metacarpal|shoulder/.test( names[ si.getComponent( i, k ) ] ) ) a += sw.getComponent( i, k );
		A[ i ] = a;

	}

	const pose = () => {

		root.updateMatrixWorld( true );
		const inv = root.matrixWorld.clone().invert(), K = root.scale.x, v = new THREE.Vector3(), out = new Float32Array( n * 3 );
		for ( let i = 0; i < n; i ++ ) {

			body.getVertexPosition( i, v );
			v.applyMatrix4( body.matrixWorld ).applyMatrix4( inv ).multiplyScalar( K );
			out[ i * 3 ] = v.x; out[ i * 3 + 1 ] = v.y; out[ i * 3 + 2 ] = v.z;

		}

		return out;

	};

	const R = pose(); // s kostima u mirovanju
	const C = R.slice();
	if ( idleClip ) {

		const saved = body.skeleton.bones.map( b => [ b.position.clone(), b.quaternion.clone(), b.scale.clone() ] );
		const mx = new THREE.AnimationMixer( root ), ac = mx.clipAction( idleClip );
		ac.play(); mx.update( 0 );
		const Pi = pose();
		ac.stop(); mx.uncacheRoot( root );
		body.skeleton.bones.forEach( ( b, j ) => { b.position.copy( saved[ j ][ 0 ] ); b.quaternion.copy( saved[ j ][ 1 ] ); b.scale.copy( saved[ j ][ 2 ] ); } );
		root.updateMatrixWorld( true );
		// pomak cijelog trupa (njihanje kukova u klipu) se ne prenosi: prosjek po prsima
		const off = [ 0, 0, 0 ]; let m = 0;
		for ( let i = 0; i < n; i ++ ) if ( A[ i ] < 0.05 && R[ i * 3 + 1 ] > 1.1 && R[ i * 3 + 1 ] < 1.3 ) { for ( let k = 0; k < 3; k ++ ) off[ k ] += Pi[ i * 3 + k ] - R[ i * 3 + k ]; m ++; }
		for ( let k = 0; k < 3; k ++ ) off[ k ] /= Math.max( 1, m );
		for ( let i = 0; i < n; i ++ ) {

			const w = ss( 1.25, 1.33, R[ i * 3 + 1 ] );
			if ( w > 0 ) for ( let k = 0; k < 3; k ++ ) C[ i * 3 + k ] += w * ( Pi[ i * 3 + k ] - R[ i * 3 + k ] - off[ k ] );

		}

	}

	g.setAttribute( 'restP', new THREE.BufferAttribute( C, 3 ) );
	g.setAttribute( 'armW', new THREE.BufferAttribute( A, 1 ) );
	// nagib polja ruba po površini (po vrhu, iz susjeda): d / nagib ≈ prava udaljenost do ruba za jednako širok obrub
	const D = new Float32Array( n );
	const field = kind === 'trunks' ? trunksField : suitField;
	for ( let i = 0; i < n; i ++ ) D[ i ] = field( C[ i * 3 ], C[ i * 3 + 1 ], C[ i * 3 + 2 ], A[ i ] );
	const G = new Float32Array( n ).fill( 0.35 ), idx = g.index;
	for ( let t = 0; t < idx.count; t += 3 ) {

		const v3 = [ idx.getX( t ), idx.getX( t + 1 ), idx.getX( t + 2 ) ];
		for ( let k = 0; k < 3; k ++ ) {

			const i = v3[ k ], j = v3[ ( k + 1 ) % 3 ];
			const l = Math.hypot( C[ i * 3 ] - C[ j * 3 ], C[ i * 3 + 1 ] - C[ j * 3 + 1 ], C[ i * 3 + 2 ] - C[ j * 3 + 2 ] );
			if ( l < 1e-5 ) continue;
			const gr = Math.min( 3, Math.abs( D[ i ] - D[ j ] ) / l );
			if ( gr > G[ i ] ) G[ i ] = gr; if ( gr > G[ j ] ) G[ j ] = gr;

		}

	}

	g.setAttribute( 'suitG', new THREE.BufferAttribute( G, 1 ) );
	smoothUnderSuit( g, R, kind );

}

// podstava kupaćeg: vrh grudi se zamijeni plohom sfere prilagođene okolini (samo bikini), prepone se zagladi
// (Laplace), pa se normale ponovno izračunaju.
function smoothUnderSuit( g, R, kind ) {

	const pa = g.attributes.position, na = g.attributes.normal, idx = g.index, n = pa.count;
	const S = ( e0, e1, v ) => THREE.MathUtils.smoothstep( v, Math.min( e0, e1 ), Math.max( e0, e1 ) ) * ( e0 > e1 ? - 1 : 1 ) + ( e0 > e1 ? 1 : 0 );
	// vrhovi na šavu UV-a (isti položaj, više kopija) zaglađuju se kao jedan vrh: inače se svaka kopija pomakne prema
	// svojim susjedima pa se mreža u pozi rastvori (pukotina)
	const key = i => Math.round( R[ i * 3 ] * 2000 ) + ',' + Math.round( R[ i * 3 + 1 ] * 2000 ) + ',' + Math.round( R[ i * 3 + 2 ] * 2000 );
	const rep = new Int32Array( n ), first = new Map();
	for ( let i = 0; i < n; i ++ ) { const k = key( i ); if ( ! first.has( k ) ) first.set( k, i ); rep[ i ] = first.get( k ); }
	const nb = Array.from( { length: n }, () => [] );
	for ( let t = 0; t < idx.count; t += 3 ) {

		const a = rep[ idx.getX( t ) ], b = rep[ idx.getX( t + 1 ) ], c = rep[ idx.getX( t + 2 ) ];
		nb[ a ].push( b, c ); nb[ b ].push( a, c ); nb[ c ].push( a, b );

	}

	// geometrija se mijenja u izvornom prostoru mesha (u mirovanju kosti nisu u bind pozi, pa veza s R nije afina);
	// R (metri) služi samo za odabir područja
	const P = new Float32Array( n * 3 ), touched = new Uint8Array( n );
	for ( let i = 0; i < n; i ++ ) { P[ i * 3 ] = pa.getX( i ); P[ i * 3 + 1 ] = pa.getY( i ); P[ i * 3 + 2 ] = pa.getZ( i ); }
	const dist = ( i, c ) => Math.hypot( R[ i * 3 ] - c[ 0 ], R[ i * 3 + 1 ] - c[ 1 ], R[ i * 3 + 2 ] - c[ 2 ] );
	// grudi: sfera kroz prsten 2,2–4,5 cm oko vrha
	for ( const s of kind === 'bikini' ? [ 1, - 1 ] : [] ) {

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

	// prepone (samo prednja strana): oko najniže točke sredine tijela između nogu
	let cr = 9;
	for ( let i = 0; i < n; i ++ ) if ( Math.abs( R[ i * 3 ] ) < 0.006 && R[ i * 3 + 1 ] > 0.6 && R[ i * 3 + 1 ] < 1.2 && R[ i * 3 + 1 ] < cr ) cr = R[ i * 3 + 1 ];
	const w = new Float32Array( n ), act = [];
	for ( let i = 0; i < n; i ++ ) {

		w[ i ] = S( 0.09, 0.04, dist( i, [ 0, cr + 0.023, 0.05 ] ) ) * S( - 0.01, 0.025, R[ i * 3 + 2 ] );
		if ( w[ i ] > 0 ) { if ( rep[ i ] === i ) act.push( i ); touched[ i ] = 1; }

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

	for ( let i = 0; i < n; i ++ ) if ( touched[ i ] && rep[ i ] !== i ) for ( let k = 0; k < 3; k ++ ) P[ i * 3 + k ] = P[ rep[ i ] * 3 + k ];

	// upis položaja + nove normale (zbroj normala susjednih trokuta; vrhovi na šavu UV-a dijele normalu po položaju)
	const v = new THREE.Vector3();
	const ring = new Uint8Array( n );
	for ( let i = 0; i < n; i ++ ) if ( touched[ i ] ) { ring[ rep[ i ] ] = 1; for ( const j of nb[ rep[ i ] ] ) ring[ j ] = 1; }
	const acc = new Map(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3();
	for ( let t = 0; t < idx.count; t += 3 ) {

		const a = idx.getX( t ), b = idx.getX( t + 1 ), c = idx.getX( t + 2 );
		if ( ! ( ring[ rep[ a ] ] || ring[ rep[ b ] ] || ring[ rep[ c ] ] ) ) continue;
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

// isto polje u JS-u (za nagib po vrhu); mora ostati jednako TSL inačici niže
const ss = ( a, b, v ) => { const t = Math.min( 1, Math.max( 0, ( v - a ) / ( b - a ) ) ); return t * t * ( 3 - 2 * t ); };
const lerp = ( a, b, t ) => a + ( b - a ) * t;
function suitField( px, y, z, arm ) {

	const x = Math.abs( px ), front = ss( - 0.02, 0.03, z - 0.03 );
	const top = lerp( 1.212 + 0.035 * ss( 0.10, 0.15, x ), 1.205 + 0.095 * ss( 0.004, 0.082, x ) - 0.05 * ss( 0.098, 0.15, x ), front );
	const bot = lerp( 1.183, 1.137, front );
	const braD = Math.min( y - bot, top - y );
	const dz = z - 0.035, dy = y - 1.30, th = Math.atan2( - ( dz + dy ), dy - dz ) + 2.356;
	const xs = lerp( 0.083 + 0.017 * Math.min( 1, Math.max( 0, ( y - 1.30 ) / 0.13 ) ), 0.088 + 0.012 * Math.min( 1, Math.max( 0, ( y - 1.21 ) / 0.22 ) ), ss( 1.3, 1.85, th ) );
	const strapD = Math.min( 0.0115 - Math.abs( x - xs ), y - ( bot + 0.012 ), 1.47 - y );
	const CR = 0.822;
	const cut = lerp( CR - 0.012 + ss( 0.035, 0.175, x ) * ( 0.878 - CR ), CR - 0.012 + ss( 0.035, 0.16, x ) * ( 0.935 - CR ), front );
	const waist = lerp( 0.962, 0.952, front ) + 0.012 * ss( 0.08, 0.16, x );
	const briefD = Math.min( y - cut, waist - y );
	return Math.min( Math.max( braD, strapD, briefD ), ( 0.8 - arm ) * 0.04 );

}

// muške kupaće hlačice (kratke, uz tijelo): struk na kukovima, sprijeda malo niže; nogavica do gornje trećine
// bedra, prema van malo viša; bočna pruga. Mjere su za muški model (međunožje ~0,91 m).
function trunksField( px, y, z, arm ) {

	const x = Math.abs( px ), front = ss( - 0.02, 0.03, z - 0.02 );
	const waist = lerp( 1.06, 1.045, front ) + 0.008 * ss( 0.08, 0.15, x );
	const hem = 0.80 + 0.022 * ss( 0.09, 0.18, x );
	return Math.min( Math.min( waist - y, y - hem ), ( 0.8 - arm ) * 0.04 );

}

function trunksNodes() {

	const p = attribute( 'restP', 'vec3' ), arm = attribute( 'armW', 'float' );
	const x = abs( p.x ), y = p.y, z = p.z;
	const front = smoothstep( - 0.02, 0.03, z.sub( 0.02 ) );
	const waist = mix( float( 1.06 ), float( 1.045 ), front ).add( smoothstep( 0.08, 0.15, x ).mul( 0.008 ) );
	const hem = float( 0.80 ).add( smoothstep( 0.09, 0.18, x ).mul( 0.022 ) );
	const d = min( min( waist.sub( y ), y.sub( hem ) ), float( 0.8 ).sub( arm ).mul( 0.04 ) );
	const dist = d.div( attribute( 'suitG', 'float' ) );
	const aa = fwidth( dist ).mul( 0.8 ).add( 0.0002 );
	const mask = smoothstep( aa.negate(), aa, dist );
	// obrub: tanak uz nogavicu, širi pojas u struku; bočna pruga (1,2 cm) na vanjskoj strani bedra i boka
	const band = smoothstep( aa.negate(), aa, float( 0.004 ).sub( dist ) ).max( smoothstep( 0.0215, 0.0205, waist.sub( y ) ).mul( smoothstep( 0.0175, 0.0185, waist.sub( y ) ) ) );
	const sz = abs( z.sub( 0.012 ) ), saa = fwidth( sz ).add( 0.0002 );
	const stripe = smoothstep( saa.negate(), saa, float( 0.006 ).sub( sz ) ).mul( smoothstep( 0.1, 0.12, x ) );
	const trim = mask.mul( band.max( stripe ) );
	return { mask, trim };

}

// TSL: { mask (0..1, kupaći), trim (bijeli obrub uz rub) }
export function swimsuitNodes( kind = 'bikini' ) {

	if ( kind === 'trunks' ) return trunksNodes();

	const p = attribute( 'restP', 'vec3' ), arm = attribute( 'armW', 'float' );
	const x = abs( p.x ), y = p.y, z = p.z;
	const front = smoothstep( - 0.02, 0.03, z.sub( 0.03 ) ); // 1 = prednja strana tijela
	// gornji dio: košarice (gornji rub se od sredine diže do vrha košarice uz naramenicu, pa se spušta prema pazuhu),
	// traka ispod grudi sprijeda, straga ravna leđna traka
	const topF = float( 1.205 ).add( smoothstep( 0.004, 0.082, x ).mul( 0.095 ) ).sub( smoothstep( 0.098, 0.15, x ).mul( 0.05 ) );
	const topB = float( 1.212 ).add( smoothstep( 0.10, 0.15, x ).mul( 0.035 ) );
	const top = mix( topB, topF, front ), bot = mix( float( 1.183 ), float( 1.137 ), front );
	const braD = min( y.sub( bot ), top.sub( y ) );
	// naramenica (širina 2,3 cm): ravna crta od vrha košarice do vrha ramena i od ramena do leđne trake; prednji i
	// stražnji dio se spajaju po kutu oko vodoravne osi kroz rame (0 sprijeda, π/2 na vrhu ramena, π straga).
	// Ne ovisi o težinama kostiju ruke, pa se na vrhu ramena ne gubi.
	const dz = z.sub( 0.035 ), dy = y.sub( 1.30 );
	const th = atan( dz.add( dy ).negate(), dy.sub( dz ) ).add( 2.356 );
	const xsF = float( 0.083 ).add( y.sub( 1.30 ).div( 0.13 ).clamp( 0, 1 ).mul( 0.017 ) );
	const xsB = float( 0.088 ).add( y.sub( 1.21 ).div( 0.22 ).clamp( 0, 1 ).mul( 0.012 ) );
	const xs = mix( xsF, xsB, smoothstep( 1.3, 1.85, th ) );
	const strapD = min( min( float( 0.0115 ).sub( abs( x.sub( xs ) ) ), y.sub( bot.add( 0.012 ) ) ), float( 1.47 ).sub( y ) );
	// gaćice: struk ispod pupka, otvor za nogu uz međunožje ravno pa se diže prema boku; straga niže (pokriva stražnjicu)
	const CR = 0.822; // međunožje
	const cutF = float( CR - 0.012 ).add( smoothstep( 0.035, 0.16, x ).mul( 0.935 - CR ) );
	const cutB = float( CR - 0.012 ).add( smoothstep( 0.035, 0.175, x ).mul( 0.878 - CR ) );
	const cut = mix( cutB, cutF, front );
	const waist = mix( float( 0.962 ), float( 0.952 ), front ).add( smoothstep( 0.08, 0.16, x ).mul( 0.012 ) );
	const briefD = min( y.sub( cut ), waist.sub( y ) );
	const d = min( max( max( braD, strapD ), briefD ), float( 0.8 ).sub( arm ).mul( 0.04 ) ); // > 0 = tkanina (m do ruba)
	// d nije prava udaljenost po površini (npr. visina na vodoravnom ramenu): dijeli se nagibom po površini
	const dist = d.div( attribute( 'suitG', 'float' ) );
	const aa = fwidth( dist ).mul( 0.8 ).add( 0.0002 );
	const mask = smoothstep( aa.negate(), aa, dist );
	const trim = mask.mul( smoothstep( aa.negate(), aa, float( 0.004 ).sub( dist ) ) );
	return { mask, trim };

}

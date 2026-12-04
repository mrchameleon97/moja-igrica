// Podaci teksture kumulusa (čisti JS): R = "visina" oblaka za normale, A = prozirnost.
import { mulberry32, createNoise2D, fbm, smoothstep } from './noise.js';

export function cumulusData( S = 256, seed = 3 ) {

	const rand = mulberry32( seed );
	const noise = createNoise2D( 9 + seed );
	const blobs = [];
	// nekoliko "tornjeva" različitih visina na ravnoj bazi
	const towers = 3 + Math.floor( rand() * 3 );
	for ( let t = 0; t < towers; t ++ ) {

		const tx = 0.18 + rand() * 0.64;
		const th = 0.18 + rand() * 0.26 * ( 1 - Math.abs( tx - 0.5 ) * 1.4 );
		const parts = 6 + Math.floor( rand() * 6 );
		for ( let i = 0; i < parts; i ++ ) {

			const k = i / parts;
			const r = 0.07 + rand() * 0.09 * ( 1.2 - k * 0.6 );
			blobs.push( [ tx + ( rand() - 0.5 ) * 0.16, 0.3 + k * th + r * 0.4, r ] );

		}

	}

	for ( let i = 0; i < 14; i ++ ) blobs.push( [ 0.1 + rand() * 0.8, 0.3 + rand() * 0.05, 0.06 + rand() * 0.06 ] ); // baza

	const data = new Uint8Array( S * S * 4 );
	for ( let j = 0; j < S; j ++ ) for ( let i = 0; i < S; i ++ ) {

		let x = i / ( S - 1 ), y = j / ( S - 1 ); // y raste prema gore
		// izobličenje za "karfiol" rubove
		x += fbm( noise, x * 5, y * 5, 3 ) * 0.035;
		y += fbm( noise, x * 5 + 17, y * 5, 3 ) * 0.035;
		let h = 0;
		for ( const [ bx, by, br ] of blobs ) {

			const d2 = ( ( x - bx ) ** 2 + ( y - by ) ** 2 ) / ( br * br );
			if ( d2 < 1 ) h = Math.max( h, Math.sqrt( 1 - d2 ) * ( 0.55 + br * 3 ) );

		}

		h *= smoothstep( 0.22, 0.3, y );
		h += fbm( noise, x * 14 + 5, y * 14, 4 ) * 0.12 * Math.min( 1, h * 3 );
		h *= 1 - Math.pow( Math.min( 1, Math.hypot( x - 0.5, y - 0.5 ) * 2.05 ), 8 );
		const a = Math.pow( smoothstep( 0.02, 0.3, h ), 1.1 );
		const k = ( j * S + i ) * 4;
		data[ k ] = Math.round( Math.min( 1, Math.max( 0, h ) ) * 255 );
		data[ k + 3 ] = Math.round( a * 255 );

	}

	return data;

}

// Proceduralni arhipelag: visinska mapa u mreži + bilinearno uzorkovanje.
import { createNoise2D, fbm, ridged, smoothstep } from './noise.js';

export const WORLD_SIZE = 2600; // metara, od ruba do ruba
export const GRID = 400; // broj ćelija po stranici
export const CELL = WORLD_SIZE / GRID;
export const HALF = WORLD_SIZE / 2;
export const SEA_FLOOR = - 40;

const nA = createNoise2D( 7 );
const nB = createNoise2D( 1337 );
const nC = createNoise2D( 42 );

export function heightRaw( x, z ) {

	// Maska koja tjera rub svijeta u duboko more.
	const d = Math.hypot( x, z ) / ( HALF * 0.92 );
	const edge = smoothstep( 1.0, 0.6, d );

	// Krupni oblik otoka (domain warp za prirodnije obale).
	const wx = x + 120 * nC( x * 0.0012, z * 0.0012 );
	const wz = z + 120 * nC( x * 0.0012 + 31.7, z * 0.0012 - 12.3 );
	const shape = fbm( nA, wx * 0.0014, wz * 0.0014, 4 ) * 0.5 + 0.5;

	const land = ( shape - 0.5 ) * 3.2 * edge - ( 1 - edge ) * 0.6;

	if ( land <= 0 ) {

		return Math.max( SEA_FLOOR, land * 70 - 1 );

	}

	// Plaže pa brda pa oštri grebeni.
	const beach = smoothstep( 0.0, 0.08, land );
	const hills = fbm( nB, x * 0.006, z * 0.006, 4 ) * 0.5 + 0.5;
	const mount = ridged( nB, x * 0.0021 + 50, z * 0.0021 - 20, 5 );
	const massif = smoothstep( 0.12, 0.7, land );

	let h = land * 28 * beach;
	h += hills * 22 * smoothstep( 0.04, 0.3, land );
	h += Math.pow( mount, 1.35 ) * 210 * massif;
	return h - 1 + beach * 2.2;

}

// Visine u mreži (GRID+1)^2, red j odgovara z, stupac i odgovara x.
export function buildHeights() {

	const N = GRID + 1;
	const h = new Float32Array( N * N );
	for ( let j = 0; j < N; j ++ ) {

		const z = - HALF + j * CELL;
		for ( let i = 0; i < N; i ++ ) {

			h[ j * N + i ] = heightRaw( - HALF + i * CELL, z );

		}

	}

	return h;

}

export function makeSampler( heights ) {

	const N = GRID + 1;
	return function heightAt( x, z ) {

		const fx = ( x + HALF ) / CELL;
		const fz = ( z + HALF ) / CELL;
		if ( fx < 0 || fz < 0 || fx >= GRID || fz >= GRID ) return SEA_FLOOR;
		const i = Math.floor( fx ), j = Math.floor( fz );
		const tx = fx - i, tz = fz - j;
		const a = heights[ j * N + i ];
		const b = heights[ j * N + i + 1 ];
		const c = heights[ ( j + 1 ) * N + i ];
		const d = heights[ ( j + 1 ) * N + i + 1 ];
		return ( a * ( 1 - tx ) + b * tx ) * ( 1 - tz ) + ( c * ( 1 - tx ) + d * tx ) * tz;

	};

}

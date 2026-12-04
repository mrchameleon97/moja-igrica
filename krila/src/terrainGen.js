// Generator terena: proceduralni arhipelag + hidraulična erozija kapljicama.
// Čisti JS (bez three.js) da radi u Web Workeru i u Nodeu.
import { createNoise2D, fbm, ridged, smoothstep, mulberry32 } from './noise.js';

export const WORLD_SIZE = 2600;
export const GRID = 1024;
export const N = GRID + 1;
export const CELL = WORLD_SIZE / GRID;
export const HALF = WORLD_SIZE / 2;
export const SEA_FLOOR = - 40;

const nA = createNoise2D( 7 );
const nB = createNoise2D( 1337 );
const nC = createNoise2D( 42 );
const nD = createNoise2D( 2024 );

export function heightRaw( x, z ) {

	const d = Math.hypot( x, z ) / ( HALF * 0.92 );
	const edge = smoothstep( 1.0, 0.6, d );

	const wx = x + 120 * nC( x * 0.0012, z * 0.0012 );
	const wz = z + 120 * nC( x * 0.0012 + 31.7, z * 0.0012 - 12.3 );
	const shape = fbm( nA, wx * 0.0014, wz * 0.0014, 4 ) * 0.5 + 0.5;
	const land = ( shape - 0.5 ) * 3.2 * edge - ( 1 - edge ) * 0.6;

	if ( land <= 0 ) return Math.max( SEA_FLOOR, land * 70 - 1 );

	const beach = smoothstep( 0.0, 0.08, land );
	const hills = fbm( nB, x * 0.006, z * 0.006, 5 ) * 0.5 + 0.5;
	const mount = ridged( nB, wx * 0.0021 + 50, wz * 0.0021 - 20, 7 );
	const massif = smoothstep( 0.12, 0.7, land );
	const detail = fbm( nD, x * 0.03, z * 0.03, 3 );

	let h = land * 28 * beach;
	h += hills * 22 * smoothstep( 0.04, 0.3, land );
	h += Math.pow( mount, 1.35 ) * 215 * massif;
	h += detail * 2.5 * smoothstep( 0.05, 0.3, land );
	return h - 1 + beach * 2.2;

}

// ------------------------------------------------------------------ erozija

function erode( H, droplets, seed, onProgress ) {

	// rad u jedinicama ćelije: visina u ćelijama da nagibi budu geometrijski
	const rand = mulberry32( seed );
	const inertia = 0.05, capFactor = 8, minCap = 0.01, depositSpeed = 0.25, erodeSpeed = 0.5;
	const evaporate = 0.012, gravity = 4, maxLife = 90, R = 2;
	const flow = new Float32Array( N * N );

	// kist za eroziju
	const bOff = [], bW = [];
	let wSum = 0;
	for ( let y = - R; y <= R; y ++ ) for ( let x = - R; x <= R; x ++ ) {

		const d = Math.hypot( x, y );
		if ( d <= R ) {

			bOff.push( [ x, y ] );
			const w = 1 - d / R;
			bW.push( w );
			wSum += w;

		}

	}

	for ( let i = 0; i < bW.length; i ++ ) bW[ i ] /= wSum;

	const hg = { h: 0, gx: 0, gy: 0 };
	const heightGrad = ( px, py ) => {

		const x = px | 0, y = py | 0, u = px - x, v = py - y;
		const i = y * N + x;
		const a = H[ i ], b = H[ i + 1 ], c = H[ i + N ], d = H[ i + N + 1 ];
		hg.gx = ( b - a ) * ( 1 - v ) + ( d - c ) * v;
		hg.gy = ( c - a ) * ( 1 - u ) + ( d - b ) * u;
		hg.h = a * ( 1 - u ) * ( 1 - v ) + b * u * ( 1 - v ) + c * ( 1 - u ) * v + d * u * v;
		return hg;

	};

	const step = Math.max( 1, Math.floor( droplets / 20 ) );
	let made = 0;
	for ( let k = 0; k < droplets; k ++ ) {

		if ( k % step === 0 && onProgress ) onProgress( k / droplets );

		let px = R + 1 + rand() * ( N - 2 * R - 3 ), py = R + 1 + rand() * ( N - 2 * R - 3 );
		if ( H[ ( py | 0 ) * N + ( px | 0 ) ] < 2 / CELL ) continue; // samo kopno
		made ++;
		let dx = 0, dy = 0, speed = 1, water = 1, sediment = 0;

		for ( let life = 0; life < maxLife; life ++ ) {

			const nx = px | 0, ny = py | 0;
			const u = px - nx, v = py - ny;
			const g = heightGrad( px, py );
			const h0 = g.h;
			dx = dx * inertia - g.gx * ( 1 - inertia );
			dy = dy * inertia - g.gy * ( 1 - inertia );
			const len = Math.hypot( dx, dy );
			if ( len < 1e-6 ) break;
			dx /= len; dy /= len;
			px += dx; py += dy;
			if ( px < R + 1 || py < R + 1 || px >= N - R - 2 || py >= N - R - 2 ) break;

			const h1 = heightGrad( px, py ).h;
			const dh = h1 - h0;
			const ni = ny * N + nx;
			flow[ ni ] += water;

			// kapljica je stigla do mora: ostavi sediment (delte, plaže)
			if ( h1 < 0 ) {

				const amt = sediment * 0.5;
				H[ ni ] += amt * ( 1 - u ) * ( 1 - v ); H[ ni + 1 ] += amt * u * ( 1 - v );
				H[ ni + N ] += amt * ( 1 - u ) * v; H[ ni + N + 1 ] += amt * u * v;
				break;

			}

			const cap = Math.max( - dh * speed * water * capFactor, minCap );
			if ( sediment > cap || dh > 0 ) {

				const amt = dh > 0 ? Math.min( dh, sediment ) : ( sediment - cap ) * depositSpeed;
				sediment -= amt;
				H[ ni ] += amt * ( 1 - u ) * ( 1 - v ); H[ ni + 1 ] += amt * u * ( 1 - v );
				H[ ni + N ] += amt * ( 1 - u ) * v; H[ ni + N + 1 ] += amt * u * v;

			} else {

				const amt = Math.min( ( cap - sediment ) * erodeSpeed, - dh );
				for ( let b = 0; b < bOff.length; b ++ ) {

					const j = ( ny + bOff[ b ][ 1 ] ) * N + nx + bOff[ b ][ 0 ];
					const e = Math.min( H[ j ] < 0 ? 0 : H[ j ], amt * bW[ b ] );
					H[ j ] -= e;
					sediment += e;

				}

			}

			speed = Math.sqrt( Math.max( 0, speed * speed - dh * gravity ) );
			water *= 1 - evaporate;

		}

	}

	return { flow, made };

}

function boxBlur( src, r ) {

	const tmp = new Float32Array( N * N ), out = new Float32Array( N * N );
	const w = 2 * r + 1;
	for ( let y = 0; y < N; y ++ ) {

		let s = 0;
		for ( let x = - r; x <= r; x ++ ) s += src[ y * N + Math.min( N - 1, Math.max( 0, x ) ) ];
		for ( let x = 0; x < N; x ++ ) {

			tmp[ y * N + x ] = s / w;
			s += src[ y * N + Math.min( N - 1, x + r + 1 ) ] - src[ y * N + Math.max( 0, x - r ) ];

		}

	}

	for ( let x = 0; x < N; x ++ ) {

		let s = 0;
		for ( let y = - r; y <= r; y ++ ) s += tmp[ Math.min( N - 1, Math.max( 0, y ) ) * N + x ];
		for ( let y = 0; y < N; y ++ ) {

			out[ y * N + x ] = s / w;
			s += tmp[ Math.min( N - 1, y + r + 1 ) * N + x ] - tmp[ Math.max( 0, y - r ) * N + x ];

		}

	}

	return out;

}

// Vraća visine (metri) i RGBA8 teksturu: R,G = normala.xz, B = AO, A = tok vode.
export function generateTerrain( { droplets = 220000, seed = 3, onProgress = null } = {} ) {

	const H = new Float32Array( N * N );
	for ( let j = 0; j < N; j ++ ) {

		const z = - HALF + j * CELL;
		for ( let i = 0; i < N; i ++ ) H[ j * N + i ] = heightRaw( - HALF + i * CELL, z ) / CELL;
		if ( onProgress && j % 128 === 0 ) onProgress( 0.25 * j / N, 'Podižem otoke iz mora…' );

	}

	const { flow } = erode( H, droplets, seed, p => onProgress && onProgress( 0.25 + p * 0.65, 'Kiša oblikuje doline…' ) );

	for ( let k = 0; k < N * N; k ++ ) H[ k ] *= CELL; // natrag u metre

	// lagano zaglađivanje sitnog šuma koji ostavljaju kapljice
	const s1 = boxBlur( H, 1 );
	for ( let k = 0; k < N * N; k ++ ) H[ k ] = H[ k ] * 0.45 + s1[ k ] * 0.55;

	// blago zaglađivanje samo ispod mora (erozija ostavlja šum na rubu)
	const tex = new Uint8Array( N * N * 4 );
	const blurS = boxBlur( H, 3 );
	const blurL = boxBlur( H, 14 );
	const flowB = boxBlur( flow, 2 );

	for ( let j = 0; j < N; j ++ ) {

		for ( let i = 0; i < N; i ++ ) {

			const k = j * N + i;
			const l = H[ j * N + Math.max( 0, i - 1 ) ], r = H[ j * N + Math.min( N - 1, i + 1 ) ];
			const d = H[ Math.max( 0, j - 1 ) * N + i ], u = H[ Math.min( N - 1, j + 1 ) * N + i ];
			let nx = ( l - r ) / ( 2 * CELL ), ny = 1, nz = ( d - u ) / ( 2 * CELL );
			const len = Math.hypot( nx, ny, nz );
			nx /= len; nz /= len;

			// AO iz udubljenosti na dvije skale
			const cav = ( blurS[ k ] - H[ k ] ) * 0.12 + ( blurL[ k ] - H[ k ] ) * 0.025;
			const ao = 1 - Math.max( 0, Math.min( 0.75, cav ) ) + Math.max( 0, Math.min( 0.15, - cav * 0.5 ) );

			const f = Math.min( 1, Math.log( 1 + flowB[ k ] ) / 4.5 );

			tex[ k * 4 ] = Math.round( ( nx * 0.5 + 0.5 ) * 255 );
			tex[ k * 4 + 1 ] = Math.round( ( nz * 0.5 + 0.5 ) * 255 );
			tex[ k * 4 + 2 ] = Math.round( Math.max( 0, Math.min( 1, ao / 1.15 ) ) * 255 );
			tex[ k * 4 + 3 ] = Math.round( f * 255 );

		}

	}

	if ( onProgress ) onProgress( 1, 'Teren gotov' );
	return { heights: H, tex };

}

export function makeSampler( H ) {

	return function heightAt( x, z ) {

		const fx = ( x + HALF ) / CELL, fz = ( z + HALF ) / CELL;
		if ( fx < 0 || fz < 0 || fx >= GRID || fz >= GRID ) return SEA_FLOOR;
		const i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
		const a = H[ j * N + i ], b = H[ j * N + i + 1 ], c = H[ ( j + 1 ) * N + i ], d = H[ ( j + 1 ) * N + i + 1 ];
		return ( a * ( 1 - tx ) + b * tx ) * ( 1 - tz ) + ( c * ( 1 - tx ) + d * tx ) * tz;

	};

}

// Oblik uvale: obalna linija, visine terena, maske (plaža / litica) i mreža za hodanje.
import { createNoise2D, fbm } from './noise.js';

export const X0 = - 130, Z0 = - 110, SIZE = 260; // x ∈ [-130,130], z ∈ [-110,150]
export const GRID = 650; // ćelija terena = 0.4 m
export const N = GRID + 1;
export const CELL = SIZE / GRID;

// Obala (kopno je s +z strane). Treći broj = koliko je taj dio plaža (1) ili litica (0).
export const COAST = [
	[ - 140, - 60, 0 ], [ - 98, - 70, 0 ], [ - 64, - 84, 0 ], [ - 46, - 80, 0 ],
	[ - 40, - 64, 0 ], [ - 45, - 46, 0 ], [ - 43, - 27, 0 ], [ - 35, - 10, 0.25 ],
	[ - 25, 2, 0.9 ], [ - 12, 9, 1 ], [ 2, 11, 1 ], [ 16, 9, 1 ], [ 27, 2, 0.85 ],
	[ 35, - 9, 0.2 ], [ 41, - 27, 0 ], [ 44, - 46, 0 ], [ 40, - 64, 0 ],
	[ 46, - 80, 0 ], [ 66, - 88, 0 ], [ 100, - 76, 0 ], [ 140, - 68, 0 ]
];

const POLY = [ ...COAST, [ 140, - 400 ], [ - 140, - 400 ] ];

function inSea( x, z ) {

	let inside = false;
	for ( let i = 0, j = POLY.length - 1; i < POLY.length; j = i ++ ) {

		const [ xi, zi ] = POLY[ i ], [ xj, zj ] = POLY[ j ];
		if ( ( zi > z ) !== ( zj > z ) && x < ( xj - xi ) * ( z - zi ) / ( zj - zi ) + xi ) inside = ! inside;

	}

	return inside;

}

// udaljenost do obale (pozitivno na kopnu) i težina plaže; meki minimum da nema "šavova"
function shore( x, z ) {

	const K = 5;
	let best = Infinity;
	const ds = [], ws = [];
	for ( let i = 0; i < COAST.length - 1; i ++ ) {

		const [ ax, az, aw ] = COAST[ i ], [ bx, bz, bwt ] = COAST[ i + 1 ];
		const dx = bx - ax, dz = bz - az;
		const t = Math.max( 0, Math.min( 1, ( ( x - ax ) * dx + ( z - az ) * dz ) / ( dx * dx + dz * dz ) ) );
		const d = Math.hypot( ax + dx * t - x, az + dz * t - z );
		ds.push( d );
		ws.push( aw + ( bwt - aw ) * t );
		if ( d < best ) best = d;

	}

	let sum = 0, wsum = 0, bw = 0;
	for ( let i = 0; i < ds.length; i ++ ) {

		const e = Math.exp( - ( ds[ i ] - best ) / K );
		sum += e;
		bw += ws[ i ] * Math.exp( - ( ds[ i ] - best ) / 14 );
		wsum += Math.exp( - ( ds[ i ] - best ) / 14 );

	}

	// meki minimum je uvijek <= best; na samoj obali mora biti 0, pa ga ublažimo samo dalje od nje
	const soft = best - K * Math.log( sum );
	const d = best + ( soft - best ) * Math.min( 1, best / 25 );
	return { s: inSea( x, z ) ? - d : d, bw: bw / wsum };

}

const smooth = ( a, b, x ) => {

	const t = Math.max( 0, Math.min( 1, ( x - a ) / ( b - a ) ) );
	return t * t * ( 3 - 2 * t );

};

const lerp = ( a, b, t ) => a + ( b - a ) * t;

export function generateWorld() {

	const n1 = createNoise2D( 11 ), n2 = createNoise2D( 23 ), n3 = createNoise2D( 37 );
	const H = new Float32Array( N * N ); // visina
	const S = new Float32Array( N * N ); // udaljenost od obale
	const B = new Float32Array( N * N ); // težina plaže

	for ( let j = 0; j < N; j ++ ) for ( let i = 0; i < N; i ++ ) {

		const x = X0 + i * CELL, z = Z0 + j * CELL;
		const sh = shore( x, z );
		// razigrana obala: plaža blago, litice jače
		const wob = fbm( n1, x * 0.045, z * 0.045, 3 ) * ( 3.2 - sh.bw * 2.2 );
		const s = sh.s + wob;
		const bw = sh.bw;
		let h;
		if ( s < 0 ) {

			const d = - s;
			const beach = - ( 0.1 + d * 0.085 + d * d * 0.0032 );
			const cliff = - ( 1.6 + d * 0.55 );
			h = Math.max( lerp( cliff, beach, bw ), - 16 );
			// pješčani valovi i kamenje na dnu
			h += fbm( n2, x * 0.09, z * 0.09, 3 ) * 0.35 * smooth( 2, 12, d );

		} else {

			const sb = Math.min( s, 22 );
			const beach = 0.07 * sb + 0.0024 * sb * sb;
			const hill = smooth( 9, 70, s ) * ( 19 + fbm( n2, x * 0.012, z * 0.012, 3 ) * 9 );
			const cliff = 9.6 * smooth( - 0.5, 5.5, s ) + 0.06 * s + smooth( 14, 80, s ) * 12;
			h = lerp( cliff, beach + hill, bw );
			// brežuljci i grebeni unutra, sitna neravnina posvuda
			h += fbm( n3, x * 0.03, z * 0.03, 4 ) * 3.2 * smooth( 6, 30, s );
			h += fbm( n1, x * 0.22, z * 0.22, 3 ) * 0.22 * smooth( 2, 8, s );

		}

		// rubovi svijeta: brda straga i sa strane zatvaraju pogled
		const edge = Math.max( smooth( 95, 135, Math.abs( x ) ), smooth( 115, 150, z ) );
		if ( s > 0 ) h += edge * 18;

		const k = j * N + i;
		H[ k ] = h;
		S[ k ] = s;
		B[ k ] = bw;

	}

	// trava: gdje je kopno, nije strmo, nije plaža, s mrljama šuma
	const G = new Float32Array( N * N );
	const n4 = createNoise2D( 51 );
	for ( let j = 1; j < N - 1; j ++ ) for ( let i = 1; i < N - 1; i ++ ) {

		const k = j * N + i;
		const x = X0 + i * CELL, z = Z0 + j * CELL;
		const gx = ( H[ k + 1 ] - H[ k - 1 ] ) / ( 2 * CELL ), gz = ( H[ k + N ] - H[ k - N ] ) / ( 2 * CELL );
		const slope = Math.hypot( gx, gz );
		const beach = B[ k ] * ( 1 - smooth( 9.5, 14, S[ k ] ) );
		const land = smooth( 1.5, 4, S[ k ] ) * ( 1 - beach );
		const patch = smooth( - 0.2, 0.25, fbm( n4, x * 0.035, z * 0.035, 3 ) + fbm( n2, x * 0.12, z * 0.12, 2 ) * 0.3 );
		G[ k ] = land * patch * smooth( 0.75, 0.45, slope );

	}

	return { H, S, B, G };

}

export function makeSampler( A ) {

	return ( x, z ) => {

		const fx = Math.max( 0, Math.min( GRID - 1e-4, ( x - X0 ) / CELL ) );
		const fz = Math.max( 0, Math.min( GRID - 1e-4, ( z - Z0 ) / CELL ) );
		const i = Math.floor( fx ), j = Math.floor( fz ), tx = fx - i, tz = fz - j;
		const k = j * N + i;
		const a = A[ k ] + ( A[ k + 1 ] - A[ k ] ) * tx;
		const b = A[ k + N ] + ( A[ k + N + 1 ] - A[ k + N ] ) * tx;
		return a + ( b - a ) * tz;

	};

}

// Mreža visina za hodanje (teren + vrhovi stijena, mola, bačvi…), 0.25 m
export const WCELL = 0.25;
export const WN = Math.round( SIZE / WCELL ) + 1;

export class WalkMap {

	constructor( heightAt ) {

		this.h = new Float32Array( WN * WN );
		for ( let j = 0; j < WN; j ++ ) for ( let i = 0; i < WN; i ++ ) this.h[ j * WN + i ] = heightAt( X0 + i * WCELL, Z0 + j * WCELL );

	}

	// upiši trokute (svjetske koordinate) – visina ćelije postaje max
	addTriangles( pos, count ) {

		const h = this.h;
		for ( let t = 0; t < count; t ++ ) {

			const o = t * 9;
			const ax = pos[ o ], ay = pos[ o + 1 ], az = pos[ o + 2 ];
			const bx = pos[ o + 3 ], by = pos[ o + 4 ], bz = pos[ o + 5 ];
			const cx = pos[ o + 6 ], cy = pos[ o + 7 ], cz = pos[ o + 8 ];
			const i0 = Math.max( 0, Math.floor( ( Math.min( ax, bx, cx ) - X0 ) / WCELL ) );
			const i1 = Math.min( WN - 1, Math.ceil( ( Math.max( ax, bx, cx ) - X0 ) / WCELL ) );
			const j0 = Math.max( 0, Math.floor( ( Math.min( az, bz, cz ) - Z0 ) / WCELL ) );
			const j1 = Math.min( WN - 1, Math.ceil( ( Math.max( az, bz, cz ) - Z0 ) / WCELL ) );
			const d = ( bz - cz ) * ( ax - cx ) + ( cx - bx ) * ( az - cz );
			if ( Math.abs( d ) < 1e-9 ) {

				// okomit trokut: označi najvišu točku u ćelijama koje dodiruje
				const top = Math.max( ay, by, cy );
				for ( let j = j0; j <= j1; j ++ ) for ( let i = i0; i <= i1; i ++ ) {

					const k = j * WN + i;
					if ( top > h[ k ] ) h[ k ] = top;

				}

				continue;

			}

			for ( let j = j0; j <= j1; j ++ ) for ( let i = i0; i <= i1; i ++ ) {

				const x = X0 + i * WCELL, z = Z0 + j * WCELL;
				const l1 = ( ( bz - cz ) * ( x - cx ) + ( cx - bx ) * ( z - cz ) ) / d;
				const l2 = ( ( cz - az ) * ( x - cx ) + ( ax - cx ) * ( z - cz ) ) / d;
				const l3 = 1 - l1 - l2;
				if ( l1 < - 0.02 || l2 < - 0.02 || l3 < - 0.02 ) continue;
				const y = l1 * ay + l2 * by + l3 * cy;
				const k = j * WN + i;
				if ( y > h[ k ] ) h[ k ] = y;

			}

			// sitni trokuti manji od ćelije: upiši i same vrhove
			for ( let v = 0; v < 3; v ++ ) {

				const i = Math.round( ( pos[ o + v * 3 ] - X0 ) / WCELL ), j = Math.round( ( pos[ o + v * 3 + 2 ] - Z0 ) / WCELL );
				if ( i < 0 || j < 0 || i >= WN || j >= WN ) continue;
				const k = j * WN + i;
				if ( pos[ o + v * 3 + 1 ] > h[ k ] ) h[ k ] = pos[ o + v * 3 + 1 ];

			}

		}

	}

	// stup (deblo, stup mola) koji se ne može prijeći
	addColumn( x, z, r, top ) {

		const i0 = Math.floor( ( x - r - X0 ) / WCELL ), i1 = Math.ceil( ( x + r - X0 ) / WCELL );
		const j0 = Math.floor( ( z - r - Z0 ) / WCELL ), j1 = Math.ceil( ( z + r - Z0 ) / WCELL );
		for ( let j = Math.max( 0, j0 ); j <= Math.min( WN - 1, j1 ); j ++ ) for ( let i = Math.max( 0, i0 ); i <= Math.min( WN - 1, i1 ); i ++ ) {

			const px = X0 + i * WCELL - x, pz = Z0 + j * WCELL - z;
			if ( px * px + pz * pz <= r * r ) this.h[ j * WN + i ] = Math.max( this.h[ j * WN + i ], top );

		}

	}

	at( x, z ) {

		const fx = Math.max( 0, Math.min( WN - 1.001, ( x - X0 ) / WCELL ) );
		const fz = Math.max( 0, Math.min( WN - 1.001, ( z - Z0 ) / WCELL ) );
		const i = Math.floor( fx ), j = Math.floor( fz ), tx = fx - i, tz = fz - j;
		const h = this.h, k = j * WN + i;
		const a = h[ k ] + ( h[ k + 1 ] - h[ k ] ) * tx;
		const b = h[ k + WN ] + ( h[ k + WN + 1 ] - h[ k + WN ] ) * tx;
		return a + ( b - a ) * tz;

	}

	// najviša točka unutar kruga oko igrača (da se ne provuče kroz uske pukotine)
	footprint( x, z, r = 0.28 ) {

		let m = this.at( x, z );
		for ( let a = 0; a < 6; a ++ ) m = Math.max( m, this.at( x + Math.cos( a * 1.047 ) * r, z + Math.sin( a * 1.047 ) * r ) );
		return m;

	}

}

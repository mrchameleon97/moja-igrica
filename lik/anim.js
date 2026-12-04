// Mocap animacije (Bandai Namco Research Motiondataset, CC BY-NC 4.0), prenesene na MPFB kostur skriptom.
// anim.bin: po klipu kvaternioni kostiju (int16) pa položaj korijena (int16, 0,1 mm u jedinicama modela).
import * as THREE from 'three/webgpu';

export async function loadAnims( base ) {

	const [ info, buf ] = await Promise.all( [ fetch( base + '.json' ).then( r => r.json() ), fetch( base + '.bin' ).then( r => r.arrayBuffer() ) ] );
	const B = info.bones.length, clips = {};
	for ( const c of info.clips ) {

		const n = c.frames;
		const q = new Int16Array( buf, c.offset, n * B * 4 );
		const p = new Int16Array( buf, c.offset + n * B * 8, n * 3 );
		const m = c.loop ? n + 1 : n; // petlja: na kraj ide prvi kadar, da se zadnji glatko pretopi u njega
		const times = new Float32Array( m );
		for ( let i = 0; i < m; i ++ ) times[ i ] = i / info.fps;
		const tracks = [];
		for ( let b = 0; b < B; b ++ ) {

			const v = new Float32Array( m * 4 );
			for ( let i = 0; i < m; i ++ ) {

				const k = ( ( i % n ) * B + b ) * 4;
				const x = q[ k ], y = q[ k + 1 ], z = q[ k + 2 ], w = q[ k + 3 ];
				const l = Math.hypot( x, y, z, w ) || 1;
				v[ i * 4 ] = x / l; v[ i * 4 + 1 ] = y / l; v[ i * 4 + 2 ] = z / l; v[ i * 4 + 3 ] = w / l;

			}

			tracks.push( new THREE.QuaternionKeyframeTrack( info.bones[ b ].replace( /\./g, '' ) + '.quaternion', times, v ) );

		}

		const pv = new Float32Array( m * 3 );
		for ( let i = 0; i < m * 3; i ++ ) pv[ i ] = p[ i % ( n * 3 ) ] / 10000;
		tracks.push( new THREE.VectorKeyframeTrack( 'root.position', times, pv ) );
		const clip = new THREE.AnimationClip( c.name, ( m - 1 ) / info.fps, tracks );
		clip.userData = c;
		clips[ c.name ] = clip;

	}

	return clips;

}

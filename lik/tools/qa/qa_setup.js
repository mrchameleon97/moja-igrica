module.exports.setup = function setup() {

	const L = window.__lik, T = L.THREE;
	const body = L.meshes.Human;
	const g = body.geometry, pos = g.attributes.position, nor = g.attributes.normal;
	const si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
	const bonesArr = body.skeleton.bones;
	// skupina vrha po najjačoj kosti
	const grp = n => /toe|foot/.test( n ) ? 'foot' : /finger|metacarpal|wrist/.test( n ) ? 'hand' : /lowerarm/.test( n ) ? 'farm'
		: /upperarm|shoulder/.test( n ) ? 'uarm' : /upperleg/.test( n ) ? 'thigh' : /lowerleg/.test( n ) ? 'shin'
			: /breast/.test( n ) ? 'breast' : /spine|pelvis|root|clavicle/.test( n ) ? 'torso' : /neck|head|jaw|eye|tongue|teeth|lip|nose|cheek|brow|ear|oris|temporalis|levator|risorius|special|orbicularis/.test( n ) ? 'head' : 'other';
	const G = {};
	const N = pos.count;
	const vg = new Array( N );
	for ( let i = 0; i < N; i ++ ) {

		let bw = - 1, bi = 0;
		for ( let k = 0; k < 4; k ++ ) { const w = sw.getComponent( i, k ); if ( w > bw ) { bw = w; bi = si.getComponent( i, k ); } }
		const nm = bonesArr[ bi ].name, side = /L$/.test( nm ) ? 'L' : /R$/.test( nm ) ? 'R' : '';
		const gg = grp( nm ) + side;
		vg[ i ] = gg; ( G[ gg ] = G[ gg ] || [] ).push( i );

	}

	// spoji vrhove na istom mjestu (šavovi UV-a) – za svaku skupinu uzmi podskup
	const pick = ( names, step ) => { const a = []; for ( const n of names ) for ( let j = 0; j < ( G[ n ] || [] ).length; j += step ) a.push( G[ n ][ j ] ); return a; };
	const S = {
		footL: pick( [ 'footL' ], 1 ), footR: pick( [ 'footR' ], 1 ),
		handL: pick( [ 'handL' ], 1 ), handR: pick( [ 'handR' ], 1 ), farmL: pick( [ 'farmL' ], 1 ), farmR: pick( [ 'farmR' ], 1 ),
		armL: pick( [ 'uarmL' ], 1 ), armR: pick( [ 'uarmR' ], 1 ),
		thighL: pick( [ 'thighL' ], 1 ), thighR: pick( [ 'thighR' ], 1 ),
		torso: pick( [ 'torso', 'breastL', 'breastR' ], 1 ),
		shinL: pick( [ 'shinL' ], 1 ), shinR: pick( [ 'shinR' ], 1 ),
		head: pick( [ 'head' ], 1 ),
	};
	const all = new Set(); for ( const a of Object.values( S ) ) for ( const i of a ) all.add( i );
	const idx = Int32Array.from( all );
	const P = new Float32Array( N * 3 ), Nn = new Float32Array( N * 3 );
	const M = new T.Matrix4(), tmp = new T.Matrix4(), v = new T.Vector3(), n = new T.Vector3(), nm3 = new T.Matrix3();
	const boneM = bonesArr.map( () => new T.Matrix4() );
	function skin() {

		L.root.updateMatrixWorld( true );
		body.skeleton.update();
		const bm = body.skeleton.boneMatrices;
		const W = body.matrixWorld, bind = body.bindMatrix, bindI = body.bindMatrixInverse;
		for ( let b = 0; b < bonesArr.length; b ++ ) boneM[ b ].fromArray( bm, b * 16 );
		for ( const i of idx ) {

			M.set( 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0 );
			for ( let k = 0; k < 4; k ++ ) {

				const w = sw.getComponent( i, k ); if ( w === 0 ) continue;
				const e = boneM[ si.getComponent( i, k ) ].elements, me = M.elements;
				for ( let j = 0; j < 16; j ++ ) me[ j ] += e[ j ] * w;

			}

			tmp.multiplyMatrices( bindI, M ).multiply( bind ).premultiply( W );
			v.fromBufferAttribute( pos, i ).applyMatrix4( tmp );
			n.fromBufferAttribute( nor, i ).applyMatrix3( nm3.getNormalMatrix( tmp ) ).normalize();
			P[ i * 3 ] = v.x; P[ i * 3 + 1 ] = v.y; P[ i * 3 + 2 ] = v.z;
			Nn[ i * 3 ] = n.x; Nn[ i * 3 + 1 ] = n.y; Nn[ i * 3 + 2 ] = n.z;

		}

	}

	// prodiranje skupine A u skupinu B: najbliži vrh iz B (mreža 2 cm), predznak po normali iz B
	function pen( A, B ) {

		const cell = 0.02, H = new Map();
		for ( const j of B ) { const k = Math.floor( P[ j * 3 ] / cell ) + ',' + Math.floor( P[ j * 3 + 1 ] / cell ) + ',' + Math.floor( P[ j * 3 + 2 ] / cell ); let a = H.get( k ); if ( ! a ) H.set( k, a = [] ); a.push( j ); }
		let worst = 1, wi = - 1, cnt = 0;
		for ( const i of A ) {

			const x = P[ i * 3 ], y = P[ i * 3 + 1 ], z = P[ i * 3 + 2 ];
			const cx = Math.floor( x / cell ), cy = Math.floor( y / cell ), cz = Math.floor( z / cell );
			let bd = 1e9, bj = - 1;
			for ( let a = - 1; a <= 1; a ++ ) for ( let b = - 1; b <= 1; b ++ ) for ( let c = - 1; c <= 1; c ++ ) {

				const l = H.get( ( cx + a ) + ',' + ( cy + b ) + ',' + ( cz + c ) ); if ( ! l ) continue;
				for ( const j of l ) { const d = ( x - P[ j * 3 ] ) ** 2 + ( y - P[ j * 3 + 1 ] ) ** 2 + ( z - P[ j * 3 + 2 ] ) ** 2; if ( d < bd ) { bd = d; bj = j; } }

			}

			if ( bj < 0 ) continue;
			const s = ( x - P[ bj * 3 ] ) * Nn[ bj * 3 ] + ( y - P[ bj * 3 + 1 ] ) * Nn[ bj * 3 + 1 ] + ( z - P[ bj * 3 + 2 ] ) * Nn[ bj * 3 + 2 ];
			// vrijedi samo kad je vrh (skoro) ispod najbližeg vrha površine, ne bočno od njega
			const tg = Math.sqrt( Math.max( 0, bd - s * s ) );
			if ( tg > 0.008 || s > 0 ) continue;
			if ( s < - 0.002 ) cnt ++;
			if ( s < worst ) { worst = s; wi = i; }

		}

		return [ worst, cnt, wi ];

	}

	const KB = [ 'root', 'spine05', 'spine03', 'spine01', 'neck01', 'head', 'clavicleL', 'upperarm01L', 'lowerarm01L', 'wristL', 'finger3-1L', 'clavicleR', 'upperarm01R', 'lowerarm01R', 'wristR', 'finger3-1R',
		'upperleg01L', 'lowerleg01L', 'footL', 'toe3-1L', 'upperleg01R', 'lowerleg01R', 'footR', 'toe3-1R' ];
	const qPrev = {};
	window.__qa = { S, P, Nn, skin, pen, KB, qPrev };

};

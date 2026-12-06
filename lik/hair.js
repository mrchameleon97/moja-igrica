// Kosa iz pramenova: iz postojeće frizure (hair cards) generira tisuće pojedinačnih vlasi.
// Svaka "kartica" kose ima UV prostor u kojem v ide od korijena (manji v) do vrha; za nasumični u
// pratimo v kroz trokute kartice i dobivamo krivulju vlasi na površini kartice, pa je razmaknemo
// po normali (volumen), grupiramo u pramenove i malo zakovrčamo. Vlasi su trake okrenute prema
// kameri (u vertex shaderu), široke najmanje ~1 piksel uz prozirnost proporcionalnu stvarnoj debljini;
// sjenčanje je Kajiya-Kay (dva anizotropna odsjaja: bijeli i obojeni pomaknuti prema korijenu).
import * as THREE from 'three/webgpu';
import {
	Fn, attribute, vec3, vec4, float, uniform, positionLocal, modelWorldMatrixInverse, modelWorldMatrix, modelViewMatrix, cameraPosition,
	positionWorld, normalize, cross, dot, max, sqrt, pow, mix, smoothstep, clamp, varying, abs, sin, fract, screenCoordinate, frameId, If, Discard
} from 'three/tsl';

export function buildHair( src, { count = 16000, seg = 10, light, colors } ) {

	const g = src.geometry;
	const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, I = g.index;
	const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
	const nV = P.count;
	// pozicije su kvantizirane (meshopt): koliko lokalnih jedinica čini 1 m u svijetu
	src.updateMatrixWorld( true );
	const wa = new THREE.Vector3(), wb = new THREE.Vector3();
	let ia = 0, ib = 0, far = 0;
	for ( let i = 0; i < nV; i += 7 ) { const d = Math.abs( P.getY( i ) - P.getY( 0 ) ); if ( d > far ) { far = d; ib = i; } }
	src.getVertexPosition( ia, wa ).applyMatrix4( src.matrixWorld ); src.getVertexPosition( ib, wb ).applyMatrix4( src.matrixWorld );
	const unit = new THREE.Vector3( P.getX( ia ) - P.getX( ib ), P.getY( ia ) - P.getY( ib ), P.getZ( ia ) - P.getZ( ib ) ).length() / wa.distanceTo( wb );

	// --- komponente (kartice), vrhovi spojeni i po istoj poziciji
	const par = new Int32Array( nV ).map( ( _, i ) => i );
	const find = i => { while ( par[ i ] !== i ) { par[ i ] = par[ par[ i ] ]; i = par[ i ]; } return i; };
	for ( let t = 0; t < I.count; t += 3 ) {

		const a = find( I.getX( t ) );
		par[ find( I.getX( t + 1 ) ) ] = a;
		par[ find( I.getX( t + 2 ) ) ] = a;

	}

	const comps = new Map();
	for ( let t = 0; t < I.count; t += 3 ) {

		const r = find( I.getX( t ) );
		if ( ! comps.has( r ) ) comps.set( r, [] );
		comps.get( r ).push( t / 3 );

	}

	const pos = i => new THREE.Vector3( P.getX( i ), P.getY( i ), P.getZ( i ) );
	const uvv = i => [ U.getX( i ), U.getY( i ) ];
	const cards = [];
	let totalArea = 0;
	for ( const tris of comps.values() ) {

		let u0 = 9, u1 = - 9, v0 = 9, v1 = - 9, area = 0;
		for ( const t of tris ) {

			const [ a, b, c ] = [ I.getX( t * 3 ), I.getX( t * 3 + 1 ), I.getX( t * 3 + 2 ) ];
			for ( const i of [ a, b, c ] ) { const [ u, v ] = uvv( i ); u0 = Math.min( u0, u ); u1 = Math.max( u1, u ); v0 = Math.min( v0, v ); v1 = Math.max( v1, v ); }
			area += pos( b ).sub( pos( a ) ).cross( pos( c ).sub( pos( a ) ) ).length() / 2;

		}

		// mreža trokuta u UV prostoru radi brzog traženja
		const G = 24, grid = Array.from( { length: G * G }, () => [] );
		const du = ( u1 - u0 ) || 1, dv = ( v1 - v0 ) || 1;
		for ( const t of tris ) {

			let a0 = 9, a1 = - 9, b0 = 9, b1 = - 9;
			for ( let k = 0; k < 3; k ++ ) { const [ u, v ] = uvv( I.getX( t * 3 + k ) ); a0 = Math.min( a0, u ); a1 = Math.max( a1, u ); b0 = Math.min( b0, v ); b1 = Math.max( b1, v ); }
			const gx0 = Math.max( 0, Math.floor( ( a0 - u0 ) / du * G ) ), gx1 = Math.min( G - 1, Math.floor( ( a1 - u0 ) / du * G ) );
			const gy0 = Math.max( 0, Math.floor( ( b0 - v0 ) / dv * G ) ), gy1 = Math.min( G - 1, Math.floor( ( b1 - v0 ) / dv * G ) );
			for ( let y = gy0; y <= gy1; y ++ ) for ( let x = gx0; x <= gx1; x ++ ) grid[ y * G + x ].push( t );

		}

		cards.push( { tris, u0, u1, v0, v1, area, grid, G, du, dv } );
		totalArea += area;

	}

	// točka (u,v) -> trokut + baricentrične koordinate
	function locate( card, u, v ) {

		const gx = Math.floor( ( u - card.u0 ) / card.du * card.G ), gy = Math.floor( ( v - card.v0 ) / card.dv * card.G );
		if ( gx < 0 || gy < 0 || gx >= card.G || gy >= card.G ) return null;
		for ( const t of card.grid[ gy * card.G + gx ] ) {

			const a = I.getX( t * 3 ), b = I.getX( t * 3 + 1 ), c = I.getX( t * 3 + 2 );
			const [ ax, ay ] = uvv( a ), [ bx, by ] = uvv( b ), [ cx, cy ] = uvv( c );
			const d = ( by - cy ) * ( ax - cx ) + ( cx - bx ) * ( ay - cy );
			if ( Math.abs( d ) < 1e-12 ) continue;
			const w0 = ( ( by - cy ) * ( u - cx ) + ( cx - bx ) * ( v - cy ) ) / d;
			const w1 = ( ( cy - ay ) * ( u - cx ) + ( ax - cx ) * ( v - cy ) ) / d;
			const w2 = 1 - w0 - w1;
			if ( w0 >= - 1e-4 && w1 >= - 1e-4 && w2 >= - 1e-4 ) return { a, b, c, w0, w1, w2 };

		}

		return null;

	}

	// smjer rasta kose u UV prostoru, po kartici:
	//  - uske uspravne trake (pramenovi, rep): od manjeg v (korijen) prema većem
	//  - uske vodoravne trake (šiške, pramenovi uz lice): po u, korijen na višem kraju
	//  - široke plohe (tjeme): radijalno prema točki gdje se kosa skuplja (gumica repa) ili od razdjeljka prema dolje
	const tie = new THREE.Vector3();
	let nTie = 0;
	for ( const c of cards ) {

		const w = c.u1 - c.u0, h = c.v1 - c.v0;
		c.kind = h > 1.8 * w ? 'v' : w > 1.8 * h ? 'u' : 'radial';
		c.step = Math.max( w, h ) / 90;
		if ( c.kind === 'v' ) for ( const t of c.tris ) for ( let k = 0; k < 3; k ++ ) {

			const i = I.getX( t * 3 + k );
			if ( U.getY( i ) < c.v0 + h * 0.03 ) { tie.add( pos( i ) ); nTie ++; }

		}

	}

	if ( nTie ) tie.divideScalar( nTie );
	const radial = cards.filter( c => c.kind === 'radial' );
	const headC = new THREE.Vector3();
	{

		let k = 0;
		for ( const c of ( radial.length ? radial : cards ) ) for ( const t of c.tris ) { headC.add( pos( I.getX( t * 3 ) ) ); k ++; }
		headC.divideScalar( k );

	}

	for ( const c of cards ) {

		if ( c.kind === 'radial' ) {

			// točka konvergencije: vrh kartice najbliži gumici (ili, bez repa, najviši vrh = razdjeljak, pa kosa ide od njega)
			let best = - 1, bd = Infinity;
			for ( const t of c.tris ) for ( let k = 0; k < 3; k ++ ) {

				const i = I.getX( t * 3 + k );
				const d = nTie ? pos( i ).distanceToSquared( tie ) : - P.getY( i );
				if ( d < bd ) { bd = d; best = i; }

			}

			c.C = uvv( best );
			c.toward = nTie > 0; // prema gumici; inače od razdjeljka

		} else if ( c.kind === 'u' ) {

			let ya = 0, yb = 0;
			for ( const t of c.tris ) for ( let k = 0; k < 3; k ++ ) {

				const i = I.getX( t * 3 + k );
				const f = ( U.getX( i ) - c.u0 ) / ( c.u1 - c.u0 );
				if ( f < 0.1 ) ya = Math.max( ya, P.getY( i ) ); else if ( f > 0.9 ) yb = Math.max( yb, P.getY( i ) );

			}

			c.dirU = ya >= yb ? 1 : - 1;

		}

	}

	function flow( c, u, v ) {

		if ( c.kind === 'v' ) return [ 0, 1 ];
		if ( c.kind === 'u' ) return [ c.dirU, 0 ];
		const dx = c.C[ 0 ] - u, dy = c.C[ 1 ] - v, l = Math.hypot( dx, dy ) || 1;
		return c.toward ? [ dx / l, dy / l ] : [ - dx / l, - dy / l ];

	}

	function trace( c, u, v ) {

		// natrag do korijena, pa naprijed do kraja
		for ( let k = 0; k < 400; k ++ ) {

			const [ fx, fy ] = flow( c, u, v );
			if ( ! locate( c, u - fx * c.step, v - fy * c.step ) ) break;
			u -= fx * c.step; v -= fy * c.step;

		}

		const hits = [];
		for ( let k = 0; k < 400; k ++ ) {

			const h = locate( c, u, v );
			if ( ! h ) break;
			hits.push( h );
			if ( c.kind === 'radial' && c.toward && Math.hypot( c.C[ 0 ] - u, c.C[ 1 ] - v ) < c.step * 1.5 ) break;
			const [ fx, fy ] = flow( c, u, v );
			u += fx * c.step; v += fy * c.step;

		}

		return hits;

	}

	function sampleUV( c ) {

		for ( let k = 0; k < 40; k ++ ) {

			const u = c.u0 + rnd() * ( c.u1 - c.u0 ), v = c.v0 + rnd() * ( c.v1 - c.v0 );
			if ( locate( c, u, v ) ) return [ u, v ];

		}

		return null;

	}

	const rnd = mulberry( 7 );
	const gauss = () => ( rnd() + rnd() + rnd() - 1.5 ) * 0.8;
	const S = seg + 1;
	const strands = [];
	for ( const card of cards ) {

		const n = Math.round( count * card.area / totalArea * ( card.kind === 'radial' ? 1.4 : 1 ) );
		// pramenovi: vlasi se skupljaju oko nekoliko središta po kartici
		const nClump = Math.max( 3, Math.round( n / 60 ) );
		const clumps = [];
		for ( let k = 0; k < nClump; k ++ ) { const q = sampleUV( card ); if ( q ) clumps.push( q ); }
		if ( ! clumps.length ) continue;
		const sp = Math.max( card.u1 - card.u0, card.v1 - card.v0 ) * 0.035;
		for ( let s = 0; s < n; s ++ ) {

			const loose = rnd() < 0.45;
			const cl = clumps[ Math.floor( rnd() * clumps.length ) ];
			const q = loose ? sampleUV( card ) : [ cl[ 0 ] + gauss() * sp, cl[ 1 ] + gauss() * sp ];
			if ( ! q || ! locate( card, q[ 0 ], q[ 1 ] ) ) continue;
			const best = trace( card, q[ 0 ], q[ 1 ] );
			if ( best.length < 6 ) continue;
			// ne idu sve vlasi do kraja kartice (osim prema gumici)
			const len = best.length * ( card.kind === 'radial' ? 1 : 1 - Math.pow( rnd(), 2 ) * 0.4 );
			const layer = rnd(); // 0 unutra, 1 vani
			let side = rnd() < 0.5 ? - 1 : 1;
			const onHead = card.kind === 'radial';
			if ( onHead ) {

				// tjeme: vlasi samo prema van (normala okrenuta od središta glave)
				const h = best[ Math.floor( best.length / 2 ) ];
				const nrm = new THREE.Vector3( N.getX( h.a ), N.getY( h.a ), N.getZ( h.a ) );
				side = nrm.dot( pos( h.a ).sub( headC ) ) > 0 ? 1 : - 1;

			}

			strands.push( { best, len, layer, side, loose, cap: onHead, phase: rnd() * 6.28, freq: 6 + rnd() * 10, amp: onHead ? 0.15 : 0.4 + rnd() * 0.8, r: rnd() } );

		}

	}

	// --- geometrija: S točaka po vlasi, svaka točka 2 vrha (traka)
	const nS = strands.length, nVerts = nS * S * 2;
	const aPos = new Float32Array( nVerts * 3 ), aDir = new Float32Array( nVerts * 3 ), aNrm = new Float32Array( nVerts * 3 );
	const aInfo = new Float32Array( nVerts * 4 ); // t (0 korijen..1 vrh), strana, sloj, slučajni
	const aLen = new Float32Array( nVerts );
	const aSI = new Uint16Array( nVerts * 4 ), aSW = new Float32Array( nVerts * 4 );
	const idx = new Uint32Array( nS * seg * 6 );
	const p = new THREE.Vector3(), nn = new THREE.Vector3(), tmp = new THREE.Vector3(), side = new THREE.Vector3();
	const pts = Array.from( { length: S }, () => new THREE.Vector3() ), nrms = Array.from( { length: S }, () => new THREE.Vector3() ), near = new Int32Array( S );
	let vi = 0, ii = 0;
	for ( const st of strands ) {

		for ( let k = 0; k < S; k ++ ) {

			const f = k / seg * ( st.len - 1 );
			const h = st.best[ Math.min( st.best.length - 1, Math.round( f ) ) ];
			p.set( 0, 0, 0 ); nn.set( 0, 0, 0 );
			for ( const [ i, w ] of [ [ h.a, h.w0 ], [ h.b, h.w1 ], [ h.c, h.w2 ] ] ) {

				p.addScaledVector( tmp.set( P.getX( i ), P.getY( i ), P.getZ( i ) ), w );
				nn.addScaledVector( tmp.set( N.getX( i ), N.getY( i ), N.getZ( i ) ), w );

			}

			pts[ k ].copy( p ); nrms[ k ].copy( nn.normalize() );
			near[ k ] = h.w0 > h.w1 ? ( h.w0 > h.w2 ? h.a : h.c ) : ( h.w1 > h.w2 ? h.b : h.c );

		}

		// razmak po normali (volumen), kovrče i razilaženje prema vrhu
		for ( let k = 0; k < S; k ++ ) {

			const t = k / seg;
			const dir = tmp.copy( pts[ Math.min( seg, k + 1 ) ] ).sub( pts[ Math.max( 0, k - 1 ) ] ).normalize();
			side.copy( dir ).cross( nrms[ k ] ).normalize();
			const spread = ( 0.0015 + t * t * 0.006 ) * unit;
			const wave = Math.sin( t * st.freq + st.phase ) * st.amp * t;
			pts[ k ].addScaledVector( nrms[ k ], ( st.layer * 0.007 * st.side + ( st.layer - 0.5 ) * 0.002 ) * unit * ( 0.4 + t ) );
			pts[ k ].addScaledVector( side, wave * spread + ( st.loose ? ( st.r - 0.5 ) * spread * 2 : 0 ) );

		}

		const base = vi;
		let slen = 0;
		for ( let k = 1; k < S; k ++ ) slen += pts[ k ].distanceTo( pts[ k - 1 ] );
		slen /= unit;
		for ( let k = 0; k < S; k ++ ) {

			const t = k / seg;
			const dir = tmp.copy( pts[ Math.min( seg, k + 1 ) ] ).sub( pts[ Math.max( 0, k - 1 ) ] ).normalize();
			for ( let sd = 0; sd < 2; sd ++ ) {

				aPos.set( [ pts[ k ].x, pts[ k ].y, pts[ k ].z ], vi * 3 );
				aDir.set( [ dir.x, dir.y, dir.z ], vi * 3 );
				aNrm.set( [ nrms[ k ].x * st.side, nrms[ k ].y * st.side, nrms[ k ].z * st.side ], vi * 3 );
				aLen[ vi ] = slen;
				aInfo.set( [ t, ( sd * 2 - 1 ) * ( st.cap ? 1 : 2 ), st.layer, st.r ], vi * 4 );
				for ( let c = 0; c < 4; c ++ ) { aSI[ vi * 4 + c ] = SI.getComponent( near[ k ], c ); aSW[ vi * 4 + c ] = SW.getComponent( near[ k ], c ); }
				vi ++;

			}

		}

		for ( let k = 0; k < seg; k ++ ) {

			const a = base + k * 2;
			idx.set( [ a, a + 1, a + 2, a + 1, a + 3, a + 2 ], ii );
			ii += 6;

		}

	}

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.BufferAttribute( aPos, 3 ) );
	geo.setAttribute( 'aDir', new THREE.BufferAttribute( aDir, 3 ) );
	geo.setAttribute( 'aNrm', new THREE.BufferAttribute( aNrm, 3 ) );
	geo.setAttribute( 'aInfo', new THREE.BufferAttribute( aInfo, 4 ) );
	geo.setAttribute( 'aLen', new THREE.BufferAttribute( aLen, 1 ) );
	geo.setAttribute( 'skinIndex', new THREE.BufferAttribute( aSI, 4 ) );
	geo.setAttribute( 'skinWeight', new THREE.BufferAttribute( aSW, 4 ) );
	geo.setIndex( new THREE.BufferAttribute( idx, 1 ) );

	// --- materijal
	const DITHER = uniform( 1 );
	const PXMIN = uniform( 0.9 );
	const pxScale = uniform( 0.001 ); // veličina piksela po metru udaljenosti
	const info = attribute( 'aInfo', 'vec4' );
	const tNode = info.x, sideNode = info.y.sign(), layerNode = info.z, rNode = info.w, rootFade = mix( float( 0.12 ), float( 0.2 ), abs( info.y ).sub( 1 ) );
	const mat = new THREE.MeshBasicNodeMaterial( { side: THREE.DoubleSide } );
	mat.fog = false;
	const cover = varying( float( 1 ), 'vCover' );
	mat.positionNode = Fn( () => {

		const pl = positionLocal;
		const camL = modelWorldMatrixInverse.mul( vec4( cameraPosition, 1 ) ).xyz;
		const dir = normalize( attribute( 'aDir', 'vec3' ) );
		const w = normalize( cross( dir, camL.sub( pl ) ) );
		const viewZ = modelViewMatrix.mul( vec4( pl, 1 ) ).z.negate();
		// stvarna debljina ~0,07 mm (nekoliko vlasi u jednoj traci: ~0,25 mm), suženje prema vrhu
		const real = mix( float( 0.0007 ), float( 0.0002 ), tNode.pow( 2 ) ); // u metrima (prostor nakon kostiju)
		const px = viewZ.mul( pxScale ).mul( PXMIN );
		const width = max( real, px );
		cover.assign( max( real.div( width ), 0.45 ) ); // iz daljine vlasi gušće (više ih se preklapa u pikselu)
		return pl.add( w.mul( width.mul( 0.5 ) ).mul( sideNode ) );

	} )();

	// boja: tamnija u korijenu, svjetlija po duljini, varijacija po vlasi (zadano plava)
	const HC = colors || { root: [ 0.34, 0.2, 0.08 ], mid: [ 0.5, 0.33, 0.14 ], tip: [ 0.66, 0.48, 0.25 ] };
	const rootC = vec3( ...HC.root ), midC = vec3( ...HC.mid ), tipC = vec3( ...HC.tip );
	const dRoot = tNode.mul( attribute( 'aLen', 'float' ) ); // udaljenost od korijena u metrima
	const base = mix( mix( rootC, midC, smoothstep( 0.0, 0.05, dRoot ) ), tipC, smoothstep( 0.15, 0.5, dRoot ) ).mul( mix( 0.7, 1.25, rNode ) );

	const keyDir = uniform( new THREE.Vector3( 0.5, 0.7, 0.5 ).normalize() ), keyCol = uniform( new THREE.Color( 1, 0.94, 0.88 ).multiplyScalar( 3 ) );
	const rimDir = uniform( new THREE.Vector3( - 0.5, 0.5, - 0.6 ).normalize() ), rimCol = uniform( new THREE.Color( 0.8, 0.88, 1 ).multiplyScalar( 2.4 ) );
	const ambient = uniform( new THREE.Color( 0.3, 0.27, 0.24 ) );

	mat.colorNode = Fn( () => {

		const T = normalize( modelWorldMatrix.mul( vec4( attribute( 'aDir', 'vec3' ), 0 ) ).xyz );
		const Nn = normalize( modelWorldMatrix.mul( vec4( attribute( 'aNrm', 'vec3' ), 0 ) ).xyz );
		const V = normalize( cameraPosition.sub( positionWorld ) );
		// samosjenčanje: unutarnji slojevi i korijen tamniji
		const occl = mix( 0.22, 1.0, layerNode.pow( 0.7 ) ).mul( mix( 0.55, 1.0, smoothstep( 0.0, 0.06, dRoot ) ) );
		const shade = ( L, C ) => {

			const H = normalize( L.add( V ) );
			const TL = dot( T, L );
			const diff = sqrt( max( float( 0 ), TL.mul( TL ).oneMinus() ) ).mul( dot( Nn, L ).mul( 0.5 ).add( 0.5 ) );
			const T1 = normalize( T.add( Nn.mul( - 0.08 ) ) ), T2 = normalize( T.add( Nn.mul( 0.12 ) ) );
			const h1 = dot( T1, H ), h2 = dot( T2, H );
			const s1 = pow( sqrt( max( float( 0 ), h1.mul( h1 ).oneMinus() ) ), 220 ).mul( HC.spec ?? 0.13 );
			const s2 = pow( sqrt( max( float( 0 ), h2.mul( h2 ).oneMinus() ) ), 40 ).mul( 0.22 ).mul( sin( tNode.mul( 37 ).add( rNode.mul( 20 ) ) ).mul( 0.35 ).add( 0.65 ) );
			const vis = smoothstep( - 0.2, 0.3, dot( Nn, L ) ).mul( 0.7 ).add( 0.3 );
			return base.mul( diff ).add( vec3( s1 ) ).add( base.mul( s2 ).mul( 2.2 ) ).mul( C ).mul( vis );

		};

		// prozirnost kao dither koji se mijenja svaki kadar (interleaved gradient noise): TRAA ga uprosječi u meke rubove
		const op = cover.mul( smoothstep( 1.0, 0.85, tNode ) ).mul( smoothstep( 0.0, rootFade, tNode ) );
		const sc = screenCoordinate.xy.add( float( frameId ).mod( 64 ).mul( 5.588238 ) );
		const ign = fract( fract( sc.x.mul( 0.06711056 ).add( sc.y.mul( 0.00583715 ) ) ).mul( 52.9829189 ) );
		If( op.lessThan( ign.mul( DITHER ) ), () => { Discard(); } );
		return shade( keyDir, keyCol ).add( shade( rimDir, rimCol ) ).add( base.mul( ambient ) ).mul( occl );

	} )();

	const mesh = new THREE.SkinnedMesh( geo, mat );
	mesh.name = 'strands';
	mesh.frustumCulled = false;
	mesh.position.copy( src.position ); mesh.quaternion.copy( src.quaternion ); mesh.scale.copy( src.scale );
	src.parent.add( mesh );
	mesh.bind( src.skeleton, src.bindMatrix );
	mesh.castShadow = false;

	const update = ( camera, heightPx ) => {

		pxScale.value = 2 * Math.tan( THREE.MathUtils.degToRad( camera.fov ) / 2 ) / heightPx;
		if ( light ) {

			keyDir.value.copy( light.key.position ).sub( light.key.target.position ).normalize();
			rimDir.value.copy( light.rim.position ).sub( light.rim.target.position ).normalize();

		}

	};

	return { mesh, update, strands: nS, DITHER, PXMIN, unit, keyCol, rimCol, ambient };

}

function mulberry( a ) {

	return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul( a ^ a >>> 15, 1 | a ); t = t + Math.imul( t ^ t >>> 7, 61 | t ) ^ t; return ( ( t ^ t >>> 14 ) >>> 0 ) / 4294967296; };

}

// Model jedrilice iz koda: okrugli trup, krila s NACA profilom, T-rep, stakleni kokpit, winglete.
import * as THREE from 'three/webgpu';
import { vec3, uniform, Fn, positionLocal, smoothstep, mix, color, abs } from 'three/tsl';

// NACA 4-znamenkasti profil debljine t (udio tetive), u u [0,1]
const naca = ( u, t ) => 5 * t * ( 0.2969 * Math.sqrt( u ) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4 );

// Krilo kao glatka površina: span po x, tetiva po z. f(s) daje {x, y, zLE, chord, t} za s u [0,1].
function wingGeometry( f, spanSeg = 24, chordSeg = 14 ) {

	const pos = [], idx = [];
	const cols = chordSeg + 1;
	// gornja pa donja površina; u ide od napadnog do izlaznog ruba (kosinusna raspodjela)
	for ( const side of [ 1, - 1 ] ) {

		const base = pos.length / 3;
		for ( let i = 0; i <= spanSeg; i ++ ) {

			const s = i / spanSeg;
			const w = f( s );
			for ( let j = 0; j <= chordSeg; j ++ ) {

				const u = 0.5 - 0.5 * Math.cos( Math.PI * j / chordSeg );
				const camber = 0.035 * w.chord * 4 * u * ( 1 - u );
				const th = naca( u, w.t ) * w.chord * ( side > 0 ? 1 : 0.55 );
				pos.push( w.x, w.y + camber + side * th, w.zLE + u * w.chord );

			}

		}

		for ( let i = 0; i < spanSeg; i ++ ) for ( let j = 0; j < chordSeg; j ++ ) {

			const a = base + i * cols + j, b = a + 1, c = a + cols, d = c + 1;
			if ( side > 0 ) idx.push( a, c, b, b, c, d ); else idx.push( a, b, c, b, d, c );

		}

	}

	const geo = new THREE.BufferGeometry();
	geo.setAttribute( 'position', new THREE.Float32BufferAttribute( pos, 3 ) );
	geo.setIndex( idx );
	geo.computeVertexNormals();
	return geo;

}

export function buildGlider() {

	const group = new THREE.Group();

	// bijela lakirana boja sa narančastim vrhovima krila i prugom
	const paint = new THREE.MeshPhysicalNodeMaterial( { roughness: 0.3, metalness: 0, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide } );
	const accentX = uniform( 6.0 );
	paint.colorNode = Fn( () => {

		const p = positionLocal;
		const white = color( 0xf3f1ec );
		const accent = color( 0xff5a2c );
		const tip = smoothstep( accentX, accentX.add( 0.05 ), abs( p.x ) );
		// tanka pruga po trupu
		const stripe = smoothstep( 0.035, 0.02, abs( p.y.sub( 0.05 ) ) ).mul( smoothstep( 0.5, 0.4, abs( p.x ) ) ).mul( smoothstep( - 2.8, - 2.6, p.z ) );
		return mix( white, accent, tip.max( stripe ) );

	} )();

	// --- trup (lathe oko osi Y pa okrenut duž -Z)
	const prof = [
		[ 0.0, 3.75 ], [ 0.12, 3.68 ], [ 0.24, 3.45 ], [ 0.34, 3.05 ], [ 0.41, 2.5 ], [ 0.44, 1.9 ], [ 0.43, 1.3 ],
		[ 0.38, 0.6 ], [ 0.3, - 0.2 ], [ 0.2, - 1.2 ], [ 0.13, - 2.2 ], [ 0.1, - 3.0 ], [ 0.08, - 3.5 ], [ 0.0, - 3.62 ]
	].map( ( [ r, y ] ) => new THREE.Vector2( r, y ) );
	const fus = new THREE.LatheGeometry( prof, 28 );
	fus.rotateX( - Math.PI / 2 ); // y -> -z: nos naprijed
	fus.scale( 0.92, 1.0, 1 );
	fus.translate( 0, 0, 0.4 );
	const body = new THREE.Mesh( fus, paint );
	body.castShadow = true;
	group.add( body );

	// --- kokpit: zatamnjeno staklo
	const glass = new THREE.MeshPhysicalNodeMaterial( { color: 0x0d1620, roughness: 0.04, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6 } );
	const canopy = new THREE.Mesh( new THREE.SphereGeometry( 1, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.55 ), glass );
	canopy.scale.set( 0.34, 0.42, 1.25 );
	canopy.position.set( 0, 0.12, - 1.75 );
	group.add( canopy );

	// --- krila: dugačka, sužena, blagi dihedral, winglet na kraju
	const SPAN = 7.2;
	const wing = wingGeometry( s => {

		const x = 0.3 + s * SPAN;
		const chord = 1.3 * ( 1 - s * 0.62 ) * ( s > 0.92 ? 1 - ( s - 0.92 ) * 3 : 1 );
		return { x, y: 0.15 + s * s * 0.45 + s * 0.15, zLE: - 0.85 + s * 0.42, chord, t: 0.14 - s * 0.04 };

	} );
	const wingR = new THREE.Mesh( wing, paint );
	const wingL = new THREE.Mesh( wing, paint );
	wingL.scale.x = - 1;
	wingR.castShadow = wingL.castShadow = true;
	group.add( wingR, wingL );

	const winglet = wingGeometry( s => ( { x: s * 0.75, y: 0, zLE: 0.15 + s * 0.22, chord: 0.42 * ( 1 - s * 0.5 ), t: 0.1 } ), 6, 8 );
	winglet.rotateZ( Math.PI / 2 ).translate( SPAN + 0.32, 0.75, - 0.55 );
	const wlR = new THREE.Mesh( winglet, paint );
	const wlL = new THREE.Mesh( winglet, paint );
	wlL.scale.x = - 1;
	group.add( wlR, wlL );

	// --- T-rep: okomito kormilo + vodoravni stabilizator na vrhu
	const fin = wingGeometry( s => ( { x: s * 1.15, y: 0, zLE: 3.05 + s * 0.45, chord: 0.95 * ( 1 - s * 0.45 ), t: 0.1 } ), 8, 10 );
	fin.rotateZ( Math.PI / 2 ).translate( 0, 0.05, 0 );
	fin.scale( 1, 1.25, 1 );
	group.add( new THREE.Mesh( fin, paint ) );

	const stab = wingGeometry( s => ( { x: 0.05 + s * 1.55, y: 1.3, zLE: 3.5 + s * 0.12, chord: 0.55 * ( 1 - s * 0.45 ), t: 0.09 } ), 8, 8 );
	const stR = new THREE.Mesh( stab, paint );
	const stL = new THREE.Mesh( stab, paint );
	stL.scale.x = - 1;
	group.add( stR, stL );

	// --- navigacijska svjetla (lijevo crveno, desno zeleno) i bijelo na repu
	const glow = uniform( 1 );
	const lightGeo = new THREE.SphereGeometry( 0.09, 10, 8 );
	const mk = c => {

		const m = new THREE.MeshBasicNodeMaterial( { fog: false } );
		m.colorNode = vec3( ...c ).mul( glow );
		return m;

	};

	const tipL = new THREE.Mesh( lightGeo, mk( [ 9, 0.6, 0.4 ] ) );
	const tipR = new THREE.Mesh( lightGeo, mk( [ 0.5, 9, 1.2 ] ) );
	tipL.position.set( - SPAN - 0.3, 0.78, - 0.3 );
	tipR.position.set( SPAN + 0.3, 0.78, - 0.3 );
	const tail = new THREE.Mesh( lightGeo, mk( [ 6, 6, 6 ] ) );
	tail.position.set( 0, 1.32, 4.1 );
	group.add( tipL, tipR, tail );

	// točke iz kojih izlaze tragovi (izlazni rub vrhova krila)
	const trailL = new THREE.Object3D(), trailR = new THREE.Object3D();
	trailL.position.set( - SPAN - 0.3, 0.75, 0.2 );
	trailR.position.set( SPAN + 0.3, 0.75, 0.2 );
	group.add( trailL, trailR );

	group.scale.setScalar( 0.85 );
	return { group, tips: [ trailL, trailR ], glow };

}

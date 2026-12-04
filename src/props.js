// Fotoskenirani modeli (Poly Haven, CC0): učitavanje, raspored po uvali, instanciranje, kolizije.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, float, positionLocal, positionWorld, time, sin, cos, mx_noise_float, normalize, dot, max, pow, cameraPosition,
	smoothstep, uniform, texture, uv
} from 'three/tsl';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mulberry32 } from './noise.js';
import { SUN_DIR } from './sky.js';

const loader = new GLTFLoader().setMeshoptDecoder( MeshoptDecoder );
export const wind = uniform( 1 );

// Modeli su u assets/models/*.glb. Claude artefakt ne poslužuje .glb datoteke, pa su ondje isti
// modeli objavljeni kao base64 tekst (assets/models/ime.glb.txt) i ovdje se dekodiraju.
let localGlb = null;
const hasLocalGlb = () => localGlb ??= fetch( 'assets/models/boulder_01.glb', { method: 'HEAD' } )
	.then( r => r.ok && ! ( r.headers.get( 'content-type' ) || '' ).includes( 'html' ) )
	.catch( () => false );

function fromBase64( text ) {

	if ( Uint8Array.fromBase64 ) return Uint8Array.fromBase64( text.trim() );
	const bin = atob( text.trim() );
	const out = new Uint8Array( bin.length );
	for ( let i = 0; i < bin.length; i ++ ) out[ i ] = bin.charCodeAt( i );
	return out;

}

// Kad je slika poslana na GPU, njezina dekodirana kopija u memoriji više ne treba (na iPhoneu
// je memorija kartice ograničena). Više tekstura može dijeliti istu sliku (npr. hrapavost i
// metalnost), pa se slika zatvara tek kad su sve one poslane.
function release( root ) {

	const bySource = new Map();
	root.traverse( o => {

		for ( const m of o.material ? [ o.material ].flat() : [] ) for ( const k in m ) {

			const t = m[ k ];
			if ( ! t?.isTexture || typeof t.image?.close !== 'function' ) continue;
			if ( ! bySource.has( t.source ) ) bySource.set( t.source, new Set() );
			bySource.get( t.source ).add( t );

		}

	} );
	for ( const [ source, texs ] of bySource ) {

		const pending = new Set( texs );
		for ( const t of texs ) t.onUpdate = () => {

			t.onUpdate = null;
			pending.delete( t );
			if ( pending.size === 0 ) source.data?.close();

		};

	}

	return root;

}

export async function loadModel( name ) {

	if ( await hasLocalGlb() ) return release( ( await loader.loadAsync( `assets/models/${name}.glb` ) ).scene );
	const r = await fetch( `assets/models/${name}.glb.txt` );
	if ( ! r.ok ) throw new Error( `Model ${name}: HTTP ${r.status}` );
	const bytes = fromBase64( await r.text() );
	return release( ( await loader.parseAsync( bytes.buffer, '' ) ).scene );

}

// lišće: njihanje na vjetru + svjetlo koje prolazi kroz list kad je sunce iza
function leafify( mat, sunColor ) {

	const m = new THREE.MeshStandardNodeMaterial();
	m.map = mat.map;
	m.normalMap = mat.normalMap;
	m.roughnessMap = mat.roughnessMap;
	m.roughness = 0.75;
	m.metalness = 0;
	m.alphaTest = 0.45;
	m.side = THREE.DoubleSide;
	m.transparent = false;
	m.alphaMap = mat.alphaMap;
	m.positionNode = Fn( () => {

		const p = positionLocal.toVar();
		const h = max( p.y.sub( 0.6 ), 0 );
		const ph = time.mul( 1.3 ).add( positionWorld.x.mul( 0.35 ) ).add( positionWorld.z.mul( 0.27 ) );
		const sway = sin( ph ).mul( 0.5 ).add( sin( ph.mul( 2.7 ).add( 1.3 ) ).mul( 0.25 ) );
		const flutter = sin( time.mul( 9 ).add( positionWorld.x.mul( 4.1 ) ).add( positionWorld.y.mul( 3.3 ) ) ).mul( 0.012 );
		p.x.addAssign( sway.mul( h ).mul( 0.018 ).mul( wind ).add( flutter.mul( wind ) ) );
		p.z.addAssign( sway.mul( h ).mul( 0.011 ).mul( wind ).add( flutter.mul( wind ) ) );
		return p;

	} )();
	const L = vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z );
	m.emissiveNode = Fn( () => {

		const V = normalize( cameraPosition.sub( positionWorld ) );
		const back = pow( max( dot( V.negate(), L ), 0 ), 4 );
		const alb = mat.map ? texture( mat.map, uv() ).rgb : vec3( 0.3, 0.35, 0.15 );
		return alb.mul( vec3( sunColor.r, sunColor.g, sunColor.b ) ).mul( back.mul( 0.9 ).add( 0.04 ) );

	} )();
	return m;

}

// Sve mreže iz modela kao InstancedMesh, po jedna instanca za svaku zadanu transformaciju.
export function instantiate( root, matrices, { cast = true, receive = true, sunColor, leafWind = true } = {} ) {

	const group = new THREE.Group();
	root.updateMatrixWorld( true );
	const parts = [];
	root.traverse( o => {

		if ( ! o.isMesh ) return;
		let mat = o.material;
		if ( leafWind && /leaves|leaf/i.test( mat.name ) ) mat = leafify( mat, sunColor );
		else if ( mat.transparent && mat.alphaTest === 0 && ! /glass/i.test( mat.name ) ) {

			mat.transparent = false;
			mat.alphaTest = 0.5;

		}

		const im = new THREE.InstancedMesh( o.geometry, mat, matrices.length );
		const m = new THREE.Matrix4();
		matrices.forEach( ( M, i ) => im.setMatrixAt( i, m.multiplyMatrices( M, o.matrixWorld ) ) );
		im.instanceMatrix.needsUpdate = true;
		im.castShadow = cast && ! /glass/i.test( mat.name );
		im.receiveShadow = receive;
		im.computeBoundingSphere();
		im.name = o.name;
		group.add( im );
		parts.push( { mesh: o, im } );

	} );
	group.userData.parts = parts;
	return group;

}

export function trs( x, y, z, ry = 0, s = 1, rx = 0, rz = 0 ) {

	const m = new THREE.Matrix4();
	const sc = typeof s === 'number' ? new THREE.Vector3( s, s, s ) : new THREE.Vector3( ...s );
	return m.compose( new THREE.Vector3( x, y, z ), new THREE.Quaternion().setFromEuler( new THREE.Euler( rx, ry, rz, 'YXZ' ) ), sc );

}

// trokuti modela u svjetskim koordinatama (za mrežu hodanja)
export function worldTriangles( group, filter = () => true ) {

	const out = [];
	const v = new THREE.Vector3();
	const m = new THREE.Matrix4();
	for ( const { mesh, im } of group.userData.parts ) {

		if ( ! filter( mesh ) ) continue;
		const g = mesh.geometry;
		const p = g.attributes.position;
		const idx = g.index;
		const n = idx ? idx.count : p.count;
		for ( let i = 0; i < im.count; i ++ ) {

			im.getMatrixAt( i, m );
			const arr = new Float32Array( n * 3 );
			for ( let k = 0; k < n; k ++ ) {

				const vi = idx ? idx.getX( k ) : k;
				v.fromBufferAttribute( p, vi ).applyMatrix4( m );
				arr[ k * 3 ] = v.x;
				arr[ k * 3 + 1 ] = v.y;
				arr[ k * 3 + 2 ] = v.z;

			}

			out.push( arr );

		}

	}

	return out;

}

// ---------------------------------------------------------------- raspored uvale

export const LAYOUT = {
	// litice uz bokove uvale (lice gleda prema moru u uvali)
	cliffs: [
		[ 'coastal_cliff_01', - 45.5, - 1.3, - 44, Math.PI / 2 + 0.06, 1 ],
		[ 'coastal_cliff_02', 45.2, - 1.2, - 30, - Math.PI / 2 - 0.12, 1 ],
		[ 'coastal_cliff_02', 44.5, - 1.4, - 64, - Math.PI / 2 + 0.1, [ 1, 1.1, 1 ] ]
	],
	// stjenovite police uz rub mora
	shelves: [
		[ 'coast_rocks_03', - 31, - 1.5, - 7, 0.9, 1 ],
		[ 'coast_rocks_03', 31, - 1.6, - 5, - 2.2, 0.85 ],
		[ 'coast_land_rocks_04', - 22, 0, 16, 0.4, 1 ],
		[ 'coast_land_rocks_03', 24, 0, 15, 2.1, 1 ],
		[ 'coast_land_rocks_03', - 4, 0, 30, 1.0, 0.9 ]
	],
	pier: [ 12, 0, - 2, Math.PI ],
	ship: [ - 4, 0.15, - 62, Math.PI / 2 - 0.25 ],
	trees: [
		[ 'island_tree_01', - 8, 27, 0.2, 1.35 ], [ 'island_tree_02', 6, 33, 2.0, 1.4 ], [ 'island_tree_01', 19, 29, 4.1, 1.15 ],
		[ 'island_tree_02', - 21, 36, 1.1, 1.25 ], [ 'island_tree_01', - 33, 25, 5.3, 1.2 ], [ 'island_tree_02', 30, 38, 3.3, 1.3 ],
		[ 'island_tree_01', - 2, 46, 2.6, 1.5 ], [ 'island_tree_02', - 38, 46, 0.4, 1.2 ], [ 'island_tree_01', 14, 52, 1.8, 1.3 ],
		[ 'island_tree_02', 40, 22, 5.0, 1.1 ], [ 'island_tree_01', - 52, 8, 3.9, 1.25 ], [ 'island_tree_01', 55, 6, 0.9, 1.2 ],
		[ 'island_tree_02', - 60, - 30, 2.2, 1.15 ], [ 'island_tree_01', 62, - 40, 4.4, 1.3 ], [ 'island_tree_02', - 16, 60, 3.0, 1.35 ]
	],
	props: [
		// [model, x, z, ry, scale, yOffset]
		[ 'wooden_barrels_01', 19, 15.5, 0.5, 1, 0 ],
		[ 'wooden_crate_01', 7.5, 15.0, 0.3, 1.2, 0 ],
		[ 'wooden_crate_01', 8.3, 15.9, 1.1, 1.2, 0 ],
		[ 'wooden_bucket_01', 9.4, 14.2, 0, 1, 0 ],
		[ 'lifebuoy', 7.0, 14.3, 1.9, 1, 0.1 ],
		[ 'stone_fire_pit', - 14, 42, 0, 1.1, 0 ],
		[ 'treasure_chest', - 11.8, 43.6, 2.6, 1, 0 ],
		[ 'ceramic_pot', - 16.5, 44.1, 0, 1, 0 ],
		[ 'jug_01', - 15.7, 44.6, 1.2, 1, 0 ],
		[ 'wooden_lantern_01', - 12.6, 41.2, 0.4, 1.2, 0 ]
	],
	// stvari starog mornara
	items: [
		{ id: 'seadogs_compass', name: 'Kompas', x: 12, z: - 5.2, s: 2.2, onPier: true,
			text: 'Kompas mi je pokazivao put kući kroz sto oluja. Sad više ne trebam put – kući sam.' },
		{ id: 'lambis_shell', name: 'Školjka', x: - 13.5, z: 9.6, s: 2.2,
			text: 'Ovu sam školjku našao kao dječak, točno ovdje. Prisloni je uz uho – more se još sjeća.' },
		{ id: 'vintage_oil_lamp', name: 'Uljanica', x: - 54, z: - 38, s: 1.4,
			text: 'S ove sam litice palio svjetlo da me brod nađe po mraku. Ovaj put ga upali za sebe.' },
		{ id: 'fishermans_hat', name: 'Šešir', x: 18.3, z: 15.2, s: 1.3, onTop: true,
			text: 'Šešir sam skidao samo pred dvije stvari: pred morem i pred tvojom bakom.' },
		{ id: 'vintage_pocket_watch', name: 'Sat', x: 5.2, z: 34.4, s: 3.0,
			text: 'Sat je stao kad sam zadnji put isplovio. Ne navijaj ga. Neka ovdje vrijeme stoji.' },
		{ id: 'binoculars', name: 'Dalekozor', x: 55, z: - 48, s: 1.8,
			text: 'Odavde sam gledao jedra kako dolaze. Pogledaj – brod je još tu, čeka.' },
		{ id: 'wine_bottles_01', name: 'Boce', x: - 26.5, z: 22, s: 1.0,
			text: 'Za svaku sretnu plovidbu jedna boca. Popij jednu za mene kad sunce zađe.' }
	],
	chest: [ - 11.8, 43.6 ]
};

// grmlje i manje stijene po brdu (proceduralno, ali deterministički)
export function scatter( heightAt, shoreAt, count, seed, test ) {

	const rand = mulberry32( seed );
	const out = [];
	let tries = 0;
	while ( out.length < count && tries ++ < count * 60 ) {

		const x = - 110 + rand() * 220, z = - 60 + rand() * 180;
		const s = shoreAt( x, z );
		const h = heightAt( x, z );
		const sl = Math.abs( heightAt( x + 1, z ) - heightAt( x - 1, z ) ) + Math.abs( heightAt( x, z + 1 ) - heightAt( x, z - 1 ) );
		if ( ! test( { x, z, s, h, sl, r: rand() } ) ) continue;
		out.push( { x, z, h, r: rand(), r2: rand() } );

	}

	return out;

}

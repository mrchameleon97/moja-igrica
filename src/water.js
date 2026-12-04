// More: analitički valovi (zbroj sinusa, prigušeni s udaljenošću), planarni odraz, lom svjetla kroz
// prozirnu vodu s apsorpcijom po dubini, sunčev odsjaj i pjena uz obalu.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, vec4, float, uniform, positionWorld, cameraPosition, normalize, dot, max, min, pow, exp, mix, smoothstep,
	reflect, time, sin, cos, length, viewportSharedTexture, viewportDepthTexture, screenUV, perspectiveDepthToViewZ,
	positionView, cameraNear, cameraFar, reflector, mx_noise_float, clamp, abs
} from 'three/tsl';
import { SUN_DIR } from './sky.js';
import { waterLevel } from './terrain.js';

// valovi: [smjer (rad), valna duljina (m), amplituda (m)]
const WAVES = [
	[ 2.1, 9.0, 0.045 ], [ 2.5, 5.3, 0.03 ], [ 1.7, 3.1, 0.02 ], [ 2.9, 2.2, 0.014 ],
	[ 1.2, 1.4, 0.009 ], [ 3.4, 0.95, 0.006 ], [ 2.2, 0.62, 0.0042 ], [ 0.6, 0.41, 0.003 ],
	[ 4.0, 0.29, 0.002 ], [ 1.9, 0.21, 0.0014 ]
];

export function createWater( { reflections = true, sunColor, sunIntensity = 5 } = {} ) {

	const mat = new THREE.MeshBasicNodeMaterial( { transparent: true, depthWrite: true } );
	const sunCol = vec3( sunColor.r, sunColor.g, sunColor.b ).mul( sunIntensity );
	const L = vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z );

	const wp = positionWorld;
	const V = normalize( cameraPosition.sub( wp ) );
	const dist = length( cameraPosition.sub( wp ) );

	// nagib površine (dh/dx, dh/dz)
	let gx = float( 0 ), gz = float( 0 );
	for ( const [ a, len, amp ] of WAVES ) {

		const k = 2 * Math.PI / len;
		const w = Math.sqrt( 9.81 * k );
		const dx = Math.cos( a ), dz = Math.sin( a );
		const ph = wp.x.mul( dx * k ).add( wp.z.mul( dz * k ) ).sub( time.mul( w ) );
		// sitni valovi nestaju u daljini (inače trepere)
		const fade = smoothstep( len * 220, len * 40, dist );
		const c = cos( ph ).mul( amp * k ).mul( fade );
		gx = gx.add( c.mul( dx ) );
		gz = gz.add( c.mul( dz ) );

	}

	// sitna "nabranost" od vjetra
	const rip = mx_noise_float( vec3( wp.xz.mul( 1.7 ), time.mul( 0.6 ) ) ).mul( 0.05 ).mul( smoothstep( 40, 5, dist ) );
	const N = normalize( vec3( gx.negate().add( rip ), 1, gz.negate().sub( rip ) ) );

	// dubina vode iza površine (iz dubinskog spremnika scene)
	const refrUV = screenUV.add( N.xz.mul( 0.035 ).div( max( dist.mul( 0.05 ), 1 ) ) );
	const sceneZ = perspectiveDepthToViewZ( viewportDepthTexture( refrUV ), cameraNear, cameraFar );
	const sceneZ0 = perspectiveDepthToViewZ( viewportDepthTexture( screenUV ), cameraNear, cameraFar );
	const thick0 = max( positionView.z.sub( sceneZ0 ), 0 );
	// ako je pomaknuti uzorak ispred vode, uzmi nepomaknuti (inače se vide rubovi predmeta)
	const valid = smoothstep( - 0.05, 0.1, positionView.z.sub( sceneZ ) );
	const uvR = mix( screenUV, refrUV, valid );
	const thick = mix( thick0, max( positionView.z.sub( sceneZ ), 0 ), valid );
	// okomita dubina ~ debljina * |V.y|
	const depthV = thick.mul( abs( V.y ).max( 0.08 ) );

	const behind = viewportSharedTexture( uvR ).rgb;
	const absorb = vec3( 0.42, 0.085, 0.055 );
	const trans = exp( absorb.mul( thick ).negate() );
	const scatter = vec3( 0.012, 0.085, 0.095 ).mul( sunCol.mul( 0.08 ).add( 0.4 ) );
	const under = behind.mul( trans ).add( scatter.mul( float( 1 ).sub( exp( thick.mul( - 0.22 ) ) ) ) );

	const NdV = max( dot( N, V ), 0 );
	const fresnel = float( 0.02 ).add( pow( float( 1 ).sub( NdV ), 5 ).mul( 0.98 ) );

	// odsjaj sunca
	const R = reflect( V.negate(), N );
	const RdL = max( dot( R, L ), 0 );
	const spec = pow( RdL, 2200 ).mul( 30 ).add( pow( RdL, 260 ).mul( 0.1 ) ).add( pow( RdL, 16 ).mul( 0.012 ) );

	// pjena uz obalu: tanka voda + šum, s laganim zapljuskivanjem
	const fn = mx_noise_float( vec3( wp.xz.mul( 0.9 ), time.mul( 0.4 ) ) ).mul( 0.5 ).add( 0.5 );
	const fn2 = mx_noise_float( vec3( wp.xz.mul( 4.2 ), time.mul( 0.9 ) ) ).mul( 0.5 ).add( 0.5 );
	const foamBand = smoothstep( 0.28, 0.0, depthV.sub( fn.mul( 0.12 ) ) ).mul( smoothstep( 0.35, 0.65, fn2.add( fn.mul( 0.3 ) ) ) );
	const foam = foamBand.mul( smoothstep( 60, 10, dist ) );

	let reflCol;
	if ( reflections ) {

		const refl = reflector( { resolutionScale: 0.5, bounces: false } );
		refl.uvNode = refl.uvNode.add( N.xz.mul( 0.05 ).div( max( dist.mul( 0.04 ), 1 ) ) );
		mat.userData.reflector = refl;
		reflCol = refl.rgb;

	} else {

		reflCol = vec3( 0.5, 0.55, 0.6 );

	}

	const col = mix( under, reflCol, fresnel ).add( sunCol.mul( spec ).mul( float( 1 ).sub( foam ) ) );
	const foamCol = vec3( 0.95, 0.93, 0.88 ).mul( sunCol.mul( 0.12 ).add( 0.35 ) );
	// najtanji rub se stapa s pijeskom (nema oštre linije)
	const edge = smoothstep( 0.0, 0.06, depthV );
	mat.colorNode = vec4( mix( behind, mix( col, foamCol, foam.mul( 0.8 ) ), edge ), 1 );

	const geo = new THREE.PlaneGeometry( 12000, 12000, 1, 1 );
	const mesh = new THREE.Mesh( geo, mat );
	mesh.rotation.x = - Math.PI / 2;
	mesh.renderOrder = 5;
	if ( mat.userData.reflector ) mesh.add( mat.userData.reflector.target );

	mesh.onBeforeRender = () => {

		mesh.position.y = waterLevel.value;

	};

	return mesh;

}

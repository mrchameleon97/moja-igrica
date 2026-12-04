// Fotografsko nebo (HDRI zalazak, kodiran kao boja + logaritamsko pojačanje), okolinsko svjetlo, sunce, magla.
import * as THREE from 'three/webgpu';
import {
	Fn, vec2, vec3, float, texture, uniform, atan, asin, fract, positionWorldDirection, positionWorld, cameraPosition,
	normalize, max, exp, exp2, pow, length, smoothstep, fog, dot, mix, clamp, hash, floor, step, PI
} from 'three/tsl';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

// sunce na nebu fotografije (u=0.6 → azimut 36°, elevacija 6.1°)
const TEX_SUN_AZ = ( 0.6 - 0.5 ) * Math.PI * 2;
const SUN_ELEV = THREE.MathUtils.degToRad( 6.1 );
// gdje želimo sunce u svijetu: nad ulazom u uvalu (prema -z), malo udesno
const WORLD_SUN_AZ = Math.atan2( - 1, 0.32 );
export const SUN_DIR = new THREE.Vector3( Math.cos( WORLD_SUN_AZ ) * Math.cos( SUN_ELEV ), Math.sin( SUN_ELEV ), Math.sin( WORLD_SUN_AZ ) * Math.cos( SUN_ELEV ) ).normalize();
const ROT = WORLD_SUN_AZ - TEX_SUN_AZ;

const GAIN = 17; // raspon pojačanja u f-stopovima (mora odgovarati koderu)
const V0 = 1 - 0.5625; // donji rub izrezane slike neba (elevacija -11.25°)

export const night = uniform( 0 ); // 0 = zalazak, 1 = noć (za kraj igre)
export const skyExposure = uniform( 1 );
// pozadinsko nebo malo tamnije od osvjetljenja (kao graduirani ND filtar na fotografiji)
export const skyBackground = uniform( 0.62 );

export async function loadSkyTexture( base ) {

	const loader = new THREE.TextureLoader();
	const [ rgb, gain ] = await Promise.all( [ loader.loadAsync( base + 'sky.webp' ), loader.loadAsync( base + 'sky_gain.webp' ) ] );
	for ( const tex of [ rgb, gain ] ) {

		tex.colorSpace = THREE.NoColorSpace;
		tex.generateMipmaps = false;
		tex.minFilter = THREE.LinearFilter;
		tex.magFilter = THREE.LinearFilter;
		tex.wrapS = THREE.RepeatWrapping;
		tex.wrapT = THREE.ClampToEdgeWrapping;

	}

	return { rgb, gain };

}

// zvjezdice za noćno nebo (proceduralno)
const stars = Fn( ( [ dir ] ) => {

	const p = dir.mul( 420 );
	const cell = floor( p );
	const h = hash( cell.x.add( cell.y.mul( 157 ) ).add( cell.z.mul( 113 ) ) );
	const f = p.sub( cell ).sub( 0.5 );
	const star = step( 0.9965, h ).mul( smoothstep( 0.32, 0.0, length( f ) ) );
	return vec3( star.mul( float( 2.5 ).add( hash( cell.x.add( 7 ) ).mul( 6 ) ) ) ).mul( smoothstep( 0.02, 0.25, dir.y ) );

} );

export function makeSkyNode( skyTex, { clampMax = 0 } = {} ) {

	return Fn( ( [ dirIn ] ) => {

		const dir = normalize( dirIn );
		const az = atan( dir.z, dir.x ).sub( ROT );
		const u = fract( az.div( PI.mul( 2 ) ).add( 0.5 ) );
		const v = asin( clamp( dir.y, - 1, 1 ) ).div( PI ).add( 0.5 );
		const vt = clamp( v.sub( V0 ).div( 1 - V0 ), 0.001, 0.999 );
		const s = texture( skyTex.rgb, vec2( u, vt ) ).level( 0 );
		const g = texture( skyTex.gain, vec2( u, vt ) ).level( 0 ).r;
		let rgb = pow( s.rgb, vec3( 2.2 ) ).mul( exp2( g.mul( GAIN ) ) );
		rgb = rgb.min( vec3( clampMax || 2000 ) ); // half-float ne podnosi > 65504
		// noć: nebo potamni u plavo, zvijezde izađu
		const nightSky = vec3( 0.006, 0.010, 0.022 ).add( stars( dir ).mul( 0.6 ) ).add( rgb.mul( 0.012 ) );
		return mix( rgb, nightSky, night ).mul( skyExposure );

	} );

}

export function createSky( renderer, scene, skyTex, { csm = true, shadows = true } = {} ) {

	const skyAt = makeSkyNode( skyTex );
	scene.backgroundNode = skyAt( positionWorldDirection ).mul( skyBackground );

	// okolinsko svjetlo: kubna mapa neba bez sunčevog diska (sunce daje usmjereno svjetlo)
	const envScene = new THREE.Scene();
	const envSkyAt = makeSkyNode( skyTex, { clampMax: 14 } );
	envScene.backgroundNode = envSkyAt( positionWorldDirection );
	// tlo za kubnu mapu: toplo-smeđe, da odbijeno svjetlo odozdo ne bude plavo
	const ground = new THREE.Mesh( new THREE.CircleGeometry( 5000, 32 ).rotateX( - Math.PI / 2 ), new THREE.MeshBasicNodeMaterial( { color: 0x2c2216 } ) );
	ground.position.y = - 3;
	envScene.add( ground );
	const cubeRT = new THREE.CubeRenderTarget( 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } );
	const cubeCam = new THREE.CubeCamera( 0.5, 20000, cubeRT );
	cubeCam.position.set( 0, 2, 0 );
	envScene.add( cubeCam );
	const updateEnv = () => cubeCam.update( renderer, envScene );
	updateEnv();
	scene.environment = cubeRT.texture;
	scene.environmentIntensity = 1.0;

	// sunce
	const sunColor = new THREE.Color( 1.0, 0.72, 0.46 );
	const sun = new THREE.DirectionalLight( sunColor, 5.2 );
	sun.castShadow = shadows;
	sun.shadow.mapSize.set( 2048, 2048 );
	sun.position.copy( SUN_DIR ).multiplyScalar( 400 );
	sun.target.position.set( 0, 0, 0 );
	scene.add( sun, sun.target );
	let csmNode = null;
	if ( shadows && csm ) {

		Object.assign( sun.shadow.camera, { near: 1, far: 1200 } );
		sun.shadow.bias = - 0.0002;
		sun.shadow.normalBias = 0.04;
		csmNode = new CSMShadowNode( sun, { cascades: 3, maxFar: 220, mode: 'practical', lightMargin: 120 } );
		csmNode.fade = true;
		sun.shadow.shadowNode = csmNode;

	} else if ( shadows ) {

		const S = 140;
		Object.assign( sun.shadow.camera, { left: - S, right: S, top: S, bottom: - S, near: 10, far: 900 } );
		sun.shadow.bias = - 0.0004;
		sun.shadow.normalBias = 0.08;

	}

	// magla: boja neba blizu horizonta u smjeru pogleda; gušća nisko nad morem
	const fogDensity = uniform( 0.00075 );
	const fogColor = Fn( () => {

		const d = normalize( positionWorld.sub( cameraPosition ) ).toVar();
		d.y.assign( max( d.y.mul( 0.5 ), 0.02 ) );
		return envSkyAt( d ).mul( 0.9 );

	} )();
	const fogFactor = Fn( () => {

		const dist = length( positionWorld.sub( cameraPosition ) );
		const base = float( 1 ).sub( exp( dist.mul( fogDensity ).negate() ) );
		const low = smoothstep( 40, 0, positionWorld.y ).mul( smoothstep( 150, 2500, dist ) ).mul( 0.45 );
		return max( base, low ).clamp( 0, 1 );

	} )();
	scene.fogNode = fog( fogColor, fogFactor );

	return { sun, sunColor, csmNode, cubeRT, updateEnv, skyAt, fogDensity };

}

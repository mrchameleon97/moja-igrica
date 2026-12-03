// Nebo (Preetham + oblaci), okolinska mapa, sunce sa sjenama i magla koja uzima boju neba.
import * as THREE from 'three/webgpu';
import {
	Fn, vec3, vec4, float, positionWorld, cameraPosition, cubeTexture, normalize, max, exp, length,
	smoothstep, dot, pow, fog, uniform
} from 'three/tsl';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

export const SKY_INTENSITY = uniform( 0.42 );
export const SUN_DIR = new THREE.Vector3( 0.78, 0.24, - 0.58 ).normalize();

function configureSky( sky ) {

	sky.turbidity.value = 2.4;
	sky.rayleigh.value = 1.5;
	sky.mieCoefficient.value = 0.0012;
	sky.mieDirectionalG.value = 0.9;
	sky.cloudCoverage.value = 0.32;
	sky.cloudDensity.value = 0.45;
	sky.cloudElevation.value = 0.55;
	sky.cloudSpeed.value = 0.00004;
	sky.sunPosition.value.copy( SUN_DIR ).multiplyScalar( 1000 );
	// Preetham model daje vrlo jake vrijednosti; skaliramo ga da odgovara osvjetljenju scene.
	const c = sky.material.colorNode;
	sky.material.colorNode = vec4( c.rgb.mul( SKY_INTENSITY ), 1 );

}

export function createSky( renderer, scene, { csm = true } = {} ) {

	const sky = new SkyMesh();
	sky.scale.setScalar( 9000 );
	sky.frustumCulled = false;
	configureSky( sky );
	scene.add( sky );

	// Odvojena kopija neba za kubnu mapu (osvjetljenje + boja magle).
	const envScene = new THREE.Scene();
	const envSky = new SkyMesh();
	envSky.scale.setScalar( 9000 );
	configureSky( envSky );
	envSky.showSunDisc.value = 0;
	envScene.add( envSky );

	const cubeRT = new THREE.CubeRenderTarget( 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter } );
	const cubeCam = new THREE.CubeCamera( 1, 20000, cubeRT );
	envScene.add( cubeCam );
	cubeCam.update( renderer, envScene );

	scene.environment = cubeRT.texture;
	scene.environmentIntensity = 0.8;

	// Svjetla
	const sun = new THREE.DirectionalLight( 0xffd2a0, 3.4 );
	sun.castShadow = true;
	sun.shadow.mapSize.set( 2048, 2048 );
	scene.add( sun, sun.target );
	let csmNode = null;
	if ( csm ) {

		// kaskadne sjene: oštre blizu, a duge sjene planina dosežu daleko niz dolinu
		Object.assign( sun.shadow.camera, { near: 1, far: 5000 } );
		sun.shadow.bias = - 0.00025;
		sun.shadow.normalBias = 0.5;
		sun.position.copy( SUN_DIR ).multiplyScalar( 1000 );
		sun.target.position.set( 0, 0, 0 );
		csmNode = new CSMShadowNode( sun, { cascades: 3, maxFar: 1600, mode: 'practical', lightMargin: 600 } );
		csmNode.fade = true;
		sun.shadow.shadowNode = csmNode;

	} else {

		const S = 170;
		Object.assign( sun.shadow.camera, { left: - S, right: S, top: S, bottom: - S, near: 10, far: 1400 } );
		sun.shadow.bias = - 0.0006;
		sun.shadow.normalBias = 0.6;

	}

	const hemi = new THREE.HemisphereLight( 0x9cbcff, 0x6b5340, 0.85 );
	scene.add( hemi );

	// Magla: boja se čita iz kubne mape neba u smjeru pogleda, pa se daljina stapa s horizontom.
	const fogDensity = uniform( 0.00085 );
	const fogColor = Fn( () => {

		const dir = normalize( positionWorld.sub( cameraPosition ) ).toVar();
		dir.y.assign( max( dir.y, 0.015 ) );
		const skyCol = cubeTexture( cubeRT.texture, normalize( dir ) ).rgb;
		// Topli sjaj oko sunca
		const sunAmt = pow( max( dot( normalize( dir ), vec3( SUN_DIR.x, SUN_DIR.y, SUN_DIR.z ) ), 0 ), 6.0 );
		return skyCol.add( vec3( 1.0, 0.55, 0.25 ).mul( sunAmt ).mul( 0.12 ) );

	} )();

	const fogFactor = Fn( () => {

		const dist = length( positionWorld.sub( cameraPosition ) );
		const d = dist.mul( fogDensity );
		const base = float( 1 ).sub( exp( d.mul( d ).negate() ) );
		// Prizemna izmaglica: gušća nisko, rjeđa visoko
		const lowHaze = smoothstep( 120, 0, positionWorld.y ).mul( smoothstep( 80, 900, dist ) ).mul( 0.35 );
		return max( base, lowHaze ).clamp( 0, 1 );

	} )();

	scene.fogNode = fog( fogColor, fogFactor );

	return {
		sky, sun, hemi, fogDensity, cubeRT, csmNode,
		update( focus ) {

			sky.position.copy( focus );
			if ( ! csmNode ) {

				sun.position.copy( focus ).addScaledVector( SUN_DIR, 600 );
				sun.target.position.copy( focus );

			}

		}
	};

}


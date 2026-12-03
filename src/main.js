// Krila sumraka: glavna petlja, kamera, post-processing, stanja igre.
import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, length, smoothstep, mix, float, vec3, Fn } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

import { buildHeights, makeSampler, HALF } from './heightfield.js';
import { createSky } from './sky.js';
import { createTerrain, createWater, createTrees } from './terrain.js';
import { createClouds, createMotes, Sparks } from './effects.js';
import { Glider } from './player.js';
import { Course } from './rings.js';
import { Input } from './input.js';
import { GameAudio } from './audio.js';

const $ = id => document.getElementById( id );
const params = new URLSearchParams( location.search );
// dijagnostika: ?no=trees,clouds,water,post,shadows,motes,sky
const off = new Set( ( params.get( 'no' ) || '' ).split( ',' ) );
const nextFrame = () => new Promise( r => requestAnimationFrame( () => r() ) );
const setLoading = ( t, p ) => {

	$( 'loadText' ).textContent = t;
	$( 'loadBar' ).style.width = `${Math.round( p * 100 )}%`;

};

const SPAWN = new THREE.Vector3( 0, 95, 1080 );
const START_TIME = 30;

async function main() {

	// ------------------------------------------------------------ renderer
	setLoading( 'Pokrećem grafiku…', 0.05 );
	await nextFrame();

	const renderer = new THREE.WebGPURenderer( { antialias: true, forceWebGL: params.has( 'webgl' ) } );
	const maxDPR = Math.min( window.devicePixelRatio || 1, params.has( 'dpr' ) ? parseFloat( params.get( 'dpr' ) ) : 2 );
	let dpr = maxDPR;
	renderer.setPixelRatio( dpr );
	renderer.setSize( innerWidth, innerHeight );
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 0.85;
	renderer.shadowMap.enabled = ! off.has( 'shadows' );
	renderer.shadowMap.type = THREE.PCFShadowMap;
	$( 'app' ).appendChild( renderer.domElement );
	renderer.onDeviceLost = info => window.__showError?.( 'WebGPU uređaj izgubljen: ' + ( info?.message || '' ) );
	await renderer.init();
	const backendName = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
	$( 'backend' ).textContent = backendName;

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera( 65, innerWidth / innerHeight, 0.8, 12000 );

	// ------------------------------------------------------------ svijet
	setLoading( 'Podižem otoke iz mora…', 0.15 );
	await nextFrame();
	const heights = buildHeights();
	const heightAt = makeSampler( heights );

	setLoading( 'Slikam nebo…', 0.3 );
	await nextFrame();
	const sky = off.has( 'sky' ) ? { update() {} } : createSky( renderer, scene );

	setLoading( 'Oblikujem teren…', 0.4 );
	await nextFrame();
	scene.add( createTerrain( heights ) );
	if ( ! off.has( 'water' ) ) scene.add( createWater( heights ) );

	setLoading( 'Sadim šume…', 0.55 );
	await nextFrame();
	if ( ! off.has( 'trees' ) ) scene.add( createTrees( heightAt ) );

	setLoading( 'Puštam oblake…', 0.65 );
	await nextFrame();
	if ( ! off.has( 'clouds' ) ) createClouds( scene, heightAt );
	if ( ! off.has( 'motes' ) ) createMotes( scene );
	const sparks = new Sparks( scene );

	const glider = new Glider( scene );
	const course = new Course( scene, heightAt );
	course.reset( SPAWN, new THREE.Vector3( 0, 0, - 1 ), 1 );
	for ( const r of course.rings ) r.group.visible = false; // vrata se pojavljuju tek kad igra krene

	// ------------------------------------------------------------ post-processing
	const pipeline = new THREE.RenderPipeline( renderer );
	const scenePass = pass( scene, camera );
	const sceneColor = scenePass.getTextureNode( 'output' );
	// ulaz u bloom ograničen da sunce ne preplavi sliku
	const bloomPass = bloom( sceneColor.rgb.min( vec3( 4 ) ), 0.38, 0.4, 1.6 );
	const vignetteAmt = uniform( 0.38 );
	const vignette = Fn( () => {

		const d = length( screenUV.sub( 0.5 ).mul( 1.35 ) );
		return mix( float( 1 ), float( 1 ).sub( vignetteAmt ), smoothstep( 0.35, 1.05, d ) );

	} )();
	pipeline.outputNode = off.has( 'post' ) ? sceneColor : sceneColor.add( bloomPass ).mul( vignette );

	// ------------------------------------------------------------ kompilacija shadera unaprijed
	setLoading( 'Pripremam shadere…', 0.8 );
	await nextFrame();
	camera.position.set( SPAWN.x, SPAWN.y + 6, SPAWN.z + 16 );
	camera.lookAt( SPAWN );
	try {

		if ( ! off.has( 'compile' ) ) await renderer.compileAsync( scene, camera );

	} catch ( e ) {

		console.warn( 'compileAsync', e );

	}

	setLoading( 'Spremno', 1 );

	// ------------------------------------------------------------ igra
	const input = new Input( $( 'touch' ), $( 'stick' ), $( 'knob' ) );
	const audio = new GameAudio();

	const state = {
		mode: 'menu', // menu | play | dead
		score: 0,
		time: START_TIME,
		combo: 0,
		lastRingT: - 99,
		t: 0,
		best: parseInt( localStorage.getItem( 'krila.best' ) || '0', 10 ),
		shake: 0,
		deadT: 0,
		paused: false
	};

	$( 'best' ).textContent = state.best;
	$( 'invert' ).checked = input.invertY;
	$( 'invert' ).addEventListener( 'change', e => input.setInvert( e.target.checked ) );

	const show = ( id, on ) => $( id ).classList.toggle( 'hidden', ! on );

	function startGame() {

		audio.init();
		audio.setPlaying( true );
		state.mode = 'play';
		state.score = 0;
		state.time = START_TIME;
		state.combo = 0;
		state.lastRingT = - 99;
		glider.reset( SPAWN, 0 );
		course.reset( SPAWN, new THREE.Vector3( 0, 0, - 1 ), ( Math.random() * 1e9 ) | 0 );
		camera.position.set( SPAWN.x, SPAWN.y + 6, SPAWN.z + 18 );
		input.enabled = true;
		show( 'menu', false );
		show( 'over', false );
		show( 'hud', true );
		$( 'score' ).textContent = '0';

	}

	function endGame( reason ) {

		if ( state.mode !== 'play' ) return;
		state.mode = 'dead';
		state.deadT = 0;
		input.enabled = false;
		input.up( { pointerId: input.pointerId } );
		audio.setPlaying( false );
		if ( reason === 'crash' ) {

			glider.alive = false;
			glider.group.visible = false;
			sparks.burst( glider.pos, 160, { speed: 40, color: [ 3, 1.6, 0.6 ], size: 1.3, life: 1.6, inherit: glider.forward.clone().multiplyScalar( glider.velocity * 0.3 ) } );
			sparks.burst( glider.pos, 60, { speed: 15, color: [ 1.5, 1.5, 1.6 ], size: 2.2, life: 1.0 } );
			state.shake = 1;
			audio.crash();

		}

		const isBest = state.score > state.best;
		if ( isBest ) {

			state.best = state.score;
			localStorage.setItem( 'krila.best', String( state.best ) );

		}

		$( 'overTitle' ).textContent = reason === 'crash' ? 'Sudar!' : 'Svjetlo se ugasilo';
		$( 'overScore' ).textContent = state.score;
		$( 'overBest' ).textContent = isBest && state.score > 0 ? 'Novi rekord!' : `Rekord: ${state.best}`;
		$( 'best' ).textContent = state.best;
		setTimeout( () => {

			if ( state.mode === 'dead' ) show( 'over', true );

		}, reason === 'crash' ? 1300 : 600 );

	}

	$( 'play' ).addEventListener( 'click', startGame );
	$( 'again' ).addEventListener( 'click', startGame );
	$( 'pauseBtn' ).addEventListener( 'click', () => setPaused( true ) );
	$( 'resume' ).addEventListener( 'click', () => setPaused( false ) );

	function setPaused( p ) {

		if ( state.mode !== 'play' && p ) return;
		state.paused = p;
		show( 'pause', p );
		if ( p ) {

			input.up( { pointerId: input.pointerId } );
			audio.suspend();

		} else {

			audio.init();

		}

	}

	document.addEventListener( 'visibilitychange', () => {

		if ( document.hidden ) {

			if ( state.mode === 'play' ) setPaused( true );
			else audio.suspend();

		}

	} );

	// ------------------------------------------------------------ resize
	function resize() {

		renderer.setSize( innerWidth, innerHeight );
		camera.aspect = innerWidth / innerHeight;
		camera.updateProjectionMatrix();

	}

	window.addEventListener( 'resize', resize );
	window.visualViewport?.addEventListener( 'resize', resize );

	// ------------------------------------------------------------ kamera
	const camTarget = new THREE.Vector3();
	const desired = new THREE.Vector3();
	const look = new THREE.Vector3();
	const tmp = new THREE.Vector3();
	camera.position.set( SPAWN.x, SPAWN.y + 8, SPAWN.z + 30 );

	function updateCamera( dt ) {

		const back = tmp.set( Math.sin( glider.yaw ), 0, Math.cos( glider.yaw ) );
		const dist = 15 + ( glider.velocity - 58 ) * 0.05;
		desired.copy( glider.pos ).addScaledVector( back, dist );
		desired.y += 5 - glider.pitch * 5;
		const k = 1 - Math.exp( - dt * ( state.mode === 'dead' ? 1.5 : 5.5 ) );
		camera.position.lerp( desired, k );

		const ground = Math.max( heightAt( camera.position.x, camera.position.z ), 0 );
		camera.position.y = Math.max( camera.position.y, ground + 2.5 );

		look.copy( glider.pos ).addScaledVector( glider.forward, 12 );
		look.y += 1.5;
		camTarget.lerp( look, 1 - Math.exp( - dt * 10 ) );

		if ( state.shake > 0 ) {

			const s = state.shake * state.shake * 1.6;
			camera.position.x += ( Math.random() - 0.5 ) * s;
			camera.position.y += ( Math.random() - 0.5 ) * s;
			state.shake = Math.max( 0, state.shake - dt * 1.2 );

		}

		// kamera se blago naginje s jedrilicom
		const fwd = tmp.subVectors( camTarget, camera.position ).normalize();
		camera.up.set( 0, 1, 0 ).applyAxisAngle( fwd, - glider.roll * 0.28 );
		camera.lookAt( camTarget );

		const baseFov = camera.aspect < 1 ? 78 : 62;
		const fov = baseFov + ( glider.velocity - 58 ) * 0.16 + glider.boost * 6;
		camera.fov += ( fov - camera.fov ) * ( 1 - Math.exp( - dt * 4 ) );
		camera.updateProjectionMatrix();

	}

	// ------------------------------------------------------------ HUD: strelica do vrata
	const arrow = $( 'arrow' );
	const marker = $( 'marker' );
	const markerDist = $( 'markerDist' );
	const ndc = new THREE.Vector3();

	function updatePointer() {

		const ring = course.active;
		if ( ! ring || state.mode !== 'play' ) {

			arrow.style.opacity = 0;
			marker.style.opacity = 0;
			return;

		}

		ndc.copy( ring.center ).project( camera );
		const behind = ndc.z > 1;
		const W = innerWidth, H = innerHeight;
		const dist = Math.round( glider.pos.distanceTo( ring.center ) );

		if ( ! behind && Math.abs( ndc.x ) < 0.9 && Math.abs( ndc.y ) < 0.85 ) {

			arrow.style.opacity = 0;
			marker.style.opacity = dist > 40 ? 1 : 0;
			marker.style.transform = `translate(${( ndc.x * 0.5 + 0.5 ) * W}px, ${( - ndc.y * 0.5 + 0.5 ) * H}px)`;
			markerDist.textContent = `${dist} m`;

		} else {

			marker.style.opacity = 0;
			let x = ndc.x, y = ndc.y;
			if ( behind ) {

				x = - x; y = - y;

			}

			const ang = Math.atan2( y, x );
			const rx = W * 0.5 - 46, ry = H * 0.5 - 56;
			const px = W * 0.5 + Math.cos( ang ) * rx;
			const py = H * 0.5 - Math.sin( ang ) * ry;
			arrow.style.opacity = 1;
			arrow.style.transform = `translate(${px}px, ${py}px) rotate(${- ang}rad)`;

		}

	}

	// ------------------------------------------------------------ petlja
	const clock = new THREE.Timer();
	const prevPos = new THREE.Vector3();
	let perfAcc = 0, perfFrames = 0, perfCheckT = 0;
	const timerFill = $( 'timerFill' );
	const timerText = $( 'timerText' );

	if ( params.has( 'capture' ) ) {

		// dijagnostika: renderiraj u teksturu i iscrtaj u 2D canvas (headless preglednici ne prikazuju WebGPU canvas)
		window.__capture = async () => {

			const w = renderer.domElement.width, h = renderer.domElement.height;
			const rt = new THREE.RenderTarget( w, h );
			const { renderOutput } = await import( 'three/tsl' );
			const quad = new THREE.QuadMesh( new THREE.NodeMaterial() );
			quad.material.fragmentNode = renderOutput( pipeline.outputNode );
			renderer.setRenderTarget( rt );
			quad.render( renderer );
			renderer.setRenderTarget( null );
			const px = await renderer.readRenderTargetPixelsAsync( rt, 0, 0, w, h );
			const cv = document.createElement( 'canvas' );
			cv.width = w; cv.height = h;
			cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1';
			const img = new ImageData( new Uint8ClampedArray( px.buffer, px.byteOffset, w * h * 4 ), w, h );
			const ctx = cv.getContext( '2d' );
			ctx.putImageData( img, 0, 0 );
			if ( ! renderer.backend.isWebGPUBackend ) {

				ctx.setTransform( 1, 0, 0, - 1, 0, h );
				ctx.drawImage( cv, 0, 0 );

			}

			document.body.appendChild( cv );
			rt.dispose();

		};

	}

	window.__game = { THREE, renderer, scene, camera, glider, course, state, sky, heightAt, startGame, input };

	show( 'loading', false );
	show( 'menu', ! params.has( 'nomenu' ) );

	renderer.setAnimationLoop( () => {

		clock.update();
		const rawDt = clock.getDelta();
		let dt = Math.min( rawDt, 1 / 20 );
		if ( state.paused ) dt = 0;
		state.t += dt;

		input.update( dt );

		let ix = input.ix, iy = input.iy;
		if ( state.mode === 'menu' ) {

			// autopilot za pozadinu izbornika: blagi krug na stalnoj visini
			ix = 0.22;
			iy = THREE.MathUtils.clamp( ( 150 - glider.pos.y ) * 0.02, - 0.4, 0.4 );

		}

		prevPos.copy( glider.pos );
		glider.update( dt, ix, iy, { limit: HALF * 0.85 } );

		if ( state.mode === 'play' && dt > 0 ) {

			state.time -= dt;
			const ring = course.check( prevPos, glider.pos );
			if ( ring ) {

				state.score ++;
				state.combo = state.t - state.lastRingT < 7 ? state.combo + 1 : 0;
				state.lastRingT = state.t;
				state.time = Math.min( 45, state.time + Math.max( 3.5, 7 - state.score * 0.12 ) );
				glider.boost = 1;
				sparks.burst( ring.center, 90, { speed: 34, size: 1.0, color: [ 3.2, 1.9, 0.7 ] } );
				audio.chime( state.combo );
				bloomPass.strength.value = 0.9;
				$( 'score' ).textContent = state.score;
				const pop = $( 'scorePop' );
				pop.textContent = state.combo > 1 ? `+1  niz ×${state.combo}` : '+1';
				pop.classList.remove( 'pop' );
				void pop.offsetWidth;
				pop.classList.add( 'pop' );

			}

			const ground = Math.max( heightAt( glider.pos.x, glider.pos.z ), 0 );
			if ( glider.pos.y < ground + 1.0 ) endGame( 'crash' );
			else if ( state.time <= 0 ) {

				state.time = 0;
				endGame( 'time' );

			}

			const tf = Math.max( 0, state.time ) / 30;
			timerFill.style.transform = `scaleX(${Math.min( 1, tf )})`;
			timerFill.classList.toggle( 'low', state.time < 8 );
			timerText.textContent = state.time.toFixed( 1 );

		}

		if ( state.mode === 'dead' ) state.deadT += dt;

		bloomPass.strength.value += ( 0.38 - bloomPass.strength.value ) * ( 1 - Math.exp( - dt * 3 ) );

		course.update( dt );
		sparks.update( dt );
		updateCamera( dt );
		glider.updateTrails( dt, camera );
		sky.update( glider.pos );
		audio.setWind( glider.velocity, state.mode === 'play' );
		updatePointer();

		if ( ! params.has( 'capture' ) ) pipeline.render();

		// prilagodljiva rezolucija ako uređaj ne stiže
		if ( dt > 0 ) {

			perfAcc += rawDt;
			perfFrames ++;
			perfCheckT += dt;
			if ( perfCheckT > 3 ) {

				const avg = perfAcc / perfFrames;
				if ( avg > 1 / 45 && dpr > 1 ) {

					dpr = Math.max( 1, dpr - 0.25 );
					renderer.setPixelRatio( dpr );

				}

				$( 'fps' ).textContent = `${Math.round( 1 / avg )} fps · ${dpr.toFixed( 2 )}x`;
				perfAcc = perfFrames = perfCheckT = 0;

			}

		}

	} );

}

main().catch( e => {

	console.error( e );
	window.__showError?.( e );

} );

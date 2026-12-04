// Krila sumraka: glavna petlja, kamera, post-processing i dva načina igre (mirni let / izazov).
import * as THREE from 'three/webgpu';
import { pass, uniform, screenUV, length, smoothstep, mix, float, vec3, Fn, Loop, luminance, exp, step, renderOutput } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

import { generateTerrain, makeSampler, HALF } from './terrainGen.js';
import { createSky, SUN_DIR } from './sky.js';
import { createTerrain, createWater, createTrees } from './terrain.js';
import { createClouds, createMotes, Sparks } from './effects.js';
import { Glider, FLIGHT } from './player.js';
import { Course } from './rings.js';
import { Lanterns } from './lanterns.js';
import { Input, store } from './input.js';
import { GameAudio } from './audio.js';

const $ = id => document.getElementById( id );
const params = new URLSearchParams( location.search );
// dijagnostika: ?no=trees,clouds,water,reflect,post,rays,shadows,csm,motes,sky
const off = new Set( ( params.get( 'no' ) || '' ).split( ',' ) );
const nextFrame = () => new Promise( r => requestAnimationFrame( () => r() ) );
const setLoading = ( t, p ) => {

	$( 'loadText' ).textContent = t;
	$( 'loadBar' ).style.width = `${Math.round( p * 100 )}%`;

};

const SPAWN = new THREE.Vector3( 0, 95, 1080 );
const START_TIME = 30;

// Kamera po načinu: mirni let je udaljeniji, mekši i bez "trzanja" vidnog polja.
const CAM = {
	calm: { dist: 17, height: 5.5, lag: 3.6, fov: 60, fovK: 0.06, boostFov: 0 },
	challenge: { dist: 15, height: 5, lag: 5.5, fov: 62, fovK: 0.16, boostFov: 6 }
};

// Teren se generira u Web Workeru (erozija ~1-2 s); ako worker ne radi, generira se ovdje.
function buildTerrainData( onProgress ) {

	const opts = { droplets: 400000, seed: 3 };
	const local = () => generateTerrain( { ...opts, onProgress } );
	return new Promise( resolve => {

		let worker;
		try {

			worker = new Worker( new URL( './terrainWorker.js', import.meta.url ), { type: 'module' } );

		} catch ( e ) {

			resolve( local() );
			return;

		}

		worker.onmessage = e => {

			if ( e.data.type === 'progress' ) onProgress( e.data.p, e.data.msg );
			else {

				resolve( e.data );
				worker.terminate();

			}

		};
		worker.onerror = e => {

			e.preventDefault?.();
			worker.terminate();
			resolve( local() );

		};
		worker.postMessage( opts );

	} );

}

async function main() {

	// ------------------------------------------------------------ renderer
	setLoading( 'Pokrećem grafiku…', 0.03 );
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
	$( 'backend' ).textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera( 60, innerWidth / innerHeight, 0.8, 12000 );

	// ------------------------------------------------------------ svijet
	setLoading( 'Podižem otoke iz mora…', 0.08 );
	const { heights, tex } = await buildTerrainData( ( p, msg ) => setLoading( msg || 'Teren…', 0.08 + p * 0.5 ) );
	const heightAt = makeSampler( heights );

	setLoading( 'Slikam nebo…', 0.6 );
	await nextFrame();
	const sky = off.has( 'sky' ) ? { update() {}, csmNode: null } : createSky( renderer, scene, { csm: ! off.has( 'csm' ) } );

	setLoading( 'Oblikujem teren…', 0.64 );
	await nextFrame();
	const terrain = createTerrain( heights, tex );
	scene.add( terrain );
	if ( ! off.has( 'water' ) ) scene.add( createWater( heights, { reflections: ! off.has( 'reflect' ) } ) );

	setLoading( 'Sadim šume…', 0.7 );
	await nextFrame();
	const trees = off.has( 'trees' ) ? null : createTrees( heightAt, tex );
	if ( trees ) scene.add( trees );

	setLoading( 'Puštam oblake…', 0.75 );
	await nextFrame();
	const clouds = off.has( 'clouds' ) ? null : createClouds( scene, heightAt );
	if ( ! off.has( 'motes' ) ) createMotes( scene );
	const sparks = new Sparks( scene );

	const glider = new Glider( scene );
	const course = new Course( scene, heightAt );
	course.reset( SPAWN, new THREE.Vector3( 0, 0, - 1 ), 1 );
	for ( const r of course.rings ) r.group.visible = false; // vrata samo u izazovu
	const lanterns = new Lanterns( scene, heightAt );

	// ------------------------------------------------------------ post-processing
	const pipeline = new THREE.RenderPipeline( renderer );
	const scenePass = pass( scene, camera );
	const sceneColor = scenePass.getTextureNode( 'output' );
	const sceneDepth = scenePass.getTextureNode( 'depth' );
	// ulaz u bloom ograničen da sunce ne preplavi sliku
	const bloomPass = bloom( sceneColor.rgb.min( vec3( 4 ) ), 0.38, 0.4, 1.6 );
	const BLOOM_BASE = 0.38;
	const vignetteAmt = uniform( 0.36 );
	const vignette = Fn( () => {

		const d = length( screenUV.sub( 0.5 ).mul( 1.35 ) );
		return mix( float( 1 ), float( 1 ).sub( vignetteAmt ), smoothstep( 0.35, 1.05, d ) );

	} )();

	// sunčeve zrake: radijalno zamućenje najsvjetlijeg neba prema položaju sunca
	const sunUV = uniform( new THREE.Vector2( 0.5, 0.5 ) );
	const sunVis = uniform( 0 );
	const aspect = uniform( 1 );
	const RAY_STEPS = 36;
	const rays = Fn( () => {

		const uv0 = screenUV;
		const delta = sunUV.sub( uv0 ).mul( 0.85 / RAY_STEPS );
		const coord = uv0.toVar();
		const sum = float( 0 ).toVar();
		const decay = float( 1 ).toVar();
		Loop( RAY_STEPS, () => {

			coord.addAssign( delta );
			const isSky = step( 0.99999, sceneDepth.sample( coord ).r );
			const d = length( coord.sub( sunUV ).mul( vec3( aspect, 1, 0 ).xy ) );
			const lum = luminance( sceneColor.sample( coord ).rgb ).sub( 1.2 ).max( 0 ).min( 4 );
			sum.addAssign( isSky.mul( lum ).mul( exp( d.mul( - 5 ) ) ).mul( decay ) );
			decay.mulAssign( 0.955 );

		} );
		return vec3( 1.0, 0.7, 0.4 ).mul( sum.div( RAY_STEPS ) ).mul( sunVis ).mul( 0.55 );

	} )();

	// gradiranje: hladnije sjene, toplija svjetla, malo više zasićenja
	const graded = Fn( () => {

		const c = sceneColor.rgb.add( bloomPass.rgb ).add( off.has( 'rays' ) ? vec3( 0 ) : rays ).toVar();
		const lum = luminance( c );
		c.assign( c.mul( mix( vec3( 0.9, 1.0, 1.08 ), vec3( 1.07, 1.0, 0.9 ), smoothstep( 0.04, 0.9, lum ) ) ) );
		c.assign( mix( vec3( lum ), c, 1.12 ) );
		return c.mul( vignette );

	} )();
	pipeline.outputNode = off.has( 'post' ) ? sceneColor : graded;

	const sunScreen = new THREE.Vector3();
	const camDir = new THREE.Vector3();
	function updateSunRays() {

		sunScreen.copy( SUN_DIR ).multiplyScalar( 5000 ).add( camera.position ).project( camera );
		sunUV.value.set( sunScreen.x * 0.5 + 0.5, 0.5 - sunScreen.y * 0.5 );
		camera.getWorldDirection( camDir );
		sunVis.value = THREE.MathUtils.smoothstep( camDir.dot( SUN_DIR ), 0.1, 0.6 ) * 0.9;
		aspect.value = camera.aspect;

	}

	// ------------------------------------------------------------ kompilacija shadera unaprijed
	setLoading( 'Pripremam shadere…', 0.82 );
	await nextFrame();
	camera.position.set( SPAWN.x, SPAWN.y + 6, SPAWN.z + 16 );
	camera.lookAt( SPAWN );
	terrain.userData.update( camera );
	try {

		if ( ! off.has( 'compile' ) ) await renderer.compileAsync( scene, camera );

	} catch ( e ) {

		console.warn( 'compileAsync', e );

	}

	setLoading( 'Spremno', 1 );

	// ------------------------------------------------------------ stanje igre
	const input = new Input( $( 'touch' ), $( 'stick' ), $( 'knob' ) );
	const audio = new GameAudio();

	const loadLit = () => {

		try {

			return JSON.parse( store.get( 'krila.lanterns' ) || '[]' );

		} catch ( e ) {

			return [];

		}

	};

	const state = {
		screen: 'menu', // menu | play | dead
		game: 'calm', // calm | challenge
		score: 0,
		time: START_TIME,
		combo: 0,
		lastRingT: - 99,
		t: 0,
		best: parseInt( store.get( 'krila.best' ) || '0', 10 ),
		shake: 0,
		fade: 0,
		paused: false,
		lastWarn: - 99
	};

	lanterns.reset( loadLit() );
	lanterns.setVisible( true );

	$( 'best' ).textContent = state.best;
	$( 'litInfo' ).textContent = `${lanterns.litCount} / ${lanterns.count}`;
	$( 'invert' ).checked = input.invertY;
	$( 'invert' ).addEventListener( 'change', e => input.setInvert( e.target.checked ) );

	const show = ( id, on ) => $( id ).classList.toggle( 'hidden', ! on );

	let toastTimer = 0;
	function toast( text, ms = 2200 ) {

		const el = $( 'toast' );
		el.textContent = text;
		el.classList.add( 'on' );
		clearTimeout( toastTimer );
		toastTimer = setTimeout( () => el.classList.remove( 'on' ), ms );

	}

	function startGame( kind ) {

		audio.init();
		state.game = kind;
		state.screen = 'play';
		state.score = 0;
		state.time = START_TIME;
		state.combo = 0;
		state.lastRingT = - 99;
		state.fade = 0;
		glider.cfg = FLIGHT[ kind ];
		glider.reset( SPAWN, 0 );
		audio.setPlaying( true, kind );
		if ( kind === 'challenge' ) {

			course.reset( SPAWN, new THREE.Vector3( 0, 0, - 1 ), ( Math.random() * 1e9 ) | 0 );
			lanterns.setVisible( false );

		} else {

			for ( const r of course.rings ) r.group.visible = false;
			lanterns.setVisible( true );
			if ( lanterns.litCount >= lanterns.count ) {

				lanterns.reset( [] );
				store.set( 'krila.lanterns', '[]' );

			}

		}

		camera.position.set( SPAWN.x, SPAWN.y + 6, SPAWN.z + 18 );
		input.enabled = true;
		show( 'menu', false );
		show( 'over', false );
		show( 'hud', true );
		show( 'hudChallenge', kind === 'challenge' );
		show( 'hudCalm', kind === 'calm' );
		$( 'score' ).textContent = '0';
		$( 'lit' ).textContent = `${lanterns.litCount} / ${lanterns.count}`;
		if ( kind === 'calm' ) toast( 'Pronađi i upali lampione iznad otoka', 3500 );

	}

	function toMenu() {

		state.screen = 'menu';
		input.enabled = false;
		input.up( { pointerId: input.pointerId } );
		audio.setPlaying( false );
		glider.cfg = FLIGHT.calm;
		glider.alive = true;
		glider.group.visible = true;
		lanterns.setVisible( true );
		for ( const r of course.rings ) r.group.visible = false;
		$( 'litInfo' ).textContent = `${lanterns.litCount} / ${lanterns.count}`;
		show( 'hud', false );
		show( 'over', false );
		show( 'pause', false );
		show( 'menu', true );
		state.paused = false;

	}

	function endChallenge( reason ) {

		if ( state.screen !== 'play' ) return;
		state.screen = 'dead';
		input.enabled = false;
		input.up( { pointerId: input.pointerId } );
		audio.setPlaying( false );
		if ( reason === 'crash' ) crashFx();

		const isBest = state.score > state.best;
		if ( isBest ) {

			state.best = state.score;
			store.set( 'krila.best', String( state.best ) );

		}

		$( 'overTitle' ).textContent = reason === 'crash' ? 'Sudar!' : 'Svjetlo se ugasilo';
		$( 'overScore' ).textContent = state.score;
		$( 'overBest' ).textContent = isBest && state.score > 0 ? 'Novi rekord!' : `Rekord: ${state.best}`;
		$( 'best' ).textContent = state.best;
		setTimeout( () => {

			if ( state.screen === 'dead' ) show( 'over', true );

		}, reason === 'crash' ? 1300 : 600 );

	}

	function crashFx() {

		glider.alive = false;
		glider.group.visible = false;
		sparks.burst( glider.pos, 160, { speed: 40, color: [ 3, 1.6, 0.6 ], size: 1.3, life: 1.6, inherit: glider.forward.clone().multiplyScalar( glider.velocity * 0.3 ) } );
		sparks.burst( glider.pos, 60, { speed: 15, color: [ 1.5, 1.5, 1.6 ], size: 2.2, life: 1.0 } );
		state.shake = 1;
		audio.crash();

	}

	// mirni let: nema kraja igre, jedrilica se nakon dodira tla vrati u zrak
	function calmRecover() {

		state.fade = 1;
		audio.whoosh();
		const p = glider.pos.clone();
		p.y = Math.max( heightAt( p.x, p.z ), 0 ) + 70;
		glider.reset( p, glider.yaw );
		toast( 'Oprezno! Vraćam te u zrak' );

	}

	$( 'playCalm' ).addEventListener( 'click', () => startGame( 'calm' ) );
	$( 'playChallenge' ).addEventListener( 'click', () => startGame( 'challenge' ) );
	$( 'again' ).addEventListener( 'click', () => startGame( 'challenge' ) );
	$( 'toMenu' ).addEventListener( 'click', toMenu );
	$( 'pauseMenu' ).addEventListener( 'click', toMenu );
	$( 'pauseBtn' ).addEventListener( 'click', () => setPaused( true ) );
	$( 'resume' ).addEventListener( 'click', () => setPaused( false ) );

	function setPaused( p ) {

		if ( state.screen !== 'play' && p ) return;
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

			if ( state.screen === 'play' ) setPaused( true );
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
	let lastFov = 0;

	function updateCamera( dt ) {

		const cam = CAM[ state.screen === 'play' || state.screen === 'dead' ? state.game : 'calm' ];
		const back = tmp.set( Math.sin( glider.yaw ), 0, Math.cos( glider.yaw ) );
		const dist = cam.dist + ( glider.velocity - glider.cfg.base ) * 0.05;
		desired.copy( glider.pos ).addScaledVector( back, dist );
		desired.y += cam.height - glider.pitch * 5;
		const k = 1 - Math.exp( - dt * ( state.screen === 'dead' ? 1.5 : cam.lag ) );
		camera.position.lerp( desired, k );

		const ground = Math.max( heightAt( camera.position.x, camera.position.z ), 0 );
		camera.position.y = Math.max( camera.position.y, ground + 2.5 );

		look.copy( glider.pos ).addScaledVector( glider.forward, 12 );
		look.y += 1.5;
		camTarget.lerp( look, 1 - Math.exp( - dt * 8 ) );

		if ( state.shake > 0 ) {

			const s = state.shake * state.shake * 1.6;
			camera.position.x += ( Math.random() - 0.5 ) * s;
			camera.position.y += ( Math.random() - 0.5 ) * s;
			state.shake = Math.max( 0, state.shake - dt * 1.2 );

		}

		// kamera se blago naginje s jedrilicom
		const fwd = tmp.subVectors( camTarget, camera.position ).normalize();
		camera.up.set( 0, 1, 0 ).applyAxisAngle( fwd, - glider.roll * 0.25 );
		camera.lookAt( camTarget );

		const baseFov = cam.fov + ( camera.aspect < 1 ? 16 : 0 );
		const fov = baseFov + ( glider.velocity - glider.cfg.base ) * cam.fovK + glider.boost * cam.boostFov;
		camera.fov += ( fov - camera.fov ) * ( 1 - Math.exp( - dt * 3 ) );
		camera.updateProjectionMatrix();
		// kaskadne sjene trebaju nove podjele kad se promijeni vidno polje
		if ( sky.csmNode && sky.csmNode.camera && Math.abs( camera.fov - lastFov ) > 0.5 ) {

			sky.csmNode.updateFrustums();
			lastFov = camera.fov;

		}

	}

	// ------------------------------------------------------------ HUD: pokazivač cilja
	const arrow = $( 'arrow' );
	const marker = $( 'marker' );
	const markerDist = $( 'markerDist' );
	const ndc = new THREE.Vector3();

	function updatePointer() {

		let target = null;
		if ( state.screen === 'play' ) {

			if ( state.game === 'challenge' ) target = course.active?.center;
			else target = lanterns.nearestUnlit( glider.pos )?.pos;

		}

		if ( ! target ) {

			arrow.style.opacity = 0;
			marker.style.opacity = 0;
			return;

		}

		ndc.copy( target ).project( camera );
		const behind = ndc.z > 1;
		const W = innerWidth, H = innerHeight;
		const dist = Math.round( glider.pos.distanceTo( target ) );
		const calm = state.game === 'calm';
		arrow.classList.toggle( 'soft', calm );

		if ( ! behind && Math.abs( ndc.x ) < 0.9 && Math.abs( ndc.y ) < 0.85 ) {

			arrow.style.opacity = 0;
			marker.style.opacity = dist > 40 ? ( calm ? 0.7 : 1 ) : 0;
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
			arrow.style.opacity = calm ? 0.55 : 1;
			arrow.style.transform = `translate(${W * 0.5 + Math.cos( ang ) * rx}px, ${H * 0.5 - Math.sin( ang ) * ry}px) rotate(${- ang}rad)`;

		}

	}

	// pomoć pri tlu (mirni let): gleda teren ispred i ne da nosu ispod sigurne putanje
	function groundAssist() {

		if ( state.game !== 'calm' || state.screen !== 'play' ) return undefined;
		let need = - Infinity;
		const f = glider.forward;
		const hl = Math.hypot( f.x, f.z ) || 1;
		for ( const d of [ 15, 35, 60, 90 ] ) {

			const x = glider.pos.x + f.x / hl * d, z = glider.pos.z + f.z / hl * d;
			const g = Math.max( heightAt( x, z ), 0 ) + 14;
			need = Math.max( need, Math.atan2( g - glider.pos.y, d ) );

		}

		return need > - 0.15 ? Math.min( 0.55, need + 0.05 ) : undefined;

	}

	// ------------------------------------------------------------ petlja
	const clock = new THREE.Timer();
	const prevPos = new THREE.Vector3();
	let perfAcc = 0, perfFrames = 0, perfCheckT = 0;
	const timerFill = $( 'timerFill' );
	const timerText = $( 'timerText' );
	const fadeEl = $( 'fade' );

	if ( params.has( 'capture' ) ) {

		// dijagnostika: renderiraj u teksturu i iscrtaj u 2D canvas (headless preglednici ne prikazuju WebGPU canvas)
		window.__capture = async () => {

			const w = renderer.domElement.width, h = renderer.domElement.height;
			const rt = new THREE.RenderTarget( w, h );
			const quad = new THREE.QuadMesh( new THREE.NodeMaterial() );
			quad.material.fragmentNode = renderOutput( pipeline.outputNode );
			renderer.setRenderTarget( rt );
			quad.render( renderer );
			renderer.setRenderTarget( null );
			const px = await renderer.readRenderTargetPixelsAsync( rt, 0, 0, w, h );
			const cv = document.createElement( 'canvas' );
			cv.width = w; cv.height = h;
			cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1';
			const ctx = cv.getContext( '2d' );
			ctx.putImageData( new ImageData( new Uint8ClampedArray( px.buffer, px.byteOffset, w * h * 4 ), w, h ), 0, 0 );
			if ( ! renderer.backend.isWebGPUBackend ) {

				ctx.setTransform( 1, 0, 0, - 1, 0, h );
				ctx.drawImage( cv, 0, 0 );

			}

			document.body.appendChild( cv );
			rt.dispose();

		};

	}

	window.__game = { THREE, renderer, scene, camera, glider, course, lanterns, state, sky, heightAt, startGame, input };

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
		if ( state.screen === 'menu' ) {

			// autopilot za pozadinu izbornika: blagi krug na stalnoj visini
			ix = 0.22;
			iy = THREE.MathUtils.clamp( ( 160 - glider.pos.y ) * 0.02, - 0.4, 0.4 );

		}

		prevPos.copy( glider.pos );
		glider.update( dt, ix, iy, { limit: HALF * 0.85, minPitch: groundAssist() } );

		if ( state.screen === 'play' && dt > 0 ) {

			const ground = Math.max( heightAt( glider.pos.x, glider.pos.z ), 0 );
			const hit = glider.pos.y < ground + 1.0;

			if ( state.game === 'challenge' ) {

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

				if ( hit ) endChallenge( 'crash' );
				else if ( state.time <= 0 ) {

					state.time = 0;
					endChallenge( 'time' );

				}

				const tf = Math.max( 0, state.time ) / 30;
				timerFill.style.transform = `scaleX(${Math.min( 1, tf )})`;
				timerFill.classList.toggle( 'low', state.time < 8 );
				timerText.textContent = state.time.toFixed( 1 );

			} else {

				const lit = lanterns.check( glider.pos );
				if ( lit ) {

					sparks.burst( lit.pos, 50, { speed: 12, size: 0.8, color: [ 3, 1.5, 0.5 ], life: 1.8 } );
					audio.lantern( lanterns.litCount );
					bloomPass.strength.value = 0.6;
					store.set( 'krila.lanterns', JSON.stringify( lanterns.litIndices() ) );
					$( 'lit' ).textContent = `${lanterns.litCount} / ${lanterns.count}`;
					if ( lanterns.litCount === lanterns.count ) toast( 'Svi lampioni gore! Nebo je tvoje.', 5000 );
					else toast( `Lampion upaljen · ${lanterns.litCount} / ${lanterns.count}`, 1800 );

				}

				if ( hit ) calmRecover();

			}

		}

		bloomPass.strength.value += ( BLOOM_BASE - bloomPass.strength.value ) * ( 1 - Math.exp( - dt * 3 ) );
		state.fade = Math.max( 0, state.fade - dt * 0.8 );
		fadeEl.style.opacity = state.fade;

		course.update( dt );
		lanterns.update( dt, camera );
		sparks.update( dt );
		updateCamera( dt );
		glider.updateTrails( dt, camera );
		sky.update( glider.pos );
		terrain.userData.update( camera );
		if ( trees ) trees.userData.update( camera );
		if ( clouds ) clouds.userData.update( camera );
		updateSunRays();
		audio.setWind( glider.velocity, state.screen === 'play', state.game === 'calm' );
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

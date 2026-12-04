// Skrivena uvala: učitavanje, scena, post-obrada (GTAO, TRAA, bloom, gradiranje) i igra.
import * as THREE from 'three/webgpu';
import {
	pass, mrt, output, normalView, velocity, packNormalToRGB, unpackRGBToNormal, sample, uniform, screenUV, length,
	smoothstep, mix, float, vec3, vec4, Fn, luminance, renderOutput
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';

import { generateWorld, makeSampler, WalkMap } from './world.js';
import { loadSkyTexture, createSky, SUN_DIR, night, skyExposure } from './sky.js';
import { loadGroundTextures, packGroundTextures, createTerrain, waterLevel } from './terrain.js';
import { createWater } from './water.js';
import { loadModel, instantiate, trs, worldTriangles, LAYOUT, scatter, wind } from './props.js';
import { createGrass, grassRange } from './grass.js';
import { Items, Fire } from './items.js';
import { Controls, Player, store } from './player.js';
import { Ambience } from './audio.js';

const $ = id => document.getElementById( id );
const params = new URLSearchParams( location.search );
// dijagnostika: ?no=grass,trees,shrubs,props,ship,water,reflect,post,ao,aa,bloom,shadows,csm
const off = new Set( ( params.get( 'no' ) || '' ).split( ',' ) );
const nextFrame = () => new Promise( r => requestAnimationFrame( () => r() ) );

let progress = 0, progressTotal = 1;
const setLoading = ( t, p ) => {

	if ( t ) $( 'loadText' ).textContent = t;
	if ( p !== undefined ) $( 'loadBar' ).style.width = `${Math.round( p * 100 )}%`;

};

const tick = label => {

	progress ++;
	setLoading( label, 0.1 + 0.62 * progress / progressTotal );

};

function buildWorld() {

	return new Promise( resolve => {

		let worker;
		try {

			worker = new Worker( new URL( './worldWorker.js', import.meta.url ), { type: 'module' } );

		} catch ( e ) {

			resolve( generateWorld() );
			return;

		}

		worker.onmessage = e => {

			resolve( e.data );
			worker.terminate();

		};
		worker.onerror = e => {

			e.preventDefault?.();
			worker.terminate();
			resolve( generateWorld() );

		};
		worker.postMessage( 0 );

	} );

}

async function main() {

	// ------------------------------------------------------------ renderer
	setLoading( 'Pokrećem grafiku…', 0.02 );
	await nextFrame();
	const renderer = new THREE.WebGPURenderer( { antialias: false, forceWebGL: params.has( 'webgl' ) } );
	const maxDPR = Math.min( window.devicePixelRatio || 1, params.has( 'dpr' ) ? parseFloat( params.get( 'dpr' ) ) : 2 );
	let dpr = Math.min( maxDPR, 1.75 );
	renderer.setPixelRatio( dpr );
	renderer.setSize( innerWidth, innerHeight );
	renderer.toneMapping = THREE.AgXToneMapping;
	renderer.toneMappingExposure = params.has( 'exp' ) ? parseFloat( params.get( 'exp' ) ) : 0.42;
	const baseExposure = renderer.toneMappingExposure;
	renderer.shadowMap.enabled = ! off.has( 'shadows' );
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	$( 'app' ).appendChild( renderer.domElement );
	renderer.onDeviceLost = info => window.__showError?.( 'WebGPU uređaj izgubljen: ' + ( info?.message || '' ) );
	await renderer.init();
	$( 'backend' ).textContent = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';

	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera( 68, innerWidth / innerHeight, 0.06, 9000 );

	// ------------------------------------------------------------ učitavanje (paralelno)
	setLoading( 'Oblikujem uvalu…', 0.05 );
	const modelNames = new Set( [
		...LAYOUT.cliffs.map( c => c[ 0 ] ), ...LAYOUT.shelves.map( c => c[ 0 ] ), ...LAYOUT.trees.map( c => c[ 0 ] ),
		...LAYOUT.props.map( c => c[ 0 ] ), 'modular_wooden_pier', 'ship_pinnace', 'boulder_01', 'sand_rocks_small_01',
		'shrub_02', 'shrub_04', 'shrub_sorrel_01'
	] );
	if ( off.has( 'ship' ) ) modelNames.delete( 'ship_pinnace' );
	progressTotal = modelNames.size + 5 + 1 + LAYOUT.items.length + 1;
	const models = {};
	const [ world, skyTex, ground ] = await Promise.all( [
		buildWorld().then( w => ( tick( 'Uvala oblikovana' ), w ) ),
		loadSkyTexture( 'assets/' ).then( t => ( tick( 'Nebo' ), t ) ),
		loadGroundTextures( 'assets/tex/', () => tick( 'Kamenčići, pijesak, zemlja…' ) ),
		...[ ...modelNames ].map( n => loadModel( n ).then( m => {

			models[ n ] = m;
			tick( 'Modeli…' );

		} ) )
	] );

	const heightAt = makeSampler( world.H );
	const shoreAt = makeSampler( world.S );
	const beachAt = makeSampler( world.B );
	const grassAt = makeSampler( world.G );

	// ------------------------------------------------------------ nebo, teren, more
	setLoading( 'Slikam nebo…', 0.74 );
	await nextFrame();
	const sky = createSky( renderer, scene, skyTex, { csm: ! off.has( 'csm' ), shadows: ! off.has( 'shadows' ) } );
	const terrain = createTerrain( world, packGroundTextures( renderer, ground ) );
	scene.add( terrain );
	if ( ! off.has( 'water' ) ) scene.add( createWater( { reflections: ! off.has( 'reflect' ), sunColor: sky.sunColor, sunIntensity: sky.sun.intensity } ) );

	// ------------------------------------------------------------ modeli
	setLoading( 'Slažem stijene i masline…', 0.78 );
	await nextFrame();
	const walk = new WalkMap( heightAt );
	const colliders = [];
	const add = ( name, mats, opts = {} ) => {

		if ( ! models[ name ] || ! mats.length ) return null;
		const g = instantiate( models[ name ], mats, { sunColor: sky.sunColor, ...opts } );
		scene.add( g );
		return g;

	};

	const byModel = list => {

		const m = {};
		for ( const e of list ) ( m[ e[ 0 ] ] ||= [] ).push( e );
		return m;

	};

	// litice i stjenovite police (po njima se može hodati)
	for ( const [ name, list ] of Object.entries( byModel( LAYOUT.cliffs ) ) ) {

		colliders.push( add( name, list.map( ( [ , x, y, z, ry, s ] ) => trs( x, y, z, ry, s ) ) ) );

	}

	for ( const [ name, list ] of Object.entries( byModel( LAYOUT.shelves ) ) ) {

		colliders.push( add( name, list.map( ( [ , x, y, z, ry, s ] ) => trs( x, heightAt( x, z ) + y - 0.08, z, ry, s ) ) ) );

	}

	// mol
	const [ px, py, pz, pry ] = LAYOUT.pier;
	const pier = add( 'modular_wooden_pier', [ trs( px, py, pz, pry, 1 ) ] );
	colliders.push( pier );
	if ( models.ship_pinnace ) {

		const [ sx, sy, sz, sry ] = LAYOUT.ship;
		add( 'ship_pinnace', [ trs( sx, sy, sz, sry, 1 ) ], { receive: true } );

	}

	// masline
	if ( ! off.has( 'trees' ) ) {

		for ( const [ name, list ] of Object.entries( byModel( LAYOUT.trees ) ) ) {

			add( name, list.map( ( [ , x, z, ry, s ] ) => trs( x, heightAt( x, z ) - 0.15, z, ry, s ) ) );
			for ( const [ , x, z, , s ] of list ) walk.addColumn( x, z, 0.32 * s, heightAt( x, z ) + 3 );

		}

	}

	// kamenje i grmlje razbacano po brdu
	const boulders = scatter( heightAt, shoreAt, 26, 5, ( { s, h, sl } ) => s > 4 && h > 0.8 && sl < 1.6 );
	colliders.push( add( 'boulder_01', boulders.map( b => trs( b.x, b.h - 0.25, b.z, b.r * 6.28, 0.7 + b.r2 * 1.6, ( b.r - 0.5 ) * 0.3 ) ) ) );
	const pebblesRocks = scatter( heightAt, shoreAt, 10, 9, ( { s, h } ) => s > - 1 && s < 9 && h > - 0.3 && beachAt( 0, 0 ) >= 0 );
	add( 'sand_rocks_small_01', pebblesRocks.filter( b => beachAt( b.x, b.z ) > 0.6 ).map( b => trs( b.x, b.h - 0.12, b.z, b.r * 6.28, 0.8 + b.r2 * 0.6 ) ) );
	if ( ! off.has( 'shrubs' ) ) {

		const shrubs = scatter( heightAt, shoreAt, 70, 12, ( { s, h, sl, x, z } ) => s > 14 && h > 1 && sl < 1.3 && grassAt( x, z ) < 0.75 );
		add( 'shrub_02', shrubs.slice( 0, 34 ).map( b => trs( b.x, b.h - 0.1, b.z, b.r * 6.28, 0.8 + b.r2 * 0.6 ) ) );
		add( 'shrub_04', shrubs.slice( 34, 58 ).map( b => trs( b.x, b.h - 0.05, b.z, b.r * 6.28, 1.2 + b.r2 * 1.2 ) ) );
		add( 'shrub_sorrel_01', shrubs.slice( 58 ).map( b => trs( b.x, b.h - 0.02, b.z, b.r * 6.28, 2 + b.r2 ) ) );

	}

	// rekviziti
	if ( ! off.has( 'props' ) ) {

		for ( const [ name, list ] of Object.entries( byModel( LAYOUT.props ) ) ) {

			colliders.push( add( name, list.map( ( [ , x, z, ry, s, yo ] ) => trs( x, walk.at( x, z ) + yo - 0.02, z, ry, s ) ) ) );

		}

	}

	// mreža hodanja: vrhovi svih stijena, mola, rekvizita
	for ( const g of colliders ) {

		if ( ! g ) continue;
		for ( const tri of worldTriangles( g ) ) walk.addTriangles( tri, tri.length / 9 );

	}

	// trava
	setLoading( 'Sijem travu…', 0.84 );
	await nextFrame();
	const grass = off.has( 'grass' ) ? null : createGrass( world, heightAt, sky.sunColor, { density: params.has( 'q' ) && params.get( 'q' ) === 'low' ? 14 : 30 } );
	if ( grass ) scene.add( grass );

	// predmeti i vatra
	const items = new Items( scene, LAYOUT, walk );
	await items.load( () => tick( 'Mornarove stvari…' ) );
	const [ fx, fz ] = [ LAYOUT.props.find( p => p[ 0 ] === 'stone_fire_pit' )[ 1 ], LAYOUT.props.find( p => p[ 0 ] === 'stone_fire_pit' )[ 2 ] ];
	const fire = new Fire( scene, fx, heightAt( fx, fz ), fz );

	// ------------------------------------------------------------ post-obrada
	const pipeline = new THREE.RenderPipeline( renderer );
	const scenePass = pass( scene, camera );
	const useAO = ! off.has( 'ao' ) && ! off.has( 'post' );
	const useAA = ! off.has( 'aa' ) && ! off.has( 'post' );
	if ( useAO || useAA ) {

		scenePass.setMRT( mrt( { output, normal: packNormalToRGB( normalView ), velocity } ) );
		scenePass.getTexture( 'normal' ).type = THREE.UnsignedByteType;

	}

	const sceneColor = scenePass.getTextureNode( 'output' );
	const sceneDepth = scenePass.getTextureNode( 'depth' );
	let lit = sceneColor;
	let aoPass = null;
	if ( useAO ) {

		const sceneNormal = sample( c => unpackRGBToNormal( scenePass.getTextureNode( 'normal' ).sample( c ) ) );
		aoPass = ao( sceneDepth, sceneNormal, camera );
		aoPass.resolutionScale = 0.5;
		aoPass.radius.value = 0.6;
		aoPass.thickness.value = 1.5;
		aoPass.samples.value = 12;
		const aoTex = aoPass.getTextureNode();
		lit = vec4( sceneColor.rgb.mul( mix( float( 1 ), aoTex.r, 0.75 ) ), sceneColor.a );

	}

	let aa = lit;
	if ( useAA ) aa = traa( lit, sceneDepth, scenePass.getTextureNode( 'velocity' ), camera );

	const bloomStrength = uniform( 0.16 );
	const bloomPass = off.has( 'bloom' ) ? null : bloom( vec4( aa.rgb.min( vec3( 10 ) ), 1 ), 0.16, 0.5, 3.2 );
	if ( bloomPass ) bloomPass.strength = bloomStrength;
	const vignetteAmt = uniform( 0.3 );
	const fadeAmt = uniform( 0 );
	const graded = Fn( () => {

		let c = aa.rgb;
		if ( bloomPass ) c = c.add( bloomPass.rgb );
		const lum = luminance( c );
		// hladnije sjene, toplija svjetla
		const toned = c.mul( mix( vec3( 0.93, 1.0, 1.07 ), vec3( 1.05, 1.0, 0.94 ), smoothstep( 0.02, 0.8, lum ) ) );
		const sat = mix( vec3( luminance( toned ) ), toned, 1.08 );
		const d = length( screenUV.sub( 0.5 ).mul( vec3( 1.25, 1, 0 ).xy ) );
		const vig = mix( float( 1 ), float( 1 ).sub( vignetteAmt ), smoothstep( 0.3, 0.95, d ) );
		return vec4( sat.mul( vig ).mul( float( 1 ).sub( fadeAmt ) ), 1 );

	} )();
	pipeline.outputNode = off.has( 'post' ) ? sceneColor : graded;

	// ------------------------------------------------------------ igrač i igra
	const controls = new Controls( $( 'touch' ), $( 'stick' ), $( 'knob' ) );
	const player = new Player( walk, camera );
	const audio = new Ambience();
	const SPAWN = [ - 3, 21, 0.05 ];
	player.place( ...SPAWN );

	const surfaceAt = ( x, z ) => {

		const t = heightAt( x, z ), w = walk.at( x, z );
		if ( t < 0.02 && w - t < 0.2 ) return 'water';
		if ( w - t > 0.25 ) return Math.abs( x - LAYOUT.pier[ 0 ] ) < 3 && z < 12 ? 'wood' : 'soil';
		if ( shoreAt( x, z ) < 13 && beachAt( x, z ) > 0.5 ) return 'pebbles';
		return grassAt( x, z ) > 0.35 ? 'grass' : 'soil';

	};

	player.onStep = sp => audio.step( surfaceAt( player.pos.x, player.pos.z ), sp );

	const loadFound = () => {

		try {

			return JSON.parse( store.get( 'uvala.found' ) || '[]' );

		} catch ( e ) {

			return [];

		}

	};

	const state = { screen: 'menu', paused: false, ending: 0, ended: store.get( 'uvala.ended' ) === '1', t: 0 };
	items.reset( loadFound() );
	const TOTAL = LAYOUT.items.length;
	const show = ( id, on ) => $( id ).classList.toggle( 'hidden', ! on );

	const updateMenu = () => {

		const n = items.count;
		$( 'menuProgress' ).textContent = n ? `Pronađeno: ${n} / ${TOTAL}` : '';
		$( 'play' ).textContent = n ? 'Nastavi' : 'Istraži';
		show( 'restart', n > 0 );

	};

	updateMenu();

	let cardTimer = 0;
	function card( title, text, ms = 9000 ) {

		$( 'cardTitle' ).textContent = title;
		$( 'cardText' ).textContent = text;
		$( 'card' ).classList.add( 'on' );
		clearTimeout( cardTimer );
		cardTimer = setTimeout( () => $( 'card' ).classList.remove( 'on' ), ms );

	}

	let toastTimer = 0;
	function toast( text, ms = 3500 ) {

		$( 'toast' ).textContent = text;
		$( 'toast' ).classList.add( 'on' );
		clearTimeout( toastTimer );
		toastTimer = setTimeout( () => $( 'toast' ).classList.remove( 'on' ), ms );

	}

	const setCount = () => {

		$( 'count' ).textContent = `${items.count} / ${TOTAL}`;

	};

	function start() {

		audio.init();
		state.screen = 'play';
		controls.enabled = true;
		show( 'menu', false );
		show( 'hud', true );
		setCount();
		if ( ! items.count ) {

			setTimeout( () => card( 'Pismo starog mornara', 'Ostavio sam sedam svojih stvari po ovoj uvali. Pronađi ih polako, bez žurbe – svaka ima svoju priču. Kad ih sve skupiš, dođi do škrinje kraj ognjišta.', 11000 ), 1200 );

		} else if ( items.count === TOTAL && ! state.ended ) toast( 'Sve si pronašao. Odnesi ih do škrinje kraj ognjišta.' );

	}

	$( 'play' ).addEventListener( 'click', start );
	$( 'restart' ).addEventListener( 'click', () => {

		store.set( 'uvala.found', '[]' );
		store.set( 'uvala.ended', '0' );
		state.ended = false;
		state.ending = 0;
		items.reset( [] );
		player.place( ...SPAWN );
		updateMenu();

	} );
	const setPause = p => {

		state.paused = p;
		show( 'pause', p );
		controls.enabled = ! p;
		controls.release();
		if ( p ) audio.suspend(); else audio.init();

	};

	$( 'pauseBtn' ).addEventListener( 'click', () => setPause( true ) );
	$( 'resume' ).addEventListener( 'click', () => setPause( false ) );
	$( 'pauseMenu' ).addEventListener( 'click', () => {

		setPause( false );
		state.screen = 'menu';
		controls.enabled = false;
		show( 'hud', false );
		show( 'menu', true );
		updateMenu();

	} );
	$( 'sens' ).value = controls.sens;
	$( 'sens' ).addEventListener( 'input', e => {

		controls.sens = parseFloat( e.target.value );
		store.set( 'uvala.sens', String( controls.sens ) );

	} );
	document.addEventListener( 'visibilitychange', () => {

		if ( document.hidden && state.screen === 'play' ) setPause( true );

	} );

	// ------------------------------------------------------------ priprema shadera
	setLoading( 'Pripremam shadere…', 0.9 );
	await nextFrame();
	camera.updateMatrixWorld();
	grass?.userData.update( camera );
	try {

		if ( ! params.has( 'nocompile' ) ) await renderer.compileAsync( scene, camera );

	} catch ( e ) {

		console.warn( 'compileAsync', e );

	}

	setLoading( 'Spremno', 1 );

	// izbornik: kamera polako kruži iznad plaže
	const menuCam = t => {

		const a = - 0.35 + Math.sin( t * 0.05 ) * 0.35;
		camera.position.set( Math.sin( a ) * 26, 9 + Math.sin( t * 0.07 ) * 1.5, 30 + Math.cos( a ) * 6 );
		camera.lookAt( Math.sin( a ) * 8 - 4, 1, - 30 );

	};

	// snimka za testiranje bez prikaza (headless)
	if ( params.has( 'capture' ) ) {

		window.__capture = async ( frames = 1 ) => {

			for ( let i = 0; i < frames - 1; i ++ ) {

				camera.updateMatrixWorld();
				pipeline.render();
				await nextFrame();

			}

			const w = renderer.domElement.width, h = renderer.domElement.height;
			const rt = new THREE.RenderTarget( w, h );
			const quad = new THREE.QuadMesh( new THREE.NodeMaterial() );
			quad.material.fragmentNode = renderOutput( pipeline.outputNode );
			renderer.setRenderTarget( rt );
			quad.render( renderer );
			renderer.setRenderTarget( null );
			const px = await renderer.readRenderTargetPixelsAsync( rt, 0, 0, w, h );
			const cv = document.createElement( 'canvas' );
			cv.width = w;
			cv.height = h;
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

	window.__game = { THREE, renderer, scene, camera, player, controls, items, state, walk, heightAt, shoreAt, start, sky, pipeline, LAYOUT, night, skyExposure };

	show( 'loading', false );
	show( 'menu', ! params.has( 'nomenu' ) );

	// ------------------------------------------------------------ petlja
	const clock = new THREE.Timer();
	let fpsAcc = 0, fpsN = 0, fpsT = 0, lowT = 0, highT = 0;
	const sunBase = sky.sun.intensity;
	let lastPlace = 0;

	renderer.setAnimationLoop( () => {

		clock.update();
		const raw = clock.getDelta();
		let dt = Math.min( raw, 1 / 20 );
		if ( state.paused ) dt = 0;
		state.t += dt;

		controls.update( dt );
		if ( state.screen === 'play' && ! state.paused ) {

			player.update( dt, controls, controls.consumeLook() );

			const picked = items.update( dt, camera, player.pos );
			if ( picked ) {

				audio.chime( items.count );
				store.set( 'uvala.found', JSON.stringify( [ ...items.found ] ) );
				setCount();
				$( 'hudCount' ).classList.remove( 'pulse' );
				void $( 'hudCount' ).offsetWidth;
				$( 'hudCount' ).classList.add( 'pulse' );
				card( `${picked.name} · ${items.count} / ${TOTAL}`, picked.text );
				if ( items.count === TOTAL ) setTimeout( () => toast( 'Sve si pronašao. Odnesi ih do škrinje kraj ognjišta.', 6000 ), 9500 );

			}

			// kraj: kod škrinje sa svim stvarima
			if ( items.count === TOTAL && ! state.ended ) {

				const [ cx, cz ] = LAYOUT.chest;
				if ( Math.hypot( player.pos.x - cx, player.pos.z - cz ) < 2.6 ) {

					state.ended = true;
					store.set( 'uvala.ended', '1' );
					audio.chime( 0 );
					setTimeout( () => audio.chime( 3 ), 600 );
					audio.fire( true );
					card( 'Hvala ti', 'Sve je opet na svom mjestu. Sunce može zaći. Sjedni uz vatru i slušaj more – ova je uvala sada i tvoja.', 14000 );

				}

			}

			if ( state.t - lastPlace > 0.5 ) {

				lastPlace = state.t;
				audio.setPlace( Math.max( 0, shoreAt( player.pos.x, player.pos.z ) ), night.value );

			}

		} else if ( state.screen === 'menu' ) {

			items.update( 0, camera, new THREE.Vector3( 1e5, 0, 1e5 ) );
			menuCam( performance.now() * 0.001 );

		}

		// zalazak u noć nakon kraja
		const nightTarget = state.ended ? 1 : 0;
		state.ending += ( nightTarget - state.ending ) * ( 1 - Math.exp( - dt * 0.08 ) );
		const e = state.ending;
		night.value = THREE.MathUtils.smoothstep( e, 0.05, 0.95 );
		sky.sun.intensity = sunBase * ( 1 - THREE.MathUtils.smoothstep( e, 0.0, 0.6 ) );
		scene.environmentIntensity = 1 - 0.93 * night.value;
		renderer.toneMappingExposure = baseExposure * ( 1 + night.value * 0.6 );
		fire.update( dt, state.ended );

		// lagano zapljuskivanje
		waterLevel.value = Math.sin( state.t * 0.55 ) * 0.035 + Math.sin( state.t * 0.21 + 1 ) * 0.025;
		wind.value = 0.8 + Math.sin( state.t * 0.13 ) * 0.25 + Math.sin( state.t * 0.31 ) * 0.1;

		camera.updateMatrixWorld();
		grass?.userData.update( camera );
		if ( sky.csmNode ) sky.csmNode.updateFrustums?.();

		if ( ! params.has( 'capture' ) ) pipeline.render();

		// fps i dinamička rezolucija
		fpsAcc += raw;
		fpsN ++;
		fpsT += raw;
		if ( fpsT > 0.5 ) {

			const avg = fpsAcc / fpsN;
			$( 'fps' ).textContent = `${Math.round( 1 / avg )} fps · ${dpr.toFixed( 2 )}x`;
			if ( state.screen === 'play' && ! params.has( 'dpr' ) ) {

				if ( avg > 1 / 50 ) lowT ++; else lowT = 0;
				if ( avg < 1 / 59 ) highT ++; else highT = 0;
				if ( lowT >= 3 && dpr > 1.0 ) {

					dpr = Math.max( 1.0, dpr - 0.15 );
					renderer.setPixelRatio( dpr );
					lowT = 0;

				} else if ( highT >= 10 && dpr < maxDPR ) {

					dpr = Math.min( maxDPR, dpr + 0.1 );
					renderer.setPixelRatio( dpr );
					highT = 0;

				}

			}

			fpsAcc = fpsN = fpsT = 0;

		}

	} );

	addEventListener( 'resize', () => {

		camera.aspect = innerWidth / innerHeight;
		camera.updateProjectionMatrix();
		renderer.setSize( innerWidth, innerHeight );

	} );

}

main().catch( e => window.__showError?.( e ) );

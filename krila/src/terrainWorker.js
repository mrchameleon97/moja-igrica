// Web Worker: generira teren izvan glavne niti da se sučelje ne zamrzne.
import { generateTerrain } from './terrainGen.js';

self.onmessage = e => {

	const { heights, tex } = generateTerrain( {
		...e.data,
		onProgress: ( p, msg ) => self.postMessage( { type: 'progress', p, msg } )
	} );
	self.postMessage( { type: 'done', heights, tex }, [ heights.buffer, tex.buffer ] );

};

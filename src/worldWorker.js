// Generiranje terena uvale u pozadini (da se učitavanje ne zamrzne).
import { generateWorld } from './world.js';

self.onmessage = () => {

	const w = generateWorld();
	self.postMessage( w, [ w.H.buffer, w.S.buffer, w.B.buffer, w.G.buffer ] );

};

// vremenska crta: [t, js] – js se izvrši kad simulacija prijeđe t (sekunde)
module.exports = {
	idle: { T: 8, ev: [] },
	walk: { T: 8, ev: [ [ 0.5, 'L.ch.input.set(0,0.6)' ], [ 5, 'L.ch.input.set(0,0)' ] ] },
	run: { T: 8, ev: [ [ 0.5, 'L.ch.input.set(0,1)' ], [ 5, 'L.ch.input.set(0,0)' ] ] },
	turn90: { T: 4, ev: [ [ 0.5, 'L.ch.input.set(0.3,0)' ], [ 0.9, 'L.ch.input.set(0,0)' ] ] },
	turn180: { T: 5, ev: [ [ 0.5, 'L.ch.input.set(0,-0.3)' ], [ 1.1, 'L.ch.input.set(0,0)' ] ] },
	walkturn: { T: 8, ev: [ [ 0.3, 'L.ch.input.set(0,0.6)' ], [ 3, 'L.ch.input.set(0.6,0)' ], [ 6, 'L.ch.input.set(0,0)' ] ] },
	wave: { T: 8, ev: [ [ 0.3, 'L.startEmote("wave")' ] ] },
	bow: { T: 6.5, ev: [ [ 0.3, 'L.startEmote("bow")' ] ] },
	guide: { T: 5, ev: [ [ 0.3, 'L.startEmote("guide")' ] ] },
	cheer: { T: 4, ev: [ [ 0.3, 'L.startEmote("cheer")' ] ] },
	dance: { T: 23, ev: [ [ 0.3, 'L.startEmote("dance")' ] ] },
	uphill: { T: 6, ev: [ [ 0, "const c=L.ch;c.pos.set(-5.5,0,-3.2);c.y=L.island.groundAt(-5.5,-3.2);c.heading=-0.01;L.cam.yaw=-0.01+Math.PI;L.animate(0.001);for(const k of ['L','R']){L.feet[k].planted=false;L.feet[k].w=0;}" ], [ 0.3, 'L.ch.input.set(0,0.6)' ], [ 4.5, 'L.ch.input.set(0,0)' ] ] },
	downhill: { T: 6, ev: [ [ 0, "const c=L.ch;c.pos.set(-5.5,0,2.5);c.y=L.island.groundAt(-5.5,2.5);c.heading=3.13;L.cam.yaw=3.13+Math.PI;L.animate(0.001);for(const k of ['L','R']){L.feet[k].planted=false;L.feet[k].w=0;}" ], [ 0.3, 'L.ch.input.set(0,0.6)' ], [ 4.5, 'L.ch.input.set(0,0)' ] ] },
	slopestand: { T: 5, ev: [ [ 0, "const c=L.ch;c.pos.set(-5.5,0,0);c.y=L.island.groundAt(-5.5,0);c.heading=1.56;L.cam.yaw=1.56+Math.PI;L.animate(0.001);for(const k of ['L','R']){L.feet[k].planted=false;L.feet[k].w=0;}" ] ] },
	slopestand2: { T: 5, ev: [ [ 0, "const c=L.ch;c.pos.set(-5.5,0,0);c.y=L.island.groundAt(-5.5,0);c.heading=-0.01;L.cam.yaw=-0.01+Math.PI;L.animate(0.001);for(const k of ['L','R']){L.feet[k].planted=false;L.feet[k].w=0;}" ] ] },
};


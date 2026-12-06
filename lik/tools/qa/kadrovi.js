// node film.js lik scenarij "t1,t2,..." out_prefix [kutevi npr "0,90"]
const { chromium } = require('playwright');
const SC = require('./scenarios.js');
const [,, lik, sc, ts, out, angs] = process.argv;
const times = ts.split(',').map(Number), A = (angs || '0,90').split(',').map(Number);
(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: +(process.env.W||300), height: +(process.env.H||460) } });
  const ROOT=require('path').resolve(__dirname,'../../..'), fs=require('fs');
  await p.route('http://lik.local/**', r => { const u=new URL(r.request().url()); let f=ROOT+decodeURIComponent(u.pathname); if (f.endsWith('/')) f+='index.html'; if (!fs.existsSync(f)) return r.fulfill({status:404}); return r.fulfill({ path: f }); });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto(`http://lik.local/lik/?capture&webgl&no=aa,ao,bloom${process.env.NO||""}&lik=${lik}`);
  await p.waitForFunction(() => document.getElementById('loading').classList.contains('hidden'), null, { timeout: 400000 });
  await p.evaluate(() => { document.getElementById('menu').style.display='none'; document.getElementById('menuBtn').style.display='none'; document.getElementById('dbg').style.display='none';
    window.__camHook = cam => { const L = window.__lik, c = L.ch, a = c.heading + (window.__ang||0) * Math.PI / 180, d = +(window.__D||4.2);
      const hy = window.__HY ?? 0.92; const tx = c.pos.x, tz = c.pos.z, ty = L.root.position.y + hy;
      cam.position.set(tx + Math.sin(a) * d, ty + 0.05, tz + Math.cos(a) * d); cam.lookAt(tx, ty, tz); cam.fov = 28; cam.updateProjectionMatrix(); }; });
  if (process.env.HY) await p.evaluate(`window.__HY=${process.env.HY};window.__D=${process.env.D||4.2}`);
  const ev = SC[sc].ev, dt = 1/30; let ei = 0, k = 0;
  for (const t of times) {
    while (k * dt < t) { let js=''; while (ei < ev.length && ev[ei][0] <= k*dt) js += ev[ei++][1] + ';'; await p.evaluate(`(()=>{const L=window.__lik;${js};L.animate(${dt})})()`); k++; }
    for (const a of A) { await p.evaluate(`window.__ang=${a}`); await p.evaluate(() => window.__render(2)); await p.screenshot({ path: `${out}_${t}_${a}.png` }); }
  }
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

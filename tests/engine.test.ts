// The example game has known mistakes, and a twin without them: so both what is missed and what is accused wrongly can be seen.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Action, Trace } from '../core/model.ts';
import { makeExample } from '../app/example.ts';
import { Chrome } from '../engine/chrome.ts';
import { hunt } from '../engine/hunt.ts';
import { keysIn } from '../engine/keys.ts';
import { Frozen, Game } from '../engine/page.ts';
import { replay, shorten } from '../engine/replay.ts';
import { findPage, serve } from '../engine/serve.ts';

const dir = mkdtempSync(join(tmpdir(), 'gs-'));
let chrome: Chrome;
let bad: Awaited<ReturnType<typeof serve>>;
let good: typeof bad;
const own: (typeof bad)[] = [];
before(async () => {
  chrome = await Chrome.start();
  bad = await serve(makeExample(join(dir, 'bad'), 'en', true));
  good = await serve(makeExample(join(dir, 'good'), 'en', false));
});
after(async () => {
  await chrome.stop();
  for (const s of [bad, good, ...own]) s.close();
  rmSync(dir, { recursive: true, force: true });
});
const site = async (name: string, body: string, files: Record<string, string> = {}) => {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, 'index.html'), `<!doctype html><body style="margin:0">${body}`);
  for (const [f, s] of Object.entries(files)) writeFileSync(join(dir, name, f), s);
  const s = await serve(join(dir, name));
  own.push(s);
  return s.url;
};
const play = async (url: string, l: Action[], seed = 1) => {
  const g = await Game.open(chrome, { url, seed, size: [1280, 720] });
  try {
    for (const a of l) await g.act(a);
    return { bugs: g.bugs.map((b) => `${b.kind}: ${b.message}`), look: g.ended ? null : await g.look(), state: g.ended ? null : await g.call('typeof game === "undefined" ? null : JSON.stringify([game.page, game.coins, game.hp, game.things.length, game.t])'), g };
  } catch (e) {
    if (!(e instanceof Frozen)) throw e;
    return { bugs: g.bugs.map((b) => `${b.kind}: ${b.message}`), look: null, state: null, g };
  } finally {
    await g.close();
  }
};
const click = (y: number, x = 640): Action => ({ k: 'click', x, y });
const sail = click(240);
/** The way to each hidden mistake */
const WAYS: [string, RegExp, Action[]][] = [
  ['missing', /^missing: .*moon\.png/, []],
  ['error', /^error: TypeError.*heals/, [sail, { k: 'key', code: 'KeyE', ms: 60 }]],
  ['text', /^text: Caught NaN%/, [sail, { k: 'key', code: 'KeyQ', ms: 60 }]],
  ['nan', /^nan: fillRect/, [sail, { k: 'keys', codes: ['ArrowLeft'], ms: 9800 }]],
  ['damage', /^error: SyntaxError/, [sail, { k: 'key', code: 'KeyQ', ms: 60 }, { k: 'damage', name: 'paperboat' }]],
  ['freeze', /^freeze/, [click(310), click(340, 780), click(340, 780), click(340, 500)]],
];
test('every hidden mistake is seen, and none in the twin without mistakes', async () => {
  await Promise.all(WAYS.map(async ([name, re, l]) => {
    const [b, g] = await Promise.all([play(bad.url, l), play(good.url, l)]);
    assert.ok(b.bugs.some((x) => re.test(x)), `${name}: ${b.bugs.join(' | ')}`);
    assert.deepEqual(g.bugs, [], `${name} in the good twin`);
  }));
});
test('the same steps lead to the same game, another seed to another one', async () => {
  const l: Action[] = [sail, { k: 'keys', codes: ['ArrowRight'], ms: 900 }, { k: 'wait', ms: 5000 }, { k: 'keys', codes: ['ArrowLeft'], ms: 2100 }];
  const [a, b, c] = await Promise.all([play(good.url, l, 7), play(good.url, l, 7), play(good.url, l, 8)]);
  assert.ok(a.state && a.state.includes('sail'));
  assert.equal(a.state, b.state);
  assert.deepEqual(a.look!.words, b.look!.words);
  assert.notEqual(a.state, c.state);
});
test('needless steps are left out', async () => {
  const t: Trace = { seed: 3, size: [1280, 720], actions: [{ k: 'move', x: 50, y: 50 }, click(310), click(440), { k: 'wait', ms: 2000 }, sail, { k: 'keys', codes: ['ArrowLeft'], ms: 400 }, { k: 'wheel', x: 9, y: 9, dy: 100 }, { k: 'key', code: 'KeyE', ms: 60 }] };
  const want = { key: (await replay({ chrome, url: bad.url }, t, { key: '', kind: 'error', same: (k) => k.startsWith('error|') })).hit!.key, kind: 'error' as const };
  const r = await shorten({ chrome, url: bad.url }, t, want, { until: () => false, parallel: 3 });
  assert.deepEqual(r.trace.actions.map((a) => a.k), ['click', 'key']);
  assert.ok((await replay({ chrome, url: bad.url }, r.trace, want)).hit);
  assert.equal((await replay({ chrome, url: good.url }, r.trace, want)).hit, null);
});
test('time belongs to the tester: timers, dates, animations, promises', async () => {
  const url = await site('time', `<p id="o"></p><style>@keyframes a{to{left:100px}}#b{position:absolute;animation:a 2s linear forwards}</style><i id="b">x</i><script>
const log=[];const t0=Date.now(),p0=performance.now();setTimeout(()=>log.push('t'+(Date.now()-t0)),3000);let n=0;const i=setInterval(()=>{if(++n===5)clearInterval(i)},100);
document.getElementById('b').addEventListener('animationend',()=>log.push('a'+Math.round((performance.now()-p0)/100)));
(async()=>{for(let k=0;k<4;k++)await new Promise(r=>setTimeout(r,250));log.push('p'+Math.round(performance.now()-p0))})();
let f=0;(function r(){f++;requestAnimationFrame(r)})();window.out=()=>({log,n,f,random:Math.random(),day:new Date().toISOString().slice(0,10)})</script>`);
  const g = await Game.open(chrome, { url, seed: 1, size: [1280, 720] });
  // However long the computer takes before the first step, the animation must not have run ahead
  await new Promise((r) => setTimeout(r, 700));
  const real = Date.now();
  await g.step(4000);
  assert.ok(Date.now() - real < 3500, 'faster than real time');
  const o = await g.call('out()');
  await g.close();
  assert.ok(o.log.includes('p1000') && o.log.includes('t3000'), o.log.join());
  assert.ok(o.log.some((x: string) => /^a(20|21)$/.test(x)), o.log.join());
  assert.deepEqual([o.n, o.day], [5, '2026-01-05']);
  assert.ok(o.f >= 239 && o.f <= 243, String(o.f));
});
test('an animation that the game moves on or plays again keeps its time', async () => {
  const url = await site('again', `<i id="b" style="position:absolute">x</i><script>
const log=[];const p0=performance.now();const at=(s)=>log.push(s+Math.round((performance.now()-p0)/100));const b=document.getElementById('b');
const a=b.animate([{left:0},{left:'90px'}],1000);let n=0;a.onfinish=()=>{at('a');if(++n<2)a.play()};
const c=b.animate([{top:0},{top:'90px'}],2000);c.currentTime=1500;c.onfinish=()=>at('c');
const d=b.animate([{opacity:0},{opacity:1}],2000);setTimeout(()=>{d.currentTime=1900},500);d.onfinish=()=>at('d');
const e=b.animate([{right:0},{right:'9px'}],800);setTimeout(()=>e.pause(),400);setTimeout(()=>e.play(),1400);e.onfinish=()=>at('e');window.out=()=>log</script>`);
  const g = await Game.open(chrome, { url, seed: 1, size: [1280, 720] });
  await new Promise((r) => setTimeout(r, 600));
  await g.step(3000);
  const o: string[] = await g.call('out()');
  await g.close();
  const when = (k: string) => o.filter((x) => x[0] === k).map((x) => Number(x.slice(1)));
  const near = (l: number[], want: number[]) => l.length === want.length && l.every((x, i) => Math.abs(x - want[i]) <= 1);
  assert.ok(near(when('a'), [10, 20]) && near(when('c'), [5]) && near(when('d'), [6]) && near(when('e'), [18]), o.join());
});
test('what a game may do is no mistake', async () => {
  const url = await site('calm', `<canvas id="c" width="800" height="500"></canvas><script>
fetch('/scores').then(r=>r.ok?r.json():null).catch(()=>{});fetch('https://example.com/ads.js').catch(()=>{});
const g=c.getContext('2d');g.fillText('undefined behaviour is no joke'.replace('undefined','Defined'),20,20);try{JSON.parse('{')}catch{}
window.open('https://example.com')?.focus();console.warn('careful');</script><a href="https://example.com">out</a>`);
  const r = await play(url, [{ k: 'wait', ms: 500 }, { k: 'click', x: 10, y: 515 }, { k: 'wait', ms: 500 }]);
  assert.deepEqual(r.bugs, []);
  assert.ok(!r.g.left);
  assert.deepEqual([...r.g.outside].length, 1, 'kept away from the internet');
});
test('words are read from canvases: letter by letter, from other canvases, upright', async () => {
  const url = await site('words', `<canvas id="c" width="800" height="500"></canvas><script>
const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,800,500);g.fillStyle='#000';g.font='20px sans-serif';g.textBaseline='middle';
[...'START'].forEach((x,i)=>g.fillText(x,100+i*15,100));['守','株','待','兔'].forEach((x,i)=>g.fillText(x,400,100+i*24));
const o=document.createElement('canvas');o.width=200;o.height=40;const q=o.getContext('2d');q.font='20px sans-serif';q.textBaseline='middle';q.fillText('Load game',10,20);g.drawImage(o,300,300);
g.fillText('出航',600,240);g.fillText('牌桌',600,310);</script>`);
  const { look } = await play(url, [{ k: 'wait', ms: 100 }]);
  const at = (t: string) => look!.targets.find((x) => x.t === t);
  for (const t of ['START', '守株待兔', 'Load game', '出航', '牌桌']) assert.ok(at(t), `${t} in ${look!.targets.map((x) => x.t).join('|')}`);
  assert.ok(Math.abs(at('Load game')!.y - 320) < 4 && at('Load game')!.x > 310 && at('Load game')!.x < 420);
});
test('a dead loop and a dead end', async () => {
  const { bugs } = await play(await site('dies', `<canvas id="c" width="800" height="500"></canvas><script>let n=0;const g=c.getContext('2d');(function f(){n++;g.fillRect(n,0,9,9);if(n===200)throw new Error('gone');requestAnimationFrame(f)})()</script>`), [{ k: 'wait', ms: 6000 }]);
  assert.deepEqual(bugs, ['error: Error: gone']);
  assert.ok((await replay({ chrome, url: bad.url, keys: ['KeyE'] }, { seed: 1, size: [1280, 720], actions: [click(380)] }, { key: 'stuck|x', kind: 'stuck' })).hit, 'lighthouse');
  assert.equal((await replay({ chrome, url: good.url, keys: ['KeyE'] }, { seed: 1, size: [1280, 720], actions: [click(380)] }, { key: 'stuck|x', kind: 'stuck' })).hit, null);
});
test('keys that a game knows are read from its code', () => {
  assert.deepEqual(new Set(keysIn(`addEventListener('keydown',e=>{if(e.code==='KeyW'||e.key==='z')a();switch(e.keyCode){case 32:b();break;case 37:c()}})`)), new Set(['KeyW', 'KeyZ', 'Space', 'ArrowLeft']));
  assert.deepEqual(keysIn('const a = 1'), []);
});
test('keys are found by the names that engines give them', () => {
  assert.deepEqual(new Set(keysIn(`me.input.bindKey(me.input.KEY.M,"mute");input.bindKey(KEY.SPACE,'fly');keydown`)), new Set(['KeyM', 'Space']));
});
test('which page is the game', () => {
  for (const [n, files] of Object.entries({ built: { 'dist/index.html': '<script src="a.js"></script>', 'index.html': '<script type="module" src="/src/main.ts"></script>' }, raw: { 'index.html': '<script type="module" src="/src/main.ts"></script>' }, none: { 'a.txt': '' } })) for (const [f, s] of Object.entries(files)) mkdirSync(join(dir, 'p', n, f, '..'), { recursive: true }), writeFileSync(join(dir, 'p', n, f), s);
  assert.ok(findPage(join(dir, 'p/built')).root.endsWith('dist'));
  assert.throws(() => findPage(join(dir, 'p/raw')), /has to be built/);
  assert.throws(() => findPage(join(dir, 'p/none')), /No index.html/);
});
test('a hunt finds the mistakes by itself and accuses the clean twin of nothing', async () => {
  const [b, g] = await Promise.all([hunt({ chrome, url: bad.url, seconds: 16, parallel: 2, seed: 4 }), hunt({ chrome, url: good.url, seconds: 16, parallel: 2, seed: 4 })]);
  assert.deepEqual(g.findings.map((f) => `${f.kind} ${f.message}`), []);
  assert.ok(g.screens.length >= 4, `${g.screens.length} screens`);
  const kinds = new Set(b.findings.filter((f) => f.replays.hit).map((f) => f.kind));
  assert.ok(kinds.has('missing') && kinds.has('text') && kinds.size >= 3, [...kinds].join());
  for (const f of b.findings.filter((x) => x.kind === 'text')) assert.ok(f.trace.actions.length <= 4 && f.replays.hit === 3, JSON.stringify(f.trace.actions));
  assert.equal(b.findings.find((f) => f.kind === 'text')?.source?.file, '/game.js');
});

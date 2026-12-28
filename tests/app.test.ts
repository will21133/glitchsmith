// The store, the service, the MCP server and the command line, each as it is used.
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'gs-app-'));
process.env.GLITCHSMITH_HOME = join(dir, 'home');
process.env.GLITCHSMITH_EXPORT_DIR = join(dir, 'out');
const { makeExample } = await import('../app/example.ts');
const { makeServer } = await import('../app/server.ts');
const { Lab, placeOf } = await import('../app/lab.ts');
const store = await import('../app/store.ts');
const { forRepair, reportHtml } = await import('../core/words.ts');
const game = (n: string, broken = true) => makeExample(join(dir, n), 'en', broken);

let port = 0;
let server: ReturnType<typeof makeServer>;
before(async () => {
  const probe = makeServer(0);
  await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
  port = (probe.address() as AddressInfo).port;
  await new Promise((r) => probe.close(r));
  server = makeServer(port);
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
});
after(async () => {
  await server.stopAll();
  server.closeAllConnections();
  server.close();
  rmSync(dir, { recursive: true, force: true });
});
const ask = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; data: any }>((ok, no) => {
    const q = request({ host: '127.0.0.1', port, path, method: body === undefined ? 'GET' : 'POST', headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers } }, (r) => {
      const p: Buffer[] = [];
      r.on('data', (c) => p.push(c)).on('end', () => { const s = Buffer.concat(p).toString(); let data: any = s; try { data = JSON.parse(s); } catch { /* text or picture */ } ok({ status: r.statusCode!, data }); });
    });
    q.on('error', no);
    q.end(body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  });

test('the service answers only its own page', async () => {
  assert.equal((await ask('/api/info')).status, 200);
  for (const h of [{ Host: 'evil.example' }, { Origin: 'https://evil.example' }, { 'Sec-Fetch-Site': 'cross-site' }] as Record<string, string>[]) assert.ok((await ask('/api/open', { place: dir }, h)).status >= 400, JSON.stringify(h));
  assert.ok((await ask('/api/open', '{"place":"/"}', { 'Content-Type': 'text/plain' })).status >= 400);
  for (const p of ['/api/picture?id=../../x&name=a', '/api/picture?id=0123456789ab&name=../game', '/api/state']) assert.ok((await ask(p)).status >= 400, p);
  for (const id of ['', '../..', '0123456789ab']) assert.equal((await ask('/api/state', { id })).status, 400);
});
test('robots are let loose only on this computer', () => {
  for (const p of ['https://example.com', 'http://192.168.1.5:3000', 'http://localhost.evil.com', 'file:///etc', 'relative/path', join(dir, 'gone')]) assert.throws(() => placeOf(p), /./, p);
  assert.equal(placeOf('http://localhost:5173'), 'http://localhost:5173/');
});
test('find, repair, check again: gone; lines that move do not matter', async () => {
  const g = game('repair');
  const before = readdirSync(g, { recursive: true }).sort().join();
  const lab = new Lab(g);
  try {
    await lab.open();
    const r = await lab.act([{ k: 'click', x: 640, y: 240, label: 'Set sail' }, { k: 'wait', ms: 500 }, { k: 'key', code: 'KeyE', ms: 60 }]);
    assert.ok(r.bugs.some((b) => /heals/.test(b.message)));
    assert.equal((await lab.keep()).length, 2);
    assert.equal((await lab.keep()).length, 0, 'kept only once');
    await lab.leave();
    const js = join(g, 'game.js');
    const src = readFileSync(js, 'utf8');
    writeFileSync(js, `// a new first line\n// and a second\n${src}`);
    let l = await lab.retest();
    assert.deepEqual(l.map((f) => f.state), ['open', 'open']);
    writeFileSync(js, src.replace('game.hp += item.heals;', 'if (!item) return; game.hp += item.heals;'));
    l = await lab.retest();
    assert.deepEqual(l.map((f) => [f.kind, f.state]), [['missing', 'open'], ['error', 'gone']]);
    // The button has another name: nothing can be said
    writeFileSync(js, src.replace("'Set sail'", "'Leave harbour'").replace('"Set sail"', '"Leave harbour"').replace('480, 240, start', '480, 520, start'));
    l = await lab.retest([l[1].id]);
    assert.equal(l[0].state, 'other-way');
    // A game that no longer starts has not been repaired
    writeFileSync(js, `${src}\nfunction (`);
    l = await lab.retest();
    assert.ok(l.filter((f) => f.kind === 'error').every((f) => f.state !== 'gone'), JSON.stringify(l.map((f) => [f.message, f.state])));
    assert.ok(l.some((f) => /SyntaxError/.test(f.message)), 'the new error is told');
    // The dice fall otherwise, so that the game takes another way
    writeFileSync(js, src.replace("page: 'sail', t: 0,", "page: 'cards', t: 0,").replace('game.hp += item.heals;', 'if (!item) return;'));
    l = await lab.retest([l.find((f) => /heals/.test(f.message))!.id]);
    assert.equal(l[0].state, 'other-way');
    assert.match(l[0].why!.en, /After step 2|After step/);
    assert.equal(readdirSync(g, { recursive: true }).sort().join(), before, 'nothing is written into the game');
    const f = lab.file;
    assert.match(forRepair(f.findings, 'zh', f.name), /重现步骤/);
    f.findings[0].message = '<img src=x onerror=alert(1)>';
    assert.ok(!reportHtml('<b>', f.findings, new Map(), f.hunts, f.screens, 'en').includes('<img src=x'));
  } finally {
    await lab.stop();
  }
});
test('two programs change the records at once and nothing is lost', async () => {
  const id = store.create(game('race', false)).id;
  const code = `import('${pathToFileURL(join(ROOT, 'app/store.ts')).href}').then(({change})=>{for(let i=0;i<20;i++)change(process.argv[1],(g)=>{g.rules.push({name:process.argv[2]+i,expr:'1'})})})`;
  await Promise.all([1, 2, 3].map((n) => new Promise<void>((ok, no) => spawn(process.execPath, ['-e', code, id, String(n)], { env: process.env, stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(String(c))) : ok())))));
  assert.equal(store.read(id).rules.length, 60);
  assert.deepEqual(readdirSync(store.dirOf(id)).filter((x) => /lock|tmp/.test(x)), []);
});
test('over the service: hunt, watch, mark, film, report, forget', async () => {
  const s = (await ask('/api/open', { place: game('service') })).data;
  const id = s.game.id;
  assert.equal(s.game.name, 'Paper Boat (example)');
  assert.equal((await ask('/api/hunt', { id, seconds: 1 })).status, 400);
  assert.equal((await ask('/api/hunt', { id, seconds: 6 })).status, 200);
  assert.equal((await ask('/api/hunt', { id, seconds: 6 })).status, 400, 'one at a time');
  let x: any;
  for (let i = 0; i < 160; i++) { await new Promise((r) => setTimeout(r, 400)); x = (await ask('/api/state', { id })).data; if (!x.hunting.on) break; }
  assert.equal(x.hunting.on, false);
  assert.equal(x.hunting.error, undefined);
  const f = x.game.findings.find((q: any) => q.kind === 'missing');
  assert.equal(f.replays.hit, 3);
  assert.equal((await ask(`/api/picture?id=${id}&name=${f.id}`)).status, 200);
  assert.equal((await ask(`/api/live?id=${id}`)).status, 200);
  assert.equal((await ask('/api/film', { id, bug: f.id })).data.steps, 0);
  x = (await ask('/api/mark', { id, bug: f.id, mark: { state: 'ignored', note: 'later' } })).data;
  assert.equal(x.game.findings.find((q: any) => q.id === f.id).state, 'ignored');
  assert.equal((await ask('/api/settings', { id, settings: { size: [1, 1] } })).status, 400);
  assert.match(readFileSync((await ask('/api/report', { id, lang: 'zh' })).data.path, 'utf8'), /Paper Boat/);
  assert.equal((await ask('/api/forget', { id })).status, 200);
  assert.equal((await ask('/api/state', { id })).status, 400);
});

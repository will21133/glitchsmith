// The MCP server with a real client, and the command line as a process.
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { makeExample } from '../app/example.ts';

const ROOT = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'gs-tools-'));
process.env.GLITCHSMITH_HOME = join(dir, 'home');
const game = (n: string, broken = true) => makeExample(join(dir, n), 'en', broken);
const cli = (...a: string[]) => new Promise<{ code: number; out: string }>((ok) => execFile(process.execPath, [join(ROOT, 'cli/main.ts'), ...a, '--lang', 'en'], { env: process.env }, (e, out, err) => ok({ code: e ? Number(e.code) : 0, out: out + err })));
after(() => rmSync(dir, { recursive: true, force: true }));

test('an assistant over MCP: plays, reads, hunts from where it stands, checks rules', async () => {
  const g = game('mcp');
  const c = new Client({ name: 't', version: '1' });
  await c.connect(new StdioClientTransport({ command: process.execPath, args: [join(ROOT, 'mcp/main.ts')], env: process.env as Record<string, string>, stderr: 'ignore' }));
  try {
    const call = async (name: string, a: object = {}) => { const r: any = await c.callTool({ name, arguments: a as never }); const s = r.content[0].text; return { error: !!r.isError, text: s, data: (() => { try { return JSON.parse(s); } catch { return null; } })(), content: r.content }; };
    assert.equal((await c.listTools()).tools.length, 12);
    assert.ok((await call('play', { actions: [{ k: 'wait', ms: 1 }] })).error, 'no game yet');
    assert.ok((await call('open_game', { place: 'https://example.com' })).error);
    const o = await call('open_game', { place: g });
    assert.deepEqual(o.data.keys_in_the_code.sort(), ['ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ']);
    assert.equal(o.content[1].type, 'image');
    assert.ok(o.data.screen.texts.some((t: string) => t.startsWith('Set sail (640, 240')));
    assert.match((await call('play', { actions: [{ k: 'click', x: 640, y: 240 }, { k: 'wait', ms: 2500 }], show: false })).text, /Coins 0/);
    assert.equal((await call('inspect', { expression: 'game.page' })).text, '"sail"');
    assert.ok((await call('inspect', { expression: 'game.' })).error);
    assert.match((await call('set_rules', { rules: [{ name: 'slip', expr: 'game.hp >=' }] })).text, /slip.*not valid/);
    assert.match((await call('play', { actions: [{ k: 'damage', name: 'nonsense' }] })).text, /no saved entry/);
    // A place that only chance leads to: the hunt has to begin exactly there
    const there = (await call('inspect', { expression: 'game.things.map((o) => Math.round(o.x)).join()' })).text;
    await call('set_rules', { rules: [{ name: 'same dice', expr: `!(game.page === 'sail' && game.things.map((o) => Math.round(o.x)).join() === ${there})` }, { name: 'time below five', expr: 'game.t < 5' }, { name: 'nonsense', expr: 'nowhere.x' }] });
    await call('hunt', { seconds: 10, from_here: true });
    let s: any;
    for (let i = 0; i < 12; i++) { s = (await call('hunt_status')).data; if (!s.hunting) break; }
    assert.equal(s.hunting, false);
    const rule = s.bugs.find((b: any) => /time below five/.test(b.title));
    assert.ok(rule, JSON.stringify(s.bugs));
    assert.deepEqual(s.rules_that_could_not_be_checked.map((r: any) => r.name), ['nonsense']);
    assert.ok(s.bugs.some((b: any) => /same dice/.test(b.title)), 'the hunt has been at this very place');
    assert.match((await call('go_to_bug', { id: rule.id })).text, /last_step/);
    const b = await call('get_bug', { id: rule.id });
    assert.match(b.text, /Steps:/);
    assert.ok(!(await call('mark_bug', { id: rule.id, intended: true, note: 'only a test' })).error);
    assert.ok((await call('get_bug', { id: 'nope' })).error);
  } finally {
    await c.close();
  }
});
test('command line', async () => {
  const g = game('cli', false);
  assert.equal((await cli('hunt', g, '--seconds', '5')).code, 0);
  assert.equal((await cli('hunt', join(dir, 'gone'))).code, 70);
  assert.equal((await cli('hunt', g, '--seconds', '1')).code, 70);
  assert.equal((await cli('nonsense')).code, 64);
  mkdirSync(join(dir, 'broken'), { recursive: true });
  writeFileSync(join(dir, 'broken/index.html'), '<title>B</title><p>Hello</p><script>nothere()</script>');
  const r = await cli('hunt', join(dir, 'broken'), '--seconds', '5', '--json');
  assert.equal(r.code, 1, r.out);
  assert.match(JSON.parse(r.out).bugs[0].message, /nothere is not defined/);
  assert.equal((await cli('retest', join(dir, 'broken'))).code, 1);
  assert.equal((await cli('report', join(dir, 'broken'), '--out', join(dir, 'new/r.html'))).code, 0);
});

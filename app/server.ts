// Local service for the interface. Listens on 127.0.0.1 only.
// - Checks the Host header (DNS rebinding) and the Origin of every request.
// - Changes must be JSON, which forms of other websites cannot send.
import { updates } from './update.ts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { APP_VERSION, checkRules, ruleSchema, UserError, type Lang } from '../core/model.ts';
import { forRepair } from '../core/words.ts';
import { browsers, home } from '../engine/chrome.ts';
import { download, downloading } from './browser.ts';
import { makeExample } from './example.ts';
import { Lab } from './lab.ts';
import { change, forget, games, picture, read, stamp } from './store.ts';

const SELF = fileURLToPath(import.meta.url);
export const APP_ROOT = process.env.GLITCHSMITH_APP_ROOT || join(dirname(SELF), '..');
const MCP_ENTRY = SELF.endsWith('.mjs') ? join(dirname(SELF), 'mcp.mjs') : join(APP_ROOT, 'mcp', 'main.ts');
const DIST = join(APP_ROOT, 'dist');
const exportDir = () => process.env.GLITCHSMITH_EXPORT_DIR || join(homedir(), 'Downloads');
const MAX = 2_000_000;
const HEAD = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' };

export function makeServer(port: number) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...[...hosts].map((h) => `http://${h}`), 'http://127.0.0.1:5173', 'http://localhost:5173']);
  const labs = new Map<string, Lab>();
  const saved = new Set<string>();
  const get = (id: unknown): Lab => {
    const l = labs.get(String(id));
    if (l) return l;
    const x = new Lab(read(String(id)).place);
    labs.set(x.id, x);
    return x;
  };
  const send = (res: ServerResponse, code: number, body: unknown, type = 'application/json; charset=utf-8') => {
    const data = typeof body === 'string' || body instanceof Buffer ? body : JSON.stringify(body);
    if (res.headersSent) return void res.destroy();
    res.writeHead(code, { ...HEAD, 'Content-Type': type });
    res.end(data);
  };
  const readBody = (req: IncomingMessage) =>
    new Promise<any>((ok, no) => {
      const parts: Buffer[] = [];
      let n = 0;
      req.on('data', (c: Buffer) => {
        if ((n += c.length) > MAX) return no(new UserError('The request is too large.', '请求太大。')), req.destroy();
        parts.push(c);
      });
      req.on('end', () => {
        try {
          ok(parts.length ? JSON.parse(Buffer.concat(parts).toString('utf8')) : {});
        } catch {
          no(new UserError('Malformed request.', '请求格式不正确。'));
        }
      });
      req.on('error', no);
    });
  const page = (res: ServerResponse, path: string) => {
    if (!existsSync(DIST)) return send(res, 200, '<h1>Interface not built</h1><p>Run <code>npm run build</code> first.</p>', 'text/html; charset=utf-8');
    const file = normalize(join(DIST, path === '/' || !extname(path) ? '/index.html' : decodeURIComponent(path)));
    if (!file.startsWith(DIST + sep) || !existsSync(file) || !statSync(file).isFile()) return send(res, 404, 'Not found', 'text/plain');
    const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' }[extname(file)] ?? 'application/octet-stream';
    res.writeHead(200, { ...HEAD, 'Content-Type': type, 'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" });
    res.end(readFileSync(file));
  };
  const state = (l: Lab) => {
    const g = l.file;
    const h = l.hunting;
    return { game: g, stamp: stamp(l.id), hunting: h ? { on: h.on, status: h.status, frame: h.frameNo, persona: h.persona, doing: h.doing, limit: h.limit, error: h.error, problems: h.problems } : null };
  };
  const lang = (b: any): Lang => (b?.lang === 'zh' ? 'zh' : 'en');
  const open = (p: string, select = false) => {
    const [cmd, a] = process.platform === 'darwin' ? ['open', select ? ['-R', p] : [p]] : process.platform === 'win32' ? ['explorer', [select ? `/select,${p}` : p]] : ['xdg-open', [select ? dirname(p) : p]];
    spawn(cmd as string, a as string[], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  };
  const choose = () =>
    new Promise<string>((ok, no) => {
      const title = Intl.DateTimeFormat().resolvedOptions().locale.startsWith('zh') ? '选择游戏的文件夹' : 'Choose the folder of the game';
      const [cmd, a] = process.platform === 'darwin' ? ['osascript', ['-e', 'activate', '-e', `POSIX path of (choose folder with prompt "${title}")`]] : process.platform === 'win32' ? ['powershell', ['-NoProfile', '-STA', '-Command', `Add-Type -AssemblyName System.Windows.Forms; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $d=New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description='${title}'; if($d.ShowDialog() -eq 'OK'){$d.SelectedPath}`]] : ['zenity', ['--file-selection', '--directory', `--title=${title}`]];
      execFile(cmd as string, a as string[], { timeout: 600_000 }, (e, out) => {
        if (e && (e as NodeJS.ErrnoException).code === 'ENOENT') no(new UserError('There is no folder dialog on this system. Type the path instead.', '这个系统没有文件夹选择窗口，请直接输入路径。'));
        else ok(String(out ?? '').trim());
      });
    });
  const settings = z.strictObject({ name: z.string().trim().min(1).max(120), size: z.tuple([z.number().int().min(320).max(3840), z.number().int().min(240).max(2160)]), network: z.boolean(), rules: z.array(ruleSchema).max(50) }).partial();

  const update = updates('glitchsmith', APP_VERSION, home());
  type Handler = (b: any) => Promise<unknown> | unknown;
  const POST: Record<string, Handler> = {
    '/api/update': (b) => (typeof b.auto === 'boolean' ? update.setAuto(b.auto) : b.open === true ? (open(update.page), update.get()) : update.check()),
    '/api/open': (b) => { const l = new Lab(String(b.place ?? '')); if (!labs.has(l.id)) labs.set(l.id, l); return state(labs.get(l.id)!); },
    '/api/state': (b) => state(get(b.id)),
    '/api/hunt': (b) => { const s = z.number().min(5).max(7200).parse(b.seconds); if (!browsers().length) throw new UserError('No browser was found.', '没有找到浏览器。'); const l = get(b.id); l.start({ seconds: s }); return state(l); },
    '/api/stop': (b) => { const l = get(b.id); l.hunting?.stop.abort(); return state(l); },
    '/api/retest': async (b) => { const l = get(b.id); const r = await l.retest(b.bugs ? z.array(z.string()).parse(b.bugs) : undefined); return { ...state(l), checked: r.map((f) => f.id) }; },
    '/api/film': async (b) => ({ steps: await get(b.id).film(String(b.bug)) }),
    '/api/mark': (b) => { const l = get(b.id); const p = z.strictObject({ state: z.enum(['open', 'ignored']).optional(), note: z.string().max(2000).optional() }).parse(b.mark); change(l.id, (g) => { const f = g.findings.find((x) => x.id === b.bug); if (f) Object.assign(f, p); }); return state(l); },
    '/api/remove': (b) => { const l = get(b.id); change(l.id, (g) => void (g.findings = g.findings.filter((f) => f.id !== b.bug))); return state(l); },
    '/api/settings': (b) => { const l = get(b.id); const p = settings.safeParse(b.settings); if (!p.success) throw new UserError(`Invalid setting (${p.error.issues[0]?.path.join('.')}).`, `设置无效（${p.error.issues[0]?.path.join('.')}）。`); if (p.data.rules) checkRules(p.data.rules); change(l.id, (g) => void Object.assign(g, p.data)); return state(l); },
    '/api/repair': (b) => { const g = get(b.id).file; const l = g.findings.filter((f) => (b.bugs ? b.bugs.includes(f.id) : f.state === 'open')); return { text: l.length ? forRepair(l, lang(b), g.name) : '' }; },
    '/api/report': (b) => {
      const l = get(b.id);
      mkdirSync(exportDir(), { recursive: true });
      const name = `glitchsmith-${l.file.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').slice(0, 40)}`;
      let p = join(exportDir(), `${name}.html`);
      for (let i = 2; existsSync(p); i++) p = join(exportDir(), `${name}-${i}.html`);
      writeFileSync(p, l.report(lang(b)));
      saved.add(p);
      return { path: p, name: p.split(sep).pop() };
    },
    '/api/reveal': (b) => { if (!saved.has(b.path)) throw new UserError('Unknown file.', '找不到文件。'); open(b.path, true); return { ok: true }; },
    '/api/choose': async () => ({ folder: await choose() }),
    '/api/example': (b) => ({ place: makeExample(join(home(), 'example'), lang(b)) }),
    '/api/forget': async (b) => { const l = labs.get(b.id); await l?.stop(); labs.delete(b.id); forget(String(b.id)); return { games: list() }; },
    '/api/browser': () => { void download().catch(() => {}); return downloading(); },
    '/api/selftest': (b) => {
      if (process.env.GLITCHSMITH_SELFTEST !== '1') throw new UserError('Not found.', '找不到。');
      const write = (x: object) => { mkdirSync(home(), { recursive: true }); const line = JSON.stringify({ at: new Date().toISOString(), ...x }); console.log(`[selftest] ${line}`); appendFileSync(join(home(), 'selftest.log'), `${line}\n`); };
      if (!b.id) return write(b), { ok: true };
      // The page has done its part. A hidden window is put to sleep by the system after some seconds, so the rest is done here.
      const l = get(b.id);
      void l.hunting?.done.then(() => {
        const g = l.file;
        const report = (POST['/api/report'](b) as { name: string }).name;
        write({ step: 'done', ok: !l.hunting?.error && g.findings.some((f) => f.kind === 'missing' && f.replays.hit === 3) && g.screens.length >= 3, error: l.hunting?.error?.en, found: g.findings.map((f) => `${f.kind} ${f.replays.hit}/${f.replays.tried}`), screens: g.screens.length, report });
      }).catch((e) => write({ step: 'error', ok: false, error: String(e) }));
      return { ok: true };
    },
  };
  const list = () => games().map((g) => ({ id: g.id, name: g.name, place: g.place, open: g.findings.filter((f) => f.state === 'open').length, at: g.usedAt })).slice(0, 30);

  const server = createServer(async (req, res) => {
    try {
      if (!hosts.has(String(req.headers.host))) return send(res, 403, { error: 'Forbidden host' });
      const origin = req.headers.origin;
      if (origin && !origins.has(origin)) return send(res, 403, { error: 'Forbidden origin' });
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      const site = req.headers['sec-fetch-site'];
      if (url.pathname.startsWith('/api/') && (site === 'cross-site' || site === 'same-site')) return send(res, 403, { error: 'Forbidden origin' });
      if (req.method === 'GET' || req.method === 'HEAD') {
        if (url.pathname === '/api/update') return send(res, 200, await update.get());
        if (url.pathname === '/api/info') return send(res, 200, { version: APP_VERSION, desktop: process.env.GLITCHSMITH_DESKTOP === '1', games: list(), browser: browsers().length > 0, download: downloading(), mcp: { command: process.execPath, args: [MCP_ENTRY] } });
        if (url.pathname === '/api/picture') { const p = picture(String(url.searchParams.get('id')), String(url.searchParams.get('name'))); return existsSync(p) ? send(res, 200, readFileSync(p), 'image/jpeg') : send(res, 404, { error: 'No picture' }); }
        if (url.pathname === '/api/live') { const f = labs.get(String(url.searchParams.get('id')))?.hunting?.frame; return f ? send(res, 200, f, 'image/jpeg') : send(res, 404, { error: 'No picture' }); }
        if (url.pathname.startsWith('/api/')) return send(res, 404, { error: 'Not found' });
        return page(res, url.pathname);
      }
      const h = req.method === 'POST' ? POST[url.pathname] : undefined;
      if (!h) return send(res, 404, { error: 'Not found' });
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) return send(res, 415, { error: 'JSON required' });
      send(res, 200, await h(await readBody(req)));
    } catch (e: any) {
      if (e instanceof UserError) return send(res, 400, { error: e.message, zh: e.zh });
      if (e instanceof z.ZodError) return send(res, 400, { error: 'Invalid request.', zh: '请求无效。' });
      console.error(e);
      send(res, 500, { error: `Unexpected error: ${e?.message ?? e}`, zh: `意外错误：${e?.message ?? e}` });
    }
  });
  return Object.assign(server, { stopAll: () => Promise.all([...labs.values()].map((l) => l.stop())) });
}

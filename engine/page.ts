// One game in one browser tab with a clean profile: opens it, plays actions, looks, and collects what goes wrong.
import { UserError, type Action, type Finding, type Raw } from '../core/model.ts';
import type { Chrome, Tab } from './chrome.ts';
import { inject } from './inject.ts';
import { keyOf, keysIn } from './keys.ts';

export interface Target { t: string; x: number; y: number; w: number; h: number; dom: boolean; tag?: string }
export interface Seen { /** Changes with anything that moves on the page, except inside canvases */ shape: number; targets: Target[]; words: string[]; thumb: number[]; cursor: string; vt: number; frame: number; busy: number; rafs: number; timers: number; ran: number; bugs: number }
/** Monday, 5 January 2026, 10:00 UTC: a date without any feast day */
const EPOCH = Date.UTC(2026, 0, 5, 10);
/** A page that is silent for so long hangs. While steps are repeated, a hang is already expected and shorter waiting is enough. */
const FREEZE = 9000;

export class Frozen extends Error {}

export class Game {
  readonly bugs: Raw[] = [];
  readonly log: string[] = [];
  /** Addresses outside this computer that were kept away */
  readonly outside = new Set<string>();
  readonly sources = new Map<string, { url: string; text?: string }>();
  readonly done: Action[] = [];
  /** Game time over all reloads */
  time = 0;
  dead = false;
  ended = false;
  private chrome: Chrome;
  private tab: Tab | null = null;
  private sid = '';
  private taken = 0;
  private loads = 0;
  private script = '';
  private inflight = new Map<string, string>();
  private loaded: (() => void) | null = null;
  readonly url: string;
  readonly seed: number;
  size: [number, number];
  private network: boolean;
  private constructor(chrome: Chrome, o: { url: string; seed: number; size: [number, number]; network?: boolean }) {
    this.chrome = chrome;
    this.url = o.url;
    this.seed = o.seed;
    this.size = o.size;
    this.network = !!o.network;
  }
  static async open(chrome: Chrome, o: { url: string; seed: number; size: [number, number]; network?: boolean }): Promise<Game> {
    const g = new Game(chrome, o);
    try {
      await g.start();
    } catch (e) {
      await g.close();
      throw e;
    }
    return g;
  }
  private send(m: string, p: object = {}) {
    return this.chrome.cdp.send(m, p, this.sid);
  }
  private listen(m: string, f: (p: any) => void) {
    this.chrome.cdp.listen(m, f, this.sid);
  }
  private async start() {
    const tab = (this.tab = await this.chrome.tab());
    this.sid = tab.sid;
    this.listen('Runtime.exceptionThrown', ({ exceptionDetails: d }) => this.exception(d));
    this.listen('Runtime.consoleAPICalled', (p) => this.console(p));
    const asked = new Map<string, boolean>();
    // A failed question to a server is for the game to handle; a picture or a sound that is not there is a mistake
    const file = (p: any) => !/^(Fetch|XHR|EventSource|WebSocket|Ping|Preflight|Other)$/.test(p.type ?? '') || /\.(png|jpe?g|webp|gif|svg|mp3|ogg|wav|m4a|flac|json|glb|gltf|wasm|js|css|woff2?|ttf|otf|atlas|fnt|tmx|ktx2?|bin|mp4|webm)$/i.test(new URL(p.request.url).pathname);
    this.listen('Network.requestWillBeSent', (p) => { if (!/^(data|blob):/.test(p.request.url)) this.inflight.set(p.requestId, p.request.url), asked.set(p.requestId, file(p)); });
    this.listen('Network.loadingFinished', (p) => this.inflight.delete(p.requestId));
    this.listen('Network.loadingFailed', (p) => {
      const url = this.inflight.get(p.requestId) ?? '';
      this.inflight.delete(p.requestId);
      if (!url || p.canceled) return;
      if (!local(url)) return void (this.network ? asked.get(p.requestId) && this.missing(url, p.errorText) : this.outside.add(url));
      if (!/ERR_ABORTED/.test(p.errorText) && asked.get(p.requestId)) this.missing(url, p.errorText);
    });
    this.listen('Network.responseReceived', (p) => { if (p.response.status >= 400 && asked.get(p.requestId) && !/\/favicon\.ico$/.test(p.response.url)) this.missing(p.response.url, `HTTP ${p.response.status}`); });
    this.listen('Debugger.scriptParsed', (p) => { if (p.url && !p.url.includes('__gsInject')) this.sources.set(p.scriptId, { url: p.url }); });
    this.listen('Page.loadEventFired', () => this.loaded?.());
    const home = new URL(this.url).origin;
    this.listen('Page.frameNavigated', ({ frame: f }) => { if (!f.parentId && f.url !== 'about:blank' && !f.url.startsWith(home)) this.left = this.ended = true; });
    this.listen('Page.javascriptDialogOpening', () => void this.send('Page.handleJavaScriptDialog', { accept: true, promptText: 'Test' }).catch(() => {}));
    this.listen('Inspector.targetCrashed', () => { if (!this.ended) this.add({ kind: 'freeze', level: 'sure', key: 'crash', message: 'The page crashed', stack: '', at: this.time }); this.ended = true; });
    await Promise.all([this.send('Page.enable'), this.send('Runtime.enable'), this.send('Network.enable'), this.send('Debugger.enable'), this.send('Inspector.enable'), this.send('Emulation.setDeviceMetricsOverride', { width: this.size[0], height: this.size[1], deviceScaleFactor: 1, mobile: false }), this.send('Emulation.setFocusEmulationEnabled', { enabled: true }), this.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })]);
    await this.load(() => this.send('Page.navigate', { url: this.url }));
  }
  private async load(go: () => Promise<any>) {
    if (this.script) await this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.script });
    const cfg = { seed: this.seed + this.loads * 7919, epoch: EPOCH + Math.round(this.time) };
    this.loads++;
    this.at = [-1, -1];
    this.sources.clear();
    this.script = (await this.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${inject})(${JSON.stringify(cfg)});\n//# sourceURL=__gsInject` })).identifier;
    this.taken = 0;
    const loaded = new Promise<void>((ok) => (this.loaded = ok));
    const r = await go();
    if (r?.errorText) throw new UserError(`The game’s page cannot be opened: ${r.errorText}`, `打不开游戏页面：${r.errorText}`);
    // A loading screen may wait for a timer, so the clock must run even if the page is not complete
    for (let i = 0; ; i++) {
      const done = await Promise.race([loaded.then(() => true), pause(i < 20 ? 150 : 400).then(() => false)]);
      if (done) break;
      if (i > 12) await this.step(100).catch((e) => { if (e instanceof Frozen) throw e; });
      if (i > 60) break;
    }
    this.loaded = null;
    await this.quiet();
  }
  /** Wait until nothing is being loaded any more */
  private async quiet(max = 5000) {
    const t0 = Date.now();
    while (Date.now() - t0 < max) {
      if (!this.inflight.size) {
        await this.call('__gs.settle()').catch(() => {});
        if (!this.inflight.size) return;
      }
      await pause(8);
    }
    this.inflight.clear();
  }
  /** Evaluate in the page. If the page does not answer, it hangs in a loop: find out where. */
  patience = FREEZE;
  async call(expr: string, limit = this.patience): Promise<any> {
    if (this.ended) throw new Frozen('ended');
    let timer: NodeJS.Timeout | undefined;
    const hang = new Promise<'hang'>((ok) => (timer = setTimeout(() => ok('hang'), limit)));
    const r = await Promise.race([this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }), hang]).finally(() => clearTimeout(timer));
    if (r === 'hang') {
      await this.hang();
      throw new Frozen('frozen');
    }
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }
  private async hang() {
    this.ended = true;
    let stack = '';
    const paused = new Promise<any>((ok) => { this.listen('Debugger.paused', ok); setTimeout(() => ok(null), 2500); });
    await Promise.race([this.send('Debugger.pause'), pause(1500)]).catch(() => {});
    const p = await paused;
    let names = '';
    if (p) names = p.callFrames.filter((f: any) => f.url && !f.url.includes('__gsInject')).reverse().slice(0, 2).map((f: any) => `${f.functionName}@${file(f.url)}`).join('>');
    if (p) stack = p.callFrames.map((f: any) => `at ${f.functionName || '(anonymous)'} (${f.url || this.sources.get(f.location.scriptId)?.url || ''}:${f.location.lineNumber + 1}:${(f.location.columnNumber ?? 0) + 1})`).filter((l: string) => !l.includes('__gsInject')).slice(0, 12).join('\n');
    // The exact place inside the loop is chance; the way in is not
    this.add({ kind: 'freeze', level: 'sure', key: `freeze|${names}`, message: 'The game does not answer any more', stack, at: this.time });
    void this.send('Runtime.terminateExecution').catch(() => {});
    void this.send('Debugger.resume').catch(() => {});
  }
  add(b: Raw) {
    if (!this.bugs.some((x) => x.key === b.key)) this.bugs.push(b);
  }
  private exception(d: any) {
    const text = String(d.exception?.description ?? d.exception?.value ?? d.text ?? 'Error');
    const [first] = text.split('\n');
    const stack = /\n\s*at /.test(text) ? text.slice(text.indexOf('\n') + 1) : (d.stackTrace?.callFrames ?? []).map((f: any) => `at ${f.functionName || '(anonymous)'} (${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1})`).join('\n') || (d.url ? `at ${d.url}:${d.lineNumber + 1}:${(d.columnNumber ?? 0) + 1}` : '');
    const clean = stack.split('\n').map((l: string) => l.trim()).filter((l: string) => l && !l.includes('__gsInject')).join('\n');
    const promise = /in promise/.test(d.text ?? '');
    // Players' browsers refuse the same things; an aborted play() is no mistake of the game
    if (/play\(\) request was interrupted|AbortError/.test(first)) return;
    this.add({ kind: 'error', level: 'sure', key: `error|${plain(first)}|${spot(clean)}`, message: `${first.slice(0, 300)}${promise ? ' (in promise)' : ''}`, stack: clean, at: this.time });
  }
  private console(p: any) {
    const s = p.args.map((a: any) => a.value !== undefined ? String(a.value) : a.description ?? a.unserializableValue ?? '').join(' ').slice(0, 500);
    this.log.push(`${p.type}: ${s}`);
    if (this.log.length > 200) this.log.shift();
    if (p.type !== 'error' && p.type !== 'assert') return;
    if (/ERR_NAME_NOT_RESOLVED|Failed to load resource|net::ERR/.test(s)) return;
    const stack = (p.stackTrace?.callFrames ?? []).filter((f: any) => f.url && !f.url.includes('__gsInject')).map((f: any) => `at ${f.functionName || '(anonymous)'} (${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1})`).join('\n');
    this.add({ kind: 'console', level: 'maybe', key: `console|${plain(s.split('\n')[0])}|${spot(stack)}`, message: s, stack, at: this.time });
  }
  private missing(url: string, why: string) {
    const u = new URL(url);
    this.add({ kind: 'missing', level: 'sure', key: `missing|${u.pathname}`, message: `${decodeURIComponent(u.pathname)} (${why})`, stack: '', at: this.time });
  }
  private async take(from: { bugs: number }) {
    if (from.bugs <= this.taken) return;
    const l = await this.call(`__gs.take(${this.taken})`);
    this.taken = from.bugs;
    for (const b of l) this.add({ kind: b.kind, level: b.kind === 'nan' ? 'maybe' : 'sure', key: `${b.kind}|${plain(b.text)}|${spot(b.stack)}`, message: b.text, stack: b.stack.split('\n').map((x: string) => x.trim()).join('\n'), at: this.time });
  }
  /** Let the game run. Long stretches are cut, so that a hanging page is noticed and loading is waited for. */
  async step(ms: number): Promise<void> {
    for (let left = ms; left > 0.01; ) {
      const n = Math.min(left, 500);
      const r = await this.call(`__gs.step(${n})`);
      this.time += n;
      left -= n;
      if (this.inflight.size) await this.quiet(3000);
      await this.take(r);
      this.last = r;
    }
  }
  last: { rafs: number; timers: number; ran: number; frame: number } = { rafs: 0, timers: 0, ran: 0, frame: 0 };
  /** Looks take no game time: every action ends with a frame of its own, of which the tiny picture is taken */
  async look(): Promise<Seen> {
    const s = await this.call('__gs.observe()');
    await this.take(s);
    return s;
  }
  private mouse(type: string, x: number, y: number, o: object = {}) {
    return this.answer(this.send('Input.dispatchMouseEvent', { type, x, y, ...o }));
  }
  private at: [number, number] = [-1, -1];
  private async point(x: number, y: number) {
    if (this.at[0] === x && this.at[1] === y) return;
    this.at = [x, y];
    await this.mouse('mouseMoved', x, y);
  }
  /** Input is answered only after the page has dealt with it; a handler may hang as well */
  private async answer(p: Promise<any>) {
    let timer: NodeJS.Timeout | undefined;
    const hang = new Promise<'hang'>((ok) => (timer = setTimeout(() => ok('hang'), this.patience)));
    const r = await Promise.race([p, hang]).finally(() => clearTimeout(timer));
    if (r === 'hang') {
      await this.hang();
      throw new Frozen('frozen');
    }
  }
  private key(type: 'keyDown' | 'keyUp', code: string) {
    const k = keyOf(code);
    if (!k) throw new UserError(`Unknown key: ${code}`, `不认识的按键：${code}`);
    const { text, ...rest } = k;
    return this.answer(this.send('Input.dispatchKeyEvent', { type, ...rest, ...(type === 'keyDown' && text ? { text, unmodifiedText: text } : {}) }));
  }
  async act(a: Action): Promise<void> {
    if (this.ended) throw new Frozen('ended');
    this.done.push(a);
    await this.perform(a);
    if (this.watch) await this.call('__gs.want()');
    await this.step(17);
  }
  /** Take the tiny pictures? Not needed when steps are only repeated. */
  watch = true;
  /** The game has sent the browser to another page */
  left = false;
  private async perform(a: Action): Promise<void> {
    switch (a.k) {
      case 'wait':
        return this.step(a.ms);
      case 'key':
      case 'keys': {
        const l = a.k === 'key' ? [a.code] : a.codes;
        for (const c of l) await this.key('keyDown', c);
        await this.step(a.ms);
        for (const c of l) await this.key('keyUp', c);
        return;
      }
      case 'click': {
        const button = a.button ?? 'left';
        await this.point(a.x, a.y);
        await this.step(17);
        for (let i = 1; i <= (a.times ?? 1); i++) {
          await this.mouse('mousePressed', a.x, a.y, { button, clickCount: i, buttons: 1 });
          await this.step(34);
          await this.mouse('mouseReleased', a.x, a.y, { button, clickCount: i });
          await this.step(34);
        }
        return;
      }
      case 'move':
        return this.point(a.x, a.y);
      case 'drag': {
        await this.point(a.x, a.y);
        await this.mouse('mousePressed', a.x, a.y, { button: 'left', clickCount: 1, buttons: 1 });
        const n = Math.max(2, Math.min(20, Math.round(a.ms / 34)));
        for (let i = 1; i <= n; i++) {
          await this.mouse('mouseMoved', a.x + ((a.x2 - a.x) * i) / n, a.y + ((a.y2 - a.y) * i) / n, { button: 'left', buttons: 1 });
          await this.step(a.ms / n);
        }
        this.at = [a.x2, a.y2];
        return this.mouse('mouseReleased', a.x2, a.y2, { button: 'left', clickCount: 1 });
      }
      case 'wheel':
        await this.mouse('mouseWheel', a.x, a.y, { deltaX: 0, deltaY: a.dy });
        return this.step(34);
      case 'type':
        await this.answer(this.send('Input.insertText', { text: a.text }));
        return this.step(34);
      case 'hide':
        await this.call('__gs.hide(true)');
        await this.step(a.ms);
        await this.call('__gs.hide(false)');
        return this.step(34);
      case 'resize':
        this.size = [a.w, a.h];
        await this.send('Emulation.setDeviceMetricsOverride', { width: a.w, height: a.h, deviceScaleFactor: 1, mobile: false });
        // The page hears of it a moment later
        await this.call('new Promise((r) => { const c = new MessageChannel(); let n = 0; c.port1.onmessage = () => (++n > 40 || innerWidth === ' + a.w + ' && n > 5 ? r() : c.port2.postMessage(0)); c.port2.postMessage(0); })');
        return this.step(100);
      case 'damage':
        await this.call(`(() => { const v = localStorage.getItem(${JSON.stringify(a.name)}); if (v) localStorage.setItem(${JSON.stringify(a.name)}, v.slice(0, Math.floor(v.length / 2))); })()`);
        return this.load(() => this.send('Page.reload', {}));
      case 'reload':
        return this.load(() => this.send('Page.reload', {}));
    }
  }
  storage(): Promise<string[]> {
    return this.call('Object.keys(localStorage)').catch(() => []);
  }
  async picture(type: 'png' | 'jpeg' = 'jpeg', quality = 70): Promise<Buffer | null> {
    const r = await Promise.race([this.send('Page.captureScreenshot', { format: type, ...(type === 'jpeg' ? { quality } : {}), optimizeForSpeed: true }).catch(() => null), pause(8000).then(() => null)]);
    return r ? Buffer.from(r.data, 'base64') : null;
  }
  async heap(): Promise<{ bytes: number; nodes: number; listeners: number }> {
    await this.send('HeapProfiler.collectGarbage');
    const [h, d] = await Promise.all([this.send('Runtime.getHeapUsage'), this.send('Memory.getDOMCounters')]);
    return { bytes: h.usedSize, nodes: d.nodes, listeners: d.jsEventListeners };
  }
  async scripts(): Promise<{ url: string; text: string }[]> {
    const out: { url: string; text: string }[] = [];
    for (const [id, s] of this.sources) {
      if (s.text === undefined) s.text = await this.send('Debugger.getScriptSource', { scriptId: id }).then((r) => r.scriptSource as string, () => '');
      out.push({ url: s.url, text: s.text! });
    }
    return out;
  }
  /** The place in the source that a bug speaks of, with the lines around it */
  async source(b: Raw): Promise<Finding['source']> {
    const m = place(b.stack).match(/^(.*):(\d+):(\d+)$/);
    const u = m && [...this.sources.values()].findLast((s) => file(s.url) === m[1]);
    if (!m || !u) return undefined;
    if (u.text === undefined) await Promise.race([this.scripts(), pause(2000)]);
    if (!u.text) return undefined;
    const lines = u.text.split('\n');
    const n = Number(m[2]), col = Number(m[3]);
    const cut = (l: string, here: boolean) => (l.length <= 220 ? l : here ? `${col > 100 ? '…' : ''}${l.slice(Math.max(0, col - 100), col + 120)}…` : `${l.slice(0, 200)}…`);
    const first = Math.max(1, n - 3);
    return { file: m[1] || '/', line: n, col, first, lines: lines.slice(first - 1, n + 2).map((l, i) => cut(l, first + i === n)) };
  }
  async keys(): Promise<string[]> {
    return keysIn((await this.scripts()).map((s) => s.text).join('\n;\n'));
  }
  async close() {
    const good = !this.ended;
    this.ended = true;
    if (!this.tab) return;
    if (this.script) await Promise.race([this.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: this.script }).catch(() => {}), pause(800)]);
    const t = this.tab;
    this.tab = null;
    await this.chrome.done(t, good, new URL(this.url).origin);
  }
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const local = (u: string) => /^(https?|wss?):\/\/(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(:|\/|$)/i.test(u) || !/^(https?|wss?):/i.test(u);
const file = (u: string) => u.startsWith('blob:') ? 'blob' : u.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '');
/** Numbers and quoted parts change from time to time; the message is the same */
const plain = (s: string) => s.replace(/\d+(\.\d+)?/g, '#').slice(0, 160);
/** The first place in the game's own code */
export const place = (stack: string) => { const m = stack.match(/((?:https?|blob|file):[^\s)]+?):(\d+):(\d+)/); return m ? `${file(m[1])}:${m[2]}:${m[3]}` : ''; };
/** Several calls on one line are one place, unless the whole program is squeezed into a line */
const spot = (stack: string) => { const [, f, l, c] = place(stack).match(/^(.*):(\d+):(\d+)$/) ?? []; return f === undefined ? '' : Number(l) > 1 && Number(c) < 300 ? `${f}:${l}` : `${f}:${l}:${c}`; };

// Everything that can be done with one game. Used by the app, the command line and the MCP server.
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { cpus, homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { checkRules, T, UserError, type Action, type Finding, type Lang, type Raw } from '../core/model.ts';
import { reportHtml } from '../core/words.ts';
import { Chrome } from '../engine/chrome.ts';
import { confirm, hunt, type HuntEvent } from '../engine/hunt.ts';
import { Frozen, Game, type Seen } from '../engine/page.ts';
import { replay, Slots, type Where } from '../engine/replay.ts';
import { findPage, serve } from '../engine/serve.ts';
import { Watch } from '../engine/watch.ts';
import { alike, glance, type Persona } from '../engine/bot.ts';
import { change, create, picture, read, savePicture, type GameFile } from './store.ts';

export function placeOf(s: string): string {
  const p = s.trim().replace(/^["']|["']$/g, '');
  if (/^https?:\/\//i.test(p)) {
    const u = URL.canParse(p) ? new URL(p) : null;
    // A robot that clicks everything belongs on one's own computer, not on other people's websites
    if (!u || !/^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/i.test(u.hostname)) throw new UserError('Only games on this computer can be tested: a folder, or an address like http://localhost:5173.', '只能检查这台电脑上的游戏：选文件夹，或填 http://localhost:5173 这样的地址。');
    return u.href;
  }
  const f = p.replace(/^~(?=$|[\\/])/, homedir());
  if (!isAbsolute(f)) throw new UserError('Give the full path of the game’s folder.', '请给出游戏文件夹的完整路径。');
  findPage(f);
  return realpathSync(resolve(f));
}
/** The title of the game's page is a better name than "dist" */
function titleOf(p: string): string {
  if (/^https?:/.test(p)) return '';
  try {
    const { root, page } = findPage(p);
    const t = readFileSync(join(root, page), 'utf8').slice(0, 20_000).match(/<title[^>]*>([^<]{1,80})<\/title>/i)?.[1].replace(/&amp;/g, '&').trim() ?? '';
    return /^(document|index|untitled|vite( app)?|react app|game)$/i.test(t) ? '' : t;
  } catch {
    return '';
  }
}
const newId = () => Math.random().toString(16).slice(2, 10).padEnd(8, '0');
/** Lines move when the code is edited; the message and the file stay */
const loose = (k: string) => k.replace(/(:\d+){1,2}$/, '');
const workers = () => Math.max(1, Math.min(4, Math.floor(cpus().length / 2) - 1));

export interface Hunting {
  on: boolean;
  stop: AbortController;
  status: Extract<HuntEvent, { type: 'status' }> | null;
  frame: Buffer | null;
  frameNo: number;
  doing: Action | null;
  persona: Persona | null;
  limit: number;
  error?: { en: string; zh?: string };
  problems: { name: string; problem: string }[];
  done: Promise<void>;
}
export class Lab {
  readonly id: string;
  hunting: Hunting | null = null;
  private browser: { chrome: Chrome; network: boolean } | null = null;
  private starting: Promise<Chrome> | null = null;
  private play: { game: Game; watch: Watch; path: string[]; close: () => void } | null = null;
  constructor(place: string, name?: string) {
    const p = placeOf(place);
    this.id = create(p, name ?? titleOf(p)).id;
  }
  get file(): GameFile {
    return read(this.id);
  }
  private async chrome(): Promise<Chrome> {
    const { network } = this.file;
    if (this.browser?.chrome.alive && this.browser.network === network) return this.browser.chrome;
    this.starting ??= (async () => {
      await this.browser?.chrome.stop();
      const chrome = await Chrome.start({ network });
      this.browser = { chrome, network };
      return chrome;
    })().finally(() => (this.starting = null));
    return this.starting;
  }
  private async address(): Promise<{ url: string; close: () => void }> {
    const { place } = this.file;
    if (!/^https?:/.test(place)) return serve(place);
    try {
      await fetch(place, { signal: AbortSignal.timeout(5000) });
    } catch {
      throw new UserError(`Nothing answers at ${place}. Start the game first.`, `${place} 没有响应，请先启动游戏。`);
    }
    return { url: place, close: () => {} };
  }
  /** Known bugs are not reported twice, even if their lines have moved */
  private known(g: GameFile, raw: Raw, met: Set<string>): Finding | undefined {
    return g.findings.find((f) => f.key === raw.key) ?? g.findings.find((f) => loose(f.key) === loose(raw.key) && !met.has(f.id));
  }
  /** Starts a hunt and returns at once; `hunting` tells how it goes */
  start(o: { seconds: number; from?: { seed: number; actions: Action[] }; personas?: Persona[]; seed?: number }): Hunting {
    if (this.hunting?.on) throw new UserError('A hunt is already running.', '已经在找了。');
    const h: Hunting = { on: true, stop: new AbortController(), status: null, frame: null, frameNo: 0, doing: null, persona: null, limit: o.seconds, problems: [], done: Promise.resolve() };
    this.hunting = h;
    h.done = this.run(h, o).catch((e) => {
      h.error = e instanceof UserError ? { en: e.message, zh: e.zh } : { en: `Unexpected error: ${e?.message ?? e}`, zh: `意外错误：${e?.message ?? e}` };
      if (!(e instanceof UserError)) console.error(e);
    }).finally(() => (h.on = false));
    return h;
  }
  setRules(l: GameFile['rules']): GameFile {
    checkRules(l);
    return change(this.id, (g) => void (g.rules = l));
  }
  /** Open the game with the dice of a bug and go its way, up to the last step or before it */
  async goTo(id: string, before = true): Promise<Seen | null> {
    const f = this.file.findings.find((x) => x.id === id);
    if (!f) throw new UserError('There is no such bug.', '没有这个问题。');
    await this.open(f.trace.seed, false);
    return (await this.act(before ? f.trace.actions.slice(0, -1) : f.trace.actions)).seen;
  }
  private async run(h: Hunting, o: { seconds: number; from?: { seed: number; actions: Action[] }; personas?: Persona[]; seed?: number }) {
    const a = await this.address();
    const met = new Set<string>();
    const at = new Date().toISOString();
    try {
      const chrome = await this.chrome();
      const g0 = this.file;
      const r = await hunt({
        chrome, url: a.url, network: g0.network, size: g0.size, rules: g0.rules, seconds: o.seconds, parallel: workers(), live: true, signal: h.stop.signal, start: o.from, personas: o.personas,
        // Every hunt plays differently from the one before
        seed: o.seed ?? g0.hunts.length + 1,
        old: (raw) => {
          const f = this.known(read(this.id), raw, met);
          if (!f) return false;
          if (!met.has(f.id)) {
            met.add(f.id);
            change(this.id, (g) => { const x = g.findings.find((y) => y.id === f.id); if (x) { x.seen++; x.key = raw.key; if (x.state === 'gone' || x.state === 'other-way') x.state = 'open'; } });
          }
          return true;
        },
        on: (e) => {
          if (h.stop.signal.aborted && e.type === 'finding') return;
          if (e.type === 'status') h.status = e;
          else if (e.type === 'frame') h.frame = e.jpeg, h.frameNo++, (h.persona = e.persona), (h.doing = e.doing ? JSON.parse(e.doing) : null);
          else if (e.type === 'screen') {
            const g = read(this.id);
            const w = new Set(e.words);
            if (g.screens.length >= 80 || g.screens.some((s) => s.words.filter((x) => w.has(x)).length > Math.max(s.words.length, w.size) * 0.5)) return;
            const id = `s${Date.now().toString(36)}${g.screens.length}`;
            savePicture(this.id, id, e.jpeg);
            change(this.id, (x) => void x.screens.push({ id, words: e.words, name: e.name }));
          } else {
            if (e.jpeg) savePicture(this.id, e.finding.id, e.jpeg);
            const f = structuredClone(e.finding);
            met.add(f.id);
            change(this.id, (g) => { const i = g.findings.findIndex((x) => x.id === f.id); if (i >= 0) g.findings[i] = { ...f, state: g.findings[i].state, note: g.findings[i].note }; else g.findings.push(f); });
          }
        },
      });
      h.problems = r.rules;
      // What came up while playing by hand is repeated and shortened as well
      const where: Where = { chrome, url: a.url, network: g0.network, rules: g0.rules, keys: r.keys, slots: new Slots(workers() + 1) };
      for (const f of this.file.findings.filter((x) => !x.replays.tried && x.state === 'open')) {
        if (h.stop.signal.aborted) break;
        if (h.status) h.status = { ...h.status, phase: 'check', checking: f.id };
        await confirm(where, f, workers(), () => h.stop.signal.aborted, [], Date.now() + 60_000, (jpeg) => { if (jpeg) savePicture(this.id, f.id, jpeg); });
        change(this.id, (g) => { const i = g.findings.findIndex((x) => x.id === f.id); if (i >= 0) g.findings[i] = { ...f, state: g.findings[i].state, note: g.findings[i].note }; });
      }
      if (h.status) h.status = { ...h.status, phase: 'done' };
      change(this.id, (g) => {
        // What came up once and never again is not worth a line
        g.findings = g.findings.filter((f) => f.replays.hit || !f.replays.tried || f.level === 'sure' || f.state === 'ignored');
        g.hunts.push({ at, seconds: Math.min(o.seconds, h.status?.seconds ?? o.seconds), played: Math.round(r.played / 1000), actions: r.actions, runs: r.runs, found: r.findings.length });
        g.hunts = g.hunts.slice(-100);
        g.outside = [...new Set([...g.outside, ...r.outside])].slice(0, 50);
      });
    } finally {
      a.close();
    }
  }
  /** Do the old steps still lead to the bug? Asked after a repair. */
  async retest(ids?: string[], on?: (id: string) => void): Promise<Finding[]> {
    if (this.hunting?.on) throw new UserError('Wait until the hunt is over.', '请等这次找错结束。');
    const g = this.file;
    const l = g.findings.filter((f) => (ids ? ids.includes(f.id) : f.state !== 'ignored'));
    if (ids && l.length < ids.length) throw new UserError('There is no such bug.', '没有这个问题。');
    const a = await this.address();
    try {
      const where: Where = { chrome: await this.chrome(), url: a.url, network: g.network, rules: g.rules };
      const todo = [...l];
      const knows = (k: string) => this.file.findings.some((f) => loose(f.key) === loose(k));
      const one = async () => {
        for (let f = todo.shift(); f; f = todo.shift()) {
          const x = f;
          on?.(x.id);
          const lost = x.kind === 'rule' && !g.rules.some((r) => `rule|${r.name}` === x.key);
          const rs = lost ? [] : await Promise.all([0, 1].map((i) => replay(where, x.trace, { key: x.key, kind: x.kind, same: (k) => loose(k) === loose(x.key) }, { labels: true, path: true, picture: i === 0, tail: 800 })));
          const good = rs.find((r) => r.hit);
          let why: Finding['why'];
          if (lost) why = T('Its rule has been removed.', '对应的规则已经删掉了。');
          else if (!good) {
            // "Gone" is said only if the game went the same way as before and nothing else broke on it
            const [r] = rs;
            const other = rs.flatMap((q) => q.others).find((o) => ['error', 'freeze'].includes(o.b.kind) && loose(o.b.key) !== loose(x.key) && !(x.others ?? []).includes(loose(o.b.key)));
            const old = x.path ?? [];
            const at = old.findIndex((p, i) => i < r.path.length && !alike(p, r.path[i]));
            if (other) why = T(`Something else fails on the way: ${other.b.message.slice(0, 160)}`, `路上出现了别的错误：${other.b.message.slice(0, 160)}`);
            else if (r.missed.length) why = T(`“${r.missed[0]}” is no longer where it was.`, `“${r.missed[0]}”不在原来的位置了。`);
            else if (at >= 0) why = at === 0 ? T('The game starts differently.', '游戏一开始的画面就不一样了。') : T(`After step ${at} the screen is another one.`, `第 ${at} 步之后的画面和原来不同。`);
            else if (!old.length) why = T('It was never repeated before, so there is nothing to compare with.', '之前没有核实过，没有可对照的记录。');
            if (other && !knows(other.b.key)) change(this.id, (y) => void y.findings.push({ ...other.b, id: newId(), trace: { ...x.trace, actions: x.trace.actions.slice(0, other.steps) }, replays: { tried: 0, hit: 0 }, minimal: false, seen: 1, screen: [], foundAt: new Date().toISOString(), state: 'open', log: [] }));
          }
          change(this.id, (y) => {
            const z = y.findings.find((q) => q.id === x.id);
            if (!z) return;
            z.checkedAt = new Date().toISOString();
            z.why = why;
            if (good) {
              z.replays = { tried: rs.length, hit: rs.filter((r) => r.hit).length };
              z.key = good.hit!.key;
              z.stack = good.hit!.stack || z.stack;
              // The lines may have moved
              z.source = rs[0].source ?? z.source;
            }
            if (z.state !== 'ignored') z.state = good ? 'open' : why ? 'other-way' : 'gone';
          });
          if (good && rs[0].picture) savePicture(this.id, x.id, rs[0].picture);
        }
      };
      await Promise.all(Array.from({ length: Math.max(1, Math.floor(workers() / 1.5)) }, one));
      const now = this.file;
      // With anything that came up on the way
      return now.findings.filter((f) => l.some((x) => x.id === f.id) || !g.findings.some((x) => x.id === f.id));
    } finally {
      a.close();
    }
  }
  /** One picture for each step, to look at the way there */
  async film(id: string): Promise<number> {
    const g = this.file;
    const f = g.findings.find((x) => x.id === id);
    if (!f) throw new UserError('There is no such bug.', '没有这个问题。');
    const a = await this.address();
    let game: Game | null = null;
    let n = 0;
    const shoot = async () => { const p = game!.ended ? null : await game!.picture('jpeg', 60); if (p) savePicture(this.id, `${id}-${n}`, p); };
    try {
      game = await Game.open(await this.chrome(), { url: a.url, seed: f.trace.seed, size: f.trace.size, network: g.network });
      game.watch = false;
      await shoot();
      for (const x of f.trace.actions) {
        n++;
        await game.act(x);
        await shoot();
      }
    } catch (e) {
      if (!(e instanceof Frozen)) throw e;
    } finally {
      await game?.close();
      a.close();
    }
    return n;
  }
  // ---------- Playing by hand (or by an assistant)
  async open(seed = 1, settle = true): Promise<Seen> {
    await this.leave();
    const g = this.file;
    const a = await this.address();
    try {
      const game = await Game.open(await this.chrome(), { url: a.url, seed, size: g.size, network: g.network });
      this.play = { game, watch: new Watch(game, g.rules), path: [glance(await game.look())], close: a.close };
      if (settle) await game.act({ k: 'wait', ms: 1000 }), this.play.path.push(glance(await game.look()));
      return await this.see();
    } catch (e) {
      a.close();
      throw e;
    }
  }
  get playing(): Game | null {
    return this.play?.game ?? null;
  }
  async see(): Promise<Seen> {
    if (!this.play) throw new UserError('The game is not open. Open it first.', '游戏还没打开。');
    const s = await this.play.game.look();
    this.play.watch.rules = this.file.rules;
    await this.play.watch.check();
    return s;
  }
  async act(l: Action[]): Promise<{ seen: Seen | null; bugs: Raw[]; frozen: boolean }> {
    if (!this.play) throw new UserError('The game is not open. Open it first.', '游戏还没打开。');
    const { game, watch } = this.play;
    watch.rules = this.file.rules;
    const before = game.bugs.length;
    let seen: Seen | null = null;
    try {
      for (const a of l) {
        await game.act(a);
        seen = await game.look();
        this.play.path.push(glance(seen));
        await watch.after(seen, a.k);
      }
    } catch (e) {
      if (!(e instanceof Frozen)) throw e;
    }
    return { seen: game.ended ? null : seen, bugs: game.bugs.slice(before), frozen: game.ended };
  }
  /** Keep a bug that came up while playing by hand, together with the way there */
  async keep(): Promise<Finding[]> {
    if (!this.play) return [];
    const { game } = this.play;
    const g = this.file;
    const met = new Set<string>();
    const jpeg = game.ended ? null : await game.picture();
    const out: Finding[] = [];
    for (const b of game.bugs) {
      if (this.known(g, b, met)) continue;
      const f: Finding = { ...b, id: newId(), trace: { seed: game.seed, size: g.size, actions: [...game.done] }, replays: { tried: 0, hit: 0 }, minimal: false, seen: 1, screen: [], foundAt: new Date().toISOString(), state: 'open', log: game.log.slice(-12), path: [...this.play.path], others: game.bugs.map((x) => loose(x.key)).filter((k) => k !== loose(b.key)) };
      out.push(f);
      if (jpeg) savePicture(this.id, f.id, jpeg);
    }
    if (out.length) change(this.id, (x) => void x.findings.push(...out));
    return out;
  }
  async leave() {
    const p = this.play;
    this.play = null;
    if (p) await p.game.close(), p.close();
  }
  report(lang: Lang): string {
    const g = this.file;
    const pics = new Map<string, string>();
    for (const f of g.findings) if (existsSync(picture(this.id, f.id))) pics.set(f.id, `data:image/jpeg;base64,${readFileSync(picture(this.id, f.id)).toString('base64')}`);
    return reportHtml(g.name, g.findings, pics, g.hunts, g.screens, lang);
  }
  async stop() {
    this.hunting?.stop.abort();
    await this.leave().catch(() => {});
    await this.hunting?.done;
    await this.browser?.chrome.stop();
    this.browser = null;
  }
}

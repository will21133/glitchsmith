// The hunt: several robots play at the same time. They remember how each screen was reached and start again from there,
// so that they do not have to find their way through the menu every time.
import { randomBytes } from 'node:crypto';
import type { Action, Finding, Raw, Rule, Trace } from '../core/model.ts';
import type { Chrome } from './chrome.ts';
import { Bot, differ, Memory, PERSONAS, rng, signature, wordsOf, type Persona } from './bot.ts';
import { Frozen, Game, type Seen } from './page.ts';
import { deadEnd, Watch } from './watch.ts';
import { race, replay, shorten, Slots, type Where } from './replay.ts';

export interface HuntOptions {
  chrome: Chrome;
  url: string;
  network?: boolean;
  size?: [number, number];
  rules?: Rule[];
  /** Real time for playing; checking what was found comes on top */
  seconds: number;
  parallel?: number;
  seed?: number;
  /** Steps that lead into the game, with the dice they were played with; every robot starts after them */
  start?: { seed: number; actions: Action[] };
  personas?: Persona[];
  /** Is this one known from an earlier hunt? */
  old?: (b: Raw) => boolean;
  signal?: AbortSignal;
  on?: (e: HuntEvent) => void;
  /** Send pictures of the first robot */
  live?: boolean;
}
export type HuntEvent =
  | { type: 'status'; phase: 'start' | 'play' | 'check' | 'done'; seconds: number; played: number; runs: number; screens: number; found: number; checking?: string; left?: number }
  | { type: 'frame'; jpeg: Buffer; persona: Persona; doing: string }
  | { type: 'screen'; name: string; words: string[]; jpeg: Buffer }
  | { type: 'finding'; finding: Finding; jpeg?: Buffer }
  | { type: 'update'; finding: Finding; jpeg?: Buffer };
export interface HuntResult {
  findings: Finding[];
  /** Game time of all robots together, in seconds */
  played: number;
  runs: number;
  actions: number;
  screens: { words: string[]; visits: number }[];
  outside: string[];
  keys: string[];
  rules: { name: string; problem: string }[];
  stopped: boolean;
  /** Things that happened once and could not be brought back */
  lost: number;
}
interface Cell { trace: Trace; time: number; visits: number; labels: Map<string, [number, number]> }
const RUN = 90_000;
const DEEP = 240_000;

export async function hunt(o: HuntOptions): Promise<HuntResult> {
  const t0 = Date.now();
  const size = o.size ?? [1280, 720];
  const parallel = Math.max(1, o.parallel ?? 3);
  const rand = rng((o.seed ?? 1) * 7717);
  const mem = new Memory();
  const cells = new Map<string, Cell>();
  const findings: Finding[] = [];
  const queue: Finding[] = [];
  const known = new Set<string>();
  const outside = new Set<string>();
  const shown: { words: Set<string>; thumb: number[] }[] = [];
  const res: HuntResult = { findings, played: 0, runs: 0, actions: 0, screens: [], outside: [], keys: [], rules: [], stopped: false, lost: 0 };
  const problems = new Map<string, string>();
  const good = new Set<string>();
  let phase: 'start' | 'play' | 'check' | 'done' = 'start';
  const over = () => !!o.signal?.aborted || !o.chrome.alive || (Date.now() - t0) / 1000 >= o.seconds;
  const status = (x: { checking?: string; left?: number } = {}) => o.on?.({ type: 'status', phase, seconds: Math.round((Date.now() - t0) / 1000), played: Math.round(res.played / 1000), runs: res.runs, screens: cells.size, found: findings.length, ...x });
  const where: Where = { chrome: o.chrome, url: o.url, network: o.network, rules: o.rules, keys: [] };

  /** Shorter ways to the same place: the best known way to a screen, then only what was done there last */
  const hints = new Map<string, Trace[]>();
  const shortcuts = (g: Game, moves: { at: number; sig: string }[]): Trace[] => {
    const out: Trace[] = [];
    // The earliest screen on which the last buttons are to be seen: press them there
    const clicks = g.done.map((a, i) => ({ a, i })).filter((x) => x.a.k === 'click' && x.a.label && x.a.label.length > 1).slice(-3);
    for (const { a, i } of clicks) {
      if (a.k !== 'click') continue;
      const l = [...cells.values()].filter((c) => c.labels.has(a.label!)).sort((x, y) => x.time - y.time).slice(0, 2);
      for (const c of l) { const [x, y] = c.labels.get(a.label!)!; out.push({ seed: c.trace.seed, size, actions: [...c.trace.actions, { ...a, x, y }, ...g.done.slice(i + 1)] }); }
    }
    for (const m of moves.slice(-5).reverse()) {
      const c = cells.get(m.sig);
      if (!c) continue;
      const rest = g.done.slice(m.at);
      for (const n of [1, 2, 4, 9, rest.length]) if (n <= rest.length && n <= 60) out.push({ seed: c.trace.seed, size, actions: [...c.trace.actions, ...rest.slice(-n)] });
    }
    return out.filter((t) => t.actions.length < g.done.length).sort((a, b) => a.actions.length - b.actions.length).filter((t, i, l) => !i || JSON.stringify(t) !== JSON.stringify(l[i - 1])).slice(0, 12);
  };
  const report = async (g: Game, b: Raw, s: Seen | null, moves: { at: number; sig: string }[], dead = false) => {
    if (known.has(b.key)) {
      const f = findings.find((x) => x.key === b.key);
      if (f) {
        f.seen++;
        // Met again on another way: a shorter one is welcome
        hints.get(f.id)?.push({ seed: g.seed, size, actions: [...g.done] }, ...shortcuts(g, moves).slice(0, 4));
      }
      return;
    }
    known.add(b.key);
    if (o.old?.(b)) return;
    const jpeg = g.ended ? null : await g.picture();
    const f: Finding = { ...b, id: randomBytes(4).toString('hex'), trace: { seed: g.seed, size, actions: [...g.done] }, replays: { tried: 0, hit: 0 }, minimal: false, seen: 1, screen: (s?.words ?? []).slice(0, 12), foundAt: new Date().toISOString(), state: 'open', log: g.log.slice(-12), ...(dead ? { dead: true } : {}) };
    f.source = g.ended && b.kind !== 'freeze' ? undefined : await g.source(b).catch(() => undefined);
    hints.set(f.id, shortcuts(g, moves));
    findings.push(f);
    queue.push(f);
    o.on?.({ type: 'finding', finding: f, ...(jpeg ? { jpeg } : {}) });
  };

  const run = async (worker: number) => {
    const n = res.runs++;
    const persona = (o.personas ?? PERSONAS)[n % (o.personas ?? PERSONAS).length];
    // Seldom reached screens are the best places to begin
    const l = [...cells.values()].filter((c) => c.time < DEEP);
    let from: Cell | null = null;
    if (l.length > 1 && rand() < 0.68) {
      const w = l.map((c) => 1 / (1 + c.visits) ** 1.3);
      let x = rand() * w.reduce((a, b) => a + b, 0);
      from = l[w.findIndex((v) => (x -= v) <= 0)] ?? null;
      if (from) from.visits += 2;
    }
    const seed = from?.trace.seed ?? o.start?.seed ?? (o.seed ?? 1) * 1000 + n;
    let g: Game | null = null;
    let s: Seen | null = null;
    let counted = 0;
    /** When which screen was entered */
    const moves: { at: number; sig: string }[] = [];
    const count = () => { res.played += g!.time - counted; counted = g!.time; };
    try {
      g = await Game.open(o.chrome, { url: o.url, seed, size, network: o.network });
      const watch = new Watch(g, o.rules);
      let reported = 0;
      const news = async (dead = false) => { while (reported < g!.bugs.length) await report(g!, g!.bugs[reported++], s, moves, dead); };
      let live = 0;
      const show = async (a: Action | null) => { if (!o.live || worker || Date.now() - live < 450 || g!.ended) return; live = Date.now(); const jpeg = await g!.picture('jpeg', 55); if (jpeg) o.on?.({ type: 'frame', jpeg, persona, doing: a ? JSON.stringify(a) : '' }); };
      if (!where.keys!.length) where.keys = res.keys = await g.keys();
      const bot = new Bot((o.seed ?? 1) * 7001 + seed * 31 + n, persona, where.keys!, mem, size);
      g.watch = false;
      for (const a of from?.trace.actions ?? o.start?.actions ?? []) { if (over()) break; await g.act(a); }
      g.watch = true;
      await g.act({ k: 'wait', ms: from || o.start ? 100 : 1200 });
      const begin = g.time;
      let mark = g.time;
      for (;;) {
        s = await g.look();
        count();
        const done = g.done[g.done.length - 1];
        await watch.after(s, kindOf(done));
        if (g.bugs.length > reported) {
          // Does the game go on after the error?
          let dead = false;
          if (watch.loopy && g.bugs.slice(reported).some((b) => b.kind === 'error') && !g.last.rafs) {
            const ran = g.last.ran;
            await g.act({ k: 'wait', ms: 1500 });
            dead = g.last.ran === ran;
          }
          await news(dead);
          if (dead) break;
        }
        await remember(g, s);
        { const sig = signature(s); if (moves[moves.length - 1]?.sig !== sig) moves.push({ at: g.done.length, sig }); }
        await show(done);
        if (watch.standing && g.bugs.some((b) => b.kind === 'stopped')) break;
        if (watch.suspicious) {
          const before = [...g.done];
          const time = g.time;
          if (await deadEnd(g, where.keys!)) {
            g.done.length = 0;
            g.done.push(...before);
            g.add({ kind: 'stuck', level: 'maybe', key: `stuck|${signature(s).slice(0, 80)}`, message: 'Nothing on this screen reacts any more', stack: '', at: time });
            await news();
            break;
          }
          watch.reset();
        }
        if (over() || g.time - begin > RUN || g.left) break;
        if (g.time - mark > 14_000) {
          mark = g.time;
          await watch.memory();
        }
        if (persona === 'breaker' && g.done.length % 6 === 0) bot.storage = await g.storage();
        await g.act(bot.next(s));
      }
      for (const [k, v] of watch.bad) problems.set(k, v);
      for (const k of watch.fine) good.add(k);
    } catch (e) {
      if (!(e instanceof Frozen)) { if (o.chrome.alive && !o.signal?.aborted) throw e; }
      else if (g) for (const b of g.bugs) await report(g, b, s, moves);
    } finally {
      if (g) {
        count();
        res.actions += g.done.length;
        for (const u of g.outside) outside.add(u);
        await g.close();
      }
      status();
    }
  };
  const remember = async (g: Game, s: Seen) => {
    const sig = signature(s);
    const c = cells.get(sig);
    if (c) {
      c.visits++;
      if (g.time < c.time * 0.7) c.trace = { seed: g.seed, size, actions: [...g.done] }, (c.time = g.time), (c.labels = new Map(s.targets.filter((t) => t.t.length > 1 && t.t.length <= 40).map((t) => [t.t.slice(0, 60), [Math.round(t.x), Math.round(t.y)]])));
      return;
    }
    cells.set(sig, { trace: { seed: g.seed, size, actions: [...g.done] }, time: g.time, visits: 1, labels: new Map(s.targets.filter((t) => t.t.length > 1 && t.t.length <= 40).map((t) => [t.t.slice(0, 60), [Math.round(t.x), Math.round(t.y)]])) });
    // A picture of every screen that is really another one
    const w = new Set(wordsOf(s));
    if (shown.length >= 60 || (!w.size && shown.filter((x) => !x.words.size).length >= 8) || shown.some((x) => (x.words.size || w.size ? like(x.words, w) > 0.45 : differ(x.thumb, s.thumb) < 14))) return;
    shown.push({ words: w, thumb: s.thumb });
    const jpeg = o.on ? await g.picture('jpeg', 50) : null;
    res.screens.push({ words: s.words.slice(0, 8), visits: 1 });
    if (jpeg) o.on!({ type: 'screen', name: s.words.slice(0, 3).join(' · ').slice(0, 60), words: s.words.slice(0, 12), jpeg });
  };

  phase = 'play';
  status();
  const tick = setInterval(() => phase !== 'done' && status(), 1000);
  try {
  let failures = 0;
  await Promise.all(Array.from({ length: parallel }, async (_, i) => {
    // The first one shows whether the game opens at all, and which keys it knows
    if (i) while (!cells.size && !over() && !failures) await new Promise((r) => setTimeout(r, 100));
    while (!over()) {
      try {
        await run(i);
      } catch (e) {
        if (++failures > 2 || !cells.size) throw e;
      }
    }
  }));

  // ---------- Bring back what was found
  phase = 'check';
  const important = (f: Finding) => (f.level === 'sure' ? 0 : 2) + (f.kind === 'error' || f.kind === 'freeze' ? 0 : 1);
  where.slots = new Slots(parallel + 1);
  // Shortening may take as long as playing did, but at least 40 seconds; afterwards bugs are only repeated
  const latest = Date.now() + Math.max(40, Math.min(600, o.seconds)) * 1000;
  const todo = [...queue].sort((a, b) => important(a) - important(b));
  const check = async () => { for (let f = todo.shift(); f; f = todo.shift()) {
    if (o.signal?.aborted || !o.chrome.alive) break;
    status({ checking: f.id, left: todo.length });
    await confirm(where, f, parallel, () => !!o.signal?.aborted, hints.get(f.id) ?? [], latest, (jpeg) => o.on?.({ type: 'update', finding: f, ...(jpeg ? { jpeg } : {}) }));
    if (!f.replays.hit) res.lost++;
  } };
  await Promise.all([check(), check(), check()]);
  } finally {
    clearInterval(tick);
  }
  phase = 'done';
  res.outside = [...outside];
  res.stopped = !!o.signal?.aborted;
  res.rules = (o.rules ?? []).filter((r) => !good.has(r.name) && problems.has(r.name)).map((r) => ({ name: r.name, problem: problems.get(r.name)! }));
  status();
  return res;
}

/** Repeat, shorten, repeat: only then is a bug called certain. */
export async function confirm(where: Where, f: Finding, parallel: number, stop: () => boolean, hints: Trace[], latest: number, done: (jpeg?: Buffer) => void) {
  const want = { key: f.key, kind: f.kind };
  const heavy = f.kind === 'leak' || f.kind === 'stuck' || f.kind === 'freeze';
  hints = [...new Map(hints.map((t) => [JSON.stringify([t.seed, t.actions]), t])).values()].filter((t) => cost(t) < cost(f.trace) * 0.8).sort((a, b) => cost(a) - cost(b)).slice(0, 16);
  // The shortcuts go first: often one of them is enough, and the long way is not needed at all
  for (let i = 0; i < hints.length && !stop() && (i === 0 || Date.now() < latest); i += parallel) {
    const l = hints.slice(i, i + parallel);
    const hit = await race(where, l, want, stop);
    if (hit) { f.trace = { ...l[hit.i], actions: l[hit.i].actions.slice(0, hit.r.index + 1) }; break; }
  }
  const first = await Promise.all(Array.from({ length: heavy ? 1 : 2 }, () => replay(where, f.trace, want, { until: stop })));
  f.replays = { tried: first.length, hit: first.filter((x) => x.hit).length };
  if (!f.replays.hit) return done();
  const hit = first.find((x) => x.hit)!;
  if (f.kind !== 'stuck' && f.kind !== 'leak') f.trace = { ...f.trace, actions: f.trace.actions.slice(0, hit.index + 1) };
  if (f.kind !== 'leak' && f.replays.hit === f.replays.tried) {
    const end = Math.min(latest, Date.now() + (f.level === 'sure' ? 75_000 : 35_000));
    const r = await shorten(where, f.trace, want, { until: () => stop() || Date.now() > end, parallel });
    f.trace = r.trace;
    f.minimal = r.minimal;
  }
  if (f.trace.actions.some((a) => a.k === 'damage')) f.damaged = true;
  if (stop()) return done();
  const again = await Promise.all(Array.from({ length: f.kind === 'freeze' ? 2 : heavy ? 1 : 3 }, (_, i) => replay(where, f.trace, want, { picture: i === 0, path: i === 0, until: stop })));
  f.path = again[0].path;
  f.others = again[0].others.map((x) => x.b.key.replace(/(:\d+){1,2}$/, '')).filter((k) => k !== f.key.replace(/(:\d+){1,2}$/, ''));
  f.replays = { tried: again.length, hit: again.filter((x) => x.hit).length };
  if (!f.source) f.source = again.find((x) => x.source)?.source;
  done(again[0].hit ? again[0].picture : undefined);
}
/** How long a replay takes, roughly: game time and a little for every step */
const cost = (t: Trace) => t.actions.reduce((n, a) => n + 150 + ('ms' in a ? a.ms : 0) + (a.k === 'reload' || a.k === 'damage' ? 2500 : 0), 0);
const like = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
const kindOf = (a?: Action) => (!a ? 'wait' : a.k === 'click' ? `c${Math.round(a.x / 80)},${Math.round(a.y / 80)}` : a.k === 'key' ? a.code : a.k === 'keys' ? a.codes.join('+') : a.k);

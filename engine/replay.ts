// Plays recorded steps again, to see whether a bug comes back, and leaves out every step that is not needed for it.
import type { Action, Finding, Raw, Rule, Trace } from '../core/model.ts';
import type { Chrome } from './chrome.ts';
import { Frozen, Game } from './page.ts';
import { deadEnd, Watch } from './watch.ts';
import { glance } from './bot.ts';

/** Only so many tabs at the same time */
export class Slots {
  private free: number;
  private line: (() => void)[] = [];
  constructor(n: number) {
    this.free = n;
  }
  async use<X>(f: () => Promise<X>): Promise<X> {
    if (this.free > 0) this.free--;
    else await new Promise<void>((ok) => this.line.push(ok));
    try {
      return await f();
    } finally {
      const n = this.line.shift();
      if (n) n();
      else this.free++;
    }
  }
}
export interface Where { slots?: Slots; chrome: Chrome; url: string; network?: boolean; rules?: Rule[]; keys?: string[] }
export interface Replayed { hit: Raw | null; index: number; time: number; picture?: Buffer; missed: string[]; left: boolean; source?: Finding['source']; path: string[]; /** Other errors on the way, with the number of steps before them */ others: { b: Raw; steps: number }[] }
export interface Want { key: string; kind: Raw['kind']; /** After a repair the same bug may sit on another line */ same?: (key: string) => boolean }
/** Kinds that show only when one looks, not by themselves */
const LOOK = new Set(['stopped', 'blank', 'stuck', 'leak', 'rule']);

export function replay(o: Where, t: Trace, want: Want, more: More = {}): Promise<Replayed> {
  return o.slots ? o.slots.use(() => play(o, t, want, more)) : play(o, t, want, more);
}
interface More { path?: boolean; picture?: boolean; labels?: boolean; until?: () => boolean; tail?: number }
async function play(o: Where, t: Trace, want: Want, more: More): Promise<Replayed> {
  if (more.until?.()) return { hit: null, index: -1, time: 0, missed: [], left: false, path: [], others: [] };
  const watching = LOOK.has(want.kind);
  const out: Replayed = { hit: null, index: -1, time: 0, missed: [], left: false, path: [], others: [] };
  let g: Game | undefined;
  const found = () => (out.hit = g!.bugs.find((b) => (want.same ? b.kind === want.kind && want.same(b.key) : b.key === want.key)) ?? null);
  try {
    g = await Game.open(o.chrome, { url: o.url, seed: t.seed, size: t.size, network: o.network });
    g.watch = watching;
    if (want.kind === 'freeze') g.patience = 3500;
    const w = new Watch(g, want.kind === 'rule' ? (o.rules ?? []) : []);
    let had = 0;
    const glancing = async (steps: number) => { if (!more.path) return; out.path.push(glance(await g!.look())); for (; had < g!.bugs.length; had++) out.others.push({ b: g!.bugs[had], steps }); };
    await glancing(0);
    if (want.kind === 'rule') await w.check();
    if (!found())
      for (const [i, a] of [...t.actions, ...(more.tail ? [{ k: 'wait', ms: more.tail } as Action] : [])].entries()) {
        if (more.until?.()) break;
        if (more.labels && a.k === 'click' && a.label && a.label.length > 1) {
          const s = await g.look();
          if (!s.targets.some((x) => x.t.slice(0, 60) === a.label && Math.abs(x.x - a.x) < 60 && Math.abs(x.y - a.y) < 60)) out.missed.push(a.label);
        }
        // Counted before it is done: a step in which the game hangs belongs to the bug
        out.index = i;
        await g.act(a);
        if (watching && want.kind !== 'rule') await w.after(await g.look(), a.k);
        else if (watching) await w.check();
        if (want.kind === 'leak' && i % 25 === 24) await w.memory();
        await glancing(i + 1);
        if (found()) break;
      }
    if (!out.hit && want.kind === 'stuck' && !more.until?.() && (await deadEnd(g, o.keys ?? []))) out.hit = { kind: 'stuck', level: 'maybe', key: want.key, message: '', stack: '', at: g.time };
    if (!out.hit && want.kind === 'stopped') { await g.act({ k: 'wait', ms: 4000 }); await w.after(await g.look(), 'wait'); found(); }
  } catch (e) {
    if (!(e instanceof Frozen)) throw e;
    if (g) found();
    if (g && more.path && !out.hit) for (const b of g.bugs) if (!out.others.some((x) => x.b.key === b.key)) out.others.push({ b, steps: out.index + 1 });
  }
  if (g) {
    out.time = g.time;
    out.left = g.left;
    if (more.picture && out.hit) out.source = await g.source(out.hit).catch(() => undefined);
    if (more.picture && !g.ended) out.picture = (await g.picture()) ?? undefined;
    await g.close();
  }
  return out;
}

/** Try several ways at once. As soon as one works, those after it are given up. */
export async function race(o: Where, l: Trace[], want: Want, until: () => boolean, good: (r: Replayed, i: number) => boolean = (r) => !!r.hit): Promise<{ i: number; r: Replayed } | null> {
  let best = Infinity;
  const rs = await Promise.all(l.map(async (t, i) => {
    const r = await replay(o, t, want, { until: () => until() || best < i });
    if (good(r, i)) best = Math.min(best, i);
    return r;
  }));
  return best === Infinity ? null : { i: best, r: rs[best] };
}
const tidy = (l: Action[]): Action[] => {
  const out: Action[] = [];
  for (const a of l) {
    const p = out[out.length - 1];
    if (a.k === 'wait' && p?.k === 'wait') out[out.length - 1] = { k: 'wait', ms: p.ms + a.ms };
    else out.push(a);
  }
  return out;
};
/** Halve, then quarter, … : drop whatever the bug does not need. `parallel` replays run at the same time. */
export async function shorten(o: Where, t: Trace, want: Want, limit: { until: () => boolean; parallel: number; progress?: (left: number) => void }): Promise<{ trace: Trace; minimal: boolean }> {
  let acts = tidy(t.actions);
  let whole = true;
  const as = (l: Action[]): Trace => ({ ...t, actions: l });
  const firstOf = async (tests: Action[][]): Promise<Action[] | null> => {
    for (let i = 0; i < tests.length; i += limit.parallel) {
      if (limit.until()) return (whole = false), null;
      const l = tests.slice(i, i + limit.parallel);
      const hit = await race(o, l.map(as), want, limit.until);
      if (hit) return l[hit.i].slice(0, hit.r.index + 1);
    }
    return null;
  };
  // Nothing at all needed? Errors at the start are common.
  if (acts.length) {
    const r = await firstOf([[]]);
    if (r) return { trace: { ...t, actions: r }, minimal: true };
  }
  for (let size = Math.ceil(acts.length / 2); size >= 1 && acts.length > 1; ) {
    let any = false;
    for (let at = 0; at < acts.length; ) {
      if (limit.until()) { whole = false; break; }
      const tests: Action[][] = [];
      for (let k = 0; k < limit.parallel && at + k * size < acts.length; k++) tests.push(tidy([...acts.slice(0, at + k * size), ...acts.slice(at + (k + 1) * size)]));
      const hit = await race(o, tests.map(as), want, limit.until, (r) => !!r.hit && r.index + 1 < acts.length);
      if (hit) {
        acts = tests[hit.i].slice(0, hit.r.index + 1);
        at += hit.i * size;
        any = true;
        limit.progress?.(acts.length);
      } else at += tests.length * size;
    }
    if (!whole) break;
    if (size === 1 && !any) break;
    size = size === 1 ? 1 : Math.ceil(size / 2);
  }
  // Some steps only pass the time until the game is ready: say so
  const lasts = (a: Action) => ('ms' in a ? a.ms : 0) + (a.k === 'click' ? 85 * (a.times ?? 1) : 34);
  const idle = (l: Action[], keep: (i: number) => boolean) => tidy(l.map((a, i): Action => (keep(i) || a.k === 'reload' || a.k === 'damage' ? a : { k: 'wait', ms: Math.round(lasts(a)) })));
  if (acts.length > 1 && !limit.until()) {
    const n = acts.length;
    const r = await firstOf([idle(acts, (i) => i === n - 1), idle(acts, (i) => i >= n - 2), idle(acts, (i) => i >= n - 3)].filter((x) => x.length < n || x.some((a, i) => a.k !== acts[i].k)));
    if (r) acts = r;
    else for (let i = 0; i < acts.length - 1 && !limit.until(); i++) if (acts[i].k !== 'wait') { const x = await firstOf([idle(acts, (j) => j !== i)]); if (x) acts = x, (i = Math.max(-1, i - 2)); }
  }
  // One click instead of many, a short press instead of a long one
  for (let i = 0; i < acts.length && !limit.until(); i++) {
    const a = acts[i];
    const l: Action[] = a.k === 'click' && (a.times ?? 1) > 1 ? [1, 2, 3, 4].filter((n) => n < a.times!).map((n) => ({ ...a, times: n })) : a.k === 'keys' ? [...a.codes.map((code): Action => ({ k: 'key', code, ms: 60 })), ...a.codes.map((code): Action => ({ k: 'key', code, ms: a.ms })), { ...a, ms: 60 }] : a.k === 'key' && a.ms > 120 ? [{ ...a, ms: 60 }] : [];
    if (!l.length) continue;
    const r = await firstOf(l.map((x) => acts.map((y, j) => (j === i ? x : y))));
    if (r) acts = r;
  }
  // Waiting shorter
  for (let i = 0; i < acts.length && !limit.until(); i++) {
    const a = acts[i];
    if (a.k !== 'wait' || a.ms < 400) continue;
    const put = (ms: number) => acts.map((x, j) => (j === i ? { k: 'wait' as const, ms } : x));
    const r = await firstOf([put(100), put(Math.round(a.ms / 4)), put(Math.round(a.ms / 2))]);
    if (r) acts = r;
  }
  return { trace: { ...t, actions: acts }, minimal: whole };
}

// What the page does not say itself: a game that stands still, an empty screen, a dead end, growing memory, a broken rule.
import type { Raw, Rule } from '../core/model.ts';
import type { Game, Seen } from './page.ts';
import { differ, signature, sweep } from './bot.ts';

const uniform = (t: number[]) => t.length > 0 && Math.max(...t) - Math.min(...t) <= 3;

export class Watch {
  private game: Game;
  rules: Rule[];
  readonly bad = new Map<string, string>();
  readonly fine = new Set<string>();
  /** Did the game draw all the time? Then a standstill means something. */
  loopy = false;
  private frames = 0;
  private ran = 0;
  private still = 0;
  private lastRan = -1;
  private lastTime = 0;
  private wasFull = false;
  private emptySince = -1;
  private sigs = new Set<string>();
  private quiet: { shape: number; thumb: number[]; kinds: Set<string>; n: number } | null = null;
  private heap: { at: number; bytes: number; nodes: number; listeners: number }[] = [];
  constructor(game: Game, rules: Rule[] = []) {
    this.game = game;
    this.rules = rules;
  }
  private add(b: Omit<Raw, 'at' | 'stack'>) {
    this.game.add({ ...b, stack: '', at: this.game.time });
  }
  async check(): Promise<void> {
    for (const r of this.rules) {
      const v = await this.game.call(`(() => { try { return (${r.expr}\n) ? 'ok' : 'no'; } catch (e) { return 'e:' + e.message; } })()`);
      if (v === 'ok') this.fine.add(r.name);
      else if (v === 'no') this.add({ kind: 'rule', level: 'sure', key: `rule|${r.name}`, message: `${r.name}: ${r.expr}` });
      else this.bad.set(r.name, String(v).slice(2));
    }
  }
  /** Is the loop over? Only asked when it ran without a break before. */
  private loop(s: { ran: number; frame: number; timers: number; rafs: number }, reloaded: boolean) {
    if (reloaded || s.ran < this.lastRan) {
      this.lastRan = s.ran;
      this.frames = s.frame;
      this.ran = s.ran;
      this.still = 0;
      this.lastTime = this.game.time;
      this.loopy = false;
      return;
    }
    if (!this.loopy && s.frame - this.frames > 240) {
      this.loopy = (s.ran - this.ran) / (s.frame - this.frames) > 0.85;
      this.frames = s.frame;
      this.ran = s.ran;
    }
    this.still = s.ran === this.lastRan && s.rafs === 0 ? this.still + this.game.time - this.lastTime : 0;
    this.lastRan = s.ran;
    this.lastTime = this.game.time;
  }
  get standing() {
    return this.loopy && this.still > 0;
  }
  async after(s: Seen, action: string): Promise<void> {
    this.loop(s, action === 'reload' || action === 'damage');
    if (this.loopy && this.still > 3000 && s.timers === 0) this.add({ kind: 'stopped', level: 'sure', key: 'stopped', message: 'The game was drawing all the time and has stopped' });
    const empty = uniform(s.thumb) && !s.words.length && !s.targets.length;
    if (!empty) this.wasFull = true, (this.emptySince = -1);
    else if (this.wasFull && this.emptySince < 0) this.emptySince = this.game.time;
    // After an error an empty screen is no second bug
    else if (this.wasFull && this.game.time - this.emptySince > 8000 && !this.game.bugs.some((b) => b.kind === 'error')) this.add({ kind: 'blank', level: 'maybe', key: 'blank', message: 'The screen stays empty' });
    const sig = signature(s);
    this.sigs.add(sig);
    const q = this.quiet;
    if (!q || q.shape !== s.shape || differ(q.thumb, s.thumb) > 1.2) this.quiet = { shape: s.shape, thumb: s.thumb, kinds: new Set(), n: 0 };
    else if (action !== 'wait') q.n++, q.kinds.add(action);
    await this.check();
  }
  /** Many different things were tried and nothing on the screen has moved */
  get suspicious() {
    return !!this.quiet && this.quiet.n >= 45 && this.quiet.kinds.size >= 12 && this.sigs.size >= 4 && !this.standing && this.emptySince < 0 && !this.game.bugs.some((b) => b.kind === 'error');
  }
  reset() {
    this.quiet = null;
  }
  /** Memory is looked at now and then, after the browser has cleaned up */
  async memory(): Promise<void> {
    const h = await this.game.heap();
    const l = this.heap;
    l.push({ at: this.game.time, ...h });
    if (l.length < 7) return;
    const w = l.slice(-7);
    const grows = (k: 'bytes' | 'nodes' | 'listeners', by: number) => { let dips = 0; for (let i = 1; i < w.length; i++) if (w[i][k] <= w[i - 1][k]) dips++; return dips <= 1 && w[6][k] - w[1][k] > by && w[6][k] > w[1][k] * 1.5; };
    const min = Math.round((w[6].at - w[1].at) / 1000);
    if (grows('bytes', 40e6)) this.add({ kind: 'leak', level: 'maybe', key: 'leak|bytes', message: `Memory grew from ${Math.round(w[1].bytes / 1e6)} to ${Math.round(w[6].bytes / 1e6)} MB within ${min} s of play` });
    if (grows('nodes', 3000)) this.add({ kind: 'leak', level: 'maybe', key: 'leak|nodes', message: `Page elements grew from ${w[1].nodes} to ${w[6].nodes} within ${min} s of play` });
    if (grows('listeners', 400)) this.add({ kind: 'leak', level: 'maybe', key: 'leak|listeners', message: `Event listeners grew from ${w[1].listeners} to ${w[6].listeners} within ${min} s of play` });
  }
}
/** Touch everything once. True if the screen never changes. */
export async function deadEnd(game: Game, keys: string[]): Promise<boolean> {
  const a = await game.look();
  for (const x of sweep(a, keys, game.size)) {
    await game.act(x);
    const b = await game.look();
    if (a.shape !== b.shape || differ(a.thumb, b.thumb) > 1.2) return false;
  }
  return true;
}

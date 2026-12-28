// The player. It tries what it has tried least, keeps what leads to new screens, and has several characters, because each finds other bugs.
import type { Action } from '../core/model.ts';
import type { Seen, Target } from './page.ts';

export type Persona = 'explorer' | 'player' | 'masher' | 'idler' | 'breaker';
export const PERSONAS: Persona[] = ['explorer', 'breaker', 'player', 'masher', 'explorer', 'player', 'breaker', 'idler'];

export function rng(seed: number) {
  let a = (seed ^ 0x6d2b79f5) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Words without numbers: a score that counts up is no new screen */
export const wordsOf = (s: Seen) => [...new Set(s.words.map((w) => w.toLowerCase().replace(/[\d.,:%/×x+-]+/g, '#').trim()).filter((w) => w && w !== '#'))].slice(0, 60);
export function signature(s: Seen): string {
  const w = wordsOf(s);
  if (w.length) return `w|${w.sort().join('|')}`;
  // Without words: a very coarse picture
  const t = s.thumb;
  if (!t.length) return 'empty';
  let o = 'p|';
  for (let y = 0; y < 18; y += 6) for (let x = 0; x < 32; x += 8) { let n = 0; for (let j = 0; j < 6; j++) for (let i = 0; i < 8; i++) n += t[(y + j) * 32 + x + i]; o += Math.floor(n / 48 / 64); }
  return o;
}
/** The screen as one line, to compare two ways through a changed game */
export const glance = (s: Seen): string => { const w = wordsOf(s).filter((x) => !/^(nan|undefined|infinity)$/.test(x)); return w.length ? `w|${w.sort().join('|')}` : signature(s); };
export function alike(a: string, b: string): boolean {
  if (a[0] !== b[0] || a === 'empty' || b === 'empty') return a === b;
  const x = a.slice(2), y = b.slice(2);
  if (a[0] === 'p') { let n = 0; for (let i = 0; i < x.length; i++) if (Math.abs(Number(x[i]) - Number(y[i])) <= 1) n++; return n >= x.length * 0.8; }
  const p = new Set(x.split('|')), q = new Set(y.split('|'));
  let n = 0;
  // A sentence whose number or name has changed is the same sentence
  for (const w of p) if (q.has(w) || [...q].some((v) => v.length > 5 && w.length > 5 && v.slice(0, 5) === w.slice(0, 5))) n++;
  return n >= Math.max(1, Math.max(p.size, q.size) * 0.6);
}
export const differ = (a: number[], b: number[]) => { if (a.length !== b.length) return 255; let n = 0; for (let i = 0; i < a.length; i++) n += Math.abs(a[i] - b[i]); return a.length ? n / a.length : 0; };

/** What was learnt, for all runs of one hunt together */
export class Memory {
  tries = new Map<string, number>();
  gain = new Map<string, number>();
  screens = new Map<string, number>();
  damaged = new Set<string>();
}
const MOVE = [['KeyW', 'KeyA', 'KeyS', 'KeyD'], ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight']];
const LEAVE = /^(quit|exit|leave|退出|离开|关闭游戏|结束游戏)/i;

export class Bot {
  private r: () => number;
  private mem: Memory;
  readonly persona: Persona;
  private keys: string[];
  private size: [number, number];
  private last: { sig: string; key: string; thumb: number[] } | null = null;
  private n = 0;
  storage: string[] = [];
  constructor(seed: number, persona: Persona, keys: string[], mem: Memory, size: [number, number]) {
    this.r = rng(seed);
    this.persona = persona;
    this.keys = keys.length ? [...keys] : ['Space', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
    this.mem = mem;
    this.size = size;
  }
  private int(a: number, b: number) {
    return Math.floor(a + this.r() * (b - a + 1));
  }
  private one<X>(l: X[]): X {
    return l[Math.floor(this.r() * l.length)];
  }
  private spot(): [number, number] {
    const [w, h] = this.size;
    // More often near the middle, where games happen
    const g = () => (this.r() + this.r() + this.r()) / 3;
    return this.r() < 0.5 ? [Math.round(w * (0.05 + 0.9 * this.r())), Math.round(h * (0.05 + 0.9 * this.r()))] : [Math.round(w * g()), Math.round(h * g())];
  }
  next(s: Seen): Action {
    // "Press M to mute": the game says itself which keys it knows
    for (const w of s.words) { const k = w.match(/(?:press|hit|按下?|\[)\s*["“'‘「\[(]?\s*(space|enter|esc|[A-Za-z])(?![A-Za-z])/i)?.[1]; if (k) { const c = /^space$/i.test(k) ? 'Space' : /^enter$/i.test(k) ? 'Enter' : /^esc$/i.test(k) ? 'Escape' : `Key${k.toUpperCase()}`; if (!this.keys.includes(c)) this.keys.push(c); } }
    const sig = signature(s);
    const m = this.mem;
    m.screens.set(sig, (m.screens.get(sig) ?? 0) + 1);
    if (this.last) {
      const k = `${this.last.sig}|${this.last.key}`;
      if (sig !== this.last.sig) m.gain.set(k, (m.gain.get(k) ?? 0) + (m.screens.get(sig)! <= 2 ? 3 : 1));
    }
    this.n++;
    const a = this.special() ?? this.choose(s, sig);
    const key = nameOf(a);
    // A click at random that meets a word gets its name, for the reader of the steps
    if (a.k === 'click' && !a.label) { const t = s.targets.find((x) => x.t.length > 1 && x.t.length <= 40 && Math.abs(x.x - a.x) <= Math.max(18, x.w / 2 + 14) && Math.abs(x.y - a.y) <= Math.max(14, x.h / 2 + 8)); if (t) a.label = t.t.slice(0, 60); }
    m.tries.set(`${sig}|${key}`, (m.tries.get(`${sig}|${key}`) ?? 0) + 1);
    this.last = { sig, key, thumb: s.thumb };
    return a;
  }
  /** Things that no game expects at this moment */
  private special(): Action | null {
    const p = this.persona;
    if (p === 'idler' && this.n % 4 === 0) return { k: 'wait', ms: this.int(8, 40) * 1000 };
    if (p !== 'breaker' || this.n % 9 !== 0) return null;
    const fresh = this.storage.find((k) => !this.mem.damaged.has(k));
    if (fresh && this.r() < 0.6) return this.mem.damaged.add(fresh), { k: 'damage', name: fresh };
    const x = this.r();
    if (x < 0.3) return { k: 'hide', ms: this.int(1, 20) * 1000 };
    if (x < 0.5) return { k: 'reload' };
    if (x < 0.7) { const [w, h] = this.one([[960, 540], [1920, 1080], [800, 800], [390, 780], [1280, 720]] as [number, number][]); this.size = [w, h]; return { k: 'resize', w, h }; }
    return { k: 'reload' };
  }
  private choose(s: Seen, sig: string): Action {
    const m = this.mem;
    const l: { a: () => Action; key: string; w: number }[] = [];
    const add = (key: string, w: number, a: () => Action) => {
      const k = `${sig}|${key}`;
      const t = m.tries.get(k) ?? 0, g = m.gain.get(k) ?? 0;
      l.push({ key, a, w: (w * (1 + 2 * Math.min(4, g / Math.max(1, t)))) / (1 + t) ** (this.persona === 'player' ? 0.45 : 1) });
    };
    const fields = s.targets.filter((t) => t.dom && (t.tag === 'input' || t.tag === 'textarea'));
    for (const t of s.targets) {
      if (t.t.length > 40 && !t.dom) continue;
      const w = (t.dom ? 5 : /^[\d\s.,:/%+-]*$/.test(t.t) ? 0.15 : t.t.length > 18 ? 0.5 : 2) * (LEAVE.test(t.t) ? 0.05 : 1);
      add(`c:${t.t || `${Math.round(t.x / 40)},${Math.round(t.y / 40)}`}`, w, () => ({ k: 'click', x: Math.round(t.x), y: Math.round(t.y), ...(t.t ? { label: t.t.slice(0, 60) } : {}) }));
    }
    if (fields.length) add('type', 2, () => ({ k: 'type', text: this.one(['Ann', '测试', '0', '-1', '999999999999', '<b>x</b>', "'", '😀', 'a'.repeat(120)]) }));
    const moves = MOVE.filter((x) => x.filter((k) => this.keys.includes(k)).length >= 2);
    const taps = this.keys.filter((k) => !moves.flat().includes(k));
    taps.forEach((k, i) => add(`k:${k}`, (/Escape|Tab|Backspace/.test(k) ? 0.6 : 1.4) * (i < 10 ? 1 : 0.6), () => ({ k: 'key', code: k, ms: this.r() < 0.25 ? this.int(300, 1200) : 60 })));
    const busy = this.last ? differ(this.last.thumb, s.thumb) > 0.8 : false;
    const play = this.persona === 'player' ? 14 : this.persona === 'masher' ? 5 : 4;
    for (const g of moves) {
      const have = g.filter((k) => this.keys.includes(k));
      for (const k of have) add(`k:${k}`, busy ? 2.5 : 1.2, () => ({ k: 'key', code: k, ms: this.int(1, 12) * 100 }));
      add(`move:${g[0]}`, busy ? play : 1.5, () => {
        const codes = [this.one(have)];
        if (this.r() < 0.45) { const b = this.one(have); if (!codes.includes(b)) codes.push(b); }
        if (taps.length && this.r() < 0.5) codes.push(this.one(taps.slice(0, 6)));
        return { k: 'keys', codes, ms: this.int(2, 18) * 100 };
      });
    }
    add('spot', busy ? play * 0.7 : 1.5, () => { const [x, y] = this.spot(); return { k: 'click', x, y }; });
    add('drag', busy ? 2 : 0.8, () => { const [x, y] = this.spot(), [x2, y2] = this.spot(); return { k: 'drag', x, y, x2, y2, ms: this.int(2, 10) * 100 }; });
    add('move', 0.5, () => { const [x, y] = this.spot(); return { k: 'move', x, y }; });
    add('wheel', 0.4, () => { const [x, y] = this.spot(); return { k: 'wheel', x, y, dy: this.one([-240, 240, 720]) }; });
    add('right', 0.3, () => { const [x, y] = this.spot(); return { k: 'click', x, y, button: 'right' }; });
    add('wait', busy ? 1.5 : 1, () => ({ k: 'wait', ms: this.int(3, 30) * 100 }));
    let x = this.r() * l.reduce((n, i) => n + i.w, 0);
    const c = l.find((i) => (x -= i.w) <= 0) ?? l[l.length - 1];
    const a = c.a();
    if (this.persona === 'masher') {
      if (a.k === 'click' && this.r() < 0.5) return { ...a, times: this.int(2, 8) };
      if (a.k === 'key' && this.r() < 0.4) return { k: 'keys', codes: [...new Set([a.code, this.one(this.keys), this.one(this.keys)])], ms: this.int(1, 5) * 40 };
      if (a.k === 'wait') return { k: 'wait', ms: 60 };
    }
    return a;
  }
}
export const nameOf = (a: Action): string => (a.k === 'click' ? (a.button === 'right' ? 'right' : a.label ? `c:${a.label}` : 'spot') : a.k === 'key' ? `k:${a.code}` : a.k === 'keys' ? `move:${/^Arrow/.test(a.codes[0]) ? 'ArrowUp' : 'KeyW'}` : a.k);
/** Every way of touching a screen once: used to be sure that really nothing reacts */
export function sweep(s: Seen, keys: string[], [w, h]: [number, number]): Action[] {
  const l: Action[] = s.targets.filter((t) => t.t.length <= 40).slice(0, 30).map((t: Target) => ({ k: 'click', x: Math.round(t.x), y: Math.round(t.y), label: t.t.slice(0, 60) }));
  for (let y = 1; y < 6; y++) for (let x = 1; x < 9; x++) l.push({ k: 'click', x: Math.round((w * x) / 9), y: Math.round((h * y) / 6) });
  for (const k of new Set([...keys.slice(0, 24), 'Enter', 'Space', 'Escape'])) l.push({ k: 'key', code: k, ms: 300 });
  l.push({ k: 'wait', ms: 15_000 });
  return l;
}

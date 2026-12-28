// Runs inside the game's page before any of its scripts. It takes over time and chance, so that the same inputs always lead to the same game,
// and it watches what the game draws. This function is sent to the page as text: it must not use anything from outside itself.
/* eslint-disable */
export interface InjectConfig {
  seed: number;
  /** What the clock shows when the page starts */
  epoch: number;
}
export function inject(cfg: InjectConfig) {
  const w = window as any;
  if (w.__gs) return;
  const rawDraw = w.CanvasRenderingContext2D?.prototype.drawImage;
  const real = { setTimeout: w.setTimeout.bind(w), Date: w.Date as DateConstructor, now: performance.now.bind(performance), Channel: w.MessageChannel, frame: w.requestAnimationFrame.bind(w) };
  const bugs: { kind: string; key: string; text: string; stack: string; at: number }[] = [];
  const seen = new Map<string, number>();
  let vt = 0;
  let frame = 0;
  let busy = 0;
  const FRAME = 1000 / 60;

  const note = (kind: string, text: string, stack = '') => {
    const at = (stack.match(/(https?:|blob:|file:)[^\s)]+:\d+:\d+/) ?? [''])[0];
    const key = `${kind}|${text}|${at}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 1 && bugs.length < 300) bugs.push({ kind, key, text, stack, at: vt });
  };
  const where = () => String(new Error().stack ?? '').split('\n').filter((l) => !l.includes('__gsInject') && /:\d+:\d+/.test(l)).slice(0, 12).join('\n');

  // ---------- Chance
  let s = [cfg.seed >>> 0, 0x9e3779b9, 0x243f6a88, 0xb7e15162];
  const next = () => {
    let [a, b, c, d] = s;
    const t = (a + b + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    s = [a, b, c, d];
    return t >>> 0;
  };
  for (let i = 0; i < 16; i++) next();
  Math.random = () => (next() * 2 ** 21 + (next() >>> 11)) / 2 ** 53;
  const crypt = (w.Crypto as any)?.prototype;
  if (crypt) {
    crypt.getRandomValues = function (a: any) {
      const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      for (let i = 0; i < b.length; i++) b[i] = next() & 255;
      return a;
    };
    if (crypt.randomUUID) crypt.randomUUID = () => { const h = Array.from({ length: 32 }, () => (next() & 15).toString(16)); h[12] = '4'; h[16] = '89ab'[next() & 3]; const x = h.join(''); return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`; };
  }

  // ---------- Time
  const Real = real.Date;
  const now = () => Math.floor(cfg.epoch + vt);
  const Fake: any = function (this: any, ...a: any[]) {
    if (!new.target) return new Real(now()).toString();
    const d = a.length ? new (Real as any)(...a) : new Real(now());
    Object.setPrototypeOf(d, new.target.prototype);
    return d;
  };
  Fake.prototype = Real.prototype;
  Object.setPrototypeOf(Fake, Real);
  Fake.now = now;
  Fake.parse = Real.parse;
  Fake.UTC = Real.UTC;
  Real.prototype.constructor = Fake;
  w.Date = Fake;
  Performance.prototype.now = () => vt;
  Object.defineProperty(Performance.prototype, 'timeOrigin', { configurable: true, get: () => cfg.epoch });
  Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get: () => vt });

  interface Timer { id: number; at: number; fn: any; args: any[]; every: number; level: number }
  const timers = new Map<number, Timer>();
  let ids = 1;
  let level = 0;
  const add = (fn: any, ms: any, args: any[], repeat: boolean) => {
    let d = Math.max(0, Number(ms) || 0);
    // As in browsers: no timer is faster than 1 ms, and nested ones wait at least 4 ms
    d = Math.max(level > 4 ? 4 : 1, d);
    const id = ids++;
    timers.set(id, { id, at: vt + d, fn, args, every: repeat ? d : 0, level: level + 1 });
    return id;
  };
  w.setTimeout = (fn: any, ms?: any, ...a: any[]) => add(fn, ms, a, false);
  w.setInterval = (fn: any, ms?: any, ...a: any[]) => add(fn, ms, a, true);
  w.clearTimeout = w.clearInterval = (id: any) => void timers.delete(Number(id));
  let rafs = new Map<number, FrameRequestCallback>();
  let ran = 0;
  w.requestAnimationFrame = w.webkitRequestAnimationFrame = (fn: FrameRequestCallback) => {
    if (typeof fn !== 'function') throw new TypeError("Failed to execute 'requestAnimationFrame' on 'Window': parameter 1 is not of type 'Function'.");
    rafs.set(ids, fn);
    return ids++;
  };
  w.cancelAnimationFrame = w.webkitCancelAnimationFrame = (id: number) => void rafs.delete(id);
  w.requestIdleCallback = (fn: any) => add(() => fn({ didTimeout: false, timeRemaining: () => 8 }), 1, [], false);
  w.cancelIdleCallback = w.clearTimeout;

  const channel = new real.Channel();
  let wake: (() => void) | null = null;
  channel.port1.onmessage = () => { const f = wake; wake = null; f?.(); };
  /** Let the browser do what is waiting: promises, messages, loading */
  const hop = () => new Promise<void>((ok) => { wake = ok; channel.port2.postMessage(0); });
  const pause = (ms: number) => new Promise<void>((ok) => real.setTimeout(ok, ms));
  const call = (fn: any, args: any[]) => {
    try {
      if (typeof fn === 'function') fn.apply(w, args);
      else (0, eval)(String(fn));
    } catch (e) {
      // Reported the way the browser does it; the other callbacks go on
      if (w.reportError) w.reportError(e);
      else real.setTimeout(() => { throw e; });
    }
  };
  let hidden = false;
  const settle = async () => {
    const t0 = real.now();
    while (busy > 0 && real.now() - t0 < 6000) await pause(2);
  };
  const step = async (ms: number) => {
    const end = vt + ms;
    while (vt < end - 0.001) {
      if (busy > 0) await settle();
      const f = Math.min(end, (Math.floor(vt / FRAME + 1e-6) + 1) * FRAME);
      for (let guard = 0; guard < 5000; guard++) {
        let t: Timer | null = null;
        for (const x of timers.values()) if (x.at <= f && (!t || x.at < t.at || (x.at === t.at && x.id < t.id))) t = x;
        if (!t) break;
        vt = Math.max(vt, t.at);
        if (t.every) t.at = vt + (hidden ? Math.max(1000, t.every) : t.every);
        else timers.delete(t.id);
        level = t.level;
        call(t.fn, t.args);
        level = 0;
        await hop();
      }
      vt = f;
      if (!hidden && Math.abs(vt / FRAME - Math.round(vt / FRAME)) < 1e-3) {
        frame++;
        // The browser tells of the end of an animation with its next real picture
        if (animations()) await new Promise<void>((ok) => { real.frame(() => ok()); real.setTimeout(ok, 80); });
        const l = rafs;
        rafs = new Map();
        for (const [id, fn] of l) {
          if (l.has(id)) call(fn, [vt]), ran++;
          if (l.size > 1) await hop();
        }
        if (thumbWanted) look();
      }
      await hop();
    }
    return status();
  };
  /** CSS animations follow the same clock */
  const started = new WeakMap<Animation, number>();
  /** Where the game itself has put or stopped an animation */
  const sought = new WeakMap<Animation, number>();
  const A = w.Animation?.prototype as Animation | undefined;
  const place = A && Object.getOwnPropertyDescriptor(A, 'currentTime');
  const seek: (this: Animation, t: number) => void = place?.set ?? function (t) { this.currentTime = t; };
  const stop = A?.pause, go = A?.play, begin = w.Element.prototype.animate;
  const rate = (a: Animation) => a.playbackRate || 1;
  /** Taken over: from now on it moves only with the clock. What it ran in real time before that depends on the computer and does not count. */
  const takeOver = (a: Animation) => {
    started.set(a, vt - (sought.get(a) ?? 0) / rate(a));
    stop!.call(a);
    seek.call(a, sought.get(a) ?? 0);
  };
  const forget = (a: Animation) => (started.delete(a), sought.delete(a));
  if (A && place?.set && stop && go) {
    Object.defineProperty(A, 'currentTime', { ...place, set(this: Animation, t: number | null) {
      seek.call(this, t as number);
      if (typeof t !== 'number') return;
      sought.set(this, t);
      if (started.has(this)) started.set(this, vt - t / rate(this));
    } });
    A.pause = function () {
      if (started.has(this)) sought.set(this, (vt - started.get(this)!) * rate(this)), started.delete(this);
      stop.call(this);
    };
    A.play = function () {
      if (started.has(this) && this.playState === 'paused') return;
      if (this.playState === 'finished') forget(this);
      go.call(this);
      takeOver(this);
    };
    if (begin) w.Element.prototype.animate = function (...x: Parameters<Element['animate']>) { const a = begin.apply(this, x); takeOver(a); return a; };
  }
  const animations = () => {
    const l = document.getAnimations?.() ?? [];
    let ended = false;
    for (const a of l) {
      try {
        if (a.playState === 'finished' || a.playState === 'idle') continue;
        if (!started.has(a)) {
          if (a.playState === 'paused') continue;
          takeOver(a);
        }
        const t = (vt - started.get(a)!) * rate(a);
        const end = Number(a.effect?.getComputedTiming().endTime ?? Infinity);
        // Forgotten at its end: played again, it begins from the start
        if (t >= end) a.finish(), forget(a), (ended = true);
        else seek.call(a, t);
      } catch { /* an animation without an end cannot be finished */ }
    }
    return ended;
  };
  // Those of the style sheet are taken over as soon as they show, also before the first step and between two steps
  for (const e of ['animationstart', 'transitionrun']) document.addEventListener(e, animations, true);
  (function early() { if (!frame) animations(), real.frame(early); })();

  // ---------- What takes real time is waited for, so that it always arrives at the same moment of the game
  const track = <T,>(p: Promise<T>): Promise<T> => { busy++; const done = () => void busy--; p.then(done, done); return p; };
  const wrap = (o: any, k: string) => { const f = o?.[k]; if (typeof f === 'function') o[k] = function (...a: any[]) { const r = f.apply(this, a); return r && typeof r.then === 'function' ? track(r) : r; }; };
  wrap(w, 'fetch');
  for (const k of ['json', 'text', 'arrayBuffer', 'blob', 'formData']) wrap(w.Response?.prototype, k), wrap(w.Blob?.prototype, k);
  wrap(w, 'createImageBitmap');
  wrap(w.FontFace?.prototype, 'load');
  wrap(w.HTMLImageElement?.prototype, 'decode');
  wrap(w.BaseAudioContext?.prototype, 'decodeAudioData');
  for (const k of ['instantiate', 'instantiateStreaming', 'compile', 'compileStreaming']) wrap(w.WebAssembly, k);
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...a: any[]) { busy++; this.addEventListener('loadend', () => void busy--, { once: true }); return send.apply(this, a as any); };
  for (const T of [w.HTMLImageElement, w.HTMLScriptElement]) {
    const d = T && Object.getOwnPropertyDescriptor(T.prototype, 'src');
    if (!d?.set) continue;
    Object.defineProperty(T.prototype, 'src', {
      ...d,
      set(this: HTMLElement, v: any) {
        // A script loads only once it is part of the page
        if (T === w.HTMLImageElement ? String(v) : false) {
          let open = true;
          busy++;
          const done = () => { if (open) open = false, busy--; };
          this.addEventListener('load', done, { once: true });
          this.addEventListener('error', done, { once: true });
          real.setTimeout(done, 8000);
        }
        d.set!.call(this, v);
      },
    });
  }
  const open = w.IDBFactory?.prototype.open;
  const hold = (r: any, ends: string[]) => { busy++; let on = true; const done = () => { if (on) on = false, busy--; }; for (const e of ends) r.addEventListener(e, done); real.setTimeout(done, 3000); return r; };
  if (open) w.IDBFactory.prototype.open = function (...a: any[]) { return hold(open.apply(this, a), ['success', 'error', 'blocked']); };
  const tx = w.IDBDatabase?.prototype.transaction;
  if (tx) w.IDBDatabase.prototype.transaction = function (...a: any[]) { return hold(tx.apply(this, a), ['complete', 'error', 'abort']); };

  // ---------- Sound: its clock and the ends of sounds follow the game's time
  const base = w.BaseAudioContext?.prototype;
  if (base) {
    const born = new WeakMap<object, number>();
    Object.defineProperty(base, 'currentTime', { configurable: true, get(this: object) { if (!born.has(this)) born.set(this, vt); return (vt - born.get(this)!) / 1000; } });
    const P = w.AudioScheduledSourceNode?.prototype;
    if (P) {
      const ends = new WeakMap<object, { on: any; more: any[]; timer: number; from: number }>();
      const of = (n: any) => { let e = ends.get(n); if (!e) ends.set(n, (e = { on: null, more: [], timer: 0, from: 0 })); return e; };
      const plan = (n: any, sec: number) => { const e = of(n); timers.delete(e.timer); if (isFinite(sec)) e.timer = add(() => { const ev = new Event('ended'); Object.defineProperty(ev, 'target', { value: n }); Object.defineProperty(ev, 'currentTarget', { value: n }); if (typeof e.on === 'function') e.on.call(n, ev); for (const f of [...e.more]) call(typeof f === 'function' ? f.bind(n) : f.handleEvent.bind(f), [ev]); }, sec * 1000, [], false); };
      Object.defineProperty(P, 'onended', { configurable: true, get() { return of(this).on; }, set(f: any) { of(this).on = f; } });
      const listen = P.addEventListener;
      P.addEventListener = function (t: string, f: any, o: any) { if (t === 'ended' && f) of(this).more.push(f); else listen.call(this, t, f, o); };
      const start = P.start;
      const stop = P.stop;
      const go = function (this: any, f: any, a: any[]) {
        const r = f.apply(this, a.length ? [0, ...a.slice(1)] : a);
        const wait = Math.max(0, (Number(a[0]) || 0) - this.context.currentTime);
        of(this).from = vt + wait * 1000;
        if (this.buffer && !this.loop) plan(this, wait + Math.max(0, (a[2] ?? this.buffer.duration - (Number(a[1]) || 0)) / (this.playbackRate?.value || 1)));
        return r;
      };
      P.start = function (...a: any[]) { return go.call(this, start, a); };
      const B = w.AudioBufferSourceNode?.prototype;
      if (B && Object.prototype.hasOwnProperty.call(B, 'start')) { const f = B.start; B.start = function (...a: any[]) { return go.call(this, f, a); }; }
      P.stop = function (...a: any[]) { const at = Math.max(0, (Number(a[0]) || 0) - this.context.currentTime); const r = stop.apply(this, []); plan(this, at); return r; };
    }
    // Moments in the past or future mean nothing to the real sound card here: set the values at once
    const A = w.AudioParam?.prototype;
    if (A) for (const k of ['setValueAtTime', 'linearRampToValueAtTime', 'exponentialRampToValueAtTime', 'setTargetAtTime', 'setValueCurveAtTime', 'cancelScheduledValues', 'cancelAndHoldAtTime']) {
      const f = A[k];
      if (!f) continue;
      A[k] = function (...a: any[]) {
        // Wrong numbers still fail as they do in the real thing
        const bad = a.some((x) => typeof x === 'number' && !isFinite(x)) || (k === 'exponentialRampToValueAtTime' && a[0] === 0) || a.length < (k === 'setTargetAtTime' || k === 'setValueCurveAtTime' ? 3 : k.startsWith('cancel') ? 1 : 2) || a.slice(1).some((x) => x < 0);
        return bad ? f.apply(this, a) : this;
      };
    }
  }

  // ---------- Ways out of the game: links to other pages stay closed
  // The game gets a window that does nothing, as if the player had closed it unseen
  const nothing: any = new Proxy(function () {}, { get: (_, k) => (k === 'closed' ? false : k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : nothing), set: () => true, apply: () => nothing, construct: () => nothing });
  w.open = () => nothing;
  document.addEventListener('click', (e) => { const a = (e.target as Element)?.closest?.('a[href]') as HTMLAnchorElement | null; if (a && (a.target === '_blank' || a.origin !== location.origin || a.hasAttribute('download'))) e.preventDefault(); }, true);

  // ---------- Hidden and shown again
  Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Document.prototype.hasFocus = () => !hidden;
  const hide = (on: boolean) => { hidden = on; w.dispatchEvent(new Event(on ? 'blur' : 'focus')); document.dispatchEvent(new Event('visibilitychange', { bubbles: true })); };

  // ---------- What is drawn: texts with their places, and numbers that are no numbers
  interface Item { t: string; x: number; y: number; a: string; b: string; px: number; font: string; m: number[] }
  const texts = new WeakMap<object, { frame: number; l: Item[] }>();
  const C = w.CanvasRenderingContext2D?.prototype;
  const O = w.OffscreenCanvasRenderingContext2D?.prototype;
  const wrong = (s: string) => /\bNaN\b|\bundefined\b|\[object \w+\]|(^|[^\w])-?Infinity\b|�/.test(s);
  /** Texts of an earlier frame are gone as soon as the first one of a new frame is drawn */
  const putOn = (c: object, i: Item) => { let e = texts.get(c); if (!e) texts.set(c, (e = { frame, l: [] })); if (e.frame !== frame) e.l = []; e.frame = frame; if (e.l.length < 500) e.l.push(i); };
  let nan = 0;
  let lastRead: { w: number; h: number; vt: number; l: Item[] } | null = null;
  for (const P of [C, O]) {
    if (!P) continue;
    const mat = P.getTransform;
    const covers = (c: any, x: number, y: number, ww: number, h: number) => { const m = mat.call(c); return ww * m.a >= c.canvas.width * 0.98 && h * m.d >= c.canvas.height * 0.98 && x * m.a + m.e <= c.canvas.width * 0.02 && y * m.d + m.f <= c.canvas.height * 0.02; };
    const put = (c: any, i: Item) => putOn(c.canvas, i);
    for (const k of ['fillText', 'strokeText']) {
      const f = P[k];
      P[k] = function (t: any, x: any, y: any, ...r: any[]) {
        const s = String(t);
        if (s.trim() && this.globalAlpha > 0.05) {
          const m = mat.call(this);
          put(this, { t: s, x, y, a: this.textAlign, b: this.textBaseline, px: parseFloat(this.font.match(/([\d.]+)px/)?.[1] ?? '10'), font: this.font, m: [m.a, m.b, m.c, m.d, m.e, m.f] });
          if (wrong(s)) note('text', s.trim().slice(0, 120), where());
        }
        return f.call(this, t, x, y, ...r);
      };
    }
    // Pixel fonts are often drawn once, made hard-edged pixel by pixel, and written to another canvas: the letters go along
    const get = P.getImageData, set = P.putImageData;
    P.getImageData = function (x: number, y: number, ww: number, h: number, ...r: any[]) {
      const e = texts.get(this.canvas);
      if (e?.l.length && e.l.length <= 60) lastRead = { w: ww, h, vt, l: e.l.map((i) => ({ ...i, m: [i.m[0], i.m[1], i.m[2], i.m[3], i.m[4] - x, i.m[5] - y] })) };
      return get.call(this, x, y, ww, h, ...r);
    };
    P.putImageData = function (d: any, x: number, y: number, ...r: any[]) {
      if (lastRead && lastRead.vt === vt && d.width === lastRead.w && d.height === lastRead.h) for (const i of lastRead.l) put(this, { ...i, m: [i.m[0], i.m[1], i.m[2], i.m[3], i.m[4] + x, i.m[5] + y] });
      return set.call(this, d, x, y, ...r);
    };
    const check = ['fillRect', 'strokeRect', 'clearRect', 'drawImage', 'arc', 'ellipse', 'moveTo', 'lineTo', 'bezierCurveTo', 'quadraticCurveTo', 'rect', 'roundRect', 'translate', 'scale', 'rotate', 'setTransform', 'transform', 'createRadialGradient', 'createLinearGradient'];
    for (const k of check) {
      const f = P[k];
      if (!f) continue;
      const pic = k === 'drawImage';
      const box = k === 'clearRect' || k === 'fillRect';
      P[k] = function (...a: any[]) {
        for (let i = pic ? 1 : 0; i < a.length; i++) if ((typeof a[i] === 'number' && a[i] !== a[i]) || (a[i] === undefined && i < f.length)) { if (nan++ < 400) note('nan', `${k}(${a.map((v, j) => (pic && j === 0 ? 'image' : typeof v === 'number' ? (v === v ? '…' : 'NaN') : v === undefined ? 'undefined' : '…')).join(', ')})`, where()); break; }
        if (box && (k === 'clearRect' || (this.globalAlpha === 1 && typeof this.fillStyle === 'string' && this.fillStyle[0] === '#' && this.globalCompositeOperation === 'source-over')) && covers(this, a[0], a[1], a[2], a[3])) { const e = texts.get(this.canvas); if (e) e.l = []; }
        if (pic && a[0] && texts.has(a[0])) {
          const src = texts.get(a[0])!;
          if (src.l.length) {
            const m = mat.call(this);
            const [sx, sy, sw, sh, dx, dy, dw, dh] = a.length >= 9 ? a.slice(1) : a.length >= 5 ? [0, 0, a[0].width, a[0].height, a[1], a[2], a[3], a[4]] : [0, 0, a[0].width, a[0].height, a[1], a[2], a[0].width, a[0].height];
            const kx = dw / sw, ky = dh / sh;
            for (const i of src.l.slice(0, 120)) {
              const n = i.m;
              const ax = n[0] * kx, bx = n[1] * ky, cx = n[2] * kx, dx2 = n[3] * ky, ex = (n[4] - sx) * kx + dx, fx = (n[5] - sy) * ky + dy;
              put(this, { ...i, m: [m.a * ax + m.c * bx, m.b * ax + m.d * bx, m.a * cx + m.c * dx2, m.b * cx + m.d * dx2, m.a * ex + m.c * fx + m.e, m.b * ex + m.d * fx + m.f] });
            }
          }
        }
        return f.apply(this, a);
      };
    }
  }
  for (const G of [w.WebGLRenderingContext, w.WebGL2RenderingContext]) {
    const P = G?.prototype;
    if (!P) continue;
    const compile = P.compileShader;
    P.compileShader = function (x: any) { compile.call(this, x); if (!this.getShaderParameter(x, this.COMPILE_STATUS) && !this.isContextLost()) note('shader', String(this.getShaderInfoLog(x) ?? '').split('\n')[0].slice(0, 200), where()); };
    // A flat picture with texts that fills the 3D canvas brings its texts along
    for (const k of ['texImage2D', 'texSubImage2D']) {
      const f = P[k];
      P[k] = function (...a: any[]) {
        const src = a[a.length - 1], e = src && typeof src === 'object' ? texts.get(src) : null;
        if (e?.l.length && src.width >= 200 && Math.abs(src.width / src.height - this.canvas.width / this.canvas.height) < 0.05) {
          const kx = this.canvas.width / src.width, ky = this.canvas.height / src.height;
for (const i of e.l) putOn(this.canvas, { ...i, m: [i.m[0] * kx, i.m[1] * ky, i.m[2] * kx, i.m[3] * ky, i.m[4] * kx, i.m[5] * ky] });
        }
        return f.apply(this, a);
      };
    }
    const link = P.linkProgram;
    P.linkProgram = function (x: any) { link.call(this, x); if (!this.getProgramParameter(x, this.LINK_STATUS) && !this.isContextLost()) note('shader', String(this.getProgramInfoLog(x) ?? '').split('\n')[0].slice(0, 200), where()); };
  }
  w.addEventListener('webglcontextlost', () => note('webgl', 'The graphics context was lost', ''), true);

  // ---------- Looking at the screen
  let thumbWanted = false;
  let thumb: number[] = [];
  let small: CanvasRenderingContext2D | null = null;
  const mainCanvas = (): HTMLCanvasElement | null => { let b: HTMLCanvasElement | null = null, n = 0; for (const c of document.querySelectorAll('canvas')) { const r = c.getBoundingClientRect(); if (r.width * r.height > n) n = r.width * r.height, (b = c); } return n > 10000 ? b : null; };
  /** A tiny picture of the largest canvas. Taken inside the frame, because WebGL forgets its picture afterwards. */
  const look = () => {
    thumbWanted = false;
    const c = mainCanvas();
    if (!c) return void (thumb = []);
    small ??= Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d', { willReadFrequently: true });
    try {
      small!.clearRect(0, 0, 32, 18);
      (small as any).imageSmoothingQuality = 'low';
      rawDraw.call(small!, c, 0, 0, 32, 18);
      const d = small!.getImageData(0, 0, 32, 18).data;
      thumb = [];
      for (let i = 0; i < d.length; i += 4) thumb.push((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10 | 0);
    } catch { thumb = []; }
  };
  const shown = (e: Element) => { const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null; const c = getComputedStyle(e); return c.visibility === 'hidden' || c.opacity === '0' || c.pointerEvents === 'none' ? null : r; };
  /** Many games draw letter by letter; neighbours in the same font are one word */
  const joined = (l: Item[]): Item[] => {
    const out: (Item & { dx: number; dy: number; col: boolean; ones: boolean })[] = [];
    for (const i of l) {
      const p = out[out.length - 1];
      if (p && p.font === i.font && p.b === i.b && i.t.length <= 2) {
        const a = p.m, b = i.m;
        const dx = b[0] * i.x + b[2] * i.y + b[4] - (a[0] * p.x + a[2] * p.y + a[4]), dy = b[1] * i.x + b[3] * i.y + b[5] - (a[1] * p.x + a[3] * p.y + a[5]);
        const em = i.px * Math.hypot(b[0], b[1]) || 1;
        const row = !p.col && Math.abs(dy) < em * 0.12 && dx - p.dx > em * 0.15 && dx - p.dx < em * 1.7;
        // Written from top to bottom, one sign at a time; two buttons below each other are no word
        const col = !p.dx && p.ones && i.t.length === 1 && /[^\x00-\x7f]/.test(i.t) && Math.abs(dx) < em * 0.12 && dy - p.dy > em * 0.6 && dy - p.dy < em * 1.6;
        if (row || col) { p.t += i.t; p.dx = row ? dx : 0; p.dy = col ? dy : 0; p.col = col; continue; }
      }
      out.push({ ...i, dx: 0, dy: 0, col: false, ones: i.t.length === 1 });
    }
    return out;
  };
  const observe = () => {
    const targets: { t: string; x: number; y: number; w: number; h: number; dom: boolean; tag?: string }[] = [];
    const words: string[] = [];
    const cut = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 120);
    let n = 0;
    for (const e of document.querySelectorAll('button,a,input,select,textarea,summary,label,[onclick],[role=button],[tabindex],*')) {
      if (n++ > 4000 || targets.length > 150) break;
      const strong = e.matches('button,a,input,select,textarea,summary,[onclick],[role=button]');
      if (!strong && (e.children.length > 6 || getComputedStyle(e).cursor !== 'pointer' || (e.parentElement && getComputedStyle(e.parentElement).cursor === 'pointer'))) continue;
      const r = shown(e);
      if (!r || e.tagName === 'CANVAS' || (e as any).disabled) continue;
      const x = Math.min(innerWidth - 2, Math.max(1, r.left + r.width / 2)), y = Math.min(innerHeight - 2, Math.max(1, r.top + r.height / 2));
      const top = document.elementFromPoint(x, y);
      if (top && top !== e && !e.contains(top) && !top.contains(e)) continue;
      targets.push({ t: cut((e as HTMLElement).innerText || (e as any).value || e.getAttribute('aria-label') || e.getAttribute('title') || e.id || ''), x, y, w: r.width, h: r.height, dom: true, tag: e.tagName.toLowerCase() });
    }
    const walk = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
    let total = 0;
    while (walk.nextNode() && total < 6000) {
      const p = walk.currentNode.parentElement;
      const t = cut(walk.currentNode.nodeValue ?? '');
      if (!t || !p || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(p.tagName) || !shown(p)) continue;
      total += t.length;
      words.push(t);
      if (wrong(t)) note('text', t, '');
    }
    const cs = [...document.querySelectorAll('canvas')].filter((c) => { const r = c.getBoundingClientRect(); return r.width * r.height > 10000 && getComputedStyle(c).display !== 'none'; }).slice(0, 6);
    for (const c of cs) {
      const e = texts.get(c);
      if (!e) continue;
      const r = c.getBoundingClientRect();
      const kx = r.width / c.width, ky = r.height / c.height;
      const done = new Set<string>();
      small ??= Object.assign(document.createElement('canvas'), { width: 32, height: 18 }).getContext('2d', { willReadFrequently: true });
      for (const i of joined(e.l)) {
        small!.font = i.font;
        const width = small!.measureText(i.t).width;
        const cx = i.a === 'center' ? i.x : i.a === 'right' || i.a === 'end' ? i.x - width / 2 : i.x + width / 2;
        const cy = i.b === 'middle' ? i.y : i.b === 'top' || i.b === 'hanging' ? i.y + i.px / 2 : i.y - i.px * 0.35;
        const px = (i.m[0] * cx + i.m[2] * cy + i.m[4]) * kx + r.left, py = (i.m[1] * cx + i.m[3] * cy + i.m[5]) * ky + r.top;
        if (!(px > 0 && py > 0 && px < innerWidth && py < innerHeight)) continue;
        const k = `${i.t}|${Math.round(px / 6)}|${Math.round(py / 6)}`;
        if (done.has(k)) continue;
        done.add(k);
        words.push(cut(i.t));
        targets.push({ t: cut(i.t), x: px, y: py, w: Math.hypot(i.m[0], i.m[1]) * width * kx, h: Math.hypot(i.m[2], i.m[3]) * i.px * ky, dom: false });
      }
    }
    // Everything that can be seen of the page itself: places, classes and words, numbers included
    let shape = words.join('|');
    let m = 0;
    for (const e of document.body?.querySelectorAll('*') ?? []) {
      if (m++ > 700) break;
      const r = e.getBoundingClientRect();
      if (r.width) shape += `;${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}${typeof e.className === 'string' ? e.className : ''}`;
    }
    let h = 5381;
    for (let i = 0; i < shape.length; i++) h = ((h * 33) ^ shape.charCodeAt(i)) >>> 0;
    return { shape: h, targets: targets.slice(0, 400), words: words.slice(0, 500), thumb, cursor: getComputedStyle(cs[0] ?? document.body ?? document.documentElement).cursor, ...status() };
  };
  const status = () => ({ vt, frame, busy, rafs: rafs.size, timers: timers.size, ran, bugs: bugs.length });

  w.__gs = {
    step, hide, observe, status,
    want: () => void (thumbWanted = true),
    take: (from: number) => bugs.slice(from),
    count: (key: string) => seen.get(key) ?? 0,
    settle: async () => { await settle(); await hop(); return status(); },
  };
  Object.defineProperty(w, '__gs', { enumerable: false });
}

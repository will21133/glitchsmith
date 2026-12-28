// A small client for the DevTools protocol of Chrome, over two pipes. Nothing listens on the network,
// and the browser ends by itself when this program ends, however that happens.
import type { Readable, Writable } from 'node:stream';

export class Cdp {
  private out: Writable;
  private id = 0;
  private waiting = new Map<number, { ok: (v: any) => void; no: (e: Error) => void; method: string }>();
  private on = new Map<string, ((p: any) => void)[]>();
  closed = false;
  constructor(out: Writable, input: Readable) {
    this.out = out;
    let parts: Buffer[] = [];
    input.on('data', (b: Buffer) => {
      let from = 0;
      for (let i = b.indexOf(0); i >= 0; i = b.indexOf(0, from)) {
        parts.push(b.subarray(from, i));
        const s = Buffer.concat(parts).toString('utf8');
        parts = [];
        from = i + 1;
        this.message(JSON.parse(s));
      }
      if (from < b.length) parts.push(b.subarray(from));
    });
    const end = () => this.end();
    input.on('close', end).on('error', end);
    out.on('close', end).on('error', end);
  }
  private message(m: any) {
    if (m.id) {
      const w = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (m.error) w?.no(new Error(`${w.method}: ${m.error.message}`));
      else w?.ok(m.result);
    } else for (const f of this.on.get(`${m.sessionId ?? ''}|${m.method}`) ?? []) f(m.params);
  }
  end() {
    if (this.closed) return;
    this.closed = true;
    for (const w of this.waiting.values()) w.no(new Error('The browser was closed.'));
    this.waiting.clear();
  }
  send(method: string, params: object = {}, sessionId?: string): Promise<any> {
    if (this.closed) return Promise.reject(new Error('The browser was closed.'));
    const id = ++this.id;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no, method });
      this.out.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }
  listen(method: string, f: (p: any) => void, sessionId = '') {
    const k = `${sessionId}|${method}`;
    this.on.set(k, [...(this.on.get(k) ?? []), f]);
  }
  forget(sessionId: string) {
    for (const k of this.on.keys()) if (k.startsWith(`${sessionId}|`)) this.on.delete(k);
  }
}

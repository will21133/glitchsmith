// Calls to the local service.
import type { Action, Finding } from '../../core/model.ts';
import type { GameFile } from '../../app/store.ts';

export class ApiError extends Error {
  zh?: string;
  constructor(message: string, zh?: string) {
    super(message);
    this.zh = zh;
  }
}
async function post<T>(path: string, body: unknown): Promise<T> {
  let r: Response;
  try {
    r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError('Glitchsmith’s local service does not answer. Start the app again.', 'Glitchsmith 的本地服务没有响应，请重新启动。');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(d.error ?? `HTTP ${r.status}`, d.zh);
  return d as T;
}
export interface Known { id: string; name: string; place: string; open: number; at: string }
export interface Info { version: string; desktop: boolean; games: Known[]; browser: boolean; download: { on: boolean; done: number; of: number; error?: string }; mcp: { command: string; args: string[] } }
export interface State {
  game: GameFile;
  stamp: string;
  hunting: null | { on: boolean; status: null | { phase: 'start' | 'play' | 'check' | 'done'; seconds: number; played: number; runs: number; screens: number; found: number; checking?: string; left?: number }; frame: number; persona: string | null; doing: Action | null; limit: number; error?: { en: string; zh?: string }; problems: { name: string; problem: string }[] };
}
export const api = {
  info: async (): Promise<Info> => (await fetch('/api/info')).json(),
  open: (place: string) => post<State>('/api/open', { place }),
  state: (id: string) => post<State>('/api/state', { id }),
  hunt: (id: string, seconds: number) => post<State>('/api/hunt', { id, seconds }),
  stop: (id: string) => post<State>('/api/stop', { id }),
  retest: (id: string, bugs?: string[]) => post<State & { checked: string[] }>('/api/retest', { id, bugs }),
  film: (id: string, bug: string) => post<{ steps: number }>('/api/film', { id, bug }),
  mark: (id: string, bug: string, mark: { state?: 'open' | 'ignored'; note?: string }) => post<State>('/api/mark', { id, bug, mark }),
  remove: (id: string, bug: string) => post<State>('/api/remove', { id, bug }),
  settings: (id: string, settings: Partial<Pick<GameFile, 'name' | 'size' | 'network' | 'rules'>>) => post<State>('/api/settings', { id, settings }),
  repair: (id: string, lang: string, bugs?: string[]) => post<{ text: string }>('/api/repair', { id, lang, bugs }),
  report: (id: string, lang: string) => post<{ path: string; name: string }>('/api/report', { id, lang }),
  reveal: (path: string) => post<{ ok: boolean }>('/api/reveal', { path }),
  choose: () => post<{ folder: string }>('/api/choose', {}),
  example: (lang: string) => post<{ place: string }>('/api/example', { lang }),
  forget: (id: string) => post<{ games: Known[] }>('/api/forget', { id }),
  browser: () => post<Info['download']>('/api/browser', {}),
  selftest: (b: unknown) => post<{ ok: boolean }>('/api/selftest', b),
};
export const pictureUrl = (id: string, name: string, v: string | number = '') => `/api/picture?id=${id}&name=${name}&v=${encodeURIComponent(String(v))}`;
export type { Finding };

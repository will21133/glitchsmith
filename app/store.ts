// What is remembered about each game: outside the game's folder, which is never written to.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { UserError, type Finding, type Rule } from '../core/model.ts';
import { home } from '../engine/chrome.ts';

export interface Screen { id: string; words: string[]; name: string }
export interface GameFile {
  glitchsmith: 1;
  id: string;
  /** A folder, or the address of a game that is running */
  place: string;
  name: string;
  size: [number, number];
  network: boolean;
  rules: Rule[];
  findings: Finding[];
  hunts: { at: string; seconds: number; played: number; actions: number; runs: number; found: number }[];
  screens: Screen[];
  outside: string[];
  usedAt: string;
}
const root = () => join(home(), 'games');
export const idOf = (place: string) => createHash('sha256').update(place).digest('hex').slice(0, 12);
export const dirOf = (id: string) => { if (!/^[0-9a-f]{12}$/.test(id)) throw new UserError('Unknown game.', '找不到这个游戏。'); return join(root(), id); };
const file = (id: string) => join(dirOf(id), 'game.json');

export function read(id: string): GameFile {
  try {
    return JSON.parse(readFileSync(file(id), 'utf8'));
  } catch {
    throw new UserError('Nothing is stored about this game.', '没有这个游戏的记录。');
  }
}
export function create(place: string, name = ''): GameFile {
  const id = idOf(place);
  if (existsSync(file(id))) return change(id, (g) => void (g.usedAt = new Date().toISOString()));
  mkdirSync(join(dirOf(id), 'pictures'), { recursive: true });
  const g: GameFile = { glitchsmith: 1, id, place, name: name || (/^https?:/.test(place) ? new URL(place).host : basename(place)), size: [1280, 720], network: false, rules: [], findings: [], hunts: [], screens: [], outside: [], usedAt: new Date().toISOString() };
  write(g);
  return g;
}
const nap = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/** Windows says this while a virus scanner or another program still holds the file for a moment. */
const held = (e: unknown) => process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes((e as NodeJS.ErrnoException).code ?? '');
function write(g: GameFile) {
  const tmp = `${file(g.id)}.${randomBytes(4).toString('hex')}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(g, null, 1)}\n`);
  for (let n = 0; ; n++)
    try {
      return renameSync(tmp, file(g.id));
    } catch (e) {
      if (!held(e) || n >= 60) {
        rmSync(tmp, { force: true });
        throw e;
      }
      nap(50);
    }
}
/** Always on the latest version, one after the other: the app and an assistant may work at the same time. */
export function change(id: string, f: (g: GameFile) => void): GameFile {
  const lock = `${file(id)}.lock`;
  for (let t0 = Date.now(); ; nap(15)) {
    try {
      mkdirSync(lock);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST' && !(held(e) && Date.now() - t0 < 3000)) throw new UserError(`Nothing can be saved in ${dirOf(id)}.`, `无法保存到 ${dirOf(id)}。`);
      try {
        if (Date.now() - statSync(lock).mtimeMs > 8000) rmdirSync(lock);
      } catch { /* gone already */ }
      if (Date.now() - t0 > 10_000) throw new UserError('Another program keeps the records locked.', '另一个程序一直占用着记录。');
    }
  }
  try {
    const g = read(id);
    f(g);
    write(g);
    return g;
  } finally {
    try {
      rmdirSync(lock);
    } catch { /* gone already */ }
  }
}
export function games(): GameFile[] {
  let l: string[] = [];
  try {
    l = readdirSync(root());
  } catch { /* none yet */ }
  return l.flatMap((id) => { try { return [read(id)]; } catch { return []; } }).sort((a, b) => b.usedAt.localeCompare(a.usedAt));
}
export const stamp = (id: string) => { try { const s = statSync(file(id)); return `${s.mtimeMs}.${s.size}`; } catch { return '0'; } };
export const forget = (id: string) => rmSync(dirOf(id), { recursive: true, force: true });
export const picture = (id: string, name: string) => { if (!/^[\w-]+$/.test(name)) throw new UserError('No picture.', '没有图片。'); return join(dirOf(id), 'pictures', `${name}.jpg`); };
export function savePicture(id: string, name: string, b: Buffer) {
  mkdirSync(join(dirOf(id), 'pictures'), { recursive: true });
  writeFileSync(picture(id, name), b);
}

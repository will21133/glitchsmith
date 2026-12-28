// For computers without a browser of the Chrome family: Google's small test browser, only when the user asks for it.
import { execFile } from 'node:child_process';
import { createWriteStream, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { UserError } from '../core/model.ts';
import { browsers, home } from '../engine/chrome.ts';

const LIST = 'https://googlechromelabs.github.io/chrome-for-testing/last-known-good-versions-with-downloads.json';
let now: { on: boolean; done: number; of: number; error?: string } = { on: false, done: 0, of: 0 };
export const downloading = () => now;
export async function download(): Promise<void> {
  if (now.on) return;
  now = { on: true, done: 0, of: 0 };
  const dir = join(home(), 'browser');
  const part = join(dir, 'part');
  try {
    const platform = process.platform === 'darwin' ? (process.arch === 'arm64' ? 'mac-arm64' : 'mac-x64') : process.platform === 'win32' ? 'win64' : 'linux64';
    const l: any = await (await fetch(LIST)).json();
    const c = l.channels.Stable;
    const url: string | undefined = c.downloads['chrome-headless-shell'].find((x: any) => x.platform === platform)?.url;
    // The list says where to go; only Google's own store is followed
    if (!url || new URL(url).host !== 'storage.googleapis.com' || !/^[\d.]+$/.test(c.version)) throw new UserError('There is no test browser for this system.', '没有适合这个系统的测试浏览器。');
    rmSync(part, { recursive: true, force: true });
    mkdirSync(part, { recursive: true });
    const r = await fetch(url);
    if (!r.ok || !r.body) throw new UserError(`The download failed (${r.status}).`, `下载失败（${r.status}）。`);
    now.of = Number(r.headers.get('content-length') ?? 0);
    const zip = join(part, 'b.zip');
    await pipeline(Readable.fromWeb(r.body as any).on('data', (b: Buffer) => void (now.done += b.length)), createWriteStream(zip));
    // tar of Windows and macOS opens zip files as well
    await promisify(execFile)(process.platform === 'linux' ? 'unzip' : 'tar', process.platform === 'linux' ? ['-q', zip, '-d', part] : ['-xf', zip, '-C', part]);
    rmSync(zip);
    rmSync(join(dir, c.version), { recursive: true, force: true });
    renameSync(part, join(dir, c.version));
    if (!browsers().length) throw new UserError('The test browser was loaded but cannot be found.', '测试浏览器已下载，但找不到程序。');
    now = { ...now, on: false };
  } catch (e) {
    rmSync(part, { recursive: true, force: true });
    now = { ...now, on: false, error: (e as Error).message };
    throw e;
  }
}

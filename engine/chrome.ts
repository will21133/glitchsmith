// Finds a browser of the Chrome family on this computer and starts it, out of sight, with a profile of its own.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { UserError } from '../core/model.ts';
import { Cdp } from './cdp.ts';

export const home = () => process.env.GLITCHSMITH_HOME || join(homedir(), '.glitchsmith');
const sub = (dir: string, re: RegExp, ...rest: string[]) => {
  try {
    return readdirSync(dir).filter((x) => re.test(x)).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).map((x) => join(dir, x, ...rest));
  } catch {
    return [];
  }
};
/** All places where such a browser usually is */
export function browsers(): string[] {
  const own = join(home(), 'browser');
  const l: string[] = [process.env.GLITCHSMITH_BROWSER ?? ''];
  if (process.platform === 'darwin') {
    const arch = process.arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
    l.push(...sub(own, /^\d/, `chrome-headless-shell-${arch}`, 'chrome-headless-shell'));
    for (const root of ['/Applications', join(homedir(), 'Applications')]) for (const [a, b] of [['Google Chrome', 'Google Chrome'], ['Microsoft Edge', 'Microsoft Edge'], ['Chromium', 'Chromium'], ['Brave Browser', 'Brave Browser'], ['Google Chrome Beta', 'Google Chrome Beta']]) l.push(join(root, `${a}.app`, 'Contents/MacOS', b));
    const pw = join(homedir(), 'Library/Caches/ms-playwright');
    for (const d of sub(pw, /^chromium-\d/)) for (const a of ['chrome-mac-arm64', 'chrome-mac', 'chrome-mac-x64']) l.push(join(d, a, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'), join(d, a, 'Chromium.app/Contents/MacOS/Chromium'));
    for (const d of sub(pw, /^chromium_headless_shell-\d/)) for (const a of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64', 'chrome-mac']) l.push(join(d, a, 'chrome-headless-shell'), join(d, a, 'headless_shell'));
  } else if (process.platform === 'win32') {
    l.push(...sub(own, /^\d/, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'));
    for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) if (root) l.push(join(root, 'Google/Chrome/Application/chrome.exe'), join(root, 'Microsoft/Edge/Application/msedge.exe'), join(root, 'Chromium/Application/chrome.exe'), join(root, 'BraveSoftware/Brave-Browser/Application/brave.exe'));
    if (process.env.LOCALAPPDATA) for (const d of sub(join(process.env.LOCALAPPDATA, 'ms-playwright'), /^chromium-\d/)) l.push(join(d, 'chrome-win64/chrome.exe'), join(d, 'chrome-win/chrome.exe'));
  } else {
    l.push(...sub(own, /^\d/, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
    for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) l.push(`/usr/bin/${n}`, `/snap/bin/${n}`);
    for (const d of sub(join(homedir(), '.cache/ms-playwright'), /^chromium-\d/)) l.push(join(d, 'chrome-linux64/chrome'), join(d, 'chrome-linux/chrome'));
  }
  return [...new Set(l.filter((x) => x && existsSync(x)))];
}

/** A browser tab with storage of its own */
export interface Tab { sid: string; ctx: string; target: string }

export class Chrome {
  /** Tabs that were used and cleaned: opening a new one takes much longer */
  private spare: Tab[] = [];
  cdp: Cdp;
  name: string;
  private child: ChildProcess;
  private dir: string;
  private constructor(cdp: Cdp, child: ChildProcess, dir: string, name: string) {
    this.cdp = cdp;
    this.child = child;
    this.dir = dir;
    this.name = name;
  }
  static async start(o: { network?: boolean } = {}): Promise<Chrome> {
    const path = browsers()[0];
    if (!path) throw new UserError('No browser was found. Install Chrome or Edge, or let Glitchsmith download the small test browser.', '没有找到浏览器。请安装 Chrome 或 Edge，或让 Glitchsmith 下载小型测试浏览器。');
    const dir = mkdtempSync(join(tmpdir(), 'glitchsmith-'));
    const child = spawn(path, [
      '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check', '--mute-audio', '--disable-frame-rate-limit', '--disable-gpu-vsync', '--autoplay-policy=no-user-gesture-required',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions', '--disable-default-apps', '--disable-popup-blocking', '--disable-features=Translate,OptimizationHints,MediaRouter,HttpsUpgrades', '--force-color-profile=srgb', '--hide-scrollbars', '--password-store=basic', '--use-mock-keychain', '--force-device-scale-factor=1',
      // Without permission the game reaches nothing outside this computer: a clicking robot must not fill anybody's leaderboard
      ...(o.network ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost, EXCLUDE *.localhost']),
      // Build machines with Linux do not let the browser make its sandbox
      ...(process.platform === 'linux' && process.env.CI ? ['--no-sandbox'] : []),
      'about:blank',
    ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    const cdp = new Cdp(child.stdio[3] as Writable, child.stdio[4] as Readable);
    child.on('exit', () => cdp.end());
    child.on('error', () => cdp.end());
    try {
      const v = await Promise.race([cdp.send('Browser.getVersion').catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 20_000))]);
      if (!v) throw new UserError(`The browser did not start: ${path}`, `浏览器没有启动：${path}`);
      return new Chrome(cdp, child, dir, v.product);
    } catch (e) {
      child.kill('SIGKILL');
      rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }
  async tab(): Promise<Tab & { used: boolean }> {
    const t = this.spare.pop();
    if (t) return { ...t, used: true };
    const c = this.cdp;
    const ctx = (await c.send('Target.createBrowserContext', { disposeOnDetach: true })).browserContextId;
    const target = (await c.send('Target.createTarget', { url: 'about:blank', browserContextId: ctx })).targetId;
    const sid = (await c.send('Target.attachToTarget', { targetId: target, flatten: true })).sessionId;
    await c.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId: ctx }).catch(() => {});
    return { sid, ctx, target, used: false };
  }
  /** Give a tab back. One that hangs or has strayed is thrown away. */
  async done(t: Tab, good: boolean, origin: string) {
    this.cdp.forget(t.sid);
    if (good && this.spare.length < 6) {
      const ok = await Promise.race([
        (async () => {
          await this.cdp.send('Page.navigate', { url: 'about:blank' }, t.sid);
          await this.cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }, t.sid);
          return true;
        })().catch(() => false),
        new Promise<boolean>((r) => setTimeout(() => r(false), 1500)),
      ]);
      if (ok) return void this.spare.push(t);
    }
    await this.cdp.send('Target.disposeBrowserContext', { browserContextId: t.ctx }).catch(() => {});
  }
  get alive() {
    return !this.cdp.closed;
  }
  async stop() {
    await Promise.race([this.cdp.send('Browser.close').catch(() => {}), new Promise((r) => setTimeout(r, 2000))]);
    if (this.child.exitCode === null) this.child.kill('SIGKILL');
    for (let i = 0; i < 10; i++) {
      try {
        rmSync(this.dir, { recursive: true, force: true });
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }
}

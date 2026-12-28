// Shows a game folder to the test browser, on an address of its own. Reads only.
import { createServer, type Server } from 'node:http';
import { createReadStream, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import { homedir } from 'node:os';
import type { AddressInfo } from 'node:net';
import { UserError } from '../core/model.ts';

const MIME: Record<string, string> = { html: 'text/html; charset=utf-8', htm: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', opus: 'audio/ogg', mp4: 'video/mp4', webm: 'video/webm', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', txt: 'text/plain; charset=utf-8', xml: 'text/xml', glb: 'model/gltf-binary', gltf: 'model/gltf+json' };

/** Which page of a folder is the game? */
export function findPage(folder: string): { root: string; page: string } {
  const p = resolve(folder.trim().replace(/^["']|["']$/g, '').replace(/^~(?=$|[\\/])/, homedir()));
  if (!existsSync(p)) throw new UserError(`There is no ${p}.`, `找不到 ${p}。`);
  if (statSync(p).isFile()) {
    if (!/\.html?$/i.test(p)) throw new UserError('Choose the game’s folder or its HTML file.', '请选择游戏文件夹，或它的 HTML 文件。');
    return { root: resolve(p, '..'), page: p.split(sep).pop()! };
  }
  const needsBuild = (f: string) => /<script[^>]+src=["'][^"']+\.(tsx?|jsx)["']/i.test(readFileSync(f, 'utf8'));
  let source = false;
  for (const d of ['', 'dist', 'dist-single', 'build', 'public', 'www', 'docs', 'web', 'game', 'src']) {
    const f = join(p, d, 'index.html');
    if (!existsSync(f)) continue;
    if (needsBuild(f)) {
      source = true;
      continue;
    }
    // Built games refer to files from their own folder
    return { root: join(p, d), page: 'index.html' };
  }
  if (source) throw new UserError('This game has to be built first. Start it as usual (npm run dev) and give its address, or build it and choose the finished folder.', '这个游戏需要先构建。请照常启动（npm run dev）后填网址，或构建后选择成品文件夹。');
  throw new UserError(`No index.html was found in ${p}. Glitchsmith tests games that run in a browser.`, `在 ${p} 里没有找到 index.html。Glitchsmith 只能检查在浏览器里运行的游戏。`);
}

export async function serve(folder: string): Promise<{ url: string; root: string; close: () => void }> {
  const { root, page } = findPage(folder);
  const base = realpathSync(root);
  const server: Server = createServer((req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = resolve(base, `.${p}`);
      if ((f !== base && !f.startsWith(base + sep)) || !existsSync(f) || !statSync(f).isFile() || !realpathSync(f).startsWith(base + sep)) return void res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
      const size = statSync(f).size;
      const type = MIME[extname(f).slice(1).toLowerCase()] ?? 'application/octet-stream';
      const r = String(req.headers.range ?? '').match(/^bytes=(\d*)-(\d*)$/);
      const from = r ? (r[1] ? Number(r[1]) : Math.max(0, size - Number(r[2]))) : 0;
      const to = r && r[1] && r[2] ? Math.min(size - 1, Number(r[2])) : size - 1;
      res.writeHead(r ? 206 : 200, { 'Content-Type': type, 'Content-Length': Math.max(0, to - from + 1), 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', ...(r ? { 'Content-Range': `bytes ${from}-${to}/${size}` } : {}) });
      if (!size || req.method === 'HEAD') return void res.end();
      createReadStream(f, { start: from, end: to }).on('error', () => res.destroy()).pipe(res);
    } catch {
      res.writeHead(400).end();
    }
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}/${page === 'index.html' ? '' : encodeURIComponent(page)}`, root, close: () => (server.closeAllConnections(), server.close()) };
}

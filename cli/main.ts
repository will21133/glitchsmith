#!/usr/bin/env node
// The command line: for build scripts and for those who like it.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { APP_VERSION, UserError, type Lang } from '../core/model.ts';
import { headline, LEVELS, STATES, stepText, sure } from '../core/words.ts';
import { Lab } from '../app/lab.ts';

const argv = process.argv.slice(2);
const flag = (n: string) => { const i = argv.indexOf(`--${n}`); if (i < 0) return false; argv.splice(i, 1); return true; };
const opt = (n: string) => { const i = argv.findIndex((a) => a === `--${n}` || a.startsWith(`--${n}=`)); if (i < 0) return undefined; const [a] = argv.splice(i, 1); return a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv.splice(i, 1)[0]; };
const lang: Lang = (opt('lang') ?? process.env.GLITCHSMITH_LANG ?? process.env.LC_ALL ?? process.env.LANG ?? Intl.DateTimeFormat().resolvedOptions().locale).toLowerCase().startsWith('zh') ? 'zh' : 'en';
const L = (en: string, zh: string) => (lang === 'zh' ? zh : en);
const HELP = L(
  `Glitchsmith ${APP_VERSION}: finds bugs in web games by playing them

  glitchsmith hunt <folder|address>     let robots play; exit code 1 if a certain bug is open
      --seconds 60                      how long they play (repeating what was found comes on top)
      --json                            machine-readable result
  glitchsmith retest <folder|address>   do the known bugs still happen? exit code 1 if so
  glitchsmith report <folder|address>   --out report.html
  glitchsmith app                       open the app in the browser
  glitchsmith mcp                       MCP server for AI assistants (stdio)

  An address must be on this computer, e.g. http://localhost:5173    --lang en|zh`,
  `Glitchsmith ${APP_VERSION}：自己玩网页游戏，找出错误

  glitchsmith hunt <文件夹|网址>        让机器人去玩；有确定的错误时退出码为 1
      --seconds 60                      玩多久（核实错误另外算时间）
      --json                            输出机器可读的结果
  glitchsmith retest <文件夹|网址>      已知的错误还在不在？还在时退出码为 1
  glitchsmith report <文件夹|网址>      --out report.html
  glitchsmith app                       在浏览器里打开界面
  glitchsmith mcp                       给 AI 助手用的 MCP 服务器（stdio）

  网址必须在这台电脑上，例如 http://localhost:5173    --lang en|zh`,
);
async function main(): Promise<number> {
  const json = flag('json');
  const seconds = Number(opt('seconds') ?? 60);
  const out = opt('out');
  const [cmd = 'help', where] = argv;
  if (cmd === 'version' || cmd === '--version') return console.log(APP_VERSION), 0;
  if (cmd === 'mcp') return await import('../mcp/main.ts'), -1;
  if (cmd === 'app') return process.argv.push('--open'), await import('../app/main.ts'), -1;
  if (!['hunt', 'retest', 'report'].includes(cmd) || !where) return console.log(HELP), ['help', '--help', '-h'].includes(cmd) ? 0 : 64;
  if (!(seconds >= 5 && seconds <= 7200)) throw new UserError('--seconds must be between 5 and 7200.', '--seconds 要在 5 到 7200 之间。');
  const lab = new Lab(/^https?:/.test(where) ? where : resolve(where));
  process.on('SIGINT', () => void lab.stop().finally(() => process.exit(130)));
  process.on('SIGTERM', () => void lab.stop().finally(() => process.exit(143)));
  try {
    if (cmd === 'report') {
      const file = resolve(out ?? 'glitchsmith-report.html');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, lab.report(lang));
      return console.log(file), 0;
    }
    if (cmd === 'retest') await lab.retest();
    else {
      const h = lab.start({ seconds });
      const t = setInterval(() => { const s = h.status; if (s && process.stderr.isTTY && !json) process.stderr.write(`\r${s.phase === 'check' ? L('repeating what was found', '正在核实') : L('playing', '正在玩')} ${s.seconds} s · ${L('screens', '画面')} ${s.screens} · ${L('found', '找到')} ${s.found}   `); }, 500);
      await h.done;
      clearInterval(t);
      if (process.stderr.isTTY && !json) process.stderr.write('\r\x1b[K');
      if (h.error) throw new UserError(h.error.en, h.error.zh);
    }
    const g = lab.file;
    const l = g.findings.filter((f) => f.state !== 'ignored');
    if (json) console.log(JSON.stringify({ game: g.name, hunts: g.hunts.at(-1), screens: g.screens.map((s) => s.name), bugs: l.map((f) => ({ id: f.id, kind: f.kind, certain: f.level === 'sure', state: f.state, message: f.message, repeats: f.replays, at: f.source && `${f.source.file}:${f.source.line}`, steps: f.trace.actions, seed: f.trace.seed })) }, null, 1));
    else {
      for (const f of l) console.log(`\n[${STATES[f.state][lang]} · ${LEVELS[f.level][lang]}] ${headline(f, lang)}${f.source ? `\n  ${f.source.file}:${f.source.line}` : ''}\n${f.trace.actions.map((a, i) => `  ${i + 1}. ${stepText(a, lang)}`).join('\n') || `  ${L('Open the game', '打开游戏')}`}\n  ${sure(f, lang)}`);
      const h = g.hunts.at(-1);
      if (cmd === 'hunt' && h) console.log(L(`\n${l.filter((f) => f.state === 'open').length} open. ${Math.round(h.played / 60)} minutes of game time played, ${g.screens.length} different screens reached. Other screens were not checked.`, `\n还有 ${l.filter((f) => f.state === 'open').length} 个问题。玩了约 ${Math.round(h.played / 60)} 分钟游戏时间，到过 ${g.screens.length} 个不同画面，没到过的没有检查。`));
    }
    return l.some((f) => f.state === 'open' && f.level === 'sure') ? 1 : 0;
  } finally {
    await lab.stop();
  }
}
main().then((c) => c >= 0 && process.exit(c), (e) => {
  console.error(e instanceof UserError ? (lang === 'zh' ? (e.zh ?? e.message) : e.message) : e);
  process.exit(70);
});

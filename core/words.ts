// Findings and steps in plain words, in both languages.
import type { Action, Finding, Kind, Lang, Text } from './model.ts';
import { T } from './model.ts';

export const KINDS: Record<Kind, { name: Text; what: Text }> = {
  error: { name: T('The code fails', '程序报错'), what: T('An error that the game does not catch. What should have happened next is missing.', '游戏没有处理的错误，后面该做的事就断了。') },
  freeze: { name: T('The game hangs', '游戏卡死'), what: T('The game no longer answers; a player would have to close the page.', '游戏完全没有反应，玩家只能关掉页面。') },
  stopped: { name: T('The picture stands still', '画面停住'), what: T('The game was moving all the time and no longer draws anything.', '游戏本来一直在动，后来不再更新画面。') },
  text: { name: T('Wrong text on the screen', '画面出现错误文字'), what: T('Something like “undefined” or “NaN” is shown: a value was missing when the text was made.', '画面上显示了 undefined、NaN 之类的字样，说明拼文字时缺了数据。') },
  nan: { name: T('Drawn at an impossible place', '画图位置算错'), what: T('A position or size is not a number, so the browser leaves the drawing out without a word.', '位置或大小算出来不是数字，浏览器会悄悄跳过不画。') },
  missing: { name: T('A file is missing', '缺少文件'), what: T('The game asks for a file that is not there.', '游戏要加载的文件不存在。') },
  shader: { name: T('A graphics program fails', '显卡程序出错'), what: T('The graphics card refuses this effect, so it is not shown.', '显卡不接受这个效果，画面会缺一块。') },
  webgl: { name: T('The graphics were lost', '显示中断'), what: T('The connection to the graphics card broke off.', '和显卡的连接断了。') },
  rule: { name: T('A rule is broken', '违反了规则'), what: T('Something that must always be true was not.', '一条必须始终成立的规则不成立了。') },
  stuck: { name: T('Possibly a dead end', '可能走不下去'), what: T('Every button, key and place was tried, and nothing on the screen changed.', '所有按钮、按键和位置都试过，画面没有任何变化。') },
  blank: { name: T('The screen stays empty', '画面一直是空的'), what: T('There was something to see before; now there is nothing.', '之前有画面，后来什么都没有了。') },
  leak: { name: T('Memory keeps growing', '内存一直涨'), what: T('Long sessions may become slow or crash.', '玩久了可能变卡或崩溃。') },
  console: { name: T('The game reports an error itself', '游戏自己记录了错误'), what: T('The game has caught it and written it to the console. Whether players notice, only you can say.', '游戏自己处理了，并写进了控制台。玩家会不会受影响，要你判断。') },
};
export const LEVELS: Record<'sure' | 'maybe', Text> = { sure: T('Certain', '确定'), maybe: T('To be judged', '需要判断') };
export const STATES: Record<Finding['state'], Text> = { open: T('Open', '未修复'), gone: T('No longer happens', '不再出现'), 'other-way': T('The way there has changed', '路线变了，没法判断'), ignored: T('Intended', '不算问题') };

const KEY: Record<string, Text> = { Space: T('Space', '空格'), Enter: T('Enter', '回车'), Escape: T('Esc', 'Esc'), ArrowLeft: T('←', '←'), ArrowRight: T('→', '→'), ArrowUp: T('↑', '↑'), ArrowDown: T('↓', '↓'), ShiftLeft: T('Shift', 'Shift'), ControlLeft: T('Ctrl', 'Ctrl'), Backspace: T('Backspace', '退格'), BracketLeft: T('[', '['), BracketRight: T(']', ']'), Comma: T(',', '，键'), Period: T('.', '。键'), Minus: T('-', '-'), Equal: T('=', '=') };
const key = (c: string, l: Lang) => KEY[c]?.[l] ?? c.replace(/^(Key|Digit)/, '');
const time = (ms: number, l: Lang) => (ms >= 60_000 ? `${Math.round(ms / 6000) / 10} ${l === 'zh' ? '分钟' : 'min'}` : `${ms >= 10_000 ? Math.round(ms / 1000) : Math.round(ms / 100) / 10} ${l === 'zh' ? '秒' : 's'}`);
export function stepText(a: Action, l: Lang): string {
  const zh = l === 'zh';
  const at = (x: number, y: number) => `(${Math.round(x)}, ${Math.round(y)})`;
  switch (a.k) {
    case 'wait': return zh ? `等 ${time(a.ms, l)}` : `Wait ${time(a.ms, l)}`;
    case 'key': return a.ms > 200 ? (zh ? `按住 ${key(a.code, l)} ${time(a.ms, l)}` : `Hold ${key(a.code, l)} for ${time(a.ms, l)}`) : zh ? `按 ${key(a.code, l)}` : `Press ${key(a.code, l)}`;
    case 'keys': if (a.codes.length === 1) return stepText({ k: 'key', code: a.codes[0], ms: a.ms }, l); { const k = a.codes.map((c) => key(c, l)).join(' + '); return zh ? `同时按住 ${k} ${time(a.ms, l)}` : `Hold ${k} together for ${time(a.ms, l)}`; }
    case 'click': { const n = a.times && a.times > 1 ? (zh ? `连点 ${a.times} 下` : `Click ${a.times} times on`) : a.button === 'right' ? (zh ? '右键点' : 'Right-click') : zh ? '点' : 'Click'; return a.label ? (zh ? `${n}“${a.label}”` : `${n} “${a.label}”`) : `${n} ${at(a.x, a.y)}`; }
    case 'move': return zh ? `把鼠标移到 ${at(a.x, a.y)}` : `Move the mouse to ${at(a.x, a.y)}`;
    case 'drag': return zh ? `从 ${at(a.x, a.y)} 拖到 ${at(a.x2, a.y2)}` : `Drag from ${at(a.x, a.y)} to ${at(a.x2, a.y2)}`;
    case 'wheel': return zh ? `滚轮向${a.dy > 0 ? '下' : '上'}` : `Scroll ${a.dy > 0 ? 'down' : 'up'}`;
    case 'type': return zh ? `输入“${a.text.slice(0, 40)}”` : `Type “${a.text.slice(0, 40)}”`;
    case 'reload': return zh ? '刷新页面' : 'Reload the page';
    case 'hide': return zh ? `切到别的窗口 ${time(a.ms, l)} 再回来` : `Switch to another window for ${time(a.ms, l)} and come back`;
    case 'resize': return zh ? `把窗口改成 ${a.w}×${a.h}` : `Make the window ${a.w}×${a.h}`;
    case 'damage': return zh ? `把存档“${a.name}”截掉一半，再刷新` : `Cut the saved data “${a.name}” in half and reload`;
  }
}
export const headline = (f: Pick<Finding, 'kind' | 'message' | 'damaged'>, l: Lang) => (f.damaged ? (l === 'zh' ? '存档损坏时：' : 'With damaged saved data: ') : '') + (['stuck', 'blank', 'stopped', 'freeze'].includes(f.kind) ? KINDS[f.kind].name[l] : `${KINDS[f.kind].name[l]}${l === 'zh' ? '：' : ': '}${f.message}`);
export function sure(f: Finding, l: Lang): string {
  const { tried, hit } = f.replays;
  if (f.state === 'gone') return l === 'zh' ? '照同样的路线再走一遍，没有再出现' : 'The same way was gone again, and it did not happen';
  if (f.state === 'other-way') return `${f.why?.[l] ?? ''}${l === 'zh' ? '所以没法判断还在不在。' : ' So nothing can be said about this bug.'}`.trim();
  if (!tried) return l === 'zh' ? '还没有核实' : 'Not repeated yet';
  if (!hit) return l === 'zh' ? '出现过一次，重做同样的步骤没有再出现' : 'Seen once; the same steps did not bring it back';
  return l === 'zh' ? `按这些步骤重做 ${tried} 次，出现 ${hit} 次` : `Came back in ${hit} of ${tried} repetitions of these steps`;
}

/** A text that can be handed to an AI assistant that works on the game */
export function forRepair(l: Finding[], lang: Lang, game: string): string {
  const zh = lang === 'zh';
  const head = zh ? `下面是 Glitchsmith 在游戏“${game}”里找到的问题。请逐个找出根本原因并修好。步骤里的坐标以 ${l[0]?.trace.size.join('×') ?? ''} 的窗口为准。修好后请说明原因和改动。` : `These are bugs that Glitchsmith found in the game “${game}”. Please find the cause of each and repair it. Places in the steps refer to a window of ${l[0]?.trace.size.join('×') ?? ''}. Afterwards explain the cause and what you changed.`;
  return [head, ...l.map((f, i) => [
    `## ${i + 1}. ${headline(f, lang)}`,
    KINDS[f.kind].what[lang] + (f.dead ? (zh ? ' 出错之后游戏不再动了。' : ' Afterwards the game no longer moves.') : ''),
    `${zh ? '重现步骤' : 'Steps'}${zh ? '：' : ':'}\n${f.trace.actions.length ? f.trace.actions.map((a, j) => `${j + 1}. ${stepText(a, lang)}${a.k === 'click' && a.label ? ` (${Math.round(a.x)}, ${Math.round(a.y)})` : ''}`).join('\n') : zh ? '打开游戏就会出现。' : 'Open the game.'}`,
    sure(f, lang),
    f.source ? `${f.source.file}:${f.source.line}\n\`\`\`js\n${f.source.lines.map((x, j) => `${f.source!.first + j === f.source!.line ? '>' : ' '} ${f.source!.first + j}  ${x}`).join('\n')}\n\`\`\`` : '',
    f.source && (f.kind === 'text' || f.kind === 'nan') ? (zh ? '这里是画出来的地方，错误的数值是在更早的时候算出来的。' : 'This is where it is drawn. The wrong value was worked out earlier.') : '',
    f.stack ? `${zh ? '调用过程' : 'Call stack'}${zh ? '：' : ':'}\n${f.stack.split('\n').slice(0, 6).map((x) => x.replace(/https?:\/\/127\.0\.0\.1:\d+/g, '')).join('\n')}` : '',
    f.note ? `${zh ? '备注：' : 'Note: '}${f.note}` : '',
  ].filter(Boolean).join('\n\n'))].join('\n\n');
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export function reportHtml(game: string, l: Finding[], pictures: Map<string, string>, hunts: { played: number; actions: number; at: string }[], screens: { words: string[] }[], lang: Lang): string {
  const zh = lang === 'zh';
  const total = hunts.reduce((n, h) => n + h.played, 0);
  const open = l.filter((f) => f.state === 'open' || f.state === 'other-way');
  return `<!doctype html><html lang="${zh ? 'zh-CN' : 'en'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(game)} · Glitchsmith</title>
<style>body{font:15px/1.6 -apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#1d2129;max-width:880px;margin:40px auto;padding:0 20px}h1{margin:0}h2{margin:40px 0 6px;font-size:19px;overflow-wrap:anywhere}img{max-width:100%;border:1px solid #d5d9df;border-radius:6px}pre{background:#f3f4f6;padding:12px;border-radius:6px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12.5px}.m{color:#5c6470}article{break-inside:avoid}</style>
<h1>${esc(game)}</h1><p class="m">Glitchsmith · ${new Date().toLocaleString(zh ? 'zh-CN' : 'en-GB')}</p>
<p>${zh ? `一共玩了约 ${Math.round(total / 60)} 分钟游戏时间，到过 ${screens.length} 个不同画面，还有 ${open.length} 个问题。没到过的画面没有检查；没发现问题不等于没有问题。` : `About ${Math.round(total / 60)} minutes of game time were played, ${screens.length} different screens were reached, and ${open.length} problems are open. Screens that were not reached were not checked, and finding nothing does not prove that nothing is there.`}</p>
${l.filter((f) => f.state !== 'ignored').map((f) => `<article><h2>${esc(headline(f, lang))}</h2><p class="m">${LEVELS[f.level][lang]} · ${STATES[f.state][lang]} · ${esc(sure(f, lang))}</p><p>${KINDS[f.kind].what[lang]}${f.dead ? (zh ? ' 出错之后游戏不再动了。' : ' Afterwards the game no longer moves.') : ''}</p><ol>${f.trace.actions.map((a) => `<li>${esc(stepText(a, lang))}</li>`).join('') || `<li>${zh ? '打开游戏' : 'Open the game'}</li>`}</ol>${pictures.has(f.id) ? `<img alt="" src="${pictures.get(f.id)}">` : ''}${f.source ? `<p>${esc(f.source.file)}:${f.source.line}</p><pre>${f.source.lines.map((x, j) => `${f.source!.first + j}  ${esc(x)}`).join('\n')}</pre>` : ''}</article>`).join('\n')}
</html>`;
}

// A small invented game to try the tool on. One version has mistakes hidden in it, the other has none.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lang } from '../core/model.ts';

/** The mistakes, for the tests */
export const HIDDEN = ['error: empty bag', 'freeze: shuffle one card', 'text: NaN after a round without coins', 'missing: picture of the moon', 'error: damaged save', 'stuck: page without a way back', 'nan: wind without a boat'];

export function makeExample(root: string, lang: Lang, broken = true): string {
  if (existsSync(join(root, '.glitchsmith-example'))) rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, '.glitchsmith-example'), '');
  writeFileSync(join(root, 'index.html'), `<!doctype html>
<html><head><meta charset="utf-8"><title>${lang === 'zh' ? '纸船（示例）' : 'Paper Boat (example)'}</title>
<style>html,body{margin:0;height:100%;background:#16202e;overflow:hidden}canvas{display:block;margin:0 auto}</style></head>
<body><canvas id="c" width="960" height="600"></canvas><script src="game.js"></script></body></html>
`);
  const L = (en: string, zh: string) => JSON.stringify(lang === 'zh' ? zh : en);
  const B = (bad: string, good: string) => (broken ? bad : good);
  writeFileSync(join(root, 'game.js'), `// Paper Boat: steer, collect coins, sell them, play cards.
const canvas = document.getElementById('c');
const g = canvas.getContext('2d');
const keys = new Set();
const game = { page: 'title', t: 0, coins: 0, passed: 0, hp: 3, bag: [], deck: [1, 2, 3], boat: { x: 480, y: 480 }, things: [], best: 0, wind: 0 };
const moon = new Image();
moon.src = ${B("'moon.png'", "'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='")};

function load() {
  const s = localStorage.getItem('paperboat');
  if (!s) return;
  ${B('const d = JSON.parse(s);', 'let d; try { d = JSON.parse(s); } catch { return; }')}
  game.best = d.best;
}
function save() {
  localStorage.setItem('paperboat', JSON.stringify({ best: Math.max(game.best, game.coins), at: Date.now(), note: 'saved by the example game' }));
}
let buttons = [];
function button(text, x, y, act) {
  g.fillStyle = '#e8c37a';
  g.fillRect(x - 110, y - 24, 220, 48);
  g.fillStyle = '#2b2118';
  g.font = '22px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, x, y);
  buttons.push({ x, y, act });
}
function title(text) {
  g.fillStyle = '#f4ead2';
  g.font = '44px serif';
  g.textAlign = 'center';
  g.fillText(text, 480, 110);
}
function start() {
  Object.assign(game, { page: 'sail', t: 0, coins: 0, passed: 0, hp: 3, things: [] });
}
function useItem() {
  const item = game.bag[game.bag.length - 1];
  ${B('game.hp += item.heals;', 'if (!item) return;\n  game.hp += item.heals;')}
  game.bag.pop();
}
function shuffle() {
  // Never the same card on top twice
  const top = game.deck[0];
  ${B('do', 'if (game.deck.length > 1) do')} game.deck.sort(() => Math.random() - 0.5); while (game.deck[0] === top);
}
const pages = {
  title() {
    title(${L('Paper Boat', '纸船')});
    button(${L('Set sail', '出航')}, 480, 240, start);
    button(${L('Card table', '牌桌')}, 480, 310, () => (game.page = 'cards'));
    button(${L('Lighthouse', '灯塔')}, 480, 380, () => (game.page = 'light'));
  },
  cards() {
    title(${L('Cards in hand', '手里的牌')});
    game.deck.forEach((c, i) => { g.fillStyle = '#f4ead2'; g.fillRect(400 + i * 60, 180, 44, 64); g.fillStyle = '#933'; g.font = '26px serif'; g.fillText('♥' + c, 422 + i * 60, 212); });
    button(${L('Shuffle', '洗牌')}, 340, 340, shuffle);
    button(${L('Throw away', '丢一张')}, 620, 340, () => { if (game.deck.length > 1) game.deck.pop(); });
    button(${L('Back', '返回')}, 480, 440, () => { game.deck = [1, 2, 3]; game.page = 'title'; });
  },
  light() {
    title(${L('The keeper sleeps', '守塔人睡着了')});
    ${B('', `button(${L('Back', '返回')}, 480, 440, () => (game.page = 'title'));`)}
  },
  sail() {
    game.t += 1 / 60;
    const b = game.boat;
    if (keys.has('ArrowLeft')) b.x -= 6;
    if (keys.has('ArrowRight')) b.x += 6;
    b.x = Math.max(30, Math.min(930, b.x));
    if (Math.random() < 0.03) game.things.push({ x: 40 + Math.random() * 880, y: -20, coin: Math.random() < 0.6 });
    for (const o of game.things) {
      o.y += 3 + game.t / 20;
      if (Math.abs(o.x - b.x) < 34 && Math.abs(o.y - b.y) < 24) { o.gone = true; if (o.coin) { game.coins++; if (game.coins % 4 === 0) game.bag.push({ heals: 1 }); } else game.hp--; }
      if (o.y > 640) { o.gone = true; game.passed++; }
    }
    game.things = game.things.filter((o) => !o.gone);
    for (const o of game.things) { g.fillStyle = o.coin ? '#f0b429' : '#6b7a8c'; g.beginPath(); g.arc(o.x, o.y, o.coin ? 10 : 18, 0, 7); g.fill(); }
    g.fillStyle = '#fff';
    g.beginPath(); g.moveTo(b.x - 30, b.y); g.lineTo(b.x + 30, b.y); g.lineTo(b.x, b.y - 34); g.fill();
    ${B('if (game.t > 9) { game.wind = Math.sin(game.t) * game.gust; g.fillRect(480, 560, game.wind, 6); }', 'if (game.t > 9) { game.wind = Math.sin(game.t) * 60; g.fillRect(480, 560, game.wind, 6); }')}
    g.font = '18px sans-serif'; g.textAlign = 'left';
    g.fillText(${L('Coins', '金币')} + ' ' + game.coins + '   ' + ${L('Hull', '船体')} + ' ' + game.hp + '   ' + ${L('Bag (E)', '背包（E）')} + ' ' + game.bag.length, 20, 30);
    if (game.hp <= 0 || game.t > 40) { save(); game.page = 'end'; }
  },
  end() {
    title(${L('Back in harbour', '回到港口')});
    g.font = '24px sans-serif';
    ${B('const share = Math.round((game.coins / (game.coins + game.passed)) * 100);', 'const share = Math.round((game.coins / Math.max(1, game.coins + game.passed)) * 100);')}
    g.fillText(${L('Caught', '接住')} + ' ' + share + '%', 480, 200);
    button(${L('Once more', '再来一次')}, 480, 300, start);
    button(${L('To the start', '回到标题')}, 480, 370, () => (game.page = 'title'));
  },
};
canvas.addEventListener('mousedown', (e) => {
  const r = canvas.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  const b = buttons.find((b) => Math.abs(b.x - x) < 110 && Math.abs(b.y - y) < 24);
  if (b) b.act();
});
addEventListener('keydown', (e) => {
  keys.add(e.code);
  if (e.code === 'KeyE' && game.page === 'sail') useItem();
  if (e.code === 'KeyQ' && game.page === 'sail') { save(); game.page = 'end'; }
});
addEventListener('keyup', (e) => keys.delete(e.code));
function frame() {
  g.fillStyle = '#1d3348';
  g.fillRect(0, 0, 960, 600);
  if (moon.complete && moon.naturalWidth) g.drawImage(moon, 860, 40, 60, 60);
  buttons = [];
  pages[game.page]();
  requestAnimationFrame(frame);
}
load();
frame();
`);
  return root;
}

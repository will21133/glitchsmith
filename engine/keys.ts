// Names of keys as the browser wants them, and the keys that a game's code speaks about.
const NAMED: Record<string, [key: string, vk: number, text?: string]> = {
  Space: [' ', 32, ' '], Enter: ['Enter', 13, '\r'], NumpadEnter: ['Enter', 13, '\r'], Escape: ['Escape', 27], Tab: ['Tab', 9], Backspace: ['Backspace', 8], Delete: ['Delete', 46], Insert: ['Insert', 45], Home: ['Home', 36], End: ['End', 35], PageUp: ['PageUp', 33], PageDown: ['PageDown', 34],
  ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40], ShiftLeft: ['Shift', 16], ShiftRight: ['Shift', 16], ControlLeft: ['Control', 17], ControlRight: ['Control', 17], AltLeft: ['Alt', 18], CapsLock: ['CapsLock', 20],
  Minus: ['-', 189, '-'], Equal: ['=', 187, '='], BracketLeft: ['[', 219, '['], BracketRight: [']', 221, ']'], Semicolon: [';', 186, ';'], Quote: ["'", 222, "'"], Backquote: ['`', 192, '`'], Backslash: ['\\', 220, '\\'], Comma: [',', 188, ','], Period: ['.', 190, '.'], Slash: ['/', 191, '/'],
};
export function keyOf(code: string): { code: string; key: string; windowsVirtualKeyCode: number; text?: string } | null {
  const m = code.match(/^Key([A-Z])$/);
  if (m) return { code, key: m[1].toLowerCase(), windowsVirtualKeyCode: m[1].charCodeAt(0), text: m[1].toLowerCase() };
  const d = code.match(/^(Digit|Numpad)([0-9])$/);
  if (d) return { code, key: d[2], windowsVirtualKeyCode: (d[1] === 'Digit' ? 48 : 96) + Number(d[2]), text: d[2] };
  const f = code.match(/^F([1-9]|1[0-2])$/);
  if (f) return { code, key: code, windowsVirtualKeyCode: 111 + Number(f[1]) };
  const x = NAMED[code];
  return x ? { code, key: x[0], windowsVirtualKeyCode: x[1], ...(x[2] ? { text: x[2] } : {}) } : null;
}
const VK = new Map<number, string>([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => [c.charCodeAt(0), `Key${c}`] as [number, string]).concat([...'0123456789'].map((c) => [c.charCodeAt(0), `Digit${c}`] as [number, string]), Object.entries(NAMED).filter(([k]) => !/Right$|Numpad/.test(k) || k === 'ArrowRight' || k === 'BracketRight').map(([k, v]) => [v[1], k] as [number, string])));
/** F5, F11, F12 and Tab-like keys belong to the browser, not to the game. */
const NEVER = /^(F5|F11|F12|AltLeft|CapsLock|Insert|PageUp|PageDown|Home|End)$/;
/** Keys that a script compares with: "KeyW", "ArrowLeft", key === 'w', keyCode === 32 */
export function keysIn(source: string): string[] {
  const n = new Map<string, number>();
  const hit = (c: string | undefined, by = 1) => c && !NEVER.test(c) && keyOf(c) && n.set(c, (n.get(c) ?? 0) + by);
  if (!/key(down|up|press)|KeyboardEvent|\bkeyCode\b|\bkeys?\b/i.test(source)) return [];
  for (const m of source.matchAll(/\b(Key[A-Z]|Digit[0-9]|Arrow(?:Left|Right|Up|Down)|Space|Enter|Escape|Tab|Backspace|Shift(?:Left)|Control(?:Left)|Bracket(?:Left|Right)|Comma|Period|Minus|Equal)\b/g)) hit(m[1]);
  for (const m of source.matchAll(/\.key(?:\.toLowerCase\(\))?\s*={2,3}\s*(['"`])(.{1,12}?)\1/g)) hit(byKey(m[2]));
  for (const m of source.matchAll(/(['"`])([a-z ])\1\s*:/g)) if (/keys?\b|keydown/i.test(source.slice(Math.max(0, m.index - 300), m.index))) hit(byKey(m[2]));
  for (const m of source.matchAll(/case\s*(['"`])(.{1,12}?)\1\s*:/g)) if (/\.(key|code)\b/.test(source.slice(Math.max(0, m.index - 600), m.index))) hit(byKey(m[2]));
  for (const m of source.matchAll(/(?:keyCode|which)\s*={2,3}\s*(\d{1,3})\b/g)) hit(VK.get(Number(m[1])));
  for (const m of source.matchAll(/case\s*(\d{1,3})\s*:/g)) if (/keyCode|which/.test(source.slice(Math.max(0, m.index - 600), m.index))) hit(VK.get(Number(m[1])));
  // Engines name them: KEY.M, Keys.SPACE, Phaser.Input.Keyboard.KeyCodes.LEFT
  for (const m of source.matchAll(/\b(?:KEYS?|Keys?|KeyCodes?|Keyboard)\.([A-Z]|SPACE|ENTER|ESC(?:APE)?|SHIFT|TAB|UP|DOWN|LEFT|RIGHT)\b/g)) hit(byKey(m[1].length === 1 ? m[1] : ({ SPACE: ' ', ENTER: 'Enter', ESC: 'Escape', ESCAPE: 'Escape', SHIFT: 'Shift', TAB: 'Tab', UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight' } as Record<string, string>)[m[1]]));
  for (const m of source.matchAll(/\b(?:left|right|up|down|space|enter|jump|fire|pause)\s*:\s*(\d{2,3})\b/gi)) hit(VK.get(Number(m[1])));
  return [...n].sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 40);
}
function byKey(k: string): string | undefined {
  if (/^[a-z]$/i.test(k)) return `Key${k.toUpperCase()}`;
  if (/^[0-9]$/.test(k)) return `Digit${k}`;
  if (k === 'Shift') return 'ShiftLeft';
  if (k === 'Control') return 'ControlLeft';
  return Object.entries(NAMED).find(([, v]) => v[0] === k)?.[0] ?? (NAMED[k] ? k : undefined);
}

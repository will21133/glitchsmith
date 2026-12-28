// What a run is made of: actions, findings, projects.
import { z } from 'zod';

export const APP_VERSION = '0.1.0';
export type Lang = 'en' | 'zh';
export interface Text { en: string; zh: string }
export const T = (en: string, zh: string): Text => ({ en, zh });
export class UserError extends Error {
  zh?: string;
  constructor(message: string, zh?: string) {
    super(message);
    this.zh = zh;
  }
}

const n = z.number().finite();
const ms = n.min(0).max(600_000);
const label = z.string().max(200).optional();
/** One thing a player does. Places are in pixels of the page. */
export const actionSchema = z.discriminatedUnion('k', [
  z.strictObject({ k: z.literal('wait'), ms }),
  z.strictObject({ k: z.literal('key'), code: z.string().min(1).max(30), ms: ms.default(80) }),
  z.strictObject({ k: z.literal('keys'), codes: z.array(z.string().min(1).max(30)).min(1).max(6), ms }),
  z.strictObject({ k: z.literal('click'), x: n, y: n, button: z.enum(['left', 'right', 'middle']).optional(), times: z.number().int().min(1).max(20).optional(), label }),
  z.strictObject({ k: z.literal('move'), x: n, y: n }),
  z.strictObject({ k: z.literal('drag'), x: n, y: n, x2: n, y2: n, ms: ms.default(300) }),
  z.strictObject({ k: z.literal('wheel'), x: n, y: n, dy: n }),
  z.strictObject({ k: z.literal('type'), text: z.string().max(500) }),
  z.strictObject({ k: z.literal('reload') }),
  z.strictObject({ k: z.literal('hide'), ms }),
  z.strictObject({ k: z.literal('resize'), w: z.number().int().min(200).max(4000), h: z.number().int().min(200).max(4000) }),
  /** The saved game is cut off in the middle, as by a crash or a full disk; then the page is loaded again */
  z.strictObject({ k: z.literal('damage'), name: z.string().max(500) }),
]);
export type Action = z.infer<typeof actionSchema>;

export type Kind = 'error' | 'freeze' | 'stopped' | 'text' | 'nan' | 'missing' | 'shader' | 'webgl' | 'rule' | 'stuck' | 'blank' | 'leak' | 'console';
/** sure: the page itself says so, or a rule is broken; maybe: a person has to look */
export type Level = 'sure' | 'maybe';
export interface Raw {
  kind: Kind;
  level: Level;
  /** Two sightings with the same key are the same bug */
  key: string;
  message: string;
  stack: string;
  /** Milliseconds of game time */
  at: number;
}
export interface Trace {
  seed: number;
  size: [number, number];
  actions: Action[];
}
export interface Finding extends Raw {
  id: string;
  trace: Trace;
  /** How often the steps brought it back */
  replays: { tried: number; hit: number };
  minimal: boolean;
  /** What was to be seen before the first step and after each one. After a repair the way must look the same, or nothing can be said. */
  path?: string[];
  /** Place in the source, with some lines around it */
  source?: { file: string; line: number; col: number; lines: string[]; first: number };
  picture?: string;
  /** Found again in how many runs */
  seen: number;
  /** Only happens after the saved game was cut off on purpose */
  damaged?: boolean;
  /** After the error the game no longer moves */
  dead?: boolean;
  /** What was on the screen */
  screen: string[];
  foundAt: string;
  state: 'open' | 'gone' | 'other-way' | 'ignored';
  checkedAt?: string;
  /** Why nothing can be said */
  why?: Text;
  note?: string;
  /** Other errors that belong to the same way, by their keys */
  others?: string[];
  /** Lines of the page's console just before */
  log: string[];
}
export const ruleSchema = z.strictObject({ name: z.string().trim().min(1).max(120), expr: z.string().trim().min(1).max(2000) });
/** Rules are written by hand: a slip is told at once, with the name of the rule. Nothing is executed here. */
export function checkRules(l: Rule[]) {
  for (const r of l) {
    try {
      new Function(`return (${r.expr}\n)`);
    } catch (e) {
      throw new UserError(`The rule “${r.name}” is not valid JavaScript: ${(e as Error).message}`, `规则“${r.name}”写得不对：${(e as Error).message}`);
    }
  }
}
export type Rule = z.infer<typeof ruleSchema>;

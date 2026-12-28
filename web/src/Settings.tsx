import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { api, type State } from './api.ts';
import { L } from './i18n.ts';
import { Modal } from './ui.tsx';

const SIZES: [number, number][] = [[1280, 720], [1920, 1080], [1024, 768], [390, 780]];
export function SettingsDialog({ state, run, onClose }: { state: State; run: (f: () => Promise<State>) => Promise<boolean>; onClose: () => void }) {
  const { game } = state;
  const [name, setName] = useState(game.name);
  const [size, setSize] = useState(game.size.join('x'));
  const [network, setNetwork] = useState(game.network);
  const [rules, setRules] = useState(game.rules);
  const sizes = SIZES.some((s) => s.join('x') === size) ? SIZES : [...SIZES, size.split('x').map(Number) as [number, number]];
  const save = async () => {
    const ok = await run(() => api.settings(game.id, { name: name.trim() || game.name, size: size.split('x').map(Number) as [number, number], network, rules: rules.filter((r) => r.name.trim() && r.expr.trim()) }));
    if (ok) onClose();
  };
  return (
    <Modal title={L('Settings', '设置')} onClose={onClose} width={620} footer={<><button type="button" className="btn" onClick={onClose}>{L('Cancel', '取消')}</button><button type="button" className="btn primary" onClick={() => void save()}>{L('Save', '保存')}</button></>}>
      <label className="field">
        <span>{L('Name', '名称')}</span>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>{L('Window of the game', '游戏窗口')}</span>
        <select className="select" value={size} onChange={(e) => setSize(e.target.value)}>
          {sizes.map(([w, h]) => <option key={`${w}x${h}`} value={`${w}x${h}`}>{w} × {h}{w === 390 ? L(' (phone)', '（手机）') : ''}</option>)}
        </select>
      </label>
      <label className="tick">
        <input type="checkbox" checked={network} onChange={(e) => setNetwork(e.target.checked)} />
        <span>{L('Let the game reach the internet. Robots press every button: they may post scores or messages in your name.', '允许游戏联网。机器人会按遍所有按钮，可能会替你上传分数或发消息。')}</span>
      </label>
      <h3>{L('Rules that must always be true', '必须始终成立的规则')}</h3>
      <p className="muted">{L('For those who know the code, or for an AI assistant to fill in: JavaScript over the global state of the game.', '懂代码的人可以填，也可以让 AI 助手来填：用 JavaScript 写，只能读游戏的全局变量。')}</p>
      {rules.map((r, i) => (
        <div className="rule" key={i}>
          <input className="input" value={r.name} placeholder={L('Health never above the maximum', '血量不超过上限')} aria-label={L('Name of the rule', '规则名称')} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
          <input className="input mono" value={r.expr} placeholder="game.hp <= game.maxHp" aria-label={L('Expression', '表达式')} spellCheck={false} onChange={(e) => setRules(rules.map((x, j) => (j === i ? { ...x, expr: e.target.value } : x)))} />
          <button type="button" className="icon-btn" aria-label={L('Remove', '删除')} onClick={() => setRules(rules.filter((_, j) => j !== i))}><X size={14} /></button>
        </div>
      ))}
      <button type="button" className="btn" onClick={() => setRules([...rules, { name: '', expr: '' }])}><Plus size={14} /> {L('Add a rule', '加一条规则')}</button>
    </Modal>
  );
}

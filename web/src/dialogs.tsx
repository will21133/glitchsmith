import { Copy } from 'lucide-react';
import { api, type Info } from './api.ts';
import { L } from './i18n.ts';
import { Modal, toast } from './ui.tsx';

export function Logo({ small }: { small?: boolean }) {
  const n = small ? 20 : 26;
  return (
    <span className="logo">
      <img src="/favicon.svg" width={n} height={n} alt="" />
      {!small && <span>Glitchsmith</span>}
    </span>
  );
}
export const savedToast = (r: { path: string; name: string }) => toast(L(`Saved: ${r.name}`, `已保存：${r.name}`), 'info', { label: L('Show', '显示'), run: () => void api.reveal(r.path) });

export function CopyBlock({ text }: { text: string }) {
  return (
    <div className="code">
      <pre>{text}</pre>
      <button type="button" className="icon-btn" title={L('Copy', '复制')} aria-label={L('Copy', '复制')} onClick={() => void copy(text)}>
        <Copy size={14} />
      </button>
    </div>
  );
}
export const copy = (s: string) => (navigator.clipboard?.writeText(s) ?? Promise.reject()).then(() => toast(L('Copied', '已复制')), () => toast(L('Could not copy. Select the text instead.', '复制失败，请手动选中文字。'), 'error'));

export function AIDialog({ info, onClose }: { info: Info; onClose: () => void }) {
  const q = (s: string) => (/[\s"'\\]/.test(s) ? `"${s.replace(/(["\\])/g, '\\$1')}"` : s);
  return (
    <Modal title={L('Let an AI assistant do the work', '让 AI 助手来做')} onClose={onClose} width={640}>
      <p>{L('Glitchsmith has an MCP server. An assistant such as Claude can look at the game and play it, reach later parts, let the robots hunt from there, read each bug with its steps and source, repair the code and check that the bug is gone.', 'Glitchsmith 自带 MCP 服务器。Claude 等助手可以看画面、自己玩、走到更后面的关卡，再让机器人从那里继续找；也能读到每个错误的步骤和代码位置，修好后再验证一遍。')}</p>
      <h3>Claude Code</h3>
      <CopyBlock text={`claude mcp add --scope user glitchsmith -- ${[info.mcp.command, ...info.mcp.args].map(q).join(' ')}`} />
      <h3>Claude Desktop, Cursor</h3>
      <CopyBlock text={JSON.stringify({ mcpServers: { glitchsmith: { command: info.mcp.command, args: info.mcp.args } } }, null, 2)} />
      <h3>{L('Then say', '然后对它说')}</h3>
      <p className="quote">{L('“Test the game in ~/Projects/my-game with Glitchsmith. Hunt for two minutes, then repair the certain bugs and check them again.”', '“用 Glitchsmith 检查 ~/Projects/my-game 这个游戏，先找两分钟，再把确定的错误修好并重新验证。”')}</p>
      <p className="muted">{L('The assistant sends what it sees to its AI service: pictures of the game, texts, and pieces of its code.', '助手会把看到的内容发给它的 AI 服务，包括游戏截图、文字和部分代码。')}</p>
    </Modal>
  );
}

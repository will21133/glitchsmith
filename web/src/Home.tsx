import { UpdateNote } from './UpdateNote.tsx';
import { useEffect, useState } from 'react';
import { Download, FolderOpen, Languages, Plug, X } from 'lucide-react';
import { api, type Info } from './api.ts';
import { errText, getLang, L, setLang } from './i18n.ts';
import { toast, useCommand } from './ui.tsx';
import { AIDialog, Logo } from './dialogs.tsx';
import exampleEn from './images/example-en.png';
import exampleZh from './images/example-zh.png';

export function Home({ info, busy, onOpen, onKnown, onChange }: { info: Info | null; busy: boolean; onOpen: (p: string) => void; onKnown: (id: string) => void; onChange: () => void }) {
  const [place, setPlace] = useState('');
  const [ai, setAi] = useState(false);
  const [asking, setAsking] = useState(false);
  useCommand((c) => c === 'connectAI' && setAi(true));
  const loading = !!info?.download.on;
  useEffect(() => {
    if (!loading) return;
    const t = setInterval(onChange, 800);
    return () => clearInterval(t);
  }, [loading, onChange]);
  const pick = async () => {
    setAsking(true);
    try {
      const { folder } = await api.choose();
      if (folder) onOpen(folder);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setAsking(false);
    }
  };
  return (
    <div className="home">
      <header className="top">
        <Logo />
        <span className="spacer" />
        <button type="button" className="btn ghost" onClick={() => setAi(true)}>
          <Plug size={15} /> {L('Connect AI', '连接 AI')}
        </button>
        <button type="button" className="icon-btn" title="English / 中文" aria-label={L('Language', '语言')} onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh')}>
          <Languages size={16} />
        </button>
      </header>
      <main>
        <h1>{L('Let robots play your web game and find its bugs', '让机器人玩你的网页游戏，找出错误')}</h1>
        <p className="lead">{L('They press everything, go everywhere, reload in the middle and break the saved game. Every bug comes with the exact steps that bring it back.', '它们会按遍按钮、走遍画面、玩到一半刷新、弄坏存档。每个错误都附上能重现的步骤。')}</p>
        {info && !info.browser ? (
          <div className="notice">
            <p>{L('Glitchsmith needs a browser of the Chrome family, and none was found. Install Chrome or Edge, or load Google’s small test browser (about 100 MB) into Glitchsmith’s own folder.', 'Glitchsmith 需要 Chrome 类浏览器，这台电脑上没有找到。可以安装 Chrome 或 Edge，也可以下载 Google 的小型测试浏览器（约 100 MB），只放在 Glitchsmith 自己的文件夹里。')}</p>
            {info.download.error && <p className="bad">{info.download.error}</p>}
            <button type="button" className="btn primary" disabled={loading} onClick={() => void api.browser().then(onChange, (e) => toast(errText(e), 'error'))}>
              <Download size={15} /> {loading ? `${Math.round(info.download.done / 1e6)}${info.download.of ? ` / ${Math.round(info.download.of / 1e6)}` : ''} MB` : L('Load the test browser', '下载测试浏览器')}
            </button>
          </div>
        ) : (
          <>
            <form
              className="open-form"
              onSubmit={(e) => {
                e.preventDefault();
                if (place.trim()) onOpen(place.trim());
              }}
            >
              <button type="button" className="btn primary big" onClick={() => void pick()} disabled={asking || busy}>
                <FolderOpen size={16} /> {L('Choose the game’s folder', '选择游戏文件夹')}
              </button>
              <input className="input" value={place} onChange={(e) => setPlace(e.target.value)} placeholder={L('or its path, or http://localhost:5173', '或粘贴路径，或填 http://localhost:5173')} aria-label={L('Path or address', '路径或网址')} spellCheck={false} />
              {place.trim() && (
                <button type="submit" className="btn" disabled={busy}>
                  {L('Open', '打开')}
                </button>
              )}
            </form>
            <p className="muted">
              {L('Your game’s files are only read. It runs in a hidden browser without internet.', '只读取游戏文件，不会改动。游戏在隐藏的浏览器里运行，默认不联网。')}{' '}
              <button type="button" className="text-btn" onClick={() => void api.example(getLang()).then((r) => onOpen(r.place), (e) => toast(errText(e), 'error'))}>
                {L('Try a game with hidden bugs', '先用藏了错误的示例试试')}
              </button>
            </p>
          </>
        )}
        {info?.browser && !info.games.length && (
          <figure className="home-example">
            <button type="button" disabled={busy} onClick={() => void api.example(getLang()).then((r) => onOpen(r.place), (e) => toast(errText(e), 'error'))}>
              <img src={getLang() === 'zh' ? exampleZh : exampleEn} width={1200} height={750} alt="" />
              <span>{L('Example: a small game with seven hidden bugs. Click to open it and let the robots look.', '示例：一个藏了七个错误的小游戏。点图片打开，让机器人找找看。')}</span>
            </button>
          </figure>
        )}
        {!!info?.games.length && (
          <section>
            <h2>{L('Games', '玩过的游戏')}</h2>
            <ul className="recent">
              {info.games.map((g) => (
                <li key={g.id}>
                  <button type="button" onClick={() => onKnown(g.id)}>
                    <b>{g.name}</b>
                    <span>{g.place}</span>
                  </button>
                  <em>{g.open ? L(`${g.open} open`, `${g.open} 个问题`) : L('nothing open', '没有问题')}</em>
                  <button type="button" className="icon-btn" aria-label={L('Delete what is stored about it', '删除它的记录')} title={L('Delete what is stored about it', '删除它的记录')} onClick={() => confirm(L(`Delete the bugs and pictures stored about “${g.name}”? The game itself is not touched.`, `删除“${g.name}”的错误记录和截图？游戏本身不受影响。`)) && void api.forget(g.id).then(onChange, (e) => toast(errText(e), 'error'))}>
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>
      <footer className="update-foot">
        <UpdateNote app="Glitchsmith" />
      </footer>
      {ai && info && <AIDialog info={info} onClose={() => setAi(false)} />}
    </div>
  );
}

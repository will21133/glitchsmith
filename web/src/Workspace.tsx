import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, ClipboardCopy, FileDown, Languages, Play, RotateCw, Settings as Cog, Plug, Square } from 'lucide-react';
import type { Finding } from '../../core/model.ts';
import { KINDS, stepText } from '../../core/words.ts';
import { api, pictureUrl, type Info, type State } from './api.ts';
import { errText, getLang, L, setLang, tt } from './i18n.ts';
import { Segmented, toast, useCommand } from './ui.tsx';
import { AIDialog, copy, Logo, savedToast } from './dialogs.tsx';
import { Bug } from './Bug.tsx';
import { SettingsDialog } from './Settings.tsx';

const PERSONAS: Record<string, [string, string]> = { explorer: ['The explorer tries what it has not tried yet', '探索型：专试没试过的'], player: ['The player moves and fights', '玩家型：移动、战斗'], masher: ['The masher presses everything at once', '乱按型：快速连点、同时按键'], idler: ['The idler leaves the game alone for a while', '挂机型：放着不管'], breaker: ['The breaker reloads, resizes and spoils the saved game', '捣乱型：刷新、改窗口、弄坏存档'] };

export function Workspace({ state, setState, info, onClose }: { state: State; setState: (s: State) => void; info: Info; onClose: () => void }) {
  const { game, hunting } = state;
  const id = game.id;
  const [at, setAt] = useState<string | null>(null);
  const [time, setTime] = useState('60');
  const [ai, setAi] = useState(false);
  const [settings, setSettings] = useState(false);
  const [checking, setChecking] = useState<string[] | null>(null);
  const on = !!hunting?.on;
  const run = useCallback(async (f: () => Promise<State>) => {
    try {
      setState(await f());
      return true;
    } catch (e) {
      toast(errText(e), 'error');
      return false;
    }
  }, [setState]);
  // While robots play, and when an assistant works on the same game
  useEffect(() => {
    let live = true;
    const t = setInterval(() => {
      if (document.hidden && !on) return;
      api.state(id).then((s) => live && (on || s.hunting?.on || s.stamp !== state.stamp) && setState(s), () => {});
    }, on ? 700 : 2500);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [id, on, state.stamp, setState]);
  const start = () => { setAt(null); void run(() => api.hunt(id, Number(time))); };
  const retest = async (bugs?: string[]) => {
    setChecking(bugs ?? game.findings.filter((f) => f.state !== 'ignored').map((f) => f.id));
    if (await run(() => api.retest(id, bugs))) toast(L('Checked again.', '已重新检查。'));
    setChecking(null);
  };
  const repair = async (bugs?: string[]) => {
    try {
      const { text } = await api.repair(id, getLang(), bugs);
      if (text) await copy(text);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
  const report = () => void api.report(id, getLang()).then(savedToast, (e) => toast(errText(e), 'error'));
  useCommand((c) => {
    if (c === 'connectAI') setAi(true);
    if (c === 'hunt' && !on) start();
    if (c === 'report') report();
  });
  const open = game.findings.filter((f) => f.state === 'open' || f.state === 'other-way');
  const groups: [string, Finding[]][] = [
    [L('Certain', '确定的错误'), open.filter((f) => f.level === 'sure' && !f.damaged)],
    [L('Only with a damaged saved game', '存档损坏时才有'), open.filter((f) => f.damaged)],
    [L('To be judged', '需要你判断'), open.filter((f) => f.level === 'maybe' && !f.damaged)],
    [L('No longer happens', '不再出现'), game.findings.filter((f) => f.state === 'gone')],
    [L('Intended', '不算问题'), game.findings.filter((f) => f.state === 'ignored')],
  ];
  const bug = game.findings.find((f) => f.id === at);
  const played = Math.round(game.hunts.reduce((n, h) => n + h.played, 0) / 60);
  const st = hunting?.status;
  return (
    <div className="ws">
      <header className="top">
        <button type="button" className="icon-btn" onClick={onClose} title={L('All games', '所有游戏')} aria-label={L('All games', '所有游戏')}>
          <ArrowLeft size={16} />
        </button>
        <Logo small />
        <b className="game-name" title={game.place}>{game.name}</b>
        <span className="spacer" />
        {!!open.length && (
          <button type="button" className="btn" onClick={() => void repair()} title={L('Copies all open bugs with steps and source, for an assistant that repairs the code', '复制全部问题的步骤和代码位置，发给帮你改代码的 AI')}>
            <ClipboardCopy size={15} /> <span className="wide">{L('Copy for an AI to repair', '复制给 AI 去修')}</span>
          </button>
        )}
        {!!game.findings.length && (
          <button type="button" className="btn ghost" onClick={report}>
            <FileDown size={15} /> <span className="wide">{L('Report', '保存报告')}</span>
          </button>
        )}
        <button type="button" className="btn ghost" onClick={() => setAi(true)}>
          <Plug size={15} /> <span className="wide">{L('Connect AI', '连接 AI')}</span>
        </button>
        <button type="button" className="icon-btn" title={L('Settings', '设置')} aria-label={L('Settings', '设置')} onClick={() => setSettings(true)}>
          <Cog size={16} />
        </button>
        <button type="button" className="icon-btn" title="English / 中文" aria-label={L('Language', '语言')} onClick={() => setLang(getLang() === 'zh' ? 'en' : 'zh')}>
          <Languages size={16} />
        </button>
      </header>
      <div className="split">
        <aside className="side">
          <div className="hunt">
            {on ? (
              <>
                <p className="phase" role="status">{!st || st.phase === 'start' ? L('Opening the game…', '正在打开游戏……') : st.phase === 'check' ? L('Repeating what was found and leaving out needless steps…', '正在重做找到的错误，并删掉多余步骤……') : L('Robots are playing…', '机器人正在玩……')}</p>
                {st?.phase === 'check' ? <progress /> : <progress max={hunting!.limit} value={st?.seconds ?? 0} />}
                <p className="muted">{L(`${Math.round((st?.played ?? 0) / 6) / 10} min of game time · ${game.screens.length} screens`, `玩了 ${Math.round((st?.played ?? 0) / 6) / 10} 分钟游戏时间 · ${game.screens.length} 个画面`)}</p>
                <button type="button" className="btn" onClick={() => void run(() => api.stop(id))}>
                  <Square size={13} /> {L('Stop', '停止')}
                </button>
              </>
            ) : (
              <>
                <Segmented value={time} options={[{ value: '60', label: L('1 min', '1 分钟') }, { value: '300', label: L('5 min', '5 分钟') }, { value: '1800', label: L('30 min', '30 分钟') }]} onChange={setTime} />
                <button type="button" className="btn primary big" onClick={start} disabled={!!checking}>
                  <Play size={15} /> {game.hunts.length ? L('Hunt again', '再找一次') : L('Hunt for bugs', '开始找错')}
                </button>
                {!!game.findings.some((f) => f.state !== 'ignored') && (
                  <button type="button" className="btn" onClick={() => void retest()} disabled={!!checking}>
                    <RotateCw size={14} className={checking ? 'spin' : ''} /> {checking ? L('Checking…', '正在检查……') : L('Check the known bugs again', '重新检查已知错误')}
                  </button>
                )}
              </>
            )}
            {hunting?.error && <p className="bad">{getLang() === 'zh' ? (hunting.error.zh ?? hunting.error.en) : hunting.error.en}</p>}
          </div>
          <button type="button" className={`overview${at ? '' : ' on'}`} onClick={() => setAt(null)}>
            {on ? L('Watch the game', '看它玩') : L('Where the robots have been', '机器人去过哪里')}
            <em>{game.screens.length}</em>
          </button>
          {groups.map(([name, l]) => !!l.length && (
            <section key={name}>
              <h3>{name} <em>{l.length}</em></h3>
              {l.map((f) => (
                <button type="button" key={f.id} className={`bug ${f.state} ${f.level}${at === f.id ? ' on' : ''}`} onClick={() => setAt(f.id)}>
                  <b>{tt(KINDS[f.kind].name)}</b>
                  <span>{['stuck', 'blank', 'stopped', 'freeze'].includes(f.kind) ? (f.source ? `${f.source.file}:${f.source.line}` : f.trace.actions.length ? stepText(f.trace.actions[f.trace.actions.length - 1], getLang()) : '') : f.message}</span>
                </button>
              ))}
            </section>
          ))}
          {!open.length && !on && !!game.hunts.length && <p className="fine"><Check size={15} /> {L('Nothing open.', '目前没有问题。')}</p>}
        </aside>
        <main className="main">
          {bug ? (
            <Bug key={bug.id} state={state} f={bug} run={run} checking={!!checking?.includes(bug.id)} busy={on || !!checking} retest={() => void retest([bug.id])} repair={() => void repair([bug.id])} onGone={() => setAt(null)} />
          ) : (
            <>
              {on && (
                <figure className="live">
                  {hunting!.frame > 0 ? <img src={`/api/live?id=${id}&n=${hunting!.frame}`} alt={L('What the first robot sees', '第一个机器人看到的画面')} /> : <div className="waiting" />}
                  <figcaption>{st?.phase === 'check' ? '' : hunting!.persona ? L(...PERSONAS[hunting!.persona]) : ''}{hunting!.doing && st?.phase !== 'check' ? ` · ${stepText(hunting!.doing, getLang())}` : ''}</figcaption>
                </figure>
              )}
              {!on && !game.hunts.length && !game.screens.length && (
                <div className="empty">
                  <p>{L('Robots of five characters will play the game, several at the same time and faster than real time. You can watch.', '五种性格的机器人会同时去玩，速度比真人快。你可以在旁边看。')}</p>
                </div>
              )}
              {!!game.hunts.length && !on && <p className="summary">{L(`About ${played} min of game time played so far. The screens below were reached; others were not checked, and finding nothing does not prove that nothing is there.`, `到目前为止玩了约 ${played} 分钟游戏时间。下面这些画面去过，其他的没有检查；没找到也不等于没有。`)}</p>}
              {!!hunting?.problems.length && !on && <p className="warn">{L('These rules could not be checked: ', '这些规则没法检查：')}{hunting.problems.map((p) => `${p.name} (${p.problem})`).join('; ')}</p>}
              {!!game.outside.length && !game.network && !on && (
                <p className="warn">
                  {L(`The game wanted to load things from the internet, which was not allowed: ${game.outside.slice(0, 3).join(', ')}. If something is missing because of that, allow it in the settings.`, `游戏想从外网加载内容，被拦下了：${game.outside.slice(0, 3).join('、')}。如果画面因此不完整，可以在设置里允许联网。`)}
                </p>
              )}
              <div className="screens">
                {game.screens.map((s) => (
                  <figure key={s.id}>
                    <img src={pictureUrl(id, s.id)} alt={s.name} loading="lazy" />
                  </figure>
                ))}
              </div>
            </>
          )}
        </main>
      </div>
      {ai && <AIDialog info={info} onClose={() => setAi(false)} />}
      {settings && <SettingsDialog state={state} run={run} onClose={() => setSettings(false)} />}
    </div>
  );
}

import { useState } from 'react';
import { ClipboardCopy, EyeOff, Film, RotateCw, Trash2 } from 'lucide-react';
import type { Finding } from '../../core/model.ts';
import { headline, KINDS, LEVELS, STATES, stepText, sure } from '../../core/words.ts';
import { api, pictureUrl, type State } from './api.ts';
import { errText, getLang, L, tt } from './i18n.ts';
import { toast } from './ui.tsx';

export function Bug({ state, f, run, retest, repair, checking, busy, onGone }: { state: State; f: Finding; run: (f: () => Promise<State>) => Promise<boolean>; retest: () => void; repair: () => void; checking: boolean; busy: boolean; onGone: () => void }) {
  const id = state.game.id;
  const lang = getLang();
  /** Number of the step whose picture is shown; the pictures are made when asked for */
  const [film, setFilm] = useState<{ v: number; steps: number } | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [making, setMaking] = useState(false);
  const [broken, setBroken] = useState(false);
  const [all, setAll] = useState(false);
  const [note, setNote] = useState(f.note ?? '');
  const acts = f.trace.actions;
  const make = async () => {
    setMaking(true);
    try {
      const r = await api.film(id, f.id);
      setBroken(false);
      setFilm({ v: Date.now(), steps: r.steps });
      setStep(acts.length ? 0 : null);
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setMaking(false);
    }
  };
  const a = step !== null ? acts[step] : undefined;
  // The window may have been resized on the way
  const [w, h] = acts.slice(0, step ?? 0).reduce<[number, number]>((s, x) => (x.k === 'resize' ? [x.w, x.h] : s), f.trace.size);
  const mark = a && 'x' in a ? { left: `${(a.x / w) * 100}%`, top: `${(a.y / h) * 100}%` } : null;
  // For a click the picture before it is of use, for everything else the one after it
  const shown = film && step !== null ? `${f.id}-${Math.min(film.steps, mark ? step : step + 1)}` : f.id;
  return (
    <article className="detail">
      <h1>{headline(f, lang)}</h1>
      <p className="tags">
        <span className={`tag ${f.state === 'open' ? f.level : f.state}`}>{f.state === 'open' ? tt(LEVELS[f.level]) : tt(STATES[f.state])}</span>
        <span>{sure(f, lang)}</span>
        {f.checkedAt && <span>{L('checked', '检查于')} {new Date(f.checkedAt).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-GB')}</span>}
      </p>
      <p className="what">{tt(KINDS[f.kind].what)}{f.dead ? L(' Afterwards the game no longer moves.', ' 出错之后游戏不再动了。') : ''}</p>
      <div className="row-start">
        <button type="button" className="btn primary" onClick={repair}>
          <ClipboardCopy size={14} /> {L('Copy for an AI to repair', '复制给 AI 去修')}
        </button>
        <button type="button" className="btn" onClick={retest} disabled={busy}>
          <RotateCw size={14} className={checking ? 'spin' : ''} /> {L('Does it still happen?', '还会出现吗？')}
        </button>
        <button type="button" className="btn" onClick={() => void run(() => api.mark(id, f.id, { state: f.state === 'ignored' ? 'open' : 'ignored' }))}>
          <EyeOff size={14} /> {f.state === 'ignored' ? L('It is a bug after all', '还是算问题') : L('This is intended', '不算问题')}
        </button>
        <button type="button" className="icon-btn" title={L('Delete', '删除')} aria-label={L('Delete', '删除')} onClick={() => void run(() => api.remove(id, f.id)).then((ok) => ok && onGone())}>
          <Trash2 size={15} />
        </button>
      </div>
      <div className="way">
        <section>
          <h2>{L('Steps', '重现步骤')}</h2>
          {!f.replays.tried && acts.length > 10 && !all ? (
            <p className="muted">{L(`${acts.length} steps so far. They are repeated and shortened after the hunt.`, `目前有 ${acts.length} 步，找完后会重做一遍并删掉多余的。`)} <button type="button" className="text-btn" onClick={() => setAll(true)}>{L('Show them', '先看看')}</button></p>
          ) : acts.length ? (
            <ol>
              {acts.map((x, i) => (
                <li key={i}>
                  {film ? (
                    <button type="button" className={step === i ? 'on' : ''} onClick={() => setStep(i)}>
                      {stepText(x, lang)}
                    </button>
                  ) : (
                    stepText(x, lang)
                  )}
                </li>
              ))}
            </ol>
          ) : (
            <p>{L('Open the game. That is all.', '打开游戏就会出现。')}</p>
          )}
          {!f.minimal && acts.length > 3 && f.replays.hit > 0 && <p className="muted">{L('Some of these steps may not be needed.', '其中有些步骤可能是多余的。')}</p>}
          {!!acts.length && !film && (all || f.replays.tried > 0) && (
            <button type="button" className="btn" onClick={() => void make()} disabled={making || busy}>
              <Film size={14} /> {making ? L('Playing the steps…', '正在重演……') : L('Show a picture for each step', '每一步都给我看截图')}
            </button>
          )}
        </section>
        {!broken && (
          <figure className="shot">
            <img src={pictureUrl(id, shown, film?.v ?? f.checkedAt ?? f.foundAt)} alt="" onError={() => setBroken(!film)} />
            {film && mark && <i style={mark} />}
          </figure>
        )}
      </div>
      {f.source && (
        <section>
          <h2>{L('Place in the code', '代码位置')}</h2>
          <p className="muted">{f.source.file}:{f.source.line}</p>
          <pre className="codebox">
            {f.source.lines.map((x, i) => (
              <span key={i} className={f.source!.first + i === f.source!.line ? 'here' : ''}>
                <i>{f.source!.first + i}</i>
                {x || ' '}
                {'\n'}
              </span>
            ))}
          </pre>
        </section>
      )}
      {f.stack && (
        <details>
          <summary>{L('Call stack', '调用过程')}</summary>
          <pre className="codebox">{f.stack.replace(/https?:\/\/127\.0\.0\.1:\d+/g, '')}</pre>
        </details>
      )}
      <label className="field">
        <span>{L('Note', '备注')}</span>
        <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (f.note ?? '') && void run(() => api.mark(id, f.id, { note }))} />
      </label>
    </article>
  );
}

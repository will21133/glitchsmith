import { useCallback, useEffect, useState } from 'react';
import { api, type Info, type State } from './api.ts';
import { errText, getLang, useLang } from './i18n.ts';
import { toast, Toasts } from './ui.tsx';
import { Home } from './Home.tsx';
import { Workspace } from './Workspace.tsx';

export function App() {
  useLang();
  const [info, setInfo] = useState<Info | null>(null);
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.info().then(setInfo, (e) => toast(errText(e), 'error')), []);
  const show = useCallback((s: State) => {
    location.hash = `#/game/${s.game.id}`;
    setState(s);
  }, []);
  const open = useCallback(async (place: string) => {
    setBusy(true);
    try {
      show(await api.open(place));
    } catch (e) {
      toast(errText(e), 'error');
    } finally {
      setBusy(false);
    }
  }, [show]);
  const close = useCallback(() => {
    location.hash = '';
    setState(null);
    void load();
  }, [load]);
  useEffect(() => {
    void load();
    const id = location.hash.match(/^#\/game\/([0-9a-f]{12})$/)?.[1];
    if (id) api.state(id).then(setState, () => (location.hash = ''));
    if (new URLSearchParams(location.search).get('selftest') === '1') void selftest();
  }, [load]);
  useEffect(() => {
    (window as any).__glitchsmith = { command: (c: string) => (c === 'home' ? close() : window.dispatchEvent(new CustomEvent('command', { detail: c }))) };
  }, [close]);
  return (
    <>
      {state && info ? <Workspace key={state.game.id} state={state} setState={setState} info={info} onClose={close} /> : <Home info={info} busy={busy} onOpen={open} onKnown={(id) => void api.state(id).then(show, (e) => toast(errText(e), 'error'))} onChange={load} />}
      <Toasts />
    </>
  );
}
/** Check of an installed app: the example game, a short hunt, a bug that comes back */
async function selftest() {
  try {
    const { place } = await api.example(getLang());
    const s = await api.open(place);
    // Long enough for a slow computer without a graphics card
    await api.hunt(s.game.id, 25);
    // The service writes down the result
    await api.selftest({ id: s.game.id, lang: 'en' });
  } catch (e) {
    await api.selftest({ step: 'error', ok: false, error: String((e as Error)?.message ?? e) }).catch(() => {});
  }
}

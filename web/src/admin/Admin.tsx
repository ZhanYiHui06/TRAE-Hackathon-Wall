import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, session } from '../api';
import { errStatus, errText, useLang } from '../i18n';
import { throttle, useSSE } from '../sse';
import type { AdminOverview, ScreenMode } from '../types';
import { Loading, TopBar, toast } from '../components/ui';
import { useA } from './copy';
import { CriteriaTab, DangerTab, JudgesTab, KeywordsTab, PeopleTab, ResultsTab } from './tabs';
import { InterpretTab } from './InterpretTab';
import { Num } from '../components/motion';
import './admin.css';

const TABS = ['overview', 'keywords', 'people', 'judges', 'criteria', 'results', 'interpret', 'danger'] as const;
type Tab = (typeof TABS)[number];
const TAB_KEY = { overview: 'tabOverview', keywords: 'tabKeywords', people: 'tabPeople', judges: 'tabJudges', criteria: 'tabCriteria', results: 'tabResults', interpret: 'tabInterpret', danger: 'tabDanger' } as const;
const SWITCHES: ('checkinOpen' | 'teamingOpen' | 'drawOpen' | 'submissionOpen')[] = ['checkinOpen', 'teamingOpen', 'drawOpen', 'submissionOpen'];

export type AdminCtx = {
  ov: AdminOverview;
  reload: () => void;
  /** run an admin call with error toast + reload; resolves true on success */
  run: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean>;
};

export default function Admin() {
  const t = useA();
  const { lang } = useLang();
  const [authed, setAuthed] = useState(() => !!session.admin());
  const [ov, setOv] = useState<AdminOverview | null>(null);
  const [tab, setTab] = useState<Tab>(() => {
    const h = location.hash.slice(1) as Tab;
    return TABS.includes(h) ? h : 'overview';
  });
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [errSeq, setErrSeq] = useState(0);

  const logout = useCallback(() => { session.clearAdmin(); setAuthed(false); setOv(null); }, []);
  const reload = useCallback(() => {
    if (!session.admin()) return;
    api.admin.overview().then(setOv).catch((e) => { if (errStatus(e) === 401) logout(); });
  }, [logout]);
  const soon = useMemo(() => throttle(reload, 1200), [reload]);
  useEffect(() => { if (authed) reload(); }, [authed, reload]);
  useSSE({ participants: soon, teams: soon, draw: soon, redraw: soon, submission: soon, settings: soon, reset: soon, reconnect: reload }, authed);

  const run = useCallback<AdminCtx['run']>(async (fn, ok) => {
    try {
      await fn();
      if (ok) toast(ok, 'ok');
      reload();
      return true;
    } catch (e) {
      if (errStatus(e) === 401) logout();
      toast(errText(e, lang), 'error');
      return false;
    }
  }, [lang, logout, reload]);

  const login = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const r = await api.admin.login(pw);
      session.setAdmin(r.token);
      setPw('');
      setAuthed(true);
    } catch (e2) {
      setErr(errText(e2, lang));
      setErrSeq((n) => n + 1);
    } finally {
      setBusy(false);
    }
  };

  if (!authed) {
    return (
      <div className="page">
        <TopBar to="/admin" />
        <main className="wrap" style={{ maxWidth: 400, paddingTop: 60 }}>
          <h1 className="h-xl" style={{ marginBottom: 20 }}>{t('title')}</h1>
          <form onSubmit={login}>
            <div className="field">
              <label htmlFor="ad-pw">{t('password')}</label>
              <input id="ad-pw" className="input" type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} />
            </div>
            {err && <p key={errSeq} className="notice notice-danger shake" style={{ marginBottom: 16 }}>{err}</p>}
            <button className="btn btn-primary btn-block" disabled={!pw || busy}>{t('login')}</button>
          </form>
        </main>
      </div>
    );
  }

  const ctx: AdminCtx | null = ov ? { ov, reload, run } : null;
  const go = (x: Tab) => { setTab(x); history.replaceState(null, '', `#${x}`); };

  return (
    <div className="page ad">
      <TopBar to="/admin">
        <button type="button" className="btn btn-sm btn-ghost" onClick={logout}>{t('logout')}</button>
      </TopBar>
      <nav className="ad-tabs" role="tablist">
        {TABS.map((x) => (
          <button type="button" role="tab" key={x} aria-selected={tab === x} data-danger={x === 'danger'} onClick={() => go(x)}>{t(TAB_KEY[x])}</button>
        ))}
      </nav>
      <main className="ad-main">
        {!ctx ? <Loading /> : tab === 'overview' ? <OverviewTab {...ctx} />
          : tab === 'keywords' ? <KeywordsTab {...ctx} />
          : tab === 'people' ? <PeopleTab {...ctx} />
          : tab === 'judges' ? <JudgesTab {...ctx} />
          : tab === 'criteria' ? <CriteriaTab {...ctx} />
          : tab === 'results' ? <ResultsTab {...ctx} />
          : tab === 'interpret' ? <InterpretTab />
          : <DangerTab {...ctx} />}
      </main>
    </div>
  );
}

function OverviewTab({ ov, run }: AdminCtx) {
  const t = useA();
  const { lang } = useLang();
  const c = ov.counts;
  const exportCsv = (type: 'participants' | 'teams' | 'results') =>
    api.admin.exportCsv(type).catch((e) => toast(errText(e, lang), 'error'));
  const screenMode: ScreenMode = ov.settings.screenMode === 'build' ? 'build' : ov.settings.screenMode === 'showcase' ? 'showcase' : 'checkin';
  return (
    <>
      <div className="ad-stats stagger">
        {([['participants', c.participants], ['teams', c.teams], ['drawn', c.drawn], ['submitted', c.submitted]] as const).map(([k, v]) => (
          <div className="ad-stat" key={k}><b className="num"><Num value={v} /></b><span>{t(k)}</span></div>
        ))}
      </div>

      <section className="ad-sec">
        <h2>{t('screenModeTitle')}</h2>
        <p className="ad-lead">{t('screenModeLead')}</p>
        <div className="ad-stage-grid">
          <button
            type="button"
            className="ad-stage-card"
            data-on={screenMode === 'checkin'}
            onClick={() => screenMode !== 'checkin' && run(() => api.admin.settings({ screenMode: 'checkin' }), t('saved'))}
          >
            <div className="ad-stage-head">
              <strong>{t('screenModeCheckin')}</strong>
              {screenMode === 'checkin' && <span className="chip chip-ok">{t('active')}</span>}
            </div>
            <p>{t('screenModeCheckinD')}</p>
          </button>
          <button
            type="button"
            className="ad-stage-card"
            data-on={screenMode === 'build'}
            onClick={() => screenMode !== 'build' && run(() => api.admin.settings({ screenMode: 'build' }), t('saved'))}
          >
            <div className="ad-stage-head">
              <strong>{t('screenModeBuild')}</strong>
              {screenMode === 'build' && <span className="chip chip-ok">{t('active')}</span>}
            </div>
            <p>{t('screenModeBuildD')}</p>
          </button>
          <button
            type="button"
            className="ad-stage-card"
            data-on={screenMode === 'showcase'}
            onClick={() => screenMode !== 'showcase' && run(() => api.admin.settings({ screenMode: 'showcase' }), t('saved'))}
          >
            <div className="ad-stage-head">
              <strong>{t('screenModeShowcase')}</strong>
              {screenMode === 'showcase' && <span className="chip chip-ok">{t('active')}</span>}
            </div>
            <p>{t('screenModeShowcaseD')}</p>
          </button>
        </div>
      </section>

      <section className="ad-sec">
        <h2>{t('phases')}</h2>
        <p className="ad-lead">{t('phasesLead')}</p>
        <div className="ad-switches">
          {SWITCHES.map((k) => {
            const on = ov.settings[k];
            return (
              <button type="button" className="ad-switch" role="switch" aria-checked={on} key={k}
                onClick={() => run(() => api.admin.settings({ [k]: !on }))}>
                <span className="ad-switch-txt"><strong>{t(k)}</strong><span>{t(`${k}D`)}</span></span>
                <span className="ad-toggle" data-on={on}><i /></span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="ad-sec">
        <h2>{t('screens')}</h2>
        <p className="ad-lead">{t('screensLead')}</p>
        <div className="ad-row">
          <a className="btn" href="/screen/universe" target="_blank" rel="noreferrer">{t('scrUniverse')} ↗</a>
          <a className="btn" href="/screen/draw" target="_blank" rel="noreferrer">{t('scrDraw')} ↗</a>
          <a className="btn" href="/screen/showcase" target="_blank" rel="noreferrer">{t('scrShowcase')} ↗</a>
        </div>
      </section>

      <section className="ad-sec">
        <h2>{t('exports')}</h2>
        <div className="ad-row">
          <button type="button" className="btn" onClick={() => exportCsv('participants')}>{t('exParticipants')}</button>
          <button type="button" className="btn" onClick={() => exportCsv('teams')}>{t('exTeams')}</button>
          <button type="button" className="btn" onClick={() => exportCsv('results')}>{t('exResults')}</button>
        </div>
      </section>
    </>
  );
}

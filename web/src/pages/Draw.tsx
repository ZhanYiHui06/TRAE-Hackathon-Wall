import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { createT, errCode, errText, useLang, useT } from '../i18n';
import { useMeLive } from '../live';
import type { DrawResult, KeywordPool } from '../types';
import { Icon, Loading, TopBar, toast } from '../components/ui';
import { Ceremony } from '../draw/Ceremony';
import './draw.css';

const useL = createT({
  zh: {
    eyebrow: '抽题',
    title: '三枚关键词，一道题',
    lead: '场景、动作、脑洞各抽一枚，组合起来就是你们今天要做的产品。',
    noTeam: '抽题以队伍为单位。先回到宇宙创建队伍或接受邀请。',
    toUniverse: '回到选手宇宙',
    closed: '抽题尚未开放，请留意主持人的口令。',
    go: '抽取我们的题目',
    going: '星环转动中…',
    once: '每支队伍只有一次机会，按下即定。',
    waitCaptain: '等待队长 {name} 按下按钮，结果会同步出现在这里。',
    yours: '你们的题目',
    doneLead: '把三枚关键词都用上，做一个今天就能演示的产品。',
    replay: '重播',
    toSubmit: '去提交作品',
    submitLater: '作品提交开放后，可从这里或宇宙页进入。',
    team: '队伍',
  },
  en: {
    eyebrow: 'The draw',
    title: 'Three keywords, one brief',
    lead: 'One scene, one action, one twist — together they are the product you build today.',
    noTeam: 'The draw is per team. Head back to the universe to create a team or accept an invite.',
    toUniverse: 'Back to the universe',
    closed: 'The draw is not open yet — wait for the host’s cue.',
    go: 'Draw our topic',
    going: 'The rings are turning…',
    once: 'One draw per team. Once pressed, it is final.',
    waitCaptain: 'Waiting for captain {name} to press the button — the result will appear here too.',
    yours: 'Your topic',
    doneLead: 'Use all three keywords and build something you can demo today.',
    replay: 'Replay',
    toSubmit: 'Submit your work',
    submitLater: 'When submissions open, come back here or use the universe page.',
    team: 'Team',
  },
});

export default function Draw() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const { me, settings, refresh } = useMeLive();
  const [pool, setPool] = useState<KeywordPool | null>(null);
  const [shown, setShown] = useState<{ result: DrawResult; instant: boolean; key: number } | null>(null);
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState(false);
  const first = useRef(true);

  useEffect(() => { api.keywords().then(setPool).catch(() => {}); }, []);

  // Sync with the team's keywords: instant on first load, played when they appear live, cleared on redraw.
  const kw = me?.team?.keywords ?? null;
  useEffect(() => {
    if (!me) return;
    const wasFirst = first.current;
    first.current = false;
    setShown((cur) => {
      if (!kw) return null;
      if (cur && cur.result.drawnAt === kw.drawnAt) return cur;
      return { result: kw, instant: wasFirst, key: kw.drawnAt };
    });
    if (!kw) setFinished(false);
    else if (wasFirst) setFinished(true);
  }, [me, kw]);

  const press = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await api.draw();
      setFinished(false);
      setShown({ result, instant: false, key: result.drawnAt });
      refresh();
    } catch (e) {
      toast(errText(e, lang), 'error');
      if (errCode(e) === 'ALREADY_DRAWN') refresh();
    } finally {
      setBusy(false);
    }
  };

  if (!me) return <div className="page"><TopBar to="/universe" /><Loading /></div>;
  const team = me.team;
  const isCaptain = team?.captainId === me.participant.id;
  const captain = team?.members.find((m) => m.isCaptain);

  return (
    <div className="page dr">
      <TopBar to="/universe">
        <Link to="/universe" className="icon-btn" aria-label={tc('nav.universe')} title={tc('nav.universe')}><Icon name="back" size={18} /></Link>
      </TopBar>
      <main className="wrap dr-wrap">
        <div className="dr-head">
          <div className="eyebrow">{t('eyebrow')}</div>
          <h1 className="h-lg">{finished ? t('yours') : t('title')}</h1>
          {team && <p className="dr-team">{team.name}<span> · {team.members.map((m) => m.name).join(' & ')}</span></p>}
        </div>

        {!team ? (
          <div className="card dr-empty">
            <p className="lead">{t('noTeam')}</p>
            <Link to="/universe" className="btn btn-primary btn-block">{t('toUniverse')}</Link>
          </div>
        ) : (
          <>
            <Ceremony key={shown?.key ?? 'idle'} pool={pool} result={shown?.result ?? null} instant={shown?.instant}
              onDone={() => setFinished(true)} />

            <div className="dr-actions">
              {!shown && !settings?.drawOpen && <p className="notice notice-warm">{t('closed')}</p>}
              {!shown && settings?.drawOpen && isCaptain && (
                <>
                  <button type="button" className="btn btn-warm btn-lg btn-block dr-go" onClick={press} disabled={busy}>
                    {busy ? <span className="spinner" /> : <><Icon name="star" size={20} />{t('go')}</>}
                  </button>
                  <p className="dr-hint">{t('once')}</p>
                </>
              )}
              {!shown && settings?.drawOpen && !isCaptain && (
                <p className="notice">{t('waitCaptain', { name: captain?.name ?? '' })}</p>
              )}
              {!shown && !settings?.drawOpen && <p className="dr-hint">{t('lead')}</p>}
              {shown && !finished && <p className="dr-hint dr-going">{t('going')}</p>}
              {shown && finished && (
                <div className="dr-done">
                  <p className="lead">{t('doneLead')}</p>
                  <div className="dr-done-row">
                    <button type="button" className="btn" onClick={() => { setFinished(false); setShown({ result: shown.result, instant: false, key: Date.now() }); }}>
                      <Icon name="replay" size={17} />{t('replay')}
                    </button>
                    {settings?.submissionOpen
                      ? <Link to="/submit" className="btn btn-primary" style={{ flex: 1 }}>{t('toSubmit')}<Icon name="arrow" size={17} /></Link>
                      : <Link to="/universe" className="btn btn-primary" style={{ flex: 1 }}>{t('toUniverse')}</Link>}
                  </div>
                  {!settings?.submissionOpen && <p className="dr-hint">{t('submitLater')}</p>}
                </div>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

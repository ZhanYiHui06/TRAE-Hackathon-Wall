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
    eyebrow: 'TOPIC DRAW',
    title: '三枚关键词，一道命题',
    lead: '主题领域、产品玩法、风格加分三轨同步解锁，组合即为你们今天的产品挑战。',
    noTeam: '抽题以队伍为单位。请先回到选手大厅创建队伍或接受邀请。',
    toUniverse: '返回选手大厅',
    closed: '抽题尚未开放，请留意主持人的现场口令。',
    go: '启动抽题机',
    going: '三轨高速锁定中…',
    once: '每支队伍仅有一次机会，按下即刻锁定且同步大屏。',
    waitCaptain: '等待队长 {name} 启动抽题机，结果将实时同步到这里。',
    yours: '你们的专属命题',
    doneLead: '把三枚关键词融进一个今天就能现场演示的产品。',
    replay: '重播动画',
    toSubmit: '前往提交作品',
    submitLater: '作品提交开放后，可从这里或大厅底部直接进入。',
    team: '队伍',
  },
  en: {
    eyebrow: 'TOPIC DRAW',
    title: 'Three keywords, one brief',
    lead: 'Domain, mechanic, and style lock in across three reels to forge today’s build prompt.',
    noTeam: 'The draw is per team. Head back to the hub to form a team or accept an invite.',
    toUniverse: 'Back to builder hub',
    closed: 'The draw is not open yet — wait for the host’s cue.',
    go: 'Launch topic draw',
    going: 'Locking reels…',
    once: 'One draw per team. Final on press and broadcast live to the big screen.',
    waitCaptain: 'Waiting for captain {name} to launch — results sync here live.',
    yours: 'Your team brief',
    doneLead: 'Weave all three keywords into something you can demo live today.',
    replay: 'Replay',
    toSubmit: 'Submit project',
    submitLater: 'When submissions open, enter here or from the bottom bar.',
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
          <h1 className="h-xl">{finished ? t('yours') : t('title')}</h1>
          {team ? (
            <div className="dr-team-pill">
              <strong>{team.name}</strong>
              <span>{team.members.map((m) => m.name).join(' · ')}</span>
            </div>
          ) : (
            <p className="lead">{t('lead')}</p>
          )}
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
                  <button type="button" className="btn btn-primary btn-lg btn-block dr-go" onClick={press} disabled={busy}>
                    {busy ? <span className="spinner" /> : <><Icon name="zap" size={19} />{t('go')}</>}
                  </button>
                  <p className="dr-hint">{t('once')}</p>
                </>
              )}
              {!shown && settings?.drawOpen && !isCaptain && (
                <p className="notice">{t('waitCaptain', { name: captain?.name ?? '' })}</p>
              )}
              {!shown && !settings?.drawOpen && <p className="dr-hint">{t('lead')}</p>}
              {shown && !finished && <p className="dr-hint dr-going mono">{t('going')}</p>}
              {shown && finished && (
                <div className="dr-done">
                  <p className="lead">{t('doneLead')}</p>
                  <div className="dr-done-row">
                    <button type="button" className="btn" onClick={() => { setFinished(false); setShown({ result: shown.result, instant: false, key: Date.now() }); }}>
                      <Icon name="replay" size={16} />{t('replay')}
                    </button>
                    {settings?.submissionOpen
                      ? <Link to="/submit" className="btn btn-primary" style={{ flex: 1 }}>{t('toSubmit')}<Icon name="arrow" size={16} /></Link>
                      : <Link to="/universe" className="btn btn-white" style={{ flex: 1 }}>{t('toUniverse')}</Link>}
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { createT, errCode, errText, kwText, useLang } from '../i18n';
import { useSSE } from '../sse';
import type { Criterion, JudgeMe, JudgeTeam } from '../types';
import { Icon, Loading, TopBar, toast } from '../components/ui';
import { Num } from '../components/motion';
import './judge.css';

const useL = createT({
  zh: {
    eyebrow: '路演决赛评分',
    screenEyebrow: '初筛 · 选拔十强',
    hello: '{name}，您好',
    lead: '逐队打分，随时可以回来修改。您只会看到自己的评分。',
    screenLead: '快速浏览作品大卡片，三选一标记即可自动保存并切到下一支。',
    keys: '切换队伍',
    progress: '已评 {done} / {all}',
    screenProgress: '已筛 {done} / {all}',
    scored: '已评', unscored: '待评', draft: '未保存',
    noWork: '尚未提交作品', noTopic: '尚未抽题',
    invalidTitle: '链接无效',
    invalid: '这个评委链接无效或已被作废，请联系现场工作人员重新获取。',
    back: '全部队伍',
    demo: '打开演示',
    topic: '题目',
    criteria: '评分',
    comment: '评语（选填）', commentPh: '给团队或组委会的一句话',
    total: '加权总分',
    weight: '权重 {w}%',
    save: '保存评分', saveNext: '保存，下一支', saved: '已保存 · {total} 分',
    touchAll: '还有 {n} 项未打分',
    notSet: '—',
    pick: '从左侧选择一支队伍开始评分',
    allDone: '全部评完，辛苦了。',
    empty: '还没有已提交的作品可供评审。',
    // screening (1-5 quick rating)
    modeDeck: '单卡速刷',
    modeGrid: '全部总览',
    scoreBadge: '{n} 分',
    avgMine: '我的均分 {n}',
    fiveCount: '满分 {n}',
    filterAll: '全部',
    filterPending: '待初筛',
    filterHigh: '4–5 分',
    filterMid: '3 分',
    filterLow: '1–2 分',
    sortDefault: '提交顺序',
    sortScore: '按打分排序',
    prevCard: '上一支',
    nextCard: '下一支',
    screenKeys: '快捷键：按数字键 1–5 瞬间打分并切下一支 · ←/→ 切卡',
    screenDoneTitle: '初筛全部完成！',
    screenDoneSub: '辛苦评委老师，您的 1–5 分初筛评分已实时同步至后台汇总平均分。随时可以进入总览核对或微调。',
    viewGrid: '进入总览核对 / 修改',
    reviewAgain: '从第一支再看一遍',
    openCard: '大图查看',
    finalistsBadge: '入围路演 · {n} 支队伍',
    noDesc: '该队伍未填写作品简介。',
    lblTeam: '队伍',
    lblMembers: '队员',
    lblKeywords: '关键词',
    lblDesc: '项目介绍',
    lblDemo: '演示链接',
    noDemo: '未提供演示链接',
    catScene: '主题',
    catAction: '玩法',
    catTwist: '风格',
    finalsListTitle: '项目列表（按初筛评分排序）',
    scoreBoard: '打分板',
    scrBadge: '初筛 {n}',
  },
  en: {
    eyebrow: 'Finals Scoring',
    screenEyebrow: 'Screening · Top 10',
    hello: 'Hello, {name}',
    lead: 'Score each finalist — you can come back and adjust any time. You only see your own scores.',
    screenLead: 'Review each project card and tap 1–5. Saves instantly and advances.',
    keys: 'switch teams',
    progress: '{done} of {all} scored',
    screenProgress: '{done} / {all} rated',
    scored: 'Scored', unscored: 'To score', draft: 'Unsaved',
    noWork: 'No submission yet', noTopic: 'No topic yet',
    invalidTitle: 'Invalid link',
    invalid: 'This judge link is invalid or has been revoked. Please ask the event staff for a new one.',
    back: 'All teams',
    demo: 'Open demo',
    topic: 'Topic',
    criteria: 'Scores',
    comment: 'Comment (optional)', commentPh: 'A note for the team or the organisers',
    total: 'Weighted total',
    weight: 'Weight {w}%',
    save: 'Save scores', saveNext: 'Save & next', saved: 'Saved · {total} pts',
    touchAll: '{n} criteria left to score',
    notSet: '—',
    pick: 'Pick a team on the left to start scoring',
    allDone: 'All teams scored — thank you.',
    empty: 'No submitted works to review yet.',
    modeDeck: 'Card Deck',
    modeGrid: 'All Cards',
    scoreBadge: '{n} / 5',
    avgMine: 'Avg {n}',
    fiveCount: '5★ × {n}',
    filterAll: 'All',
    filterPending: 'Unrated',
    filterHigh: '4–5 pts',
    filterMid: '3 pts',
    filterLow: '1–2 pts',
    sortDefault: 'Submission order',
    sortScore: 'Highest first',
    prevCard: 'Prev',
    nextCard: 'Next',
    screenKeys: 'Shortcuts: 1–5 to rate & advance · ←/→ Navigate',
    screenDoneTitle: 'All works rated!',
    screenDoneSub: 'Thank you! Your 1–5 ratings are synced live to calculate the Top 10 average. Review or adjust anytime in All Cards.',
    viewGrid: 'Review All Cards',
    reviewAgain: 'Browse from #1',
    openCard: 'Focus card',
    finalistsBadge: 'Finalists · {n} teams',
    noDesc: 'No project description provided.',
    lblTeam: 'Team',
    lblMembers: 'Members',
    lblKeywords: 'Keywords',
    lblDesc: 'About',
    lblDemo: 'Live Demo',
    noDemo: 'No demo link provided',
    catScene: 'Theme',
    catAction: 'Mechanic',
    catTwist: 'Style',
    finalsListTitle: 'Projects (by Screening Score)',
    scoreBoard: 'Scoring Board',
    scrBadge: 'Scr {n}',
  },
});

type Draft = { scores: Record<string, number>; comment: string; dirty: boolean };

const weighted = (criteria: Criterion[], scores: Record<string, number>) =>
  Math.round(criteria.reduce((s, c) => s + ((scores[c.id] ?? 0) / 10) * c.weight, 0) * 10) / 10;

export default function Judge() {
  const { token = '' } = useParams();
  const t = useL();
  const { lang } = useLang();
  const [data, setData] = useState<JudgeMe | null>(null);
  const [invalid, setInvalid] = useState(false);

  const load = useCallback(() => {
    api.judge.me(token).then(setData).catch((e) => {
      if (errCode(e) === 'INVALID_JUDGE' || errCode(e) === 'UNAUTHORIZED') setInvalid(true);
      else toast(errText(e, lang), 'error');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  useEffect(load, [load]);

  // Live sync when admin switches judgeStage, updates finalists, or a team submits/updates work
  useSSE({ settings: load, submission: load, reconnect: load }, !invalid);

  // Pick up updates when tab becomes visible again
  useEffect(() => {
    const on = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [load]);

  if (invalid) {
    return (
      <div className="page">
        <TopBar to="#" />
        <main className="wrap"><div className="card" style={{ marginTop: 40 }}><h1 className="h-lg">{t('invalidTitle')}</h1><p className="lead" style={{ marginTop: 10 }}>{t('invalid')}</p></div></main>
      </div>
    );
  }
  if (!data) return <div className="page"><TopBar to="#" /><Loading /></div>;

  if (data.stage === 'screening') {
    return (
      <ScreeningView
        token={token}
        data={data}
        onDataChange={setData}
        onInvalid={() => setInvalid(true)}
      />
    );
  }

  return (
    <FinalsView
      token={token}
      data={data}
      onDataChange={setData}
      onInvalid={() => setInvalid(true)}
    />
  );
}

/* ═════════════════════════ STAGE 1: SCREENING (LARGE CARD 1–5 QUICK RATING) ═════════════════════════ */

type FilterKey = 'all' | 'pending' | 'high' | 'mid' | 'low';
const SCORES = [1, 2, 3, 4, 5] as const;

function ScreeningView({
  token, data, onDataChange, onInvalid,
}: {
  token: string;
  data: JudgeMe;
  onDataChange: React.Dispatch<React.SetStateAction<JudgeMe | null>>;
  onInvalid: () => void;
}) {
  const t = useL();
  const { lang } = useLang();
  const teams = data.teams;
  const [view, setView] = useState<'deck' | 'grid'>('deck');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [sortByScore, setSortByScore] = useState(false);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [doneBanner, setDoneBanner] = useState(false);
  const advanceTimerRef = useRef<number>(0);

  // Pick first unrated team on initial load or if current card disappears
  useEffect(() => {
    if (!teams.length) { setCurrentId(null); return; }
    if (currentId && teams.some((x) => x.teamId === currentId)) return;
    const firstPending = teams.find((x) => x.myScreeningScore == null);
    setCurrentId((firstPending ?? teams[0]).teamId);
  }, [teams, currentId]);

  useEffect(() => () => window.clearTimeout(advanceTimerRef.current), []);

  const stats = useMemo(() => {
    const dist = [0, 0, 0, 0, 0, 0]; // index 1..5
    let done = 0; let sum = 0;
    for (const tm of teams) {
      const s = tm.myScreeningScore;
      if (typeof s === 'number' && s >= 1 && s <= 5) {
        dist[s]++;
        done++;
        sum += s;
      }
    }
    return {
      dist,
      done,
      pending: teams.length - done,
      high: dist[4] + dist[5],
      mid: dist[3],
      low: dist[1] + dist[2],
      fives: dist[5],
      avg: done ? (sum / done).toFixed(2) : '—',
    };
  }, [teams]);

  const idx = teams.findIndex((x) => x.teamId === currentId);
  const current = idx >= 0 ? teams[idx] : teams[0] ?? null;

  const rate = useCallback((tm: JudgeTeam, score: number, autoAdvance: boolean) => {
    const prev = tm.myScreeningScore;
    onDataChange((cur) => cur && {
      ...cur,
      teams: cur.teams.map((x) => (x.teamId === tm.teamId ? { ...x, myScreeningScore: score } : x)),
    });

    api.judge.screen(token, tm.teamId, score).catch((e) => {
      onDataChange((cur) => cur && {
        ...cur,
        teams: cur.teams.map((x) => (x.teamId === tm.teamId ? { ...x, myScreeningScore: prev } : x)),
      });
      toast(errText(e, lang), 'error');
      if (errCode(e) === 'INVALID_JUDGE') onInvalid();
    });

    if (autoAdvance) {
      window.clearTimeout(advanceTimerRef.current);
      // Brief 160ms beat so the tapped score button highlights before the carousel glides smoothly
      advanceTimerRef.current = window.setTimeout(() => {
        const curIdx = teams.findIndex((x) => x.teamId === tm.teamId);
        const after = teams.slice(curIdx + 1);
        const before = teams.slice(0, Math.max(0, curIdx));
        const nextPending = after.find((x) => x.myScreeningScore == null) ?? before.find((x) => x.myScreeningScore == null);
        if (nextPending) {
          setCurrentId(nextPending.teamId);
        } else if (curIdx >= 0 && curIdx < teams.length - 1) {
          const hadOtherPending = teams.some((x) => x.teamId !== tm.teamId && x.myScreeningScore == null);
          if (!hadOtherPending && prev == null) {
            setDoneBanner(true);
          } else {
            setCurrentId(teams[curIdx + 1].teamId);
          }
        } else {
          setDoneBanner(true);
        }
      }, 160);
    }
  }, [lang, onDataChange, onInvalid, teams, token]);

  const step = useCallback((delta: number) => {
    if (!teams.length) return;
    window.clearTimeout(advanceTimerRef.current);
    setDoneBanner(false);
    const curIdx = teams.findIndex((x) => x.teamId === currentId);
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + teams.length) % teams.length;
    setCurrentId(teams[nextIdx].teamId);
  }, [currentId, teams]);

  // Keyboard shortcuts in single-card deck mode: 1–5 to rate, ← / → to navigate
  useEffect(() => {
    if (view !== 'deck' || !current || doneBanner) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && el.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key >= '1' && e.key <= '5') {
        e.preventDefault();
        rate(current, Number(e.key), true);
      } else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, current, doneBanner, rate, step]);

  const filteredTeams = useMemo(() => {
    let list = teams;
    if (filter === 'pending') list = teams.filter((x) => x.myScreeningScore == null);
    else if (filter === 'high') list = teams.filter((x) => (x.myScreeningScore ?? 0) >= 4);
    else if (filter === 'mid') list = teams.filter((x) => x.myScreeningScore === 3);
    else if (filter === 'low') list = teams.filter((x) => x.myScreeningScore != null && x.myScreeningScore <= 2);
    if (sortByScore) {
      return [...list].sort((a, b) => (b.myScreeningScore ?? -1) - (a.myScreeningScore ?? -1));
    }
    return list;
  }, [teams, filter, sortByScore]);

  const formatUrl = (url: string) => url.replace(/^https?:\/\//i, '').replace(/\/+$/, '');

  const renderKeywords = (tm: JudgeTeam) => {
    if (!tm.keywords) return null;
    const items = [
      { k: 'scene', lbl: t('catScene'), val: kwText(tm.keywords.scene, lang) },
      { k: 'action', lbl: t('catAction'), val: kwText(tm.keywords.action, lang) },
      { k: 'twist', lbl: t('catTwist'), val: kwText(tm.keywords.twist, lang) },
    ];
    return (
      <ul className="scr-kws" aria-label={t('lblKeywords')}>
        {items.map((it) => (
          <li key={it.k}>
            <span className="scr-kw-k">{it.lbl}</span>
            <span className="scr-kw-v">{it.val}</span>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="page jg-scr">
      <TopBar to="#" />

      <div className="scr-shell">
        <header className="scr-top">
          <div className="scr-id">
            <span className="scr-stage-pill mono">{t('screenEyebrow')}</span>
            <h1 className="scr-hello">{t('hello', { name: data.judge.name })}</h1>
          </div>

          <div className="scr-meta">
            <div className="scr-prog">
              <div className="scr-prog-top">
                <span className="num">{t('screenProgress', { done: stats.done, all: teams.length })}</span>
                <span className="scr-counts mono">
                  <em data-s="5">{t('fiveCount', { n: stats.fives })}</em>
                  <em>{t('avgMine', { n: stats.avg })}</em>
                </span>
              </div>
              <div className="jg-bar"><i style={{ transform: `scaleX(${teams.length ? stats.done / teams.length : 0})` }} /></div>
            </div>

            <div className="scr-mode" role="tablist" aria-label="View mode">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'deck'}
                onClick={() => { setView('deck'); if (stats.pending > 0) setDoneBanner(false); }}
              >
                {t('modeDeck')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'grid'}
                onClick={() => setView('grid')}
              >
                {t('modeGrid')}
              </button>
            </div>
          </div>
        </header>

        {teams.length === 0 ? (
          <div className="card scr-empty">
            <p className="muted">{t('empty')}</p>
          </div>
        ) : view === 'deck' ? (
          doneBanner ? (
            <section className="scr-done card">
              <div className="scr-done-badge"><Icon name="check" size={26} /></div>
              <h2 className="h-lg">{t('screenDoneTitle')}</h2>
              <p className="lead">{t('screenDoneSub')}</p>
              <div className="scr-done-dist">
                {[5, 4, 3, 2, 1].map((n) => (
                  <div key={n} data-s={n}>
                    <b className="num">{stats.dist[n]}</b>
                    <span className="mono">{t('scoreBadge', { n })}</span>
                  </div>
                ))}
              </div>
              <div className="scr-done-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => { setSortByScore(true); setView('grid'); }}>
                  {t('viewGrid')}
                </button>
                <button type="button" className="btn btn-lg" onClick={() => { setDoneBanner(false); setCurrentId(teams[0].teamId); }}>
                  {t('reviewAgain')}
                </button>
              </div>
            </section>
          ) : current ? (
            <section className="scr-deck">
              <div className="scr-carousel" style={{ '--idx': Math.max(0, idx) } as React.CSSProperties}>
                <div className="scr-track">
                  {teams.map((tm, i) => {
                    const isActive = i === Math.max(0, idx);
                    return (
                      <div
                        key={tm.teamId}
                        className="scr-slide"
                        data-active={isActive || undefined}
                        aria-hidden={!isActive}
                        onClick={!isActive ? () => { window.clearTimeout(advanceTimerRef.current); setCurrentId(tm.teamId); } : undefined}
                      >
                        <article className="scr-card" data-score={tm.myScreeningScore ?? undefined}>
                          {/* Left visual column: full 16:9 uncropped cover + clean Demo link bar */}
                          <div className="scr-visual">
                            <div className="scr-media">
                              {tm.submission?.coverUrl ? (
                                <img src={tm.submission.coverUrl} alt={tm.submission.title || tm.teamName} loading={Math.abs(i - Math.max(0, idx)) <= 1 ? 'eager' : 'lazy'} />
                              ) : (
                                <div className="scr-media-empty">{t('noWork')}</div>
                              )}
                              <span className="scr-idx mono">
                                {String(i + 1).padStart(2, '0')} / {String(teams.length).padStart(2, '0')}
                              </span>
                              {tm.myScreeningScore != null && (
                                <span className="scr-vtag mono" data-s={tm.myScreeningScore}>
                                  {t('scoreBadge', { n: tm.myScreeningScore })}
                                </span>
                              )}
                            </div>

                            <div className="scr-demo-box">
                              <div className="scr-demo-meta">
                                <span className="scr-sec-lbl">{t('lblDemo')}</span>
                                {tm.submission?.demoUrl ? (
                                  <span className="scr-demo-url mono">{formatUrl(tm.submission.demoUrl)}</span>
                                ) : (
                                  <span className="scr-demo-none">{t('noDemo')}</span>
                                )}
                              </div>
                              {tm.submission?.demoUrl && (
                                <a
                                  className="btn btn-sm scr-demo-btn"
                                  href={tm.submission.demoUrl}
                                  target="_blank"
                                  rel="noreferrer noopener"
                                  tabIndex={isActive ? 0 : -1}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  {t('demo')}
                                  <Icon name="external" size={13} />
                                </a>
                              )}
                            </div>
                          </div>

                          {/* Right editorial column: Title → Team & Members → Keywords → Description */}
                          <div className="scr-info">
                            <div className="scr-info-body">
                              <h2 className="scr-title">{tm.submission?.title || tm.teamName}</h2>

                              <dl className="scr-roster">
                                <div>
                                  <dt>{t('lblTeam')}</dt>
                                  <dd>{tm.teamName}</dd>
                                </div>
                                <div>
                                  <dt>{t('lblMembers')}</dt>
                                  <dd>{tm.members.join('、')}</dd>
                                </div>
                              </dl>

                              {tm.keywords && (
                                <div className="scr-block">
                                  <span className="scr-sec-lbl">{t('lblKeywords')}</span>
                                  {renderKeywords(tm)}
                                </div>
                              )}

                              <div className="scr-block scr-block-desc">
                                <span className="scr-sec-lbl">{t('lblDesc')}</span>
                                <p className="scr-desc">{tm.submission?.description || t('noDesc')}</p>
                              </div>
                            </div>

                            <div className="scr-info-foot">
                              <span className="scr-foot-pos mono">
                                #{i + 1} / {teams.length}
                              </span>
                              <div className="scr-nav">
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  tabIndex={isActive ? 0 : -1}
                                  onClick={(e) => { e.stopPropagation(); step(-1); }}
                                  disabled={teams.length <= 1}
                                >
                                  <Icon name="back" size={14} />{t('prevCard')}
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  tabIndex={isActive ? 0 : -1}
                                  onClick={(e) => { e.stopPropagation(); step(1); }}
                                  disabled={teams.length <= 1}
                                >
                                  {t('nextCard')}<Icon name="arrow" size={14} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>

                        {/* 5 Quick-Rate Score Buttons (1–5) — slides together with its card */}
                        <div className="scr-rate-row" role="group" aria-label="Quick score 1 to 5">
                          {SCORES.map((n) => (
                            <button
                              type="button"
                              key={n}
                              className="scr-rbtn"
                              data-s={n}
                              data-on={tm.myScreeningScore === n || undefined}
                              tabIndex={isActive ? 0 : -1}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isActive) rate(tm, n, true);
                                else setCurrentId(tm.teamId);
                              }}
                              aria-label={t('scoreBadge', { n })}
                            >
                              <strong className="mono">{n}</strong>
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <p className="scr-hint mono">{t('screenKeys')}</p>
            </section>
          ) : null
        ) : (
          /* Overview Large-Card Grid */
          <section className="scr-grid-wrap">
            <div className="scr-grid-bar">
              <div className="scr-filters" role="tablist">
                {([
                  ['all', t('filterAll'), teams.length],
                  ['pending', t('filterPending'), stats.pending],
                  ['high', t('filterHigh'), stats.high],
                  ['mid', t('filterMid'), stats.mid],
                  ['low', t('filterLow'), stats.low],
                ] as [FilterKey, string, number][]).map(([key, label, n]) => (
                  <button
                    type="button"
                    key={key}
                    role="tab"
                    className="scr-flt"
                    aria-selected={filter === key}
                    onClick={() => setFilter(key)}
                  >
                    {label} <span className="mono">{n}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setSortByScore((s) => !s)}
              >
                {sortByScore ? t('sortScore') : t('sortDefault')}
              </button>
            </div>

            <div className="scr-grid">
              {filteredTeams.map((tm) => (
                <article className="scr-gcard" key={tm.teamId} data-score={tm.myScreeningScore ?? undefined}>
                  <button
                    type="button"
                    className="scr-gcard-media"
                    onClick={() => { setCurrentId(tm.teamId); setDoneBanner(false); setView('deck'); window.scrollTo({ top: 0 }); }}
                    title={t('openCard')}
                  >
                    {tm.submission?.coverUrl ? (
                      <img src={tm.submission.coverUrl} alt={tm.submission.title || tm.teamName} loading="lazy" />
                    ) : (
                      <div className="scr-media-empty">{t('noWork')}</div>
                    )}
                    {tm.myScreeningScore != null && (
                      <span className="scr-vtag mono" data-s={tm.myScreeningScore}>
                        {t('scoreBadge', { n: tm.myScreeningScore })}
                      </span>
                    )}
                  </button>

                  <div className="scr-gcard-body">
                    <div className="scr-gcard-head">
                      <div>
                        <h3>{tm.submission?.title || tm.teamName}</h3>
                        <p className="scr-gcard-sub">{tm.teamName} · {tm.members.join('、')}</p>
                      </div>
                      {tm.submission?.demoUrl && (
                        <a className="btn btn-sm" href={tm.submission.demoUrl} target="_blank" rel="noreferrer noopener">
                          Demo <Icon name="external" size={12} />
                        </a>
                      )}
                    </div>

                    {tm.keywords && renderKeywords(tm)}
                    {tm.submission?.description && <p className="scr-gcard-desc">{tm.submission.description}</p>}

                    <div className="scr-gcard-scores">
                      {SCORES.map((n) => (
                        <button
                          type="button"
                          key={n}
                          className="scr-gsbtn mono"
                          data-s={n}
                          data-on={tm.myScreeningScore === n || undefined}
                          onClick={() => rate(tm, n, false)}
                          aria-label={t('scoreBadge', { n })}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

/* ═════════════════════════ STAGE 2: FINALS (CLEAN 2-COLUMN WORKSPACE) ═════════════════════════ */

function FinalsView({
  token, data, onDataChange, onInvalid,
}: {
  token: string;
  data: JudgeMe;
  onDataChange: React.Dispatch<React.SetStateAction<JudgeMe | null>>;
  onInvalid: () => void;
}) {
  const t = useL();
  const { lang } = useLang();
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const scoreRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const teams = data.teams;
  const criteria = data.criteria;

  // Always keep a valid team selected
  useEffect(() => {
    if (!teams.length) { setOpenId(null); return; }
    if (openId && teams.some((x) => x.teamId === openId)) return;
    const firstPending = teams.find((x) => !x.myScores);
    setOpenId((firstPending ?? teams[0]).teamId);
  }, [teams, openId]);

  useEffect(() => {
    scoreRef.current?.scrollTo?.({ top: 0 });
    listRef.current?.querySelector('[data-on="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [openId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && el.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!teams.length) return;
      e.preventDefault();
      const i = teams.findIndex((x) => x.teamId === openId);
      const n = e.key === 'ArrowDown' ? (i < 0 ? 0 : Math.min(teams.length - 1, i + 1)) : (i < 0 ? 0 : Math.max(0, i - 1));
      setOpenId(teams[n].teamId);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [teams, openId]);

  const open = teams.find((x) => x.teamId === openId) ?? teams[0] ?? null;
  const openIdx = open ? teams.findIndex((x) => x.teamId === open.teamId) : -1;
  const doneCount = teams.filter((x) => x.myScores).length;

  const draftOf = (tm: JudgeTeam): Draft => drafts[tm.teamId] ?? { scores: { ...(tm.myScores ?? {}) }, comment: tm.comment ?? '', dirty: false };
  const patch = (tm: JudgeTeam, fn: (cur: Draft) => Partial<Draft>) =>
    setDrafts((d) => {
      const cur = d[tm.teamId] ?? { scores: { ...(tm.myScores ?? {}) }, comment: tm.comment ?? '', dirty: false };
      return { ...d, [tm.teamId]: { ...cur, ...fn(cur), dirty: true } };
    });

  const save = async (tm: JudgeTeam, next: boolean) => {
    const d = draftOf(tm);
    if (saving) return;
    setSaving(true);
    try {
      const scores: Record<string, number> = {};
      criteria.forEach((c) => { scores[c.id] = d.scores[c.id]; });
      const r = await api.judge.score(token, tm.teamId, scores, d.comment.trim());
      toast(t('saved', { total: r.total }), 'ok');
      onDataChange((cur) => cur && {
        ...cur,
        teams: cur.teams.map((x) => (x.teamId === tm.teamId ? { ...x, myScores: scores, comment: d.comment.trim() } : x)),
      });
      setDrafts((all) => { const n = { ...all }; delete n[tm.teamId]; return n; });
      if (next) {
        const i = teams.findIndex((x) => x.teamId === tm.teamId);
        const rest = [...teams.slice(i + 1), ...teams.slice(0, i)];
        const nx = rest.find((x) => !x.myScores);
        if (nx) setOpenId(nx.teamId);
      }
    } catch (e) {
      toast(errText(e, lang), 'error');
      if (errCode(e) === 'INVALID_JUDGE') onInvalid();
    } finally {
      setSaving(false);
    }
  };

  const renderKeywords = (tm: JudgeTeam) => {
    if (!tm.keywords) return null;
    const items = [
      { k: 'scene', lbl: t('catScene'), val: kwText(tm.keywords.scene, lang) },
      { k: 'action', lbl: t('catAction'), val: kwText(tm.keywords.action, lang) },
      { k: 'twist', lbl: t('catTwist'), val: kwText(tm.keywords.twist, lang) },
    ];
    return (
      <ul className="scr-kws" aria-label={t('lblKeywords')}>
        {items.map((it) => (
          <li key={it.k}>
            <span className="scr-kw-k">{it.lbl}</span>
            <span className="scr-kw-v">{it.val}</span>
          </li>
        ))}
      </ul>
    );
  };

  return (
    <div className="page fn">
      <TopBar to="#" />

      <div className="fn-shell">
        {/* Clean compact top bar matching Screening */}
        <header className="fn-top">
          <div className="scr-id">
            <span className="scr-stage-pill mono">{t('eyebrow')}</span>
            <h1 className="scr-hello">{t('hello', { name: data.judge.name })}</h1>
          </div>

          <div className="fn-top-r">
            <div className="fn-prog">
              <div className="fn-prog-top">
                <span className="num">{t('progress', { done: doneCount, all: teams.length })}</span>
                {doneCount === teams.length && teams.length > 0 && <span className="fn-all-ok">{t('allDone')}</span>}
              </div>
              <div className="jg-bar"><i style={{ transform: `scaleX(${teams.length ? doneCount / teams.length : 0})` }} /></div>
            </div>
            <span className="fn-keys"><kbd>↑</kbd><kbd>↓</kbd>{t('keys')}</span>
          </div>
        </header>

        {teams.length === 0 ? (
          <div className="card scr-empty"><p className="muted">{t('empty')}</p></div>
        ) : (
          <div className="fn-grid">
            {/* LEFT COLUMN: Active Project Info (top) + Screening-ordered Team List (bottom) */}
            <section className="fn-left">
              {open && (
                <article className="fn-work card" key={open.teamId}>
                  <div className="fn-work-hero">
                    {open.submission?.coverUrl ? (
                      <div className="fn-cover">
                        <img src={open.submission.coverUrl} alt={open.submission.title || open.teamName} />
                        <span className="fn-cover-idx mono">#{String(openIdx + 1).padStart(2, '0')}</span>
                      </div>
                    ) : null}

                    <div className="fn-work-head">
                      <h2>{open.submission?.title || open.teamName}</h2>
                      <dl className="fn-roster">
                        <div><dt>{t('lblTeam')}</dt><dd>{open.teamName}</dd></div>
                        <div><dt>{t('lblMembers')}</dt><dd>{open.members.join('、')}</dd></div>
                      </dl>
                      {open.submission?.demoUrl && (
                        <a className="btn btn-sm scr-demo-btn fn-demo" href={open.submission.demoUrl} target="_blank" rel="noreferrer noopener">
                          <Icon name="link" size={14} />{t('demo')}<Icon name="external" size={12} />
                        </a>
                      )}
                    </div>
                  </div>

                  {open.keywords && (
                    <div className="fn-work-kws">
                      {renderKeywords(open)}
                    </div>
                  )}

                  {open.submission?.description && (
                    <p className="fn-desc">{open.submission.description}</p>
                  )}
                </article>
              )}

              <div className="fn-list-box">
                <div className="fn-list-head">
                  <span className="scr-sec-lbl">{t('finalsListTitle')}</span>
                  <span className="mono fn-list-cnt">{teams.length}</span>
                </div>
                <ul className="fn-list" ref={listRef}>
                  {teams.map((tm, i) => {
                    const d = drafts[tm.teamId];
                    return (
                      <li key={tm.teamId}>
                        <button
                          type="button"
                          className="fn-item"
                          data-on={tm.teamId === open?.teamId}
                          data-done={!!tm.myScores}
                          onClick={() => setOpenId(tm.teamId)}
                        >
                          <span className="fn-rank mono">{String(i + 1).padStart(2, '0')}</span>
                          <span className="fn-item-txt">
                            <strong>{tm.submission?.title || tm.teamName}</strong>
                            <span>
                              {tm.teamName} · {tm.members.join('、')}
                              {typeof tm.screeningAvg === 'number' && (
                                <em className="fn-scr-avg mono">{t('scrBadge', { n: tm.screeningAvg.toFixed(2) })}</em>
                              )}
                            </span>
                          </span>
                          {d?.dirty ? (
                            <span className="chip chip-warm">{t('draft')}</span>
                          ) : tm.myScores ? (
                            <span className="chip chip-ok num"><Icon name="check" size={12} />{weighted(criteria, tm.myScores)}</span>
                          ) : (
                            <span className="chip">{t('unscored')}</span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>

            {/* RIGHT COLUMN: Dedicated Clean Scoring Board */}
            <section className="fn-right" ref={scoreRef}>
              {open && (
                <ScoreBoard
                  key={open.teamId}
                  team={open}
                  criteria={criteria}
                  draft={draftOf(open)}
                  saving={saving}
                  onScore={(id, v) => patch(open, (cur) => ({ scores: { ...cur.scores, [id]: v } }))}
                  onComment={(v) => patch(open, () => ({ comment: v }))}
                  onSave={(next) => save(open, next)}
                  hasNext={teams.some((x) => !x.myScores && x.teamId !== open.teamId)}
                />
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

function ScoreBoard(props: {
  team: JudgeTeam; criteria: Criterion[]; draft: Draft; saving: boolean; hasNext: boolean;
  onScore: (id: string, v: number) => void; onComment: (v: string) => void; onSave: (next: boolean) => void;
}) {
  const { criteria, draft } = props;
  const t = useL();
  const { lang } = useLang();
  const missing = criteria.filter((c) => typeof draft.scores[c.id] !== 'number').length;
  const total = useMemo(() => weighted(criteria, draft.scores), [criteria, draft.scores]);

  return (
    <div className="fn-board">
      <div className="fn-board-head">
        <span className="scr-sec-lbl">{t('scoreBoard')}</span>
        <span className="fn-board-team">{props.team.submission?.title || props.team.teamName}</span>
      </div>

      <div className="fn-crits">
        {criteria.map((c) => {
          const v = draft.scores[c.id];
          const has = typeof v === 'number';
          const set = (n: number) => props.onScore(c.id, Math.max(0, Math.min(10, Math.round(n * 2) / 2)));
          return (
            <div className="fn-crit" key={c.id} data-set={has}>
              <div className="fn-crit-top">
                <div className="fn-crit-title">
                  <strong>{lang === 'zh' ? c.nameZh : c.nameEn}</strong>
                  <span className="fn-weight mono">{c.weight}%</span>
                </div>
                <output className="fn-val mono">{has ? v.toFixed(1) : t('notSet')}</output>
              </div>
              {(lang === 'zh' ? c.descZh : c.descEn) && (
                <p className="fn-crit-desc">{lang === 'zh' ? c.descZh : c.descEn}</p>
              )}
              <div className="fn-ctl">
                <button type="button" className="jg-step fn-step" onClick={() => set((has ? v : 0) - 0.5)} aria-label="-0.5"><Icon name="minus" size={16} /></button>
                <input
                  type="range"
                  className="jg-range fn-range"
                  min={0} max={10} step={0.5}
                  value={has ? v : 0}
                  style={{ '--p': `${(has ? v : 0) * 10}%` } as React.CSSProperties}
                  aria-label={lang === 'zh' ? c.nameZh : c.nameEn}
                  onChange={(e) => set(Number(e.target.value))}
                  onPointerDown={() => { if (!has) set(0); }}
                />
                <button type="button" className="jg-step fn-step" onClick={() => set((has ? v : 0) + 0.5)} aria-label="+0.5"><Icon name="plus" size={16} /></button>
              </div>
              <div className="fn-ticks mono" aria-hidden="true">
                {[0, 2, 4, 6, 8, 10].map((n) => (
                  <button type="button" key={n} tabIndex={-1} data-on={has && v === n} onClick={() => set(n)}>{n}</button>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div className="field fn-comment">
        <label htmlFor="jg-comment">
          {t('comment')}
          <span className="hint num">{draft.comment.length}/300</span>
        </label>
        <textarea
          id="jg-comment"
          className="textarea"
          rows={2}
          maxLength={300}
          value={draft.comment}
          placeholder={t('commentPh')}
          onChange={(e) => props.onComment(e.target.value)}
        />
      </div>

      <div className="fn-savebar">
        <div className="jg-total">
          <span>{missing ? t('touchAll', { n: missing }) : t('total')}</span>
          <strong className="num"><Num value={total} digits={1} ms={260} /></strong>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          disabled={missing > 0 || props.saving}
          onClick={() => props.onSave(props.hasNext)}
        >
          {props.saving ? <span className="spinner" /> : props.hasNext ? t('saveNext') : t('save')}
        </button>
      </div>
    </div>
  );
}

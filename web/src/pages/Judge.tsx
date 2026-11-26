import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { createT, errCode, errText, kwText, useLang } from '../i18n';
import { useSSE } from '../sse';
import type { Criterion, JudgeMe, JudgeTeam, ScreeningVerdict } from '../types';
import { Icon, Loading, TopBar, Triad, toast } from '../components/ui';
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
    // screening
    modeDeck: '单卡速刷',
    modeGrid: '全部总览',
    pass: '直通路演',
    maybe: '有待考察',
    reject: '下次一定',
    passSub: '直接进前十候选',
    maybeSub: '暂定待复议',
    rejectSub: '暂不推荐',
    filterAll: '全部',
    filterPending: '待初筛',
    prevCard: '上一支',
    nextCard: '下一支',
    screenKeys: '快捷键：1 直通路演 · 2 有待考察 · 3 下次一定 · ←/→ 切卡',
    screenDoneTitle: '初筛全部完成！',
    screenDoneSub: '辛苦评委老师，您的选择已实时同步至后台汇总。随时可以进入总览修改任意一支队伍的标记。',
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
  },
  en: {
    eyebrow: 'Finals Scoring',
    screenEyebrow: 'Screening · Top 10',
    hello: 'Hello, {name}',
    lead: 'Score each finalist — you can come back and adjust any time. You only see your own scores.',
    screenLead: 'Review each project card and pick one of three verdicts. Saves instantly and advances.',
    keys: 'switch teams',
    progress: '{done} of {all} scored',
    screenProgress: '{done} / {all} screened',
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
    pass: 'Fast-Track',
    maybe: 'Consider',
    reject: 'Next Time',
    passSub: 'Top 10 pick',
    maybeSub: 'Shortlist / maybe',
    rejectSub: 'Pass for now',
    filterAll: 'All',
    filterPending: 'Unscreened',
    prevCard: 'Prev',
    nextCard: 'Next',
    screenKeys: 'Shortcuts: 1 Fast-Track · 2 Consider · 3 Next Time · ←/→ Navigate',
    screenDoneTitle: 'All works screened!',
    screenDoneSub: 'Thank you! Your votes are synced live to the organizers. You can review or edit any choice in All Cards.',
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

/* ═════════════════════════ STAGE 1: SCREENING (LARGE CARD 3-CHOICE) ═════════════════════════ */

type FilterKey = 'all' | 'pending' | ScreeningVerdict;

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
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [flash, setFlash] = useState<ScreeningVerdict | null>(null);
  const [doneBanner, setDoneBanner] = useState(false);
  const advanceTimerRef = useRef<number>(0);

  // Pick first unscreened team on initial load or if current card disappears
  useEffect(() => {
    if (!teams.length) { setCurrentId(null); return; }
    if (currentId && teams.some((x) => x.teamId === currentId)) return;
    const firstPending = teams.find((x) => !x.myVerdict);
    setCurrentId((firstPending ?? teams[0]).teamId);
  }, [teams, currentId]);

  useEffect(() => () => window.clearTimeout(advanceTimerRef.current), []);

  const counts = useMemo(() => {
    let pass = 0; let maybe = 0; let reject = 0;
    for (const tm of teams) {
      if (tm.myVerdict === 'pass') pass++;
      else if (tm.myVerdict === 'maybe') maybe++;
      else if (tm.myVerdict === 'reject') reject++;
    }
    const done = pass + maybe + reject;
    return { pass, maybe, reject, done, pending: teams.length - done };
  }, [teams]);

  const idx = teams.findIndex((x) => x.teamId === currentId);
  const current = idx >= 0 ? teams[idx] : teams[0] ?? null;

  const choose = useCallback((tm: JudgeTeam, verdict: ScreeningVerdict, autoAdvance: boolean) => {
    const prev = tm.myVerdict;
    // Optimistic update
    onDataChange((cur) => cur && {
      ...cur,
      teams: cur.teams.map((x) => (x.teamId === tm.teamId ? { ...x, myVerdict: verdict } : x)),
    });

    api.judge.screen(token, tm.teamId, verdict).catch((e) => {
      // Roll back on failure
      onDataChange((cur) => cur && {
        ...cur,
        teams: cur.teams.map((x) => (x.teamId === tm.teamId ? { ...x, myVerdict: prev } : x)),
      });
      toast(errText(e, lang), 'error');
      if (errCode(e) === 'INVALID_JUDGE') onInvalid();
    });

    if (autoAdvance) {
      setFlash(verdict);
      window.clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = window.setTimeout(() => {
        setFlash(null);
        const curIdx = teams.findIndex((x) => x.teamId === tm.teamId);
        // Prefer next unscreened card after current, then wrap to any unscreened card
        const after = teams.slice(curIdx + 1);
        const before = teams.slice(0, Math.max(0, curIdx));
        const nextPending = after.find((x) => !x.myVerdict) ?? before.find((x) => !x.myVerdict);
        if (nextPending) {
          setCurrentId(nextPending.teamId);
        } else if (curIdx >= 0 && curIdx < teams.length - 1) {
          // Everything is now screened — if we were on the last unscreened item, show done banner
          const hadAnyOtherPending = teams.some((x) => x.teamId !== tm.teamId && !x.myVerdict);
          if (!hadAnyOtherPending && !prev) {
            setDoneBanner(true);
          } else {
            setCurrentId(teams[curIdx + 1].teamId);
          }
        } else {
          setDoneBanner(true);
        }
      }, 210);
    }
  }, [lang, onDataChange, onInvalid, teams, token]);

  const step = useCallback((delta: number) => {
    if (!teams.length) return;
    setDoneBanner(false);
    const curIdx = teams.findIndex((x) => x.teamId === currentId);
    const nextIdx = curIdx < 0 ? 0 : (curIdx + delta + teams.length) % teams.length;
    setCurrentId(teams[nextIdx].teamId);
  }, [currentId, teams]);

  // Keyboard shortcuts in single-card deck mode: 1 / 2 / 3 to vote, ← / → to navigate
  useEffect(() => {
    if (view !== 'deck' || !current || doneBanner) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && el.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (e.key === '1') { e.preventDefault(); choose(current, 'pass', true); }
      else if (e.key === '2') { e.preventDefault(); choose(current, 'maybe', true); }
      else if (e.key === '3') { e.preventDefault(); choose(current, 'reject', true); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [view, current, doneBanner, choose, step]);

  const filteredTeams = useMemo(() => {
    if (filter === 'all') return teams;
    if (filter === 'pending') return teams.filter((x) => !x.myVerdict);
    return teams.filter((x) => x.myVerdict === filter);
  }, [teams, filter]);

  const verdictLabel = (v: ScreeningVerdict | null) =>
    v === 'pass' ? t('pass') : v === 'maybe' ? t('maybe') : v === 'reject' ? t('reject') : '';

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
        {/* Compact sticky-feel top control bar */}
        <header className="scr-top">
          <div className="scr-id">
            <span className="scr-stage-pill mono">{t('screenEyebrow')}</span>
            <h1 className="scr-hello">{t('hello', { name: data.judge.name })}</h1>
          </div>

          <div className="scr-meta">
            <div className="scr-prog">
              <div className="scr-prog-top">
                <span className="num">{t('screenProgress', { done: counts.done, all: teams.length })}</span>
                <span className="scr-counts mono">
                  <em data-v="pass">{t('pass')} {counts.pass}</em>
                  <em data-v="maybe">{t('maybe')} {counts.maybe}</em>
                  <em data-v="reject">{t('reject')} {counts.reject}</em>
                </span>
              </div>
              <div className="jg-bar"><i style={{ transform: `scaleX(${teams.length ? counts.done / teams.length : 0})` }} /></div>
            </div>

            <div className="scr-mode" role="tablist" aria-label="View mode">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'deck'}
                onClick={() => { setView('deck'); if (counts.pending > 0) setDoneBanner(false); }}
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
              <div className="scr-done-stats">
                <div data-v="pass"><b className="num">{counts.pass}</b><span>{t('pass')}</span></div>
                <div data-v="maybe"><b className="num">{counts.maybe}</b><span>{t('maybe')}</span></div>
                <div data-v="reject"><b className="num">{counts.reject}</b><span>{t('reject')}</span></div>
              </div>
              <div className="scr-done-actions">
                <button type="button" className="btn btn-primary btn-lg" onClick={() => setView('grid')}>
                  {t('viewGrid')}
                </button>
                <button type="button" className="btn btn-lg" onClick={() => { setDoneBanner(false); setCurrentId(teams[0].teamId); }}>
                  {t('reviewAgain')}
                </button>
              </div>
            </section>
          ) : current ? (
            <section className="scr-deck">
              <article
                key={current.teamId}
                className="scr-card"
                data-verdict={current.myVerdict || undefined}
                data-flash={flash || undefined}
              >
                {/* Left visual column: full 16:9 uncropped cover + clean Demo link bar */}
                <div className="scr-visual">
                  <div className="scr-media">
                    {current.submission?.coverUrl ? (
                      <img src={current.submission.coverUrl} alt={current.submission.title || current.teamName} />
                    ) : (
                      <div className="scr-media-empty">{t('noWork')}</div>
                    )}
                    <span className="scr-idx mono">
                      {String(idx + 1).padStart(2, '0')} / {String(teams.length).padStart(2, '0')}
                    </span>
                    {current.myVerdict && (
                      <span className="scr-vtag" data-v={current.myVerdict}>
                        {verdictLabel(current.myVerdict)}
                      </span>
                    )}
                  </div>

                  <div className="scr-demo-box">
                    <div className="scr-demo-meta">
                      <span className="scr-sec-lbl">{t('lblDemo')}</span>
                      {current.submission?.demoUrl ? (
                        <span className="scr-demo-url mono">{formatUrl(current.submission.demoUrl)}</span>
                      ) : (
                        <span className="scr-demo-none">{t('noDemo')}</span>
                      )}
                    </div>
                    {current.submission?.demoUrl && (
                      <a
                        className="btn btn-sm scr-demo-btn"
                        href={current.submission.demoUrl}
                        target="_blank"
                        rel="noreferrer noopener"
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
                    <h2 className="scr-title">{current.submission?.title || current.teamName}</h2>

                    <dl className="scr-roster">
                      <div>
                        <dt>{t('lblTeam')}</dt>
                        <dd>{current.teamName}</dd>
                      </div>
                      <div>
                        <dt>{t('lblMembers')}</dt>
                        <dd>{current.members.join('、')}</dd>
                      </div>
                    </dl>

                    {current.keywords && (
                      <div className="scr-block">
                        <span className="scr-sec-lbl">{t('lblKeywords')}</span>
                        {renderKeywords(current)}
                      </div>
                    )}

                    <div className="scr-block scr-block-desc">
                      <span className="scr-sec-lbl">{t('lblDesc')}</span>
                      <p className="scr-desc">{current.submission?.description || t('noDesc')}</p>
                    </div>
                  </div>

                  <div className="scr-info-foot">
                    <span className="scr-foot-pos mono">
                      #{idx + 1} / {teams.length}
                    </span>
                    <div className="scr-nav">
                      <button type="button" className="btn btn-sm" onClick={() => step(-1)} disabled={teams.length <= 1}>
                        <Icon name="back" size={14} />{t('prevCard')}
                      </button>
                      <button type="button" className="btn btn-sm" onClick={() => step(1)} disabled={teams.length <= 1}>
                        {t('nextCard')}<Icon name="arrow" size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              </article>

              {/* 3 Hero Verdict Buttons */}
              <div className="scr-actions" role="group" aria-label="Screening verdict">
                <button
                  type="button"
                  className="scr-btn"
                  data-v="pass"
                  data-on={current.myVerdict === 'pass' || undefined}
                  onClick={() => choose(current, 'pass', true)}
                >
                  <span className="scr-btn-top">
                    <span className="scr-btn-dot" />
                    <strong>{t('pass')}</strong>
                    <kbd className="mono">1</kbd>
                  </span>
                  <span className="scr-btn-sub">{t('passSub')}</span>
                </button>

                <button
                  type="button"
                  className="scr-btn"
                  data-v="maybe"
                  data-on={current.myVerdict === 'maybe' || undefined}
                  onClick={() => choose(current, 'maybe', true)}
                >
                  <span className="scr-btn-top">
                    <span className="scr-btn-dot" />
                    <strong>{t('maybe')}</strong>
                    <kbd className="mono">2</kbd>
                  </span>
                  <span className="scr-btn-sub">{t('maybeSub')}</span>
                </button>

                <button
                  type="button"
                  className="scr-btn"
                  data-v="reject"
                  data-on={current.myVerdict === 'reject' || undefined}
                  onClick={() => choose(current, 'reject', true)}
                >
                  <span className="scr-btn-top">
                    <span className="scr-btn-dot" />
                    <strong>{t('reject')}</strong>
                    <kbd className="mono">3</kbd>
                  </span>
                  <span className="scr-btn-sub">{t('rejectSub')}</span>
                </button>
              </div>

              <p className="scr-hint mono">{t('screenKeys')}</p>
            </section>
          ) : null
        ) : (
          /* Overview Large-Card Grid */
          <section className="scr-grid-wrap">
            <div className="scr-filters" role="tablist">
              {([
                ['all', t('filterAll'), teams.length],
                ['pending', t('filterPending'), counts.pending],
                ['pass', t('pass'), counts.pass],
                ['maybe', t('maybe'), counts.maybe],
                ['reject', t('reject'), counts.reject],
              ] as [FilterKey, string, number][]).map(([key, label, n]) => (
                <button
                  type="button"
                  key={key}
                  role="tab"
                  className="scr-flt"
                  data-v={key}
                  aria-selected={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {label} <span className="mono">{n}</span>
                </button>
              ))}
            </div>

            <div className="scr-grid">
              {filteredTeams.map((tm) => (
                <article className="scr-gcard" key={tm.teamId} data-verdict={tm.myVerdict || undefined}>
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
                    {tm.myVerdict && <span className="scr-vtag" data-v={tm.myVerdict}>{verdictLabel(tm.myVerdict)}</span>}
                  </button>

                  <div className="scr-gcard-body">
                    <div className="scr-gcard-head">
                      <div>
                        <h3>{tm.submission?.title || tm.teamName}</h3>
                        <p className="scr-gcard-sub">{tm.teamName} · {tm.members.join(' & ')}</p>
                      </div>
                      {tm.submission?.demoUrl && (
                        <a className="btn btn-sm" href={tm.submission.demoUrl} target="_blank" rel="noreferrer noopener">
                          Demo <Icon name="external" size={12} />
                        </a>
                      )}
                    </div>

                    {tm.keywords && renderKeywords(tm)}
                    {tm.submission?.description && <p className="scr-gcard-desc">{tm.submission.description}</p>}

                    <div className="scr-gcard-btns">
                      {(['pass', 'maybe', 'reject'] as ScreeningVerdict[]).map((v) => (
                        <button
                          type="button"
                          key={v}
                          className="scr-gbtn"
                          data-v={v}
                          data-on={tm.myVerdict === v || undefined}
                          onClick={() => choose(tm, v, false)}
                        >
                          {verdictLabel(v)}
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

/* ═════════════════════════ STAGE 2: FINALS (WEIGHTED RUBRIC SCORING) ═════════════════════════ */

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
  const detailRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const teams = data.teams;
  const criteria = data.criteria;

  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !teams.length) return;
    autoOpened.current = true;
    if (!window.matchMedia('(min-width: 1024px)').matches) return;
    setOpenId((cur) => cur ?? (teams.find((x) => !x.myScores) ?? teams[0]).teamId);
  }, [teams]);

  useEffect(() => {
    detailRef.current?.scrollTo?.({ top: 0 });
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

  const open = teams.find((x) => x.teamId === openId) ?? null;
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
        setOpenId(nx ? nx.teamId : null);
        window.scrollTo({ top: 0 });
      }
    } catch (e) {
      toast(errText(e, lang), 'error');
      if (errCode(e) === 'INVALID_JUDGE') onInvalid();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page jg" data-open={!!open}>
      <TopBar to="#" />
      <div className="jg-body">
        <section className="jg-list">
          <div className="jg-head">
            <div className="eyebrow">
              {t('eyebrow')}
              {data.finalists.length > 0 && ` · ${t('finalistsBadge', { n: teams.length })}`}
            </div>
            <h1 className="h-lg">{t('hello', { name: data.judge.name })}</h1>
            <p className="lead">{t('lead')}</p>
            <div className="jg-progress">
              <div className="jg-bar"><i style={{ transform: `scaleX(${teams.length ? doneCount / teams.length : 0})` }} /></div>
              <span className="num">{t('progress', { done: doneCount, all: teams.length })}</span>
            </div>
            <p className="jg-keys"><kbd>↑</kbd><kbd>↓</kbd>{t('keys')}</p>
            {teams.length > 0 && doneCount === teams.length && <p className="notice" style={{ marginTop: 12 }}>{t('allDone')}</p>}
          </div>
          {teams.length === 0 && <p className="card muted">{t('empty')}</p>}
          <ul className="jg-teams stagger" ref={listRef}>
            {teams.map((tm) => {
              const d = drafts[tm.teamId];
              return (
                <li key={tm.teamId}>
                  <button type="button" className="jg-team" data-on={tm.teamId === openId} data-done={!!tm.myScores} onClick={() => { setOpenId(tm.teamId); window.scrollTo({ top: 0 }); }}>
                    <span className="jg-thumb">{tm.submission?.coverUrl && <img src={tm.submission.coverUrl} alt="" loading="lazy" />}</span>
                    <span className="jg-team-txt">
                      <strong>{tm.submission?.title || tm.teamName}</strong>
                      <span>{tm.teamName} · {tm.members.join(' & ')}</span>
                    </span>
                    {d?.dirty ? <span className="chip chip-warm">{t('draft')}</span>
                      : tm.myScores ? <span className="chip chip-ok num pop"><Icon name="check" size={13} />{weighted(criteria, tm.myScores)}</span>
                      : <span className="chip">{tm.submission ? t('unscored') : t('noWork')}</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="jg-detail" ref={detailRef}>
          {open ? (
            <ScoreForm key={open.teamId} team={open} criteria={criteria} draft={draftOf(open)} saving={saving}
              onBack={() => setOpenId(null)}
              onScore={(id, v) => patch(open, (cur) => ({ scores: { ...cur.scores, [id]: v } }))}
              onComment={(v) => patch(open, () => ({ comment: v }))}
              onSave={(next) => save(open, next)}
              hasNext={teams.some((x) => !x.myScores && x.teamId !== open.teamId)} />
          ) : <div className="jg-pick">{t('pick')}</div>}
        </section>
      </div>
    </div>
  );
}

function ScoreForm(props: {
  team: JudgeTeam; criteria: Criterion[]; draft: Draft; saving: boolean; hasNext: boolean;
  onBack: () => void; onScore: (id: string, v: number) => void; onComment: (v: string) => void; onSave: (next: boolean) => void;
}) {
  const { team, criteria, draft } = props;
  const t = useL();
  const { lang } = useLang();
  const missing = criteria.filter((c) => typeof draft.scores[c.id] !== 'number').length;
  const total = useMemo(() => weighted(criteria, draft.scores), [criteria, draft.scores]);
  const sub = team.submission;

  return (
    <div className="jg-form stagger" data-cols={criteria.length <= 18 || undefined}>
      <button type="button" className="link-btn jg-back" onClick={props.onBack}><Icon name="back" size={16} />{t('back')}</button>
      <article className="jg-work">
        {sub?.coverUrl && <img className="jg-cover" src={sub.coverUrl} alt="" />}
        <h2 className="h-lg">{sub?.title || team.teamName}</h2>
        <p className="jg-by">{team.teamName} · {team.members.join(' & ')}</p>
        {sub?.description && <p className="jg-desc">{sub.description}</p>}
        {!sub && <p className="notice notice-warm">{t('noWork')}</p>}
        {sub?.demoUrl && <a className="btn btn-sm" href={sub.demoUrl} target="_blank" rel="noreferrer noopener"><Icon name="link" size={15} />{t('demo')}</a>}
        {team.keywords ? <Triad result={team.keywords} /> : <p className="muted">{t('noTopic')}</p>}
      </article>

      <h3 className="jg-h">{t('criteria')}</h3>
      {criteria.map((c) => {
        const v = draft.scores[c.id];
        const has = typeof v === 'number';
        const set = (n: number) => props.onScore(c.id, Math.max(0, Math.min(10, Math.round(n * 2) / 2)));
        return (
          <div className="jg-crit" key={c.id} data-set={has}>
            <div className="jg-crit-head">
              <div>
                <strong>{lang === 'zh' ? c.nameZh : c.nameEn}</strong>
                <span className="jg-weight num">{t('weight', { w: c.weight })}</span>
              </div>
              <output className="jg-val num">{has ? v.toFixed(1) : t('notSet')}</output>
            </div>
            <p className="jg-crit-desc">{lang === 'zh' ? c.descZh : c.descEn}</p>
            <div className="jg-ctl">
              <button type="button" className="jg-step" onClick={() => set((has ? v : 0) - 0.5)} aria-label="-0.5"><Icon name="minus" size={20} /></button>
              <input type="range" className="jg-range" min={0} max={10} step={0.5} value={has ? v : 0}
                style={{ '--p': `${(has ? v : 0) * 10}%` } as React.CSSProperties}
                aria-label={lang === 'zh' ? c.nameZh : c.nameEn}
                onChange={(e) => set(Number(e.target.value))} onPointerDown={() => { if (!has) set(0); }} />
              <button type="button" className="jg-step" onClick={() => set((has ? v : 0) + 0.5)} aria-label="+0.5"><Icon name="plus" size={20} /></button>
            </div>
            <div className="jg-ticks num" aria-hidden="true">
              {[0, 2, 4, 6, 8, 10].map((n) => <button type="button" key={n} tabIndex={-1} data-on={has && v === n} onClick={() => set(n)}>{n}</button>)}
            </div>
          </div>
        );
      })}

      <div className="field" style={{ marginTop: 18 }}>
        <label htmlFor="jg-comment">{t('comment')}<span className="hint num">{draft.comment.length}/300</span></label>
        <textarea id="jg-comment" className="textarea" style={{ minHeight: 84 }} maxLength={300} value={draft.comment}
          placeholder={t('commentPh')} onChange={(e) => props.onComment(e.target.value)} />
      </div>

      <div className="jg-savebar">
        <div className="jg-total">
          <span>{missing ? t('touchAll', { n: missing }) : t('total')}</span>
          <strong className="num"><Num value={total} digits={1} ms={260} /></strong>
        </div>
        <button type="button" className="btn btn-primary" disabled={missing > 0 || props.saving} onClick={() => props.onSave(props.hasNext)}>
          {props.saving ? <span className="spinner" /> : props.hasNext ? t('saveNext') : t('save')}
        </button>
      </div>
    </div>
  );
}

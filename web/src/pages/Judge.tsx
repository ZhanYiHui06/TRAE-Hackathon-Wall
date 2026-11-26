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
    eyebrow: '嘉宾评审打分',
    hello: '{name}，您好',
    keys: '切换队伍',
    progress: '已评 {done} / {all}',
    unscored: '待评',
    draft: '未保存',
    invalidTitle: '链接无效',
    invalid: '这个评委链接无效或已被作废，请联系现场工作人员重新获取。',
    demo: '打开演示',
    comment: '评语（选填）',
    commentPh: '给团队或组委会的一句话',
    total: '加权总分',
    save: '保存评分',
    saveNext: '保存，下一支',
    saved: '已保存 · {total} 分',
    touchAll: '还有 {n} 项未打分',
    notSet: '—',
    allDone: '全部评完，辛苦了',
    empty: '还没有已提交的作品可供评分。',
    lblTeam: '队伍',
    lblMembers: '队员',
    lblKeywords: '关键词',
    catScene: '主题',
    catAction: '玩法',
    catTwist: '风格',
    listTitle: '已提交作品列表',
    scoreBoard: '打分板',
  },
  en: {
    eyebrow: 'Guest Judging',
    hello: 'Hello, {name}',
    keys: 'switch teams',
    progress: '{done} of {all} scored',
    unscored: 'To score',
    draft: 'Unsaved',
    invalidTitle: 'Invalid link',
    invalid: 'This judge link is invalid or has been revoked. Please ask the event staff for a new one.',
    demo: 'Open demo',
    comment: 'Comment (optional)',
    commentPh: 'A note for the team or the organisers',
    total: 'Weighted total',
    save: 'Save scores',
    saveNext: 'Save & next',
    saved: 'Saved · {total} pts',
    touchAll: '{n} criteria left to score',
    notSet: '—',
    allDone: 'All teams scored — thank you',
    empty: 'No submitted works to score yet.',
    lblTeam: 'Team',
    lblMembers: 'Members',
    lblKeywords: 'Keywords',
    catScene: 'Theme',
    catAction: 'Mechanic',
    catTwist: 'Style',
    listTitle: 'Submitted Projects',
    scoreBoard: 'Scoring Board',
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
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const scoreRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const load = useCallback(() => {
    api.judge.me(token).then(setData).catch((e) => {
      if (errCode(e) === 'INVALID_JUDGE' || errCode(e) === 'UNAUTHORIZED') setInvalid(true);
      else toast(errText(e, lang), 'error');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  useEffect(load, [load]);

  // Pick up newly submitted or updated projects in real time
  useSSE({ submission: load, reconnect: load }, !invalid);

  useEffect(() => {
    const on = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [load]);

  const teams = data?.teams ?? [];
  const criteria = data?.criteria ?? [];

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

  if (invalid) {
    return (
      <div className="page">
        <TopBar to="#" />
        <main className="wrap"><div className="card" style={{ marginTop: 40 }}><h1 className="h-lg">{t('invalidTitle')}</h1><p className="lead" style={{ marginTop: 10 }}>{t('invalid')}</p></div></main>
      </div>
    );
  }
  if (!data) return <div className="page"><TopBar to="#" /><Loading /></div>;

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
      setData((cur) => cur && {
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
      if (errCode(e) === 'INVALID_JUDGE') setInvalid(true);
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
            {/* LEFT COLUMN: Active Project Info (top) + Submitted Projects List (bottom) */}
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
                  <span className="scr-sec-lbl">{t('listTitle')}</span>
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
                            <span>{tm.teamName} · {tm.members.join('、')}</span>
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

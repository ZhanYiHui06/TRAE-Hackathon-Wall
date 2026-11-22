import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { createT, errCode, errText, useLang } from '../i18n';
import type { Criterion, JudgeMe, JudgeTeam } from '../types';
import { Icon, Loading, TopBar, Triad, toast } from '../components/ui';
import { Num } from '../components/motion';
import './judge.css';

const useL = createT({
  zh: {
    eyebrow: '评委评分',
    hello: '{name}，您好',
    lead: '逐队打分，随时可以回来修改。您只会看到自己的评分。',
    keys: '切换队伍',
    progress: '已评 {done} / {all}',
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
    empty: '还没有队伍可以评分。',
  },
  en: {
    eyebrow: 'Judging',
    hello: 'Hello, {name}',
    lead: 'Score each team — you can come back and adjust any time. You only ever see your own scores.',
    keys: 'switch teams',
    progress: '{done} of {all} scored',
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
    empty: 'No teams to score yet.',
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
  const detailRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  const load = useCallback(() => {
    api.judge.me(token).then(setData).catch((e) => {
      if (errCode(e) === 'INVALID_JUDGE' || errCode(e) === 'UNAUTHORIZED') setInvalid(true);
      else toast(errText(e, lang), 'error');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);
  useEffect(load, [load]);
  // judges keep the tab open for hours — pick up new submissions when they come back to it
  useEffect(() => {
    const on = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [load]);

  const teams = data?.teams ?? [];
  const criteria = data?.criteria ?? [];

  // desktop master–detail: open the first team still to score (phones keep the list-first flow)
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !data || !data.teams.length) return;
    autoOpened.current = true;
    if (!window.matchMedia('(min-width: 1024px)').matches) return;
    setOpenId((cur) => cur ?? (data.teams.find((x) => !x.myScores) ?? data.teams[0]).teamId);
  }, [data]);

  // each pane scrolls on its own on desktop: a newly opened team starts at the top, and stays visible in the list
  useEffect(() => {
    detailRef.current?.scrollTo?.({ top: 0 });
    listRef.current?.querySelector('[data-on="true"]')?.scrollIntoView?.({ block: 'nearest' });
  }, [openId]);

  // ↑ / ↓ switch teams (not while typing or adjusting a slider)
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
      setData((cur) => cur && {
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
      if (errCode(e) === 'INVALID_JUDGE') setInvalid(true);
    } finally {
      setSaving(false);
    }
  };

  if (invalid) {
    return (
      <div className="page">
        <TopBar to="#" />
        <main className="wrap"><div className="card" style={{ marginTop: 40 }}><h1 className="h-lg">{t('invalidTitle')}</h1><p className="lead" style={{ marginTop: 10 }}>{t('invalid')}</p></div></main>
      </div>
    );
  }
  if (!data) return <div className="page"><TopBar to="#" /><Loading /></div>;

  return (
    <div className="page jg" data-open={!!open}>
      <TopBar to="#" />
      <div className="jg-body">
        <section className="jg-list">
          <div className="jg-head">
            <div className="eyebrow">{t('eyebrow')}</div>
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

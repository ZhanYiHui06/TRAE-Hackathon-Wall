import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { api } from '../api';
import { catKey, errText, kwText, useLang, useT } from '../i18n';
import { CATEGORIES, type AdminKeyword, type Category, type Criterion, type PublicParticipant, type Results, type ScreeningResults, type ScreeningVerdict, type TeamWithSubmission } from '../types';
import { Icon, Sheet, toast } from '../components/ui';
import type { AdminCtx } from './Admin';
import { useA } from './copy';

/* ───────────────────────── Keywords ───────────────────────── */

export function KeywordsTab({ run }: AdminCtx) {
  const t = useA();
  const [list, setList] = useState<AdminKeyword[] | null>(null);
  const load = useCallback(() => { api.admin.keywords().then(setList).catch(() => {}); }, []);
  useEffect(load, [load]);
  const act = async (fn: () => Promise<unknown>, ok?: string) => { const r = await run(fn, ok); load(); return r; };

  return (
    <>
      <p className="ad-lead">{t('kwLead')}</p>
      <div className="ad-kw-cols">
        {CATEGORIES.map((c) => (
          <KeywordColumn key={c} category={c} items={(list ?? []).filter((k) => k.category === c)} act={act} />
        ))}
      </div>
    </>
  );
}

function KeywordColumn({ category, items, act }: { category: Category; items: AdminKeyword[]; act: (fn: () => Promise<unknown>, ok?: string) => Promise<boolean> }) {
  const t = useA();
  const tc = useT();
  const [zh, setZh] = useState('');
  const [en, setEn] = useState('');
  const [bulk, setBulk] = useState('');
  const [showBulk, setShowBulk] = useState(false);
  const [editing, setEditing] = useState<{ id: string; zh: string; en: string } | null>(null);
  const bulkCount = bulk.split('\n').filter((l) => l.trim()).length;

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!zh.trim()) return;
    if (await act(() => api.admin.addKeyword(category, zh.trim(), en.trim()), t('added', { n: 1 }))) { setZh(''); setEn(''); }
  };
  const addBulk = async () => {
    if (await act(() => api.admin.bulkKeywords(category, bulk), t('added', { n: bulkCount }))) { setBulk(''); setShowBulk(false); }
  };

  return (
    <section className="ad-kw-col" data-cat={category}>
      <header>
        <h2>{tc(catKey(category))}</h2>
        <span className="muted num">{t('activeCount', { a: items.filter((k) => k.active).length, n: items.length })}</span>
      </header>
      <ul className="ad-kw-list">
        {items.map((k) => (
          <li key={k.id} data-off={!k.active}>
            {editing?.id === k.id ? (
              <form className="ad-kw-edit" onSubmit={async (e) => {
                e.preventDefault();
                if (await act(() => api.admin.patchKeyword(k.id, { zh: editing.zh.trim(), en: editing.en.trim() }), t('saved'))) setEditing(null);
              }}>
                <input className="input input-sm" value={editing.zh} autoFocus onChange={(e) => setEditing({ ...editing, zh: e.target.value })} placeholder={t('zh')} />
                <input className="input input-sm" value={editing.en} onChange={(e) => setEditing({ ...editing, en: e.target.value })} placeholder={t('en')} />
                <div className="ad-row">
                  <button className="btn btn-sm btn-primary">{t('save')}</button>
                  <button type="button" className="btn btn-sm" onClick={() => setEditing(null)}>{t('cancel')}</button>
                </div>
              </form>
            ) : (
              <>
                <div className="ad-kw-txt">
                  <strong>{k.zh}</strong>
                  <span>{k.en}</span>
                </div>
                <div className="ad-kw-act">
                  {k.drawCount > 0 && <span className="chip chip-indigo num">{t('drawCount', { n: k.drawCount })}</span>}
                  <button type="button" className="ad-mini" data-on={k.active} title={k.active ? t('active') : t('inactive')}
                    onClick={() => act(() => api.admin.patchKeyword(k.id, { active: !k.active }))}>{k.active ? t('active') : t('inactive')}</button>
                  <button type="button" className="ad-ico" title={t('edit')} aria-label={t('edit')} onClick={() => setEditing({ id: k.id, zh: k.zh, en: k.en })}><Icon name="edit" size={15} /></button>
                  <button type="button" className="ad-ico" title={t('del')} aria-label={t('del')} disabled={k.drawCount > 0}
                    onClick={() => { if (confirm(t('confirmDel', { name: k.zh }))) act(() => api.admin.deleteKeyword(k.id), t('deleted')); }}><Icon name="trash" size={15} /></button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="ad-kw-add" onSubmit={add}>
        <input className="input input-sm" value={zh} onChange={(e) => setZh(e.target.value)} placeholder={t('zh')} />
        <input className="input input-sm" value={en} onChange={(e) => setEn(e.target.value)} placeholder={t('en')} />
        <button className="btn btn-sm btn-primary" disabled={!zh.trim()}><Icon name="plus" size={14} />{t('add')}</button>
      </form>
      <button type="button" className="link-btn ad-kw-bulk-toggle" onClick={() => setShowBulk(!showBulk)}>{t('bulk')}</button>
      {showBulk && (
        <div className="ad-kw-bulk">
          <textarea className="textarea" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={t('bulkPh')} spellCheck={false} />
          <button type="button" className="btn btn-sm btn-primary" disabled={!bulkCount} onClick={addBulk}>{t('bulkGo', { n: bulkCount })}</button>
        </div>
      )}
    </section>
  );
}

/* ───────────────────────── Teams & participants ───────────────────────── */

export function PeopleTab({ ov, run }: AdminCtx) {
  const t = useA();
  const { lang } = useLang();
  const [q, setQ] = useState('');
  const [editP, setEditP] = useState<PublicParticipant | null>(null);
  const [editT, setEditT] = useState<string | null>(null);
  const query = q.trim().toLowerCase();
  const hit = (...xs: (string | null | undefined)[]) => !query || xs.some((x) => (x ?? '').toLowerCase().includes(query));

  const teams = ov.teams.filter((tm) => hit(tm.name, tm.submission?.title, ...tm.members.map((m) => m.name)));
  const people = ov.participants.filter((p) => hit(p.name, p.className, p.major, p.teamName, ...p.skills));
  const free = useMemo(() => ov.participants.filter((p) => !p.teamId), [ov.participants]);
  const teamEditing = ov.teams.find((x) => x.id === editT) ?? null;

  return (
    <>
      <div className="ad-search">
        <Icon name="search" size={17} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} />
      </div>

      <section className="ad-sec">
        <h2 className="num">{t('teamsN', { n: teams.length })}</h2>
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead><tr><th>{t('teamCol')}</th><th>{t('membersCol')}</th><th>{t('topicCol')}</th><th>{t('workCol')}</th><th>{t('actionsCol')}</th></tr></thead>
            <tbody>
              {teams.map((tm) => (
                <tr key={tm.id}>
                  <td><strong>{tm.name}</strong></td>
                  <td>
                    {tm.members.map((m) => (
                      <div key={m.id} className="ad-member">{m.name}{m.isCaptain && <span className="chip chip-indigo">{t('captain')}</span>}</div>
                    ))}
                  </td>
                  <td className="ad-topic">
                    {tm.keywords ? CATEGORIES.map((c) => <div key={c}>{kwText(tm.keywords![c], lang)}</div>) : <span className="muted">{t('notDrawn')}</span>}
                  </td>
                  <td>
                    {tm.submission ? (
                      <div className="ad-work">
                        {tm.submission.coverUrl && <a href={tm.submission.coverUrl} target="_blank" rel="noreferrer"><img src={tm.submission.coverUrl} alt="" loading="lazy" /></a>}
                        <div>
                          <strong>{tm.submission.title}</strong>
                          {tm.submission.demoUrl && <a href={tm.submission.demoUrl} target="_blank" rel="noreferrer noopener">Demo ↗</a>}
                        </div>
                      </div>
                    ) : <span className="muted">{t('noWork')}</span>}
                  </td>
                  <td>
                    <div className="ad-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setEditT(tm.id)}>{t('edit')}</button>
                      {tm.keywords && <button type="button" className="btn btn-sm" onClick={() => { if (confirm(t('confirmRedraw', { name: tm.name }))) run(() => api.admin.redraw(tm.id), t('done')); }}>{t('redraw')}</button>}
                      {tm.submission && <button type="button" className="btn btn-sm btn-danger" onClick={() => { if (confirm(t('confirmDelWork', { name: tm.name }))) run(() => api.admin.deleteSubmission(tm.id), t('deleted')); }}>{t('delWork')}</button>}
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => { if (confirm(t('confirmDissolve', { name: tm.name }))) run(() => api.admin.deleteTeam(tm.id), t('done')); }}>{t('dissolve')}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ad-sec">
        <h2 className="num">{t('peopleN', { n: people.length })}</h2>
        <div className="ad-table-wrap">
          <table className="ad-table">
            <thead><tr><th>{t('nameCol')}</th><th>{t('majorCol')}</th><th>{t('classCol')}</th><th>{t('skillsCol')}</th><th>{t('teamCol')}</th><th>{t('actionsCol')}</th></tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong></td>
                  <td>{p.major}</td>
                  <td>{p.className}</td>
                  <td>{p.skills.join(' · ')}</td>
                  <td>{p.teamName ?? <span className="muted">{t('noTeam')}</span>}</td>
                  <td>
                    <div className="ad-actions">
                      <button type="button" className="btn btn-sm" onClick={() => setEditP(p)}>{t('edit')}</button>
                      <button type="button" className="btn btn-sm btn-danger" onClick={() => { if (confirm(t('confirmDelPerson', { name: p.name }))) run(() => api.admin.deleteParticipant(p.id), t('deleted')); }}>{t('del')}</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editP && <PersonSheet p={editP} onClose={() => setEditP(null)} run={run} />}
      {teamEditing && <TeamSheet team={teamEditing} free={free} onClose={() => setEditT(null)} run={run} />}
    </>
  );
}

function PersonSheet({ p, onClose, run }: { p: PublicParticipant; onClose: () => void; run: AdminCtx['run'] }) {
  const t = useA();
  const [name, setName] = useState(p.name);
  const [major, setMajor] = useState(p.major);
  const [cls, setCls] = useState(p.className);
  const [skills, setSkills] = useState(p.skills.join(', '));
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const list = skills.split(/[,，、]/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
    if (await run(() => api.admin.patchParticipant(p.id, { name: name.trim(), major: major.trim(), className: cls.trim(), skills: list }), t('saved'))) onClose();
  };
  return (
    <Sheet title={t('editPerson')} onClose={onClose}>
      <form onSubmit={save}>
        <div className="field"><label>{t('nameCol')}</label><input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} /></div>
        <div className="field"><label>{t('majorCol')}</label><input className="input" value={major} maxLength={30} onChange={(e) => setMajor(e.target.value)} /></div>
        <div className="field"><label>{t('classCol')}</label><input className="input" value={cls} maxLength={30} onChange={(e) => setCls(e.target.value)} /></div>
        <div className="field"><label>{t('skillsCol')}<span className="hint">{t('skillsHint')}</span></label><input className="input" value={skills} onChange={(e) => setSkills(e.target.value)} /></div>
        <button className="btn btn-primary btn-block" disabled={!name.trim()}>{t('save')}</button>
      </form>
    </Sheet>
  );
}

function TeamSheet({ team, free, onClose, run }: { team: TeamWithSubmission; free: PublicParticipant[]; onClose: () => void; run: AdminCtx['run'] }) {
  const t = useA();
  const [name, setName] = useState(team.name);
  const [pick, setPick] = useState('');
  return (
    <Sheet title={t('editTeam')} onClose={onClose}>
      <form className="ad-inline" onSubmit={(e) => { e.preventDefault(); run(() => api.admin.patchTeam(team.id, { name: name.trim() }), t('saved')); }}>
        <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} aria-label={t('teamName')} />
        <button className="btn" disabled={!name.trim() || name.trim() === team.name}>{t('rename')}</button>
      </form>
      <ul className="tp-members" style={{ listStyle: 'none', padding: 0, margin: '16px 0', border: '1px solid var(--line)', borderRadius: 12 }}>
        {team.members.map((m) => (
          <li key={m.id} className="ad-member-row">
            <span>{m.name} {m.isCaptain && <span className="chip chip-indigo">{t('captain')}</span>}</span>
            <span className="ad-actions">
              {!m.isCaptain && <button type="button" className="btn btn-sm" onClick={() => run(() => api.admin.patchTeam(team.id, { captainId: m.id }), t('saved'))}>{t('makeCaptain')}</button>}
              <button type="button" className="btn btn-sm btn-danger" onClick={() => { if (confirm(t('confirmRemove', { name: m.name }))) run(() => api.admin.removeMember(team.id, m.id), t('done')).then((ok) => { if (ok && team.members.length === 1) onClose(); }); }}>{t('removeMember')}</button>
            </span>
          </li>
        ))}
      </ul>
      {team.members.length < 2 && (
        <form className="ad-inline" onSubmit={(e) => { e.preventDefault(); if (pick) run(() => api.admin.addMember(team.id, pick), t('done')).then(() => setPick('')); }}>
          <select className="select input" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t('pickMember')}>
            <option value="">{t('pickMember')}</option>
            {free.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.className}</option>)}
          </select>
          <button className="btn" disabled={!pick}>{t('addMember')}</button>
        </form>
      )}
    </Sheet>
  );
}

/* ───────────────────────── Judges ───────────────────────── */

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* insecure context → fallback */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* ignore */ }
  ta.remove();
  return ok;
}

export function JudgesTab({ ov, run }: AdminCtx) {
  const t = useA();
  const [name, setName] = useState('');
  const [revoking, setRevoking] = useState<string | null>(null);
  const [drop, setDrop] = useState(false);
  const target = ov.judges.find((j) => j.id === revoking) ?? null;
  // Prefer the origin the admin is actually using, so links work even if PUBLIC_BASE_URL is off.
  const urlOf = (token: string, url: string) => (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? url : `${location.origin}/judge/${token}`);

  return (
    <>
      <p className="ad-lead">{t('judgesLead')}</p>
      <form className="ad-inline" style={{ maxWidth: 460 }} onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.admin.createJudge(name.trim()), t('done'))) setName(''); }}>
        <input className="input" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} placeholder={t('judgeName')} />
        <button className="btn btn-primary" disabled={!name.trim()}>{t('createJudge')}</button>
      </form>
      <div className="ad-judges">
        {ov.judges.length === 0 && <p className="muted">{t('noJudges')}</p>}
        {ov.judges.map((j) => {
          const url = urlOf(j.token, j.url);
          return (
            <div className="ad-judge" key={j.id} data-off={j.revoked}>
              <div className="ad-judge-head">
                <strong>{j.name}</strong>
                <span className="muted num">{t('scoredN', { s: j.screenedCount ?? 0, n: j.scoredCount })}</span>
                {j.revoked && <span className="chip chip-warm">{t('revoked')}</span>}
              </div>
              <code className="ad-url">{url}</code>
              <div className="ad-row">
                <button type="button" className="btn btn-sm" disabled={j.revoked} onClick={async () => toast((await copyText(url)) ? t('copied') : url, 'ok')}><Icon name="copy" size={14} />{t('copy')}</button>
                {!j.revoked && <button type="button" className="btn btn-sm btn-danger" onClick={() => { setDrop(false); setRevoking(j.id); }}>{t('revoke')}</button>}
              </div>
            </div>
          );
        })}
      </div>
      {target && (
        <Sheet title={t('confirmRevoke', { name: target.name })} onClose={() => setRevoking(null)}>
          <label className="ad-check"><input type="checkbox" checked={drop} onChange={(e) => setDrop(e.target.checked)} />{t('dropScores')}</label>
          <div className="ad-row" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={() => setRevoking(null)}>{t('cancel')}</button>
            <button type="button" className="btn btn-danger" onClick={async () => { if (await run(() => api.admin.revokeJudge(target.id, drop), t('revoked'))) setRevoking(null); }}>{t('revoke')}</button>
          </div>
        </Sheet>
      )}
    </>
  );
}

/* ───────────────────────── Criteria ───────────────────────── */

type CritDraft = Omit<Criterion, 'id'> & { id?: string; key: string };

export function CriteriaTab({ ov, run }: AdminCtx) {
  const t = useA();
  const [rows, setRows] = useState<CritDraft[]>(() => ov.criteria.map((c) => ({ ...c, key: c.id })));
  const [dirty, setDirty] = useState(false);
  // follow server state until the admin starts editing
  useEffect(() => { if (!dirty) setRows(ov.criteria.map((c) => ({ ...c, key: c.id }))); }, [ov.criteria, dirty]);
  const sum = rows.reduce((s, r) => s + (Number(r.weight) || 0), 0);
  const set = (key: string, patch: Partial<CritDraft>) => { setDirty(true); setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r))); };
  const valid = sum === 100 && rows.length > 0 && rows.every((r) => r.nameZh.trim() && Number.isInteger(r.weight) && r.weight >= 0);

  const save = async () => {
    const body = rows.map(({ key: _k, ...r }) => ({ ...r, nameZh: r.nameZh.trim(), nameEn: r.nameEn.trim(), descZh: r.descZh.trim(), descEn: r.descEn.trim() }));
    if (await run(() => api.admin.putCriteria(body), t('saved'))) setDirty(false);
  };

  return (
    <>
      <p className="ad-lead">{t('criteriaLead')}</p>
      <div className="ad-crits">
        {rows.map((r) => (
          <div className="ad-crit" key={r.key}>
            <div className="ad-crit-grid">
              <label><span>{t('cNameZh')}</span><input className="input input-sm" value={r.nameZh} onChange={(e) => set(r.key, { nameZh: e.target.value })} /></label>
              <label><span>{t('cNameEn')}</span><input className="input input-sm" value={r.nameEn} onChange={(e) => set(r.key, { nameEn: e.target.value })} /></label>
              <label className="ad-crit-w"><span>{t('weight')}</span><input className="input input-sm num" type="number" min={0} max={100} step={1} value={Number.isFinite(r.weight) ? r.weight : ''} onChange={(e) => set(r.key, { weight: e.target.value === '' ? NaN : Math.round(Number(e.target.value)) })} /></label>
              <label><span>{t('cDescZh')}</span><textarea className="textarea input-sm" rows={2} value={r.descZh} onChange={(e) => set(r.key, { descZh: e.target.value })} /></label>
              <label><span>{t('cDescEn')}</span><textarea className="textarea input-sm" rows={2} value={r.descEn} onChange={(e) => set(r.key, { descEn: e.target.value })} /></label>
              <button type="button" className="ad-ico ad-crit-del" title={t('del')} aria-label={t('del')} onClick={() => { setDirty(true); setRows((rs) => rs.filter((x) => x.key !== r.key)); }}><Icon name="trash" size={16} /></button>
            </div>
          </div>
        ))}
      </div>
      <div className="ad-crit-foot">
        <button type="button" className="btn btn-sm" onClick={() => { setDirty(true); setRows((rs) => [...rs, { key: `new-${Date.now()}`, nameZh: '', nameEn: '', descZh: '', descEn: '', weight: 0 }]); }}><Icon name="plus" size={14} />{t('addCriterion')}</button>
        <span className={`chip num ${sum === 100 ? 'chip-ok' : 'chip-warm'}`}>{t('sum', { n: Number.isFinite(sum) ? sum : 0 })}</span>
        <button type="button" className="btn btn-primary" disabled={!valid || !dirty} onClick={save}>{t('saveCriteria')}</button>
      </div>
    </>
  );
}

/* ───────────────────────── Results ───────────────────────── */

export function ResultsTab({ ov, run }: AdminCtx) {
  const t = useA();
  const { lang } = useLang();
  const [subTab, setSubTab] = useState<'screening' | 'finals'>(() => (ov.settings.judgeStage === 'finals' ? 'finals' : 'screening'));
  const [res, setRes] = useState<Results | null>(null);
  const [scr, setScr] = useState<ScreeningResults | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(ov.finalists));
  const [pickedDirty, setPickedDirty] = useState(false);

  const loadFinals = useCallback(() => {
    api.admin.results().then(setRes).catch((e) => toast(errText(e, lang), 'error'));
  }, [lang]);
  const loadScreening = useCallback(() => {
    api.admin.screening().then((d) => {
      setScr(d);
      if (!pickedDirty) setPicked(new Set(d.finalists));
    }).catch((e) => toast(errText(e, lang), 'error'));
  }, [lang, pickedDirty]);

  useEffect(() => {
    if (subTab === 'screening') loadScreening();
    else loadFinals();
  }, [subTab, loadScreening, loadFinals]);

  const fmt = (n: number | null | undefined) => (typeof n === 'number' ? n.toFixed(1) : '—');
  const vLabel = (v: ScreeningVerdict | null | undefined) =>
    v === 'pass' ? t('passCol') : v === 'maybe' ? t('maybeCol') : v === 'reject' ? t('rejectCol') : '—';

  const togglePick = (teamId: string) => {
    setPickedDirty(true);
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(teamId)) next.delete(teamId);
      else next.add(teamId);
      return next;
    });
  };

  const selectTop10 = () => {
    if (!scr) return;
    setPickedDirty(true);
    setPicked(new Set(scr.rows.slice(0, 10).map((r) => r.teamId)));
  };

  const saveFinalists = async () => {
    if (!scr) return;
    // Preserve ranked order from screening table
    const orderedIds = scr.rows.filter((r) => picked.has(r.teamId)).map((r) => r.teamId);
    const ok = await run(() => api.admin.setFinalists(orderedIds), t('finalistsSaved', { n: orderedIds.length }));
    if (ok) {
      setPickedDirty(false);
      loadScreening();
    }
  };

  return (
    <>
      <div className="ad-subtabs" role="tablist">
        <button type="button" role="tab" aria-selected={subTab === 'screening'} onClick={() => setSubTab('screening')}>
          {t('screeningTab')}
        </button>
        <button type="button" role="tab" aria-selected={subTab === 'finals'} onClick={() => setSubTab('finals')}>
          {t('finalsTab')}
        </button>
      </div>

      {subTab === 'screening' ? (
        <>
          <p className="ad-lead">{t('screeningLead')}</p>
          <div className="ad-row" style={{ marginBottom: 16 }}>
            <button type="button" className="btn btn-sm" onClick={loadScreening}><Icon name="replay" size={14} />{t('refresh')}</button>
            <button type="button" className="btn btn-sm" onClick={selectTop10} disabled={!scr || scr.rows.length === 0}>{t('lockTop10')}</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={saveFinalists} disabled={!scr || (!pickedDirty && picked.size === ov.finalists.length)}>
              {t('saveFinalists', { n: picked.size })}
            </button>
            {ov.settings.judgeStage !== 'finals' && (
              <button type="button" className="btn btn-sm btn-white" onClick={() => run(() => api.admin.settings({ judgeStage: 'finals' }), t('saved'))}>
                {t('switchToFinals')} →
              </button>
            )}
            <button type="button" className="btn btn-sm" onClick={() => api.admin.exportCsv('screening').catch((e) => toast(errText(e, lang), 'error'))}>
              {t('exScreening')}
            </button>
          </div>

          {scr && scr.rows.length === 0 && <p className="muted">{t('noScreening')}</p>}
          {scr && scr.rows.length > 0 && (
            <div className="ad-table-wrap">
              <table className="ad-table ad-results ad-scr-table">
                <thead>
                  <tr>
                    <th>{t('finalistCol')}</th>
                    <th>{t('rank')}</th>
                    <th>{t('teamCol')}</th>
                    <th>{t('work')}</th>
                    <th className="r">{t('passCol')}</th>
                    <th className="r">{t('maybeCol')}</th>
                    <th className="r">{t('rejectCol')}</th>
                    <th className="r">{t('ptsCol')}</th>
                    {scr.judges.map((j) => <th key={j.id} className="r">{j.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {scr.rows.map((r, i) => (
                    <Fragment key={r.teamId}>
                      {i === 10 && (
                        <tr className="ad-cutoff">
                          <td colSpan={8 + scr.judges.length}><span>{t('top10Line')}</span></td>
                        </tr>
                      )}
                      <tr data-top={picked.has(r.teamId)} data-in={picked.has(r.teamId) || undefined}>
                        <td>
                          <input
                            type="checkbox"
                            className="ad-fin-chk"
                            checked={picked.has(r.teamId)}
                            onChange={() => togglePick(r.teamId)}
                            aria-label={r.teamName}
                          />
                        </td>
                        <td className="num"><span className="ad-rank">{r.voteCount ? r.rank : i + 1}</span></td>
                        <td>
                          <strong>{r.teamName}</strong>
                          <div className="muted">{r.members.join(' · ')}</div>
                        </td>
                        <td>{r.title || <span className="muted">—</span>}</td>
                        <td className="r num ad-v-pass">{r.passCount}</td>
                        <td className="r num ad-v-maybe">{r.maybeCount}</td>
                        <td className="r num muted">{r.rejectCount}</td>
                        <td className="r num"><strong className="ad-total">{r.points}</strong></td>
                        {scr.judges.map((j) => {
                          const v = r.perJudge[j.id];
                          return (
                            <td key={j.id} className="r">
                              {v ? <span className="ad-vchip" data-v={v}>{vLabel(v)}</span> : <span className="muted">—</span>}
                            </td>
                          );
                        })}
                      </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          <p className="ad-lead">{t('resultsLead')}</p>
          <div className="ad-row" style={{ marginBottom: 16 }}>
            <button type="button" className="btn btn-sm" onClick={loadFinals}><Icon name="replay" size={14} />{t('refresh')}</button>
            <button type="button" className="btn btn-sm" onClick={() => api.admin.exportCsv('results').catch((e) => toast(errText(e, lang), 'error'))}>{t('exResults')}</button>
          </div>
          {res && res.rows.length === 0 && <p className="muted">{t('noResults')}</p>}
          {res && res.rows.length > 0 && (
            <div className="ad-table-wrap">
              <table className="ad-table ad-results">
                <thead>
                  <tr>
                    <th rowSpan={2}>{t('rank')}</th><th rowSpan={2}>{t('teamCol')}</th><th rowSpan={2}>{t('work')}</th>
                    <th rowSpan={2} className="r">{t('judgeCount')}</th><th rowSpan={2} className="r">{t('avg')}</th>
                    {res.criteria.length > 0 && <th colSpan={res.criteria.length} className="grp">{t('perCriterion')}</th>}
                    {res.judges.length > 0 && <th colSpan={res.judges.length} className="grp">{t('perJudge')}</th>}
                  </tr>
                  <tr>
                    {res.criteria.map((c) => <th key={c.id} className="r sub">{lang === 'zh' ? c.nameZh : c.nameEn}<i className="num"> {c.weight}%</i></th>)}
                    {res.judges.map((j) => <th key={j.id} className="r sub">{j.name}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {res.rows.map((r) => (
                    <tr key={r.teamId} data-top={r.rank <= 3 && r.judgeCount > 0}>
                      <td className="num"><span className="ad-rank">{r.judgeCount ? r.rank : '—'}</span></td>
                      <td><strong>{r.teamName}</strong><div className="muted">{r.members.join(' · ')}</div></td>
                      <td>{r.title || <span className="muted">—</span>}</td>
                      <td className="r num">{r.judgeCount}</td>
                      <td className="r num"><strong className="ad-total">{r.judgeCount ? fmt(r.avgTotal) : '—'}</strong></td>
                      {res.criteria.map((c) => <td key={c.id} className="r num">{r.judgeCount ? fmt(r.perCriterion?.[c.id]) : '—'}</td>)}
                      {res.judges.map((j) => <td key={j.id} className="r num">{fmt(r.perJudge?.[j.id])}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ───────────────────────── Danger zone ───────────────────────── */

export function DangerTab({ run }: AdminCtx) {
  const t = useA();
  const [text, setText] = useState('');
  const [keep, setKeep] = useState(true);
  return (
    <section className="ad-danger">
      <h2>{t('dangerTitle')}</h2>
      <p className="ad-lead">{t('dangerLead')}</p>
      <label className="ad-check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />{t('keepJudges')}</label>
      <div className="ad-inline" style={{ marginTop: 14 }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('typeReset')} autoCapitalize="characters" spellCheck={false} />
        <button type="button" className="btn btn-danger" disabled={text !== 'RESET'}
          onClick={async () => { if (await run(() => api.admin.reset(keep), t('resetDone'))) setText(''); }}>{t('resetGo')}</button>
      </div>
    </section>
  );
}

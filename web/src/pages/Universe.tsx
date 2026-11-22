import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api';
import { createT, errCode, errText, phaseOf, useLang, useT } from '../i18n';
import { useMeLive } from '../live';
import { throttle } from '../sse';
import type { Invite, PublicParticipant, PublicTeam } from '../types';
import { Brand, Icon, LangToggle, Sheet, Triad, toast } from '../components/ui';
import { GlowBorder } from '../components/GlowBorder';
import { UniverseCanvas } from '../universe/UniverseCanvas';
import type { UniverseEngine } from '../universe/engine';
import './universe-page.css';

const useL = createT({
  zh: {
    searchPh: '搜索姓名或擅长',
    noMatch: '没有找到匹配的星球',
    matches: '{n} 颗星球',
    count: '{p} 人已签到 · {t} 支队伍',
    welcome: '{name}，你的星球已点亮',
    arrived: '{name} 的星球刚刚点亮',
    fit: '看全景', locate: '回到我', zoomIn: '放大', zoomOut: '缩小',
    myTeam: '我的队伍', noTeam: '还没有队伍', teamBtnHint: '组队 · 邀请',
    invitesBadge: '{n} 个邀请',
    goDraw: '去抽题', waitDraw: '看抽题', viewTopic: '查看题目', goSubmit: '提交作品', viewWork: '查看作品',
    // planet card
    solo: '尚未组队', inTeam: '队伍 · {name}', teamOpen: '还差一位队友', teamFull: '已满员',
    thisIsYou: '这是你的星球', teammate: '你的队友',
    invite: '邀请组队', invited: '已发出邀请', cancelInvite: '撤回邀请',
    acceptFrom: '接受 TA 的邀请', theyInvited: '{name} 邀请你加入「{team}」',
    cantCaptain: '只有队长可以发出邀请',
    cantFull: '你的队伍已满员',
    cantLocked: '队伍抽题后不能再调整成员',
    cantTarget: 'TA 已经有队友了',
    cantClosed: '组队环节尚未开放',
    noSkills: '还没填写擅长',
    // team panel
    teamTitle: '组队',
    teamLead: '每队 1–2 人。创建者是队长，负责起名、抽题和提交作品。',
    createSolo: '创建队伍', createSoloHint: '一个人也可以成队，之后仍能邀请一位队友。',
    teamNamePh: '给队伍起个名字', teamName: '队名',
    nameFirst: '先起个队名', nameFirstLead: '创建队伍后，邀请会立即发给 {name}。',
    createAndInvite: '创建并邀请',
    orTap: '或者回到宇宙，点一颗星球，邀请 TA 组队。',
    members: '成员', rename: '改名', leave: '退出队伍', leaveConfirm: '确认退出？', leaveSoloConfirm: '确认解散？', dissolve: '解散队伍',
    waitingMate: '等待队友加入（可在宇宙中邀请）',
    locked: '已抽题，队伍已锁定',
    incoming: '收到的邀请', outgoing: '发出的邀请',
    inviteFrom: '{from} 邀请你加入', accept: '接受', decline: '婉拒', cancel: '撤回',
    waitingFor: '等待 {name} 回应',
    acceptWarn: '接受后，你当前的单人队伍会自动解散。',
    created: '队伍已创建', inviteSent: '邀请已发给 {name}', joined: '已加入「{team}」', left: '已退出队伍', renamed: '队名已更新',
    drawOpenNow: '抽题已开放',
    topic: '题目',
  },
  en: {
    searchPh: 'Search a name or skill',
    noMatch: 'No matching planets',
    matches: '{n} planets',
    count: '{p} checked in · {t} teams',
    welcome: '{name}, your planet is lit',
    arrived: '{name}’s planet just lit up',
    fit: 'Show all', locate: 'Find me', zoomIn: 'Zoom in', zoomOut: 'Zoom out',
    myTeam: 'My team', noTeam: 'No team yet', teamBtnHint: 'Team up · invite',
    invitesBadge: '{n} invites',
    goDraw: 'Draw topic', waitDraw: 'Watch the draw', viewTopic: 'View topic', goSubmit: 'Submit work', viewWork: 'View work',
    solo: 'No team yet', inTeam: 'Team · {name}', teamOpen: 'One seat open', teamFull: 'Full',
    thisIsYou: 'This is your planet', teammate: 'Your teammate',
    invite: 'Invite to team', invited: 'Invite sent', cancelInvite: 'Withdraw invite',
    acceptFrom: 'Accept their invite', theyInvited: '{name} invited you to “{team}”',
    cantCaptain: 'Only the captain can send invites',
    cantFull: 'Your team is already full',
    cantLocked: 'Members can’t change after the draw',
    cantTarget: 'They already have a teammate',
    cantClosed: 'Teaming is not open yet',
    noSkills: 'No skills listed yet',
    teamTitle: 'Team up',
    teamLead: 'Teams are 1–2 people. The creator is captain — naming the team, drawing the topic and submitting the work.',
    createSolo: 'Create team', createSoloHint: 'Going solo is fine — you can still invite one teammate later.',
    teamNamePh: 'Name your team', teamName: 'Team name',
    nameFirst: 'Name your team first', nameFirstLead: 'Once the team exists, the invite goes straight to {name}.',
    createAndInvite: 'Create and invite',
    orTap: 'Or go back to the universe, tap a planet and invite them.',
    members: 'Members', rename: 'Rename', leave: 'Leave team', leaveConfirm: 'Confirm leave?', leaveSoloConfirm: 'Confirm disband?', dissolve: 'Disband team',
    waitingMate: 'Waiting for a teammate (invite one from the universe)',
    locked: 'Topic drawn — the team is locked',
    incoming: 'Invites for you', outgoing: 'Invites you sent',
    inviteFrom: '{from} invites you to join', accept: 'Accept', decline: 'Decline', cancel: 'Withdraw',
    waitingFor: 'Waiting for {name}',
    acceptWarn: 'Accepting will disband your current solo team.',
    created: 'Team created', inviteSent: 'Invite sent to {name}', joined: 'You joined “{team}”', left: 'You left the team', renamed: 'Team renamed',
    drawOpenNow: 'The draw is open',
    topic: 'Topic',
  },
});

export default function Universe() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const loc = useLocation();
  const engine = useRef<UniverseEngine | null>(null);
  const [people, setPeople] = useState<PublicParticipant[] | null>(null);
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [namePrompt, setNamePrompt] = useState<PublicParticipant | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  const loadPeople = useCallback(() => { api.participants().then(setPeople).catch(() => {}); }, []);
  const loadTeams = useCallback(() => { api.teams().then(setTeams).catch(() => {}); }, []);
  const loadAll = useCallback(() => { loadPeople(); loadTeams(); }, [loadPeople, loadTeams]);
  const peopleSoon = useMemo(() => throttle(loadPeople, 1000), [loadPeople]);
  const allSoon = useMemo(() => throttle(loadAll, 1000), [loadAll]);

  const { me, settings, refresh, offline } = useMeLive({
    participants: peopleSoon, teams: allSoon, draw: allSoon, redraw: allSoon, submission: allSoon, reconnect: loadAll,
  });
  useEffect(loadAll, [loadAll]);

  // the page is a fixed full-viewport stage: stop the document from scrolling underneath it
  useEffect(() => {
    const el = document.documentElement;
    const prev = el.style.overflow;
    el.style.overflow = 'hidden';
    return () => { el.style.overflow = prev; };
  }, []);

  const welcomed = useRef(false);
  useEffect(() => {
    if (me && !welcomed.current && (loc.state as { fresh?: boolean } | null)?.fresh) {
      welcomed.current = true;
      toast(t('welcome', { name: me.participant.name }), 'ok');
    }
  }, [me, loc.state, t]);

  // announce drawOpen once when it flips on
  const prevDraw = useRef<boolean | null>(null);
  useEffect(() => {
    if (!settings) return;
    if (prevDraw.current === false && settings.drawOpen) toast(t('drawOpenNow'), 'ok');
    prevDraw.current = settings.drawOpen;
  }, [settings, t]);

  const meId = me?.participant.id ?? null;
  const byId = useMemo(() => new Map((people ?? []).map((p) => [p.id, p])), [people]);
  const teamById = useMemo(() => new Map((teams ?? []).map((x) => [x.id, x])), [teams]);
  const sel = selected ? byId.get(selected) ?? null : null;

  /* search */
  const query = q.trim().toLowerCase();
  const found = useMemo(() => {
    if (!query || !people) return null;
    return people.filter((p) =>
      p.name.toLowerCase().includes(query) ||
      p.skills.some((s) => s.toLowerCase().includes(query)) ||
      (p.teamName ?? '').toLowerCase().includes(query));
  }, [query, people]);
  const matchSet = useMemo(() => (found ? new Set(found.map((p) => p.id)) : null), [found]);
  useEffect(() => {
    if (!found || !found.length) return;
    const id = window.setTimeout(() => engine.current?.focusMany(found.map((p) => p.id)), 280);
    return () => window.clearTimeout(id);
  }, [found]);

  const pick = useCallback((id: string | null) => {
    setSelected(id);
    if (id) engine.current?.focus(id, 1.25, true);
  }, []);

  /* actions */
  const run = async (fn: () => Promise<unknown>, okMsg?: string) => {
    if (busy) return false;
    setBusy(true);
    try {
      await fn();
      if (okMsg) toast(okMsg, 'ok');
      await refresh();
      loadAll();
      return true;
    } catch (e) {
      toast(errText(e, lang), 'error');
      refresh();
      return false;
    } finally {
      setBusy(false);
    }
  };

  const invite = async (target: PublicParticipant) => {
    if (!me) return;
    if (!me.team) { setNamePrompt(target); return; }
    if (busy) return;
    setBusy(true);
    try {
      await api.invite(target.id);
      toast(t('inviteSent', { name: target.name }), 'ok');
    } catch (e) {
      if (errCode(e) === 'NEED_TEAM') setNamePrompt(target);
      else toast(errText(e, lang), 'error');
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const createThenInvite = async (name: string) => {
    const target = namePrompt;
    if (!target) return;
    const ok = await run(async () => {
      await api.createTeam(name);
      await api.invite(target.id);
    }, t('inviteSent', { name: target.name }));
    if (ok) setNamePrompt(null);
  };

  const team = me?.team ?? null;
  const isCaptain = !!team && team.captainId === meId;
  const invitesIn = me?.invitesIn ?? [];
  const phase = phaseOf(settings);

  let cta: { to: string; label: string; warm?: boolean } | null = null;
  if (team) {
    if (!team.keywords && settings?.drawOpen) cta = { to: '/draw', label: isCaptain ? t('goDraw') : t('waitDraw'), warm: true };
    else if (team.keywords && settings?.submissionOpen) cta = { to: '/submit', label: team.submission ? t('viewWork') : isCaptain ? t('goSubmit') : t('viewWork'), warm: !team.submission && isCaptain };
    else if (team.keywords) cta = { to: '/draw', label: t('viewTopic') };
  }

  return (
    <div className="up">
      <UniverseCanvas people={people} teams={teams} meId={meId} mode="interactive" selected={selected}
        matches={matchSet} meLabel={tc('common.me')} onSelect={pick} engineRef={engine} />

      <header className="up-top">
        <div className="up-top-row">
          <Brand to="/universe" />
          <div className="topbar-actions">
            <LangToggle />
          </div>
        </div>
        <GlowBorder className="up-search-glow" radius={12}>
          <div className="up-search">
            <Icon name="search" size={18} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPh')} enterKeyHint="search"
              aria-label={t('searchPh')} />
            {q && <button type="button" className="up-search-x" onClick={() => setQ('')} aria-label={tc('common.close')}><Icon name="close" size={16} /></button>}
          </div>
        </GlowBorder>
        {found && (
          <div className="up-results">
            <div className="up-results-head num">{found.length ? t('matches', { n: found.length }) : t('noMatch')}</div>
            {found.slice(0, 30).map((p) => (
              <button type="button" key={p.id} className="up-result" data-on={p.id === selected} onClick={() => pick(p.id)}>
                <span className="up-result-name">{p.name}</span>
                <span className="up-result-meta">{p.skills.join(' · ') || p.major}</span>
              </button>
            ))}
          </div>
        )}
        {offline && <div className="up-offline">{tc('common.offline')}</div>}
      </header>

      <div className="up-tools" data-lift={!!sel}>
        <button type="button" className="icon-btn" onClick={() => engine.current?.zoomBy(1.4)} aria-label={t('zoomIn')} title={t('zoomIn')}><Icon name="plus" size={18} /></button>
        <button type="button" className="icon-btn" onClick={() => engine.current?.zoomBy(1 / 1.4)} aria-label={t('zoomOut')} title={t('zoomOut')}><Icon name="minus" size={18} /></button>
        <button type="button" className="icon-btn" onClick={() => { setSelected(null); engine.current?.fit(); }} aria-label={t('fit')} title={t('fit')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
        </button>
        {meId && <button type="button" className="icon-btn up-me-btn" onClick={() => pick(meId)} aria-label={t('locate')} title={t('locate')}><Icon name="target" size={18} /></button>}
      </div>

      {sel && me && (
        <PlanetCard key={sel.id} p={sel} team={sel.teamId ? teamById.get(sel.teamId) ?? null : null}
          onClose={() => setSelected(null)} busy={busy}
          me={me} teamingOpen={settings?.teamingOpen ?? true}
          onInvite={() => invite(sel)}
          onCancel={(inv) => run(() => api.cancelInvite(inv.id))}
          onAccept={(inv) => run(() => api.acceptInvite(inv.id), t('joined', { team: inv.teamName }))}
          onOpenTeam={() => setPanel(true)} />
      )}

      <footer className="up-dock" data-hidden={!!sel}>
        <div className="up-count num">
          <span className="up-phase" data-warm={phase === 'draw'}>{tc(`phase.${phase}`)}</span>
          {t('count', { p: people?.length ?? 0, t: teams?.length ?? 0 })}
        </div>
        <div className="up-dock-row">
          <button type="button" className="up-team-btn" onClick={() => setPanel(true)}>
            <span className="up-team-ico"><Icon name="team" size={20} />{invitesIn.length > 0 && <i className="up-dot" />}</span>
            <span className="up-team-txt">
              <strong>{team ? team.name : t('noTeam')}</strong>
              <span className="num">
                {invitesIn.length > 0 ? t('invitesBadge', { n: invitesIn.length }) : team ? `${t('myTeam')} · ${team.members.length}/2` : t('teamBtnHint')}
              </span>
            </span>
          </button>
          {cta && <Link to={cta.to} className={`btn ${cta.warm ? 'btn-warm' : ''} up-cta`}>{cta.label}<Icon name="arrow" size={16} /></Link>}
        </div>
      </footer>

      {panel && me && (
        <TeamPanel me={me} busy={busy} onClose={() => setPanel(false)} drawOpen={!!settings?.drawOpen}
          onCreate={(name) => run(() => api.createTeam(name), t('created'))}
          onRename={(name) => run(() => api.renameTeam(name), t('renamed'))}
          onLeave={() => run(() => api.leaveTeam(), t('left'))}
          onAccept={(inv) => run(() => api.acceptInvite(inv.id), t('joined', { team: inv.teamName }))}
          onDecline={(inv) => run(() => api.declineInvite(inv.id))}
          onCancel={(inv) => run(() => api.cancelInvite(inv.id))} />
      )}

      {namePrompt && (
        <Sheet side title={t('nameFirst')} onClose={() => setNamePrompt(null)}>
          <p className="lead" style={{ marginBottom: 16 }}>{t('nameFirstLead', { name: namePrompt.name })}</p>
          <NameForm placeholder={t('teamNamePh')} cta={t('createAndInvite')} busy={busy} onSubmit={createThenInvite} />
        </Sheet>
      )}
    </div>
  );
}

function NameForm({ initial = '', placeholder, cta, busy, onSubmit }: { initial?: string; placeholder: string; cta: string; busy: boolean; onSubmit: (name: string) => void }) {
  const [v, setV] = useState(initial);
  const submit = (e: FormEvent) => { e.preventDefault(); if (v.trim()) onSubmit(v.trim()); };
  return (
    <form className="up-nameform" onSubmit={submit}>
      <input className="input" value={v} maxLength={20} autoFocus placeholder={placeholder} onChange={(e) => setV(e.target.value)} />
      <button className="btn btn-primary" disabled={!v.trim() || busy}>{cta}</button>
    </form>
  );
}

type Me = NonNullable<ReturnType<typeof useMeLive>['me']>;

function PlanetCard(props: {
  p: PublicParticipant; team: PublicTeam | null; me: Me; busy: boolean; teamingOpen: boolean;
  onClose: () => void; onInvite: () => void; onCancel: (i: Invite) => void; onAccept: (i: Invite) => void; onOpenTeam: () => void;
}) {
  const { p, team, me } = props;
  const t = useL();
  const tc = useT();
  const myTeam = me.team;
  const isSelf = p.id === me.participant.id;
  const isMate = !!myTeam && myTeam.members.some((m) => m.id === p.id) && !isSelf;
  const sent = me.invitesOut.find((i) => i.toId === p.id);
  const received = me.invitesIn.find((i) => i.fromId === p.id);
  const size = team?.members.length ?? 0;

  let block = '';
  if (!isSelf && !isMate && !sent && !received) {
    if (!props.teamingOpen) block = t('cantClosed');
    else if (myTeam && myTeam.captainId !== me.participant.id) block = t('cantCaptain');
    else if (myTeam && myTeam.members.length >= 2) block = t('cantFull');
    else if (myTeam?.keywords) block = t('cantLocked');
    else if (size >= 2 || team?.keywords) block = t('cantTarget');
  }

  return (
    <aside className="pcard" role="dialog" aria-label={p.name}>
      <button type="button" className="sheet-close pcard-close" onClick={props.onClose} aria-label={tc('common.close')}><Icon name="close" size={18} /></button>
      <div className="pcard-name">{p.name}</div>
      <div className="pcard-meta">{[p.major, p.className].filter(Boolean).join(' · ')}</div>
      <div className="chips pcard-skills">
        {p.skills.length ? p.skills.map((s) => <span className="chip" key={s}>{s}</span>) : <span className="muted" style={{ fontSize: 13 }}>{t('noSkills')}</span>}
      </div>
      <div className="pcard-team">
        {team ? (
          <>
            <span className="chip chip-indigo">{t('inTeam', { name: team.name })}</span>
            <span className="muted num">{size}/2 · {size >= 2 ? t('teamFull') : t('teamOpen')}</span>
          </>
        ) : <span className="chip">{t('solo')}</span>}
      </div>
      {team && team.members.length > 1 && (
        <div className="pcard-mates">{team.members.map((m) => m.name + (m.isCaptain ? ` (${tc('common.captain')})` : '')).join(' · ')}</div>
      )}

      <div className="pcard-actions">
        {isSelf ? (
          <button type="button" className="btn btn-block" onClick={props.onOpenTeam}><Icon name="team" size={18} />{t('thisIsYou')} · {t('myTeam')}</button>
        ) : isMate ? (
          <div className="notice">{t('teammate')}</div>
        ) : received ? (
          <>
            <p className="pcard-note">{t('theyInvited', { name: received.fromName, team: received.teamName })}</p>
            <button type="button" className="btn btn-primary btn-block" disabled={props.busy} onClick={() => props.onAccept(received)}>{t('acceptFrom')}</button>
          </>
        ) : sent ? (
          <button type="button" className="btn btn-block" disabled={props.busy} onClick={() => props.onCancel(sent)}>{t('invited')} · {t('cancelInvite')}</button>
        ) : block ? (
          <p className="pcard-note">{block}</p>
        ) : (
          <button type="button" className="btn btn-primary btn-block" disabled={props.busy} onClick={props.onInvite}>{t('invite')}</button>
        )}
      </div>
    </aside>
  );
}

function TeamPanel(props: {
  me: Me; busy: boolean; drawOpen: boolean; onClose: () => void;
  onCreate: (name: string) => void; onRename: (name: string) => Promise<boolean>; onLeave: () => Promise<boolean>;
  onAccept: (i: Invite) => void; onDecline: (i: Invite) => void; onCancel: (i: Invite) => void;
}) {
  const { me, busy } = props;
  const t = useL();
  const tc = useT();
  const team = me.team;
  const meId = me.participant.id;
  const isCaptain = team?.captainId === meId;
  const [renaming, setRenaming] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const soloCaptain = !!team && team.members.length === 1;

  return (
    <Sheet side title={t('teamTitle')} onClose={props.onClose}>
      {me.invitesIn.length > 0 && (
        <section className="tp-sec">
          <h3 className="tp-h">{t('incoming')}</h3>
          {me.invitesIn.map((inv) => (
            <div className="tp-invite" key={inv.id}>
              <div className="tp-invite-txt">
                <span className="muted">{t('inviteFrom', { from: inv.fromName })}</span>
                <strong>{inv.teamName}</strong>
              </div>
              <div className="tp-invite-act">
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => props.onDecline(inv)}>{t('decline')}</button>
                <button type="button" className="btn btn-sm btn-primary" disabled={busy || !!team?.keywords || (!!team && team.members.length > 1)} onClick={() => props.onAccept(inv)}>{t('accept')}</button>
              </div>
            </div>
          ))}
          {soloCaptain && !team?.keywords && <p className="tp-hint">{t('acceptWarn')}</p>}
        </section>
      )}

      {team ? (
        <section className="tp-sec">
          <h3 className="tp-h">{t('myTeam')}</h3>
          {renaming ? (
            <NameForm initial={team.name} placeholder={t('teamNamePh')} cta={tc('common.save')} busy={busy}
              onSubmit={async (name) => { if (await props.onRename(name)) setRenaming(false); }} />
          ) : (
            <div className="tp-name">
              <strong>{team.name}</strong>
              {isCaptain && !team.keywords && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRenaming(true)}><Icon name="edit" size={15} />{t('rename')}</button>
              )}
            </div>
          )}
          <ul className="tp-members">
            {team.members.map((m) => (
              <li key={m.id}>
                <span>{m.name}{m.id === meId && <span className="muted"> · {tc('common.me')}</span>}</span>
                {m.isCaptain && <span className="chip chip-indigo">{tc('common.captain')}</span>}
              </li>
            ))}
            {team.members.length < 2 && !team.keywords && <li className="tp-empty">{t('waitingMate')}</li>}
          </ul>
          {team.keywords ? (
            <>
              <p className="tp-hint">{t('locked')}</p>
              <Triad result={team.keywords} />
            </>
          ) : (
            <div className="tp-row">
              {props.drawOpen && <Link to="/draw" className="btn btn-primary" style={{ flex: 1 }}>{isCaptain ? t('goDraw') : t('waitDraw')}</Link>}
              <button type="button" className="btn btn-danger" disabled={busy}
                onClick={async () => { if (!confirmLeave) { setConfirmLeave(true); return; } if (await props.onLeave()) setConfirmLeave(false); }}>
                {confirmLeave ? (soloCaptain ? t('leaveSoloConfirm') : t('leaveConfirm')) : soloCaptain ? t('dissolve') : t('leave')}
              </button>
            </div>
          )}
        </section>
      ) : (
        <section className="tp-sec">
          <p className="lead" style={{ marginBottom: 14 }}>{t('teamLead')}</p>
          <label className="label" style={{ marginBottom: 6 }}>{t('teamName')}</label>
          <NameForm placeholder={t('teamNamePh')} cta={t('createSolo')} busy={busy} onSubmit={props.onCreate} />
          <p className="tp-hint">{t('createSoloHint')}</p>
          <p className="tp-hint">{t('orTap')}</p>
        </section>
      )}

      {me.invitesOut.length > 0 && (
        <section className="tp-sec">
          <h3 className="tp-h">{t('outgoing')}</h3>
          {me.invitesOut.map((inv) => (
            <div className="tp-invite" key={inv.id}>
              <div className="tp-invite-txt"><span>{t('waitingFor', { name: inv.toName })}</span></div>
              <div className="tp-invite-act">
                <button type="button" className="btn btn-sm" disabled={busy} onClick={() => props.onCancel(inv)}>{t('cancel')}</button>
              </div>
            </div>
          ))}
        </section>
      )}
    </Sheet>
  );
}

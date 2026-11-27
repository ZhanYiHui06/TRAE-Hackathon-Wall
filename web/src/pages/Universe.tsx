import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { createT, errCode, errText, kwText, phaseOf, useLang, useT } from '../i18n';
import { useMeLive } from '../live';
import { throttle } from '../sse';
import { CATEGORIES, type Invite, type PublicParticipant, type PublicTeam } from '../types';
import { GlowBorder } from '../components/GlowBorder';
import { LanyardBadge } from '../components/LanyardBadge';
import { Icon, Loading, Sheet, TopBar, toast } from '../components/ui';
import { ArrivalOverlay } from '../universe/ArrivalOverlay';
import { UniverseCanvas } from '../universe/UniverseCanvas';
import { hash32, type UniverseEngine } from '../universe/engine';
import type { DrawResult } from '../types';
import './universe-page.css';

const useL = createT({
  zh: {
    eyebrow: 'BUILDER HUB',
    title: '选手大厅',
    tabGlobe: '地球',
    tabBuilders: '选手',
    tabTeams: '队伍',
    locateMe: '定位到我',
    resetView: '重置视角',
    zoomIn: '放大',
    zoomOut: '缩小',
    searchPh: '搜索姓名、专业、技能或队名…',
    filterAll: '全部',
    filterOpen: '可邀请',
    noMatch: '没有找到匹配的选手',
    noTeams: '还没有队伍创建，成为第一支吧',
    statBuilders: '已签到',
    statTeams: '队伍',
    statFree: '待组队',
    welcome: '{name}，欢迎来到 TRAE 黑客松',
    myTeam: '我的队伍',
    noTeam: '尚未组队',
    teamBtnHint: '创建或管理队伍',
    invitesBanner: '你收到 {n} 个组队邀请',
    invitesBannerBtn: '立即处理',
    invitesBadge: '{n} 个待处理邀请',
    goDraw: '去抽题',
    waitDraw: '看抽题',
    viewTopic: '查看题目',
    goSubmit: '提交作品',
    viewWork: '查看作品',
    solo: '待组队',
    inTeam: '{name}',
    teamOpen: '缺 1 人',
    teamFull: '已满员',
    teamDrawn: '已抽题',
    teamSubmitted: '已提交',
    thisIsYou: '这是你',
    teammate: '你的队友',
    invite: '邀请',
    inviteFull: '邀请组队',
    invited: '已邀请',
    cancelInvite: '撤回',
    acceptFrom: '接受邀请',
    theyInvited: '{name} 邀请你加入「{team}」',
    cantCaptain: '只有队长可以邀请',
    cantFull: '你的队伍已满员',
    cantLocked: '抽题后队伍已锁定',
    cantTarget: '对方已有队友',
    cantClosed: '组队暂未开放',
    noSkills: '暂未填写擅长',
    teamTitle: '我的队伍',
    teamLead: '每队 1–2 人。创建者即队长，负责改名、抽题与提交作品。',
    createSolo: '创建队伍',
    createSoloHint: '单人也可以先建队，后续仍可从大厅邀请 1 位队友。',
    teamNamePh: '给队伍起一个响亮的名字',
    teamName: '队名',
    nameFirst: '先给队伍起个名字',
    nameFirstLead: '建队后，系统会自动把组队邀请发给 {name}。',
    createAndInvite: '建队并发送邀请',
    orTap: '也可以直接在大厅里点击任意「可邀请」选手发起组队。',
    members: '成员',
    rename: '改名',
    leave: '退出队伍',
    leaveConfirm: '再次点击确认退出',
    leaveSoloConfirm: '再次点击确认解散',
    dissolve: '解散队伍',
    waitingMate: '虚位以待 · 可在大厅邀请 1 位队友',
    locked: '已完成抽题，队伍成员与队名已锁定',
    incoming: '收到的邀请',
    outgoing: '发出的邀请',
    inviteFrom: '{from} 邀请你加入',
    accept: '接受',
    decline: '婉拒',
    cancel: '撤回',
    waitingFor: '等待 {name} 回应',
    acceptWarn: '接受后，你当前的单人队伍会自动解散。',
    created: '队伍已创建',
    inviteSent: '已向 {name} 发出邀请',
    joined: '已加入「{team}」',
    left: '已退出队伍',
    renamed: '队名已更新',
    drawOpenNow: '抽题通道已开放',
    openSeat: '招募 1 位队友',
    goShowcase: '作品展示',
  },
  en: {
    eyebrow: 'BUILDER HUB',
    title: 'Builders & Teams',
    tabGlobe: 'Globe',
    tabBuilders: 'Builders',
    tabTeams: 'Teams',
    locateMe: 'Locate me',
    resetView: 'Reset view',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    searchPh: 'Search name, major, skill, or team…',
    filterAll: 'All',
    filterOpen: 'Open to invite',
    noMatch: 'No matching builders found',
    noTeams: 'No teams yet — be the first to form one',
    statBuilders: 'Builders',
    statTeams: 'Teams',
    statFree: 'Available',
    welcome: 'Welcome, {name}',
    myTeam: 'My team',
    noTeam: 'No team yet',
    teamBtnHint: 'Create or manage team',
    invitesBanner: 'You have {n} pending team invite(s)',
    invitesBannerBtn: 'Review',
    invitesBadge: '{n} pending',
    goDraw: 'Draw topic',
    waitDraw: 'Watch draw',
    viewTopic: 'View topic',
    goSubmit: 'Submit work',
    viewWork: 'View work',
    solo: 'Available',
    inTeam: '{name}',
    teamOpen: '1 seat open',
    teamFull: 'Full',
    teamDrawn: 'Drawn',
    teamSubmitted: 'Submitted',
    thisIsYou: 'You',
    teammate: 'Teammate',
    invite: 'Invite',
    inviteFull: 'Invite to team',
    invited: 'Invited',
    cancelInvite: 'Cancel',
    acceptFrom: 'Accept',
    theyInvited: '{name} invited you to “{team}”',
    cantCaptain: 'Captain only',
    cantFull: 'Your team is full',
    cantLocked: 'Team locked after draw',
    cantTarget: 'Already teamed',
    cantClosed: 'Teaming closed',
    noSkills: 'No skills listed',
    teamTitle: 'My Team',
    teamLead: 'Teams are 1–2 builders. The creator is captain — naming, drawing, and submitting.',
    createSolo: 'Create team',
    createSoloHint: 'Going solo works too — you can invite a partner anytime before the draw.',
    teamNamePh: 'Name your team',
    teamName: 'Team name',
    nameFirst: 'Name your team first',
    nameFirstLead: 'Once created, your invite goes straight to {name}.',
    createAndInvite: 'Create & invite',
    orTap: 'Or invite any available builder directly from the hub.',
    members: 'Members',
    rename: 'Rename',
    leave: 'Leave team',
    leaveConfirm: 'Click again to leave',
    leaveSoloConfirm: 'Click again to disband',
    dissolve: 'Disband',
    waitingMate: 'Open seat — invite 1 teammate from the hub',
    locked: 'Topic drawn — roster is locked',
    incoming: 'Incoming invites',
    outgoing: 'Sent invites',
    inviteFrom: '{from} invites you to',
    accept: 'Accept',
    decline: 'Decline',
    cancel: 'Cancel',
    waitingFor: 'Waiting for {name}',
    acceptWarn: 'Accepting will automatically disband your current solo team.',
    created: 'Team created',
    inviteSent: 'Invite sent to {name}',
    joined: 'Joined “{team}”',
    left: 'Left team',
    renamed: 'Team renamed',
    drawOpenNow: 'Topic draw is open',
    openSeat: '1 open seat',
    goShowcase: 'Showcase',
  },
});

function avatarPos(id: string) {
  const idx = hash32(id) % 18;
  const col = idx % 6;
  const row = Math.floor(idx / 6);
  return `${(col / 5) * 100}% ${(row / 2) * 100}%`;
}

export default function Universe() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const loc = useLocation();
  const nav = useNavigate();
  const [people, setPeople] = useState<PublicParticipant[] | null>(null);
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [view, setView] = useState<'globe' | 'builders' | 'teams'>('globe');
  const [statusFilter, setStatusFilter] = useState<'all' | 'open'>('all');
  const [skillFilter, setSkillFilter] = useState<string>('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [panel, setPanel] = useState(false);
  const [namePrompt, setNamePrompt] = useState<PublicParticipant | null>(null);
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

  // When host flips screenMode into 'showcase' live, automatically take participants to Showcase
  const prevScreenMode = useRef<string | null>(null);
  useEffect(() => {
    const mode = settings?.screenMode ?? null;
    if (!mode) return;
    if (prevScreenMode.current && prevScreenMode.current !== 'showcase' && mode === 'showcase') {
      nav('/showcase');
    }
    prevScreenMode.current = mode;
  }, [settings?.screenMode, nav]);

  const meId = me?.participant.id ?? null;
  const freshState = loc.state as { fresh?: boolean; participant?: PublicParticipant } | null;
  const [arrival, setArrival] = useState<PublicParticipant | null>(() => (freshState?.fresh && freshState.participant ? freshState.participant : null));
  const [welcomed, setWelcomed] = useState(() => !!(freshState?.fresh && freshState.participant));
  useEffect(() => {
    if (!freshState?.fresh) return;
    if (!welcomed && me) {
      setWelcomed(true);
      setArrival(me.participant);
    }
    history.replaceState(null, '');
  }, [freshState?.fresh, me, welcomed]);

  const teamById = useMemo(() => new Map((teams ?? []).map((tm) => [tm.id, tm])), [teams]);

  const isTargetInvitable = useCallback((p: PublicParticipant) => {
    const tm = p.teamId ? teamById.get(p.teamId) : null;
    if (!tm) return true;
    return tm.members.length < 2 && !tm.keywords;
  }, [teamById]);

  // Top recurring skills for quick filter pills
  const topSkills = useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of people ?? []) {
      for (const s of p.skills) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh'))
      .slice(0, 7)
      .map(([s]) => s);
  }, [people]);

  const freeCount = useMemo(() => (people ?? []).filter((p) => isTargetInvitable(p)).length, [people, isTargetInvitable]);

  const query = q.trim().toLowerCase();
  const filteredPeople = useMemo(() => {
    const list = people ?? [];
    const out = list.filter((p) => {
      if (statusFilter === 'open' && !isTargetInvitable(p)) return false;
      if (skillFilter && !p.skills.includes(skillFilter)) return false;
      if (query) {
        const hit = p.name.toLowerCase().includes(query)
          || p.major.toLowerCase().includes(query)
          || p.className.toLowerCase().includes(query)
          || (p.teamName ?? '').toLowerCase().includes(query)
          || p.skills.some((s) => s.toLowerCase().includes(query));
        if (!hit) return false;
      }
      return true;
    });
    // surface self first, then open builders, then recent arrivals
    return [...out].sort((a, b) => {
      if (a.id === meId) return -1;
      if (b.id === meId) return 1;
      const ao = isTargetInvitable(a) ? 0 : 1;
      const bo = isTargetInvitable(b) ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return b.createdAt - a.createdAt;
    });
  }, [people, statusFilter, skillFilter, query, meId, isTargetInvitable]);

  const filteredTeams = useMemo(() => {
    const list = teams ?? [];
    const out = list.filter((tm) => {
      if (statusFilter === 'open' && (tm.members.length >= 2 || !!tm.keywords)) return false;
      if (query) {
        const hit = tm.name.toLowerCase().includes(query)
          || tm.members.some((m) => m.name.toLowerCase().includes(query));
        if (!hit) return false;
      }
      return true;
    });
    return [...out].sort((a, b) => {
      if (a.id === me?.team?.id) return -1;
      if (b.id === me?.team?.id) return 1;
      return b.createdAt - a.createdAt;
    });
  }, [teams, statusFilter, query, me?.team?.id]);

  const sel = selected ? (people ?? []).find((p) => p.id === selected) ?? null : null;

  /* ─── globe view wiring ─── */
  const engineRef = useRef<UniverseEngine | null>(null);
  const globeMatches = useMemo(() => {
    if (!query || view !== 'globe') return null;
    const out = new Set<string>();
    for (const p of people ?? []) {
      const hit = p.name.toLowerCase().includes(query)
        || p.major.toLowerCase().includes(query)
        || p.className.toLowerCase().includes(query)
        || (p.teamName ?? '').toLowerCase().includes(query)
        || p.skills.some((s) => s.toLowerCase().includes(query));
      if (hit) out.add(p.id);
    }
    return out;
  }, [people, query, view]);

  // a fresh search swings the planet until the first hit faces the camera
  const firstHit = globeMatches?.size ? [...globeMatches][0] : null;
  useEffect(() => {
    if (view === 'globe' && firstHit) engineRef.current?.focus(firstHit);
  }, [view, firstHit]);
  useEffect(() => {
    if (view === 'globe') engineRef.current?.fit();
  }, [view]);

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

  let cta: { to: string; label: string; primary?: boolean } | null = null;
  if (team) {
    if (!team.keywords && settings?.drawOpen) cta = { to: '/draw', label: isCaptain ? t('goDraw') : t('waitDraw'), primary: true };
    else if (team.keywords && settings?.submissionOpen) cta = { to: '/submit', label: team.submission ? t('viewWork') : isCaptain ? t('goSubmit') : t('viewWork'), primary: !team.submission && isCaptain };
    else if (team.keywords) cta = { to: '/draw', label: t('viewTopic') };
  }

  const segRef = useRef<HTMLDivElement>(null);
  const segThumbRef = useRef<HTMLSpanElement>(null);
  const segReady = useRef(false);

  const syncSegThumb = useCallback((animate: boolean) => {
    const seg = segRef.current;
    const thumb = segThumbRef.current;
    if (!seg || !thumb) return;
    const active = seg.querySelector<HTMLButtonElement>('button[aria-selected="true"]');
    if (!active) return;
    if (!animate) thumb.style.transition = 'none';
    else thumb.style.transition = '';
    thumb.style.width = `${active.offsetWidth}px`;
    thumb.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
    thumb.style.opacity = '1';
    if (!animate) {
      // Force layout commit so the subsequent user switch animates smoothly
      void thumb.offsetWidth;
      thumb.style.transition = '';
    }
  }, []);

  useLayoutEffect(() => {
    syncSegThumb(segReady.current);
    segReady.current = true;
  }, [view, lang, people?.length, teams?.length, syncSegThumb]);

  useEffect(() => {
    const seg = segRef.current;
    if (!seg || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => syncSegThumb(false));
    ro.observe(seg);
    return () => ro.disconnect();
  }, [syncSegThumb]);

  const switchView = useCallback((next: 'globe' | 'builders' | 'teams') => {
    setView(next);
    if (next !== 'globe') window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  return (
    <div className="page hub" data-view={view}>
      <TopBar to={settings?.screenMode === 'showcase' ? '/showcase' : '/universe'}>
        {settings?.screenMode === 'showcase' ? (
          <Link className="btn btn-sm btn-primary" to="/showcase">
            <Icon name="sparkles" size={14} />
            <span>{t('goShowcase')}</span>
          </Link>
        ) : (
          <span className="hub-phase mono" data-live={phase === 'draw' || phase === 'build' || phase === 'teaming'}>
            <i />{tc(`phase.${phase}`)}
          </span>
        )}
      </TopBar>

      {/* Persistent fixed top command bar — stays pixel-locked across Globe / Builders / Teams */}
      {view !== 'globe' && <div className="hub-scrim" aria-hidden="true" />}
      <div className="hub-cmd">
        <div className="hub-seg" role="tablist" ref={segRef}>
          <span className="hub-seg-thumb" ref={segThumbRef} aria-hidden="true" />
          <button type="button" role="tab" aria-selected={view === 'globe'} onClick={() => switchView('globe')}>
            <Icon name="globe" size={14} />{t('tabGlobe')}
          </button>
          <button type="button" role="tab" aria-selected={view === 'builders'} onClick={() => switchView('builders')}>
            <Icon name="grid" size={14} />{t('tabBuilders')}<span className="mono">{people?.length ?? 0}</span>
          </button>
          <button type="button" role="tab" aria-selected={view === 'teams'} onClick={() => switchView('teams')}>
            <Icon name="team" size={14} />{t('tabTeams')}<span className="mono">{teams?.length ?? 0}</span>
          </button>
        </div>
        <GlowBorder className="hub-search-glow" radius={10}>
          <div className="hub-search">
            <Icon name="search" size={16} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('searchPh')} enterKeyHint="search" aria-label={t('searchPh')} />
            {q && (
              <button type="button" className="hub-search-x" onClick={() => setQ('')} aria-label={tc('common.close')}>
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
        </GlowBorder>
      </div>

      {view === 'globe' ? (
        <main className="hub-globe">
          <UniverseCanvas
            people={people}
            teams={teams}
            meId={meId}
            mode="interactive"
            selected={selected}
            matches={globeMatches}
            meLabel={t('thisIsYou')}
            onSelect={(id) => setSelected(id)}
            engineRef={engineRef}
          />

          {offline && <p className="notice notice-warm hub-globe-offline">{tc('common.offline')}</p>}

          {invitesIn.length > 0 && (
            <button type="button" className="hub-globe-invite" onClick={() => setPanel(true)}>
              <span className="hub-pulse" />
              <strong>{t('invitesBanner', { n: invitesIn.length })}</strong>
              <Icon name="arrow" size={14} />
            </button>
          )}

          {/* right rail: locate me / reset / zoom */}
          <div className="hub-globe-rail">
            <button type="button" disabled={!meId} aria-label={t('locateMe')} title={t('locateMe')}
              onClick={() => meId && engineRef.current?.focus(meId)}>
              <Icon name="target" size={17} />
            </button>
            <button type="button" aria-label={t('resetView')} title={t('resetView')}
              onClick={() => engineRef.current?.fit()}>
              <Icon name="replay" size={17} />
            </button>
            <button type="button" aria-label={t('zoomIn')} title={t('zoomIn')}
              onClick={() => engineRef.current?.zoomBy(1.28)}>
              <Icon name="plus" size={17} />
            </button>
            <button type="button" aria-label={t('zoomOut')} title={t('zoomOut')}
              onClick={() => engineRef.current?.zoomBy(0.78)}>
              <Icon name="minus" size={17} />
            </button>
          </div>
        </main>
      ) : (
      <main className="hub-main">
        {offline && <p className="notice notice-warm hub-banner">{tc('common.offline')}</p>}

        {/* Incoming invites urgent callout */}
        {invitesIn.length > 0 && (
          <div className="hub-invite-alert">
            <div className="hub-invite-alert-l">
              <span className="hub-pulse" />
              <strong>{t('invitesBanner', { n: invitesIn.length })}</strong>
            </div>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setPanel(true)}>
              {t('invitesBannerBtn')}
            </button>
          </div>
        )}

        {/* Lightweight filter & inline count bar right beneath the fixed command bar */}
        <div className="hub-subbar">
          <div className="hub-filters">
            <button type="button" className="hub-pill" data-on={statusFilter === 'all' && !skillFilter}
              onClick={() => { setStatusFilter('all'); setSkillFilter(''); }}>
              {t('filterAll')}
            </button>
            <button type="button" className="hub-pill" data-on={statusFilter === 'open'}
              onClick={() => setStatusFilter((s) => (s === 'open' ? 'all' : 'open'))}>
              <i className="hub-pill-dot" />{t('filterOpen')}<span className="mono">{freeCount}</span>
            </button>
            {view === 'builders' && topSkills.map((sk) => (
              <button type="button" key={sk} className="hub-pill" data-on={skillFilter === sk}
                onClick={() => setSkillFilter((cur) => (cur === sk ? '' : sk))}>
                {sk}
              </button>
            ))}
          </div>
          <span className="hub-count mono">
            {view === 'builders'
              ? `${filteredPeople.length} / ${people?.length ?? 0}`
              : `${filteredTeams.length} / ${teams?.length ?? 0}`}
          </span>
        </div>

        {/* Main Roster Content */}
        {!people || !teams ? (
          <Loading />
        ) : view === 'builders' ? (
          filteredPeople.length === 0 ? (
            <div className="card hub-empty"><p className="muted">{t('noMatch')}</p></div>
          ) : (
            <div className="hub-grid">
              {filteredPeople.map((p) => {
                const tm = p.teamId ? teamById.get(p.teamId) ?? null : null;
                const isSelf = p.id === meId;
                const isMate = !!team && team.members.some((m) => m.id === p.id) && !isSelf;
                const sent = me?.invitesOut.find((i) => i.toId === p.id);
                const received = me?.invitesIn.find((i) => i.fromId === p.id);
                const invitable = isTargetInvitable(p);
                const canSendInvite = !!me && !isSelf && !isMate && !sent && !received
                  && (settings?.teamingOpen ?? true)
                  && (!team || (isCaptain && team.members.length < 2 && !team.keywords))
                  && invitable;
                const statusKind = isSelf ? 'me' : invitable ? 'open' : 'full';

                return (
                  <article className="bcard" key={p.id} data-kind={statusKind} onClick={() => setSelected(p.id)}>
                    <div className="bcard-head">
                      <div
                        className="bcard-ava"
                        data-kind={statusKind}
                        style={{ backgroundPosition: avatarPos(p.id) }}
                        aria-hidden="true"
                      />
                      <div className="bcard-id">
                        <div className="bcard-name-row">
                          <strong>{p.name}</strong>
                          {isSelf && <span className="bcard-tag bcard-tag-me mono">{t('thisIsYou')}</span>}
                          {isMate && <span className="bcard-tag bcard-tag-me">{t('teammate')}</span>}
                        </div>
                        <span className="bcard-meta">{[p.major, p.className].filter(Boolean).join(' · ')}</span>
                      </div>
                    </div>

                    <div className="bcard-skills">
                      {p.skills.length ? p.skills.map((s) => (
                        <span className="bcard-skill" data-hit={s === skillFilter} key={s}>{s}</span>
                      )) : <span className="bcard-noskill">{t('noSkills')}</span>}
                    </div>

                    <div className="bcard-foot" onClick={(e) => e.stopPropagation()}>
                      <div className="bcard-status">
                        {tm ? (
                          <>
                            <i className="bcard-dot" data-full={tm.members.length >= 2 || !!tm.keywords} />
                            <span className="bcard-team-nm">{tm.name}</span>
                            <span className="bcard-cap mono">{tm.members.length}/2</span>
                          </>
                        ) : (
                          <>
                            <i className="bcard-dot" data-open="true" />
                            <span className="bcard-open-txt">{t('solo')}</span>
                          </>
                        )}
                      </div>

                      <div className="bcard-act">
                        {received ? (
                          <button type="button" className="btn btn-sm btn-primary" disabled={busy}
                            onClick={() => run(() => api.acceptInvite(received.id), t('joined', { team: received.teamName }))}>
                            {t('acceptFrom')}
                          </button>
                        ) : sent ? (
                          <button type="button" className="btn btn-sm" disabled={busy}
                            onClick={() => run(() => api.cancelInvite(sent.id))}>
                            {t('invited')} · {t('cancelInvite')}
                          </button>
                        ) : canSendInvite ? (
                          <button type="button" className="btn btn-sm bcard-inv-btn" disabled={busy}
                            onClick={() => invite(p)}>
                            <Icon name="userPlus" size={13} />{t('invite')}
                          </button>
                        ) : isSelf ? (
                          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setPanel(true)}>
                            {t('myTeam')}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )
        ) : filteredTeams.length === 0 ? (
          <div className="card hub-empty"><p className="muted">{t('noTeams')}</p></div>
        ) : (
          <div className="hub-grid hub-grid-teams">
            {filteredTeams.map((tm) => {
              const isMine = tm.id === team?.id;
              return (
                <article className="tcard" key={tm.id} data-mine={isMine}>
                  <header className="tcard-head">
                    <strong>{tm.name}</strong>
                    <div className="tcard-badges">
                      {tm.hasSubmission && <span className="chip chip-green">{t('teamSubmitted')}</span>}
                      {!tm.hasSubmission && tm.keywords && <span className="chip chip-cyan">{t('teamDrawn')}</span>}
                      {!tm.keywords && (
                        <span className={`chip ${tm.members.length < 2 ? 'chip-green' : ''}`}>
                          {tm.members.length < 2 ? t('teamOpen') : t('teamFull')}
                        </span>
                      )}
                    </div>
                  </header>

                  <div className="tcard-slots">
                    {tm.members.map((m) => (
                      <button type="button" key={m.id} className="tcard-member" onClick={() => setSelected(m.id)}>
                        <span
                          className="tcard-m-ava"
                          style={{ backgroundPosition: avatarPos(m.id) }}
                          aria-hidden="true"
                        />
                        <span className="tcard-m-nm">{m.name}</span>
                        {m.isCaptain && <span className="tcard-cap-tag mono">{tc('common.captain')}</span>}
                      </button>
                    ))}
                    {tm.members.length < 2 && !tm.keywords && (
                      <div className="tcard-seat-open">{t('openSeat')}</div>
                    )}
                  </div>

                  {tm.keywords && <CompactTopic result={tm.keywords} />}
                </article>
              );
            })}
          </div>
        )}
      </main>
      )}

      {/* Floating Command Dock */}
      <footer className="hub-dock">
        <button type="button" className="hub-dock-team" onClick={() => setPanel(true)}>
          <span className="hub-dock-ico">
            <Icon name="team" size={18} />
            {invitesIn.length > 0 && <i className="hub-dock-dot" />}
          </span>
          <span className="hub-dock-txt">
            <strong>{team ? team.name : t('noTeam')}</strong>
            <span className="mono">
              {invitesIn.length > 0
                ? t('invitesBadge', { n: invitesIn.length })
                : team ? `${t('myTeam')} · ${team.members.length}/2` : t('teamBtnHint')}
            </span>
          </span>
        </button>
        {cta && (
          <Link to={cta.to} className={`btn ${cta.primary ? 'btn-primary' : 'btn-white'} hub-dock-cta`}>
            {cta.label}<Icon name="arrow" size={15} />
          </Link>
        )}
      </footer>

      {/* Builder Detail Drawer */}
      {sel && me && (
        <BuilderSheet
          p={sel}
          team={sel.teamId ? teamById.get(sel.teamId) ?? null : null}
          me={me}
          busy={busy}
          teamingOpen={settings?.teamingOpen ?? true}
          onClose={() => setSelected(null)}
          onInvite={() => invite(sel)}
          onCancel={(inv) => run(() => api.cancelInvite(inv.id))}
          onAccept={(inv) => run(() => api.acceptInvite(inv.id), t('joined', { team: inv.teamName }))}
          onOpenTeam={() => { setSelected(null); setPanel(true); }}
        />
      )}

      {/* Team Management Drawer */}
      {panel && me && (
        <TeamPanel me={me} busy={busy} onClose={() => setPanel(false)} drawOpen={!!settings?.drawOpen}
          onCreate={(name) => run(() => api.createTeam(name), t('created'))}
          onRename={(name) => run(() => api.renameTeam(name), t('renamed'))}
          onLeave={() => run(() => api.leaveTeam(), t('left'))}
          onAccept={(inv) => run(() => api.acceptInvite(inv.id), t('joined', { team: inv.teamName }))}
          onDecline={(inv) => run(() => api.declineInvite(inv.id))}
          onCancel={(inv) => run(() => api.cancelInvite(inv.id))} />
      )}

      {/* Quick Name Team & Invite Modal */}
      {namePrompt && (
        <Sheet className="bs-modal" title={t('nameFirst')} onClose={() => setNamePrompt(null)}>
          <p className="lead" style={{ marginBottom: 16 }}>{t('nameFirstLead', { name: namePrompt.name })}</p>
          <NameForm placeholder={t('teamNamePh')} cta={t('createAndInvite')} busy={busy} onSubmit={createThenInvite} />
        </Sheet>
      )}

      {/* Full-screen Check-In Arrival Ceremony (blur → welcome text → morph into planet avatar) */}
      {arrival && (
        <ArrivalOverlay
          key={arrival.id}
          participant={arrival}
          engineRef={view === 'globe' ? engineRef : undefined}
          variant="interactive"
          onDone={() => setArrival(null)}
        />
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

const CAT_NUM = { scene: '01', action: '02', twist: '03' } as const;
function CompactTopic({ result }: { result: DrawResult }) {
  const { lang } = useLang();
  return (
    <div className="bs-topic">
      {CATEGORIES.map((c) => (
        <div className="bs-topic-row" data-cat={c} key={c}>
          <span className="bs-topic-num mono">{CAT_NUM[c]}</span>
          <span className="bs-topic-txt">{kwText(result[c], lang)}</span>
        </div>
      ))}
    </div>
  );
}

type Me = NonNullable<ReturnType<typeof useMeLive>['me']>;

function BuilderSheet(props: {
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
  const targetOpen = !team || (size < 2 && !team.keywords);

  // Match the builder's exact 3D avatar tile on the planet (6×3 WebP atlas)
  const avatarIdx = hash32(p.id) % 18;
  const avCol = avatarIdx % 6;
  const avRow = Math.floor(avatarIdx / 6);

  let block = '';
  let targetAlreadyClosed = false;
  if (!isSelf && !isMate && !sent && !received) {
    if (!targetOpen) { targetAlreadyClosed = true; block = t('cantTarget'); }
    else if (!props.teamingOpen) block = t('cantClosed');
    else if (myTeam && myTeam.captainId !== me.participant.id) block = t('cantCaptain');
    else if (myTeam && myTeam.members.length >= 2) block = t('cantFull');
    else if (myTeam?.keywords) block = t('cantLocked');
  }

  const meta = [p.major, p.className].filter(Boolean).join(' · ');
  const teamBadge = team
    ? team.keywords
      ? `${size}/2 · ${t('teamDrawn')}`
      : size >= 2
        ? `${size}/2 · ${t('teamFull')}`
        : `${size}/2 · ${t('teamOpen')}`
    : t('solo');
  const showFooter = isSelf || !!received || !!sent || !block || (!!block && !targetAlreadyClosed);
  const serial = `#${String((hash32(p.id) % 899) + 100)}`;

  return (
    <LanyardBadge
      onClose={props.onClose}
      accent={isSelf || isMate || targetOpen}
      tag="TRAE PASS"
      serial={serial}
    >
      {/* ① Vertical Badge Identity Centerpiece */}
      <header className="bs-badge-head">
        <div
          className="bs-ava bs-ava-lg"
          data-accent={isSelf || isMate || targetOpen || undefined}
          style={{ backgroundPosition: `${(avCol / 5) * 100}% ${(avRow / 2) * 100}%` }}
          aria-hidden="true"
        />
        <div className="bs-badge-id">
          <div className="bs-name-row bs-name-center">
            <h2 className="bs-name">{p.name}</h2>
            {isSelf && <span className="bs-role mono">{t('thisIsYou')}</span>}
            {isMate && <span className="bs-role mono">{t('teammate')}</span>}
          </div>
          {meta && <p className="bs-meta">{meta}</p>}
        </div>
      </header>

      {/* Optional compact skill pills (centered, omitted if empty) */}
      {p.skills.length > 0 && (
        <div className="bs-skills bs-skills-center">
          {p.skills.map((s) => <span className="bs-skill" key={s}>{s}</span>)}
        </div>
      )}

      {/* ② Unified Team & Topic bento sub-card */}
      <section className="bs-box" data-open={targetOpen || undefined}>
        <div className="bs-box-top">
          <div className="bs-team-name">
            <i className="bs-dot" data-open={targetOpen || undefined} />
            <strong>{team ? team.name : t('solo')}</strong>
          </div>
          <span className="bs-status mono" data-open={targetOpen || undefined}>
            {team ? teamBadge : t('filterOpen')}
          </span>
        </div>

        {team && (
          <p className="bs-mates">
            {team.members.map((m) => m.name + (m.isCaptain ? ` (${tc('common.captain')})` : '')).join(' · ')}
          </p>
        )}

        {team?.keywords && <CompactTopic result={team.keywords} />}
      </section>

      {/* ③ Clean action footer (only shown when actionable or explaining caller restriction) */}
      {showFooter && (
        <div className="bs-actions">
          {isSelf ? (
            <button type="button" className="btn btn-block" onClick={props.onOpenTeam}>
              <Icon name="team" size={16} />{t('myTeam')}
            </button>
          ) : received ? (
            <>
              <p className="bs-invite-msg">{t('theyInvited', { name: received.fromName, team: received.teamName })}</p>
              <button type="button" className="btn btn-primary btn-block" disabled={props.busy} onClick={() => props.onAccept(received)}>
                {t('acceptFrom')}
              </button>
            </>
          ) : sent ? (
            <button type="button" className="btn btn-block" disabled={props.busy} onClick={() => props.onCancel(sent)}>
              {t('invited')} · {t('cancelInvite')}
            </button>
          ) : block ? (
            <p className="bs-note">{block}</p>
          ) : (
            <button type="button" className="btn btn-primary btn-block" disabled={props.busy} onClick={props.onInvite}>
              <Icon name="userPlus" size={16} />{t('inviteFull')}
            </button>
          )}
        </div>
      )}
    </LanyardBadge>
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
    <Sheet className="tp-modal" title={t('teamTitle')} onClose={props.onClose}>
      {me.invitesIn.length > 0 && (
        <section className="tp-sec">
          <h3 className="tp-h mono">{t('incoming')}</h3>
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
          <h3 className="tp-h mono">{t('myTeam')}</h3>
          {renaming ? (
            <NameForm initial={team.name} placeholder={t('teamNamePh')} cta={tc('common.save')} busy={busy}
              onSubmit={async (name) => { if (await props.onRename(name)) setRenaming(false); }} />
          ) : (
            <div className="tp-name">
              <strong>{team.name}</strong>
              {isCaptain && !team.keywords && (
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRenaming(true)}><Icon name="edit" size={14} />{t('rename')}</button>
              )}
            </div>
          )}
          <ul className="tp-members">
            {team.members.map((m) => (
              <li key={m.id}>
                <span>{m.name}{m.id === meId && <span className="muted"> · {tc('common.me')}</span>}</span>
                {m.isCaptain && <span className="chip chip-green">{tc('common.captain')}</span>}
              </li>
            ))}
            {team.members.length < 2 && !team.keywords && <li className="tp-empty">{t('waitingMate')}</li>}
          </ul>
          {team.keywords ? (
            <div className="tp-topic-wrap">
              <CompactTopic result={team.keywords} />
              <p className="tp-hint">{t('locked')}</p>
            </div>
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
          <h3 className="tp-h mono">{t('outgoing')}</h3>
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

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { createT } from '../i18n';
import { throttle, useSSE } from '../sse';
import type { PublicParticipant, PublicTeam, ScreenMode } from '../types';
import { ScreenFrame } from '../components/screen';
import { ArrivalOverlay } from '../universe/ArrivalOverlay';
import { UniverseCanvas } from '../universe/UniverseCanvas';
import type { UniverseEngine } from '../universe/engine';
import { Num } from '../components/motion';
import { CoverFlowStage } from './ScreenShowcase';
import './screen-universe.css';

const useL = createT({
  zh: {
    checked: 'BUILDERS',
    teams: 'TEAMS',
    drawn: 'DRAWN',
    hint: '扫码签到，你的身份卡片将实时点亮在现场大屏',
    solo: '待组队',
    modeWall: '矩阵墙',
    modeGlobe: '地球',
    checkinPre: '打开',
    checkinPost: '，完成签到',
    cdLabel: '距离闪电开发结束还有',
    cdDone: '闪电开发已截止 · 请提交作品',
    shortcut: 'V 切换视图 · F 全屏',
  },
  en: {
    checked: 'BUILDERS',
    teams: 'TEAMS',
    drawn: 'DRAWN',
    hint: 'Scan to check in — your builder tile lights up live here',
    solo: 'Available',
    modeWall: 'Matrix',
    modeGlobe: 'Globe',
    checkinPre: 'Visit',
    checkinPost: 'to check in',
    cdLabel: 'LIGHTNING BUILD ENDS IN',
    cdDone: 'TIME IS UP · SUBMIT YOUR BUILD',
    shortcut: 'V switch view · F fullscreen',
  },
});

/** Target deadline: 28th of current month at 14:30 CST (UTC+8), or ?until=ISO override. */
function resolveDeadlineMs(): number {
  const param = new URLSearchParams(window.location.search).get('until');
  if (param) {
    const parsed = Date.parse(param);
    if (Number.isFinite(parsed)) return parsed;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return Date.parse(`${y}-${m}-28T14:30:00+08:00`);
}

function pad2(n: number) {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function parseScreenMode(v: unknown): ScreenMode | null {
  return v === 'checkin' || v === 'build' || v === 'showcase' ? v : null;
}

export default function ScreenUniverse() {
  const t = useL();
  const [people, setPeople] = useState<PublicParticipant[] | null>(null);
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [mode, setMode] = useState<'wall' | 'globe'>('globe');
  const [screenMode, setScreenMode] = useState<ScreenMode>('checkin');
  const [showcaseStatus, setShowcaseStatus] = useState({ cur: 0, total: 0 });
  const deadlineMs = useMemo(resolveDeadlineMs, []);
  const [remainSec, setRemainSec] = useState<number>(() => Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)));
  const [arrivals, setArrivals] = useState<PublicParticipant[]>([]);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const known = useRef<Set<string> | null>(null);
  const engineRef = useRef<UniverseEngine | null>(null);

  const onShowcaseStatus = useCallback((cur: number, total: number) => {
    setShowcaseStatus((prev) => (prev.cur === cur && prev.total === total ? prev : { cur, total }));
  }, []);

  const load = useCallback(() => {
    api.state().then((st) => {
      const m = parseScreenMode(st?.settings?.screenMode);
      if (m) setScreenMode(m);
    }).catch(() => {});
    api.participants().then((list) => {
      if (known.current) {
        const added = list.filter((p) => !known.current!.has(p.id));
        if (added.length) {
          setArrivals((a) => [...a.slice(-4), ...added]);
          setFreshIds((s) => { const n = new Set(s); added.forEach((p) => n.add(p.id)); return n; });
          window.setTimeout(() => {
            setFreshIds((s) => { const n = new Set(s); added.forEach((p) => n.delete(p.id)); return n; });
          }, 4000);
        }
      }
      known.current = new Set(list.map((p) => p.id));
      setPeople(list);
    }).catch(() => {});
    api.teams().then(setTeams).catch(() => {});
  }, []);
  const soon = useMemo(() => throttle(load, 1000), [load]);
  useEffect(load, [load]);
  useSSE({
    participants: soon,
    teams: soon,
    draw: soon,
    redraw: soon,
    settings: (s) => {
      const m = parseScreenMode(s?.screenMode);
      if (m) setScreenMode(m);
    },
    reset: () => { known.current = null; load(); },
    reconnect: load,
  });

  // Tick countdown cleanly every 250ms while in Lightning Build stage
  useEffect(() => {
    if (screenMode !== 'build') return;
    const tick = () => setRemainSec(Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [screenMode, deadlineMs]);

  // V toggles Globe/Matrix (disabled during Cover Flow showcase)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || screenMode === 'showcase') return;
      if (e.key === 'v' || e.key === 'V') setMode((m) => (m === 'wall' ? 'globe' : 'wall'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screenMode]);

  const hours = Math.floor(remainSec / 3600);
  const mins = Math.floor((remainSec % 3600) / 60);
  const secs = remainSec % 60;
  const cdState = remainSec === 0 ? 'done' : remainSec <= 300 ? 'urgent' : remainSec <= 1800 ? 'warn' : 'live';
  const siteHost = window.location.host;

  const isShowcase = screenMode === 'showcase';
  const showGlobe = isShowcase || mode === 'globe';
  const horizonShift = screenMode === 'showcase' ? 0.75 : screenMode === 'build' ? 0.13 : 0;

  const now = arrivals[0];
  const list = people ?? [];
  const teamById = useMemo(() => new Map((teams ?? []).map((tm) => [tm.id, tm])), [teams]);
  const drawnCount = useMemo(() => (teams ?? []).filter((tm) => !!tm.keywords).length, [teams]);

  // Auto-fit grid columns so 60-70 builders fit comfortably on 16:9 without scrollbars
  const cols = list.length <= 16 ? 4 : list.length <= 30 ? 6 : list.length <= 48 ? 8 : list.length <= 72 ? 9 : 10;

  return (
    <ScreenFrame
      className={`su${isShowcase ? ' su-is-showcase' : ''}`}
      right={(
        <div className="su-right-stack">
          <div className="su-kpis su-right-item" data-show={!isShowcase}>
            <div className="su-kpi" data-hi="true">
              <b className="mono"><Num value={list.length} ms={650} /></b>
              <span className="mono">{t('checked')}</span>
            </div>
            <div className="su-kpi">
              <b className="mono"><Num value={teams?.length ?? 0} ms={650} /></b>
              <span className="mono">{t('teams')}</span>
            </div>
            <div className="su-kpi">
              <b className="mono"><Num value={drawnCount} ms={650} /></b>
              <span className="mono">{t('drawn')}</span>
            </div>
          </div>

          <div className="sc-count mono su-right-item" data-show={isShowcase && showcaseStatus.total > 0}>
            <b>{String(showcaseStatus.cur + 1).padStart(2, '0')}</b>
            <span> / {String(showcaseStatus.total).padStart(2, '0')}</span>
          </div>
        </div>
      )}
    >
      <div className="scr-glow" />
      <div className="scr-calico" />

      {showGlobe ? (
        <>
          <UniverseCanvas
            people={people}
            teams={teams}
            mode="screen"
            horizonShift={horizonShift}
            engineRef={engineRef}
          />

          {/* Bottom-edge green diffuse horizon glow that stays smoothly at the page bottom during Cover Flow */}
          <div className="sc-bottom-glow su-bottom-glow" data-show={isShowcase} aria-hidden="true" />

          {/* Check-in stage guide: pure frameless typography above the Earth */}
          <div className="su-hero-checkin" data-show={screenMode === 'checkin'} aria-hidden={screenMode !== 'checkin'}>
            <span>{t('checkinPre')}</span>
            <strong className="su-hero-url">{siteHost}</strong>
            <span>{t('checkinPost')}</span>
          </div>

          {/* Lightning Build countdown: frameless green label + giant digits above shifted Earth */}
          <section className="su-cd" data-state={cdState} data-show={screenMode === 'build'} aria-hidden={screenMode !== 'build'} aria-live="off">
            <div className="su-cd-label">{t('cdLabel')}</div>
            <div className="su-cd-clock">
              <span>{pad2(hours)}</span>
              <em className="su-cd-colon" aria-hidden="true">:</em>
              <span>{pad2(mins)}</span>
              <em className="su-cd-colon" aria-hidden="true">:</em>
              <span>{pad2(secs)}</span>
            </div>
            {remainSec === 0 && <p className="su-cd-done-msg">{t('cdDone')}</p>}
          </section>

          {/* Cover Flow Showcase stage: glides smoothly into place as Earth sinks off the bottom */}
          <div className="su-showcase-layer" data-show={isShowcase} aria-hidden={!isShowcase}>
            <CoverFlowStage active={isShowcase} autoPlay onStatus={onShowcaseStatus} />
          </div>
        </>
      ) : (
        <main className="su-stage">
          {people && list.length === 0 ? (
            <div className="su-empty">
              <div className="eyebrow">TRAE ON CAMPUS · NTU</div>
              <h1>{t('hint')}</h1>
            </div>
          ) : (
            <div className="su-wall" style={{ '--cols': cols } as React.CSSProperties}>
              {list.map((p) => {
                const tm = p.teamId ? teamById.get(p.teamId) : null;
                const state = tm?.keywords ? 'drawn' : tm && tm.members.length >= 2 ? 'paired' : tm ? 'solo-team' : 'free';
                return (
                  <article className="su-tile" key={p.id} data-state={state} data-new={freshIds.has(p.id) || undefined}>
                    <div className="su-tile-top">
                      <strong>{p.name}</strong>
                      <i className="su-tile-dot" />
                    </div>
                    <div className="su-tile-sub">
                      {tm ? <span className="su-tile-team">{tm.name}</span> : <span className="su-tile-free">{p.className || t('solo')}</span>}
                    </div>
                    {p.skills.length > 0 && (
                      <div className="su-tile-sk">{p.skills.slice(0, 2).join(' · ')}</div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </main>
      )}

      {now && !isShowcase && (
        <ArrivalOverlay
          key={now.id}
          participant={now}
          engineRef={mode === 'globe' ? engineRef : undefined}
          variant="screen"
          onDone={() => setArrivals((a) => a.slice(1))}
        />
      )}

      {!isShowcase && (
        <div className="su-mode">
          <button type="button" className="su-mode-btn mono" onClick={() => setMode((m) => (m === 'wall' ? 'globe' : 'wall'))}>
            {mode === 'wall' ? t('modeGlobe') : t('modeWall')}
          </button>
          <span className="mono">{t('shortcut')}</span>
        </div>
      )}
    </ScreenFrame>
  );
}

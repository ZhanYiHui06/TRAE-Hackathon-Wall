import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { createT } from '../i18n';
import { throttle, useSSE } from '../sse';
import type { PublicParticipant, PublicTeam } from '../types';
import { ScreenFrame } from '../components/screen';
import { ArrivalOverlay } from '../universe/ArrivalOverlay';
import { UniverseCanvas } from '../universe/UniverseCanvas';
import type { UniverseEngine } from '../universe/engine';
import { Num } from '../components/motion';
import './screen-universe.css';

const useL = createT({
  zh: {
    checked: 'BUILDERS',
    teams: 'TEAMS',
    drawn: 'DRAWN',
    arrived: 'CHECK-IN // 新选手报到',
    hint: '扫码签到，你的身份卡片将实时点亮在现场大屏',
    solo: '待组队',
    modeWall: '矩阵墙',
    modeGlobe: '地球',
    cdShow: '显示倒计时',
    cdHide: '隐藏倒计时',
    cdLabel: '闪电开发倒计时',
    cdDeadline: '截止 28 日 14:30',
    cdDone: '闪电开发已截止 · 请提交作品',
    cdH: '时',
    cdM: '分',
    cdS: '秒',
    shortcut: 'V 切换视图 · C 倒计时 · F 全屏',
  },
  en: {
    checked: 'BUILDERS',
    teams: 'TEAMS',
    drawn: 'DRAWN',
    arrived: 'CHECK-IN // NEW BUILDER',
    hint: 'Scan to check in — your builder tile lights up live here',
    solo: 'Available',
    modeWall: 'Matrix',
    modeGlobe: 'Globe',
    cdShow: 'Show Timer',
    cdHide: 'Hide Timer',
    cdLabel: 'LIGHTNING BUILD',
    cdDeadline: 'DUE 28TH 14:30',
    cdDone: 'TIME IS UP · SUBMIT YOUR BUILD',
    cdH: 'HRS',
    cdM: 'MIN',
    cdS: 'SEC',
    shortcut: 'V switch view · C timer · F fullscreen',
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

export default function ScreenUniverse() {
  const t = useL();
  const [people, setPeople] = useState<PublicParticipant[] | null>(null);
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [mode, setMode] = useState<'wall' | 'globe'>('globe');
  const [showCountdown, setShowCountdown] = useState<boolean>(() => {
    const q = new URLSearchParams(window.location.search).get('countdown');
    return q !== '0' && q !== 'false';
  });
  const deadlineMs = useMemo(resolveDeadlineMs, []);
  const [remainSec, setRemainSec] = useState<number>(() => Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)));
  const [arrivals, setArrivals] = useState<PublicParticipant[]>([]);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const known = useRef<Set<string> | null>(null);
  const engineRef = useRef<UniverseEngine | null>(null);

  const load = useCallback(() => {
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
  useSSE({ participants: soon, teams: soon, draw: soon, redraw: soon, reset: () => { known.current = null; load(); }, reconnect: load });

  // Tick countdown cleanly every 250ms so seconds flip right on the boundary
  useEffect(() => {
    if (!showCountdown) return;
    const tick = () => setRemainSec(Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [showCountdown, deadlineMs]);

  // V toggles Globe/Matrix; C toggles Lightning Build countdown
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'v' || e.key === 'V') setMode((m) => (m === 'wall' ? 'globe' : 'wall'));
      if (e.key === 'c' || e.key === 'C') setShowCountdown((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const hours = Math.floor(remainSec / 3600);
  const mins = Math.floor((remainSec % 3600) / 60);
  const secs = remainSec % 60;
  const cdState = remainSec === 0 ? 'done' : remainSec <= 300 ? 'urgent' : remainSec <= 1800 ? 'warn' : 'live';

  const now = arrivals[0];
  const list = people ?? [];
  const teamById = useMemo(() => new Map((teams ?? []).map((tm) => [tm.id, tm])), [teams]);
  const drawnCount = useMemo(() => (teams ?? []).filter((tm) => !!tm.keywords).length, [teams]);

  // Auto-fit grid columns so 60-70 builders fit comfortably on 16:9 without scrollbars
  const cols = list.length <= 16 ? 4 : list.length <= 30 ? 6 : list.length <= 48 ? 8 : list.length <= 72 ? 9 : 10;

  return (
    <ScreenFrame
      className="su"
      right={(
        <div className="su-kpis">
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
      )}
    >
      <div className="scr-glow" />
      <div className="scr-calico" />

      {mode === 'globe' ? (
        <>
          <UniverseCanvas people={people} teams={teams} mode="screen" engineRef={engineRef} />
          {showCountdown && (
            <section className="su-cd" data-state={cdState} aria-live="off">
              <div className="su-cd-head">
                <i className="su-cd-dot" />
                <span>{t('cdLabel')}</span>
                <span className="su-cd-sep">·</span>
                <span className="su-cd-due mono">{t('cdDeadline')}</span>
              </div>

              {remainSec > 0 ? (
                <div className="su-cd-clock">
                  <div className="su-cd-unit">
                    <b>{pad2(hours)}</b>
                    <span>{t('cdH')}</span>
                  </div>
                  <em className="su-cd-colon" aria-hidden="true">:</em>
                  <div className="su-cd-unit">
                    <b>{pad2(mins)}</b>
                    <span>{t('cdM')}</span>
                  </div>
                  <em className="su-cd-colon" aria-hidden="true">:</em>
                  <div className="su-cd-unit">
                    <b>{pad2(secs)}</b>
                    <span>{t('cdS')}</span>
                  </div>
                </div>
              ) : (
                <div className="su-cd-done-box">
                  <div className="su-cd-clock">
                    <div className="su-cd-unit"><b>00</b></div>
                    <em className="su-cd-colon" aria-hidden="true">:</em>
                    <div className="su-cd-unit"><b>00</b></div>
                    <em className="su-cd-colon" aria-hidden="true">:</em>
                    <div className="su-cd-unit"><b>00</b></div>
                  </div>
                  <p className="su-cd-done-msg">{t('cdDone')}</p>
                </div>
              )}
            </section>
          )}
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

      {now && (
        <ArrivalOverlay
          key={now.id}
          participant={now}
          engineRef={mode === 'globe' ? engineRef : undefined}
          variant="screen"
          onDone={() => setArrivals((a) => a.slice(1))}
        />
      )}

      <div className="su-mode">
        <button type="button" className="su-mode-btn mono" onClick={() => setMode((m) => (m === 'wall' ? 'globe' : 'wall'))}>
          {mode === 'wall' ? t('modeGlobe') : t('modeWall')}
        </button>
        {mode === 'globe' && (
          <button type="button" className="su-mode-btn mono" onClick={() => setShowCountdown((v) => !v)}>
            {showCountdown ? t('cdHide') : t('cdShow')}
          </button>
        )}
        <span className="mono">{t('shortcut')}</span>
      </div>
    </ScreenFrame>
  );
}

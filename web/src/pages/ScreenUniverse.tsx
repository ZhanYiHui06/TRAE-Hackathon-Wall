import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { createT } from '../i18n';
import { throttle, useSSE } from '../sse';
import type { PublicParticipant, PublicTeam } from '../types';
import { ScreenFrame } from '../components/screen';
import { UniverseCanvas } from '../universe/UniverseCanvas';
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
    shortcut: '按 V 切换视图 · F 全屏',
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
    shortcut: 'V switch view · F fullscreen',
  },
});

export default function ScreenUniverse() {
  const t = useL();
  const [people, setPeople] = useState<PublicParticipant[] | null>(null);
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [mode, setMode] = useState<'wall' | 'globe'>('globe');
  const [arrivals, setArrivals] = useState<PublicParticipant[]>([]);
  const [freshIds, setFreshIds] = useState<Set<string>>(() => new Set());
  const known = useRef<Set<string> | null>(null);
  const timer = useRef(0);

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

  // V key toggles between the WWDC Developer Globe & the Keynote Builder Wall
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'v' || e.key === 'V') setMode((m) => (m === 'wall' ? 'globe' : 'wall'));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!arrivals.length) return;
    timer.current = window.setTimeout(() => setArrivals((a) => a.slice(1)), 3000);
    return () => window.clearTimeout(timer.current);
  }, [arrivals]);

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
        <UniverseCanvas people={people} teams={teams} mode="screen" />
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
        <div className="su-arrive" key={now.id}>
          <span className="su-arrive-k mono">{t('arrived')}</span>
          <strong>{now.name}</strong>
          <span className="su-arrive-m">{[now.major, now.className].filter(Boolean).join(' · ')}</span>
          {now.skills.length > 0 && <span className="su-arrive-sk">{now.skills.slice(0, 3).join(' / ')}</span>}
        </div>
      )}

      <div className="su-mode">
        <button type="button" className="su-mode-btn mono" onClick={() => setMode((m) => (m === 'wall' ? 'globe' : 'wall'))}>
          {mode === 'wall' ? t('modeGlobe') : t('modeWall')}
        </button>
        <span className="mono">{t('shortcut')}</span>
      </div>
    </ScreenFrame>
  );
}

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
  zh: { checked: '位选手已点亮星球', teams: '{n} 支队伍已集结', arrived: '欢迎', hint: '签到后，你的星球会出现在这里' },
  en: { checked: 'planets lit', teams: '{n} teams formed', arrived: 'Welcome', hint: 'Check in and your planet appears here' },
});

export default function ScreenUniverse() {
  const t = useL();
  const [people, setPeople] = useState<PublicParticipant[] | null>(null);
  const [teams, setTeams] = useState<PublicTeam[] | null>(null);
  const [arrivals, setArrivals] = useState<PublicParticipant[]>([]);
  const timer = useRef(0);

  const load = useCallback(() => {
    api.participants().then(setPeople).catch(() => {});
    api.teams().then(setTeams).catch(() => {});
  }, []);
  const soon = useMemo(() => throttle(load, 1000), [load]);
  useEffect(load, [load]);
  useSSE({ participants: soon, teams: soon, draw: soon, redraw: soon, reset: load, reconnect: load });

  // show arrivals one at a time
  const onArrive = useCallback((p: PublicParticipant) => setArrivals((a) => [...a.slice(-5), p]), []);
  useEffect(() => {
    if (!arrivals.length) return;
    timer.current = window.setTimeout(() => setArrivals((a) => a.slice(1)), 2600);
    return () => window.clearTimeout(timer.current);
  }, [arrivals]);
  const now = arrivals[0];

  return (
    <ScreenFrame
      right={<div className="scr-stat"><b><Num value={people?.length ?? 0} ms={700} /></b>{t('checked')}<div className="su-teams num">{t('teams', { n: teams?.length ?? 0 })}</div></div>}>
      <UniverseCanvas people={people} teams={teams} mode="screen" onArrive={onArrive} />
      <div className="su-vignette" />
      {now ? (
        <div className="su-arrive" key={now.id}>
          <span className="su-arrive-k">{t('arrived')}</span>
          <strong>{now.name}</strong>
          <span className="su-arrive-m">{[now.major, now.className].filter(Boolean).join(' · ')}</span>
        </div>
      ) : people && people.length === 0 ? <div className="su-hint">{t('hint')}</div> : null}
    </ScreenFrame>
  );
}

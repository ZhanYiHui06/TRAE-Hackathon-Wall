import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { catKey, createT, kwAlt, kwText, useLang, useT } from '../i18n';
import { throttle, useSSE } from '../sse';
import { CATEGORIES, type Counts, type DrawEvent, type KeywordPool } from '../types';
import { ScreenFrame } from '../components/screen';
import { Ceremony } from '../draw/Ceremony';
import { Num, useFlip } from '../components/motion';
import './screen-draw.css';

const useL = createT({
  zh: {
    drawn: '支队伍已抽题', of: '共 {n} 支',
    idleTitle: '抽题进行中',
    idleLead: '队长在手机上打开「抽题」，按下按钮 —— 这里同步揭晓',
    idleEmptyTitle: '等待第一支队伍',
    recent: '最近揭晓',
    now: '正在揭晓',
    queue: '队列中还有 {n} 支队伍',
    topic: '的题目',
  },
  en: {
    drawn: 'teams have drawn', of: 'of {n}',
    idleTitle: 'The draw is live',
    idleLead: 'Captains: open “Draw” on your phone and press the button — it is revealed here',
    idleEmptyTitle: 'Waiting for the first team',
    recent: 'Just revealed',
    now: 'Now revealing',
    queue: 'Teams waiting in the queue: {n}',
    topic: '',
  },
});

const keyOf = (d: DrawEvent) => `${d.teamId}:${d.keywords.drawnAt}`;

export default function ScreenDraw() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const [pool, setPool] = useState<KeywordPool | null>(null);
  const [recent, setRecent] = useState<DrawEvent[]>([]);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [queue, setQueue] = useState<DrawEvent[]>([]);
  const [current, setCurrent] = useState<DrawEvent | null>(null);
  const [revealed, setRevealed] = useState(false);
  const played = useRef(new Set<string>());
  const queueLen = useRef(0);
  queueLen.current = queue.length;

  const load = useCallback(() => {
    api.recentDraws().then(setRecent).catch(() => {});
    api.state().then((s) => setCounts(s.counts)).catch(() => {});
  }, []);
  const loadSoon = useMemo(() => throttle(load, 1200), [load]);
  const loadPool = useCallback(() => { api.keywords().then(setPool).catch(() => {}); }, []);
  useEffect(() => { load(); loadPool(); }, [load, loadPool]);

  useSSE({
    draw: (d) => {
      const k = keyOf(d);
      if (played.current.has(k)) return;
      played.current.add(k);
      setQueue((q) => [...q, d]);
      loadSoon();
    },
    redraw: (d) => {
      setQueue((q) => q.filter((x) => x.teamId !== d.teamId));
      loadSoon();
    },
    teams: loadSoon,
    reset: () => { setQueue([]); setCurrent(null); played.current.clear(); load(); },
    reconnect: () => { load(); loadPool(); },
  });

  // take the next team when the stage is free
  useEffect(() => {
    if (current || !queue.length) return;
    setCurrent(queue[0]);
    setQueue((q) => q.slice(1));
    setRevealed(false);
  }, [current, queue]);

  // after the reveal, hold the result — shorter when teams are waiting
  useEffect(() => {
    if (!current || !revealed) return;
    const hold = queueLen.current >= 4 ? 1800 : queueLen.current >= 1 ? 3500 : 7000;
    const id = window.setTimeout(() => { setCurrent(null); load(); }, hold);
    return () => window.clearTimeout(id);
  }, [current, revealed, load]);

  const speed = queue.length >= 6 ? 1.8 : queue.length >= 3 ? 1.35 : 1;
  const shownRecent = recent.slice(0, 6);
  // idle grid: a new card drops in with emphasis, older ones glide to their new cells
  const grid = useRef<HTMLDivElement>(null);
  useFlip(grid, current ? '' : shownRecent.map(keyOf).join('|'));

  return (
    <ScreenFrame className="sd"
      right={counts && (
        <div className="scr-stat"><b><Num value={counts.drawn} ms={700} /></b>{t('drawn')}<span className="sd-of num"> · {t('of', { n: counts.teams })}</span></div>
      )}>
      <div className="scr-glow" />
      <div className="scr-calico" />

      {current ? (
        <main className="sd-live" key={keyOf(current)}>
          <div className="sd-team">
            <span className="sd-now">{t('now')}</span>
            <h1>{current.teamName}</h1>
            <p>{current.members.join('  ·  ')}</p>
          </div>
          <div className="sd-cer">
            <Ceremony pool={pool} result={current.keywords} variant="screen" speed={speed} onDone={() => setRevealed(true)} />
          </div>
          {queue.length > 0 && <div className="sd-queue num">{t('queue', { n: queue.length })}</div>}
        </main>
      ) : (
        <main className="sd-idle">
          <div className="sd-idle-head">
            <h1>{shownRecent.length ? t('idleTitle') : t('idleEmptyTitle')}</h1>
            <p>{t('idleLead')}</p>
          </div>
          {shownRecent.length > 0 && (
            <>
              <div className="sd-recent-label">{t('recent')}</div>
              <div className="sd-recent" data-n={shownRecent.length} ref={grid}>
                {shownRecent.map((d) => (
                  <article className="sd-card" key={keyOf(d)} data-flip={keyOf(d)}>
                    <header>
                      <strong>{d.teamName}</strong>
                      <span>{d.members.join(' · ')}</span>
                    </header>
                    {CATEGORIES.map((c) => (
                      <div className="sd-kw" data-cat={c} key={c}>
                        <i title={tc(catKey(c))} />
                        <div>
                          <b>{kwText(d.keywords[c], lang)}</b>
                          <small>{kwAlt(d.keywords[c], lang)}</small>
                        </div>
                      </div>
                    ))}
                  </article>
                ))}
              </div>
            </>
          )}
        </main>
      )}
    </ScreenFrame>
  );
}

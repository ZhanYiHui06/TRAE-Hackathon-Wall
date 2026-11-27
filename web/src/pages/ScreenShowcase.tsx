import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { catKey, createT, kwAlt, kwText, useLang, useT } from '../i18n';
import { throttle, useSSE } from '../sse';
import { CATEGORIES, type ShowcaseItem } from '../types';
import { ScreenFrame } from '../components/screen';
import { Icon } from '../components/ui';
import './screen-showcase.css';

const useL = createT({
  zh: {
    title: '作品展示', emptyTitle: '作品展示即将开始', emptyLead: '已有 {n} 支队伍提交作品',
    keys: 'Space 暂停/继续 · ← → 翻页 · F 全屏',
    by: 'TEAM', fresh: '新作品到达', liveDemo: 'DEMO LIVE', screenshot: 'SHOWCASE',
    prev: '上一个作品', next: '下一个作品',
    playing: '自动循环', paused: '已暂停',
  },
  en: {
    title: 'Showcase', emptyTitle: 'The showcase starts soon', emptyLead: '{n} teams have submitted',
    keys: 'Space pause/play · ← → browse · F fullscreen',
    by: 'TEAM', fresh: 'New submission', liveDemo: 'DEMO LIVE', screenshot: 'SHOWCASE',
    prev: 'Previous project', next: 'Next project',
    playing: 'AUTO LOOP', paused: 'PAUSED',
  },
});

const WINDOW = 3; // visible cards on each side of center
const AUTO_MS = 6500;
const CAT_TAG = { scene: '01', action: '02', twist: '03' } as const;

export function CoverFlowStage({
  active = true,
  autoPlay = true,
  onStatus,
}: {
  active?: boolean;
  autoPlay?: boolean;
  onStatus?: (cur: number, total: number) => void;
}) {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const [items, setItems] = useState<ShowcaseItem[] | null>(null);
  const [submitted, setSubmitted] = useState(0);
  const [curId, setCurId] = useState<string | null>(null);
  const [moving, setMoving] = useState<'prev' | 'next' | null>(null);
  const [playing, setPlaying] = useState(autoPlay);
  const [tickKey, setTickKey] = useState(0);
  const moveTimer = useRef(0);
  const itemsRef = useRef<ShowcaseItem[]>([]);
  const [fresh, setFresh] = useState<ShowcaseItem | null>(null);
  const known = useRef<Set<string> | null>(null);

  const load = useCallback(() => {
    api.showcase().then((list) => {
      if (known.current && known.current.size > 0) {
        const added = list.find((x) => !known.current!.has(x.teamId));
        if (added) setFresh(added);
      }
      known.current = new Set(list.map((x) => x.teamId));
      itemsRef.current = list;
      setItems(list);
    }).catch(() => {});
    api.state().then((s) => setSubmitted(s.counts.submitted)).catch(() => {});
  }, []);

  const soon = useMemo(() => throttle(load, 1000), [load]);
  useEffect(() => {
    if (active) {
      load();
      setTickKey((k) => k + 1);
    }
  }, [active, load]);
  useSSE({ submission: soon, settings: soon, teams: soon, reset: load, reconnect: load }, active);

  useEffect(() => {
    if (!fresh) return;
    const id = window.setTimeout(() => setFresh(null), 4200);
    return () => window.clearTimeout(id);
  }, [fresh]);

  useEffect(() => () => window.clearTimeout(moveTimer.current), []);

  const list = items ?? [];
  const preloaded = useRef(new Set<string>());
  useEffect(() => {
    for (const it of list) {
      if (!it.coverUrl || preloaded.current.has(it.coverUrl)) continue;
      preloaded.current.add(it.coverUrl);
      const img = new Image();
      img.decoding = 'async';
      img.src = it.coverUrl;
      img.decode?.().catch(() => {});
    }
  }, [list]);

  const found = list.findIndex((x) => x.teamId === curId);
  const cur = found >= 0 ? found : 0;
  const curRef = useRef(cur);
  curRef.current = cur;

  useEffect(() => {
    onStatus?.(cur, list.length);
  }, [cur, list.length, onStatus]);

  const go = useCallback((to: number, dirHint?: 'prev' | 'next', manual = true) => {
    const l = itemsRef.current;
    const n = l.length;
    if (!n) return;
    const i = ((to % n) + n) % n;
    if (i === curRef.current) return;
    let dir: 'prev' | 'next' = dirHint ?? 'next';
    if (!dirHint) {
      let diff = i - curRef.current;
      if (diff > n / 2) diff -= n;
      else if (diff < -n / 2) diff += n;
      dir = diff >= 0 ? 'next' : 'prev';
    }
    setCurId(l[i].teamId);
    setMoving(dir);
    if (manual) setTickKey((k) => k + 1);
    window.clearTimeout(moveTimer.current);
    moveTimer.current = window.setTimeout(() => setMoving(null), 170);
  }, []);

  const step = useCallback((delta: number, manual = true) => {
    go(curRef.current + delta, delta >= 0 ? 'next' : 'prev', manual);
  }, [go]);

  // Continuous Cover Flow auto-loop while active
  useEffect(() => {
    if (!active || !playing || list.length <= 1) return;
    const id = window.setInterval(() => step(1, false), AUTO_MS);
    return () => window.clearInterval(id);
  }, [active, playing, list.length, tickKey, step]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case ' ': e.preventDefault(); setPlaying((p) => !p); break;
        case 'ArrowRight': case 'ArrowDown': case 'PageDown': case 'Enter': e.preventDefault(); step(1); break;
        case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': e.preventDefault(); step(-1); break;
        case 'Home': e.preventDefault(); go(0); break;
        case 'End': e.preventDefault(); go(itemsRef.current.length - 1); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, go, step]);

  // swipe / click on stage
  const down = useRef<{ x: number; t: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => { down.current = { x: e.clientX, t: Date.now() }; };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 50) { step(dx < 0 ? 1 : -1); return; }
    if (Date.now() - d.t > 500) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-idx]');
    if (card) { const i = Number(card.dataset.idx); if (i !== cur) go(i); return; }
    const x = e.clientX / window.innerWidth;
    if (x < 0.22) step(-1); else if (x > 0.78) step(1);
  };

  return (
    <>
      {/* directional X-only motion blur filter, applied briefly during peak flip velocity */}
      <svg className="sr" aria-hidden="true">
        <defs>
          <filter id="sc-mblur" x="-8%" y="0%" width="116%" height="100%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7 0" />
          </filter>
        </defs>
      </svg>

      {items && list.length === 0 && (
        <div className="sc-empty">
          <div className="eyebrow">TRAE SHOWCASE</div>
          <h1>{t('emptyTitle')}</h1>
          <p className="num">{t('emptyLead', { n: submitted })}</p>
        </div>
      )}

      {list.length > 0 && (
        <>
          <div className="sc-stage" data-moving={moving ?? undefined} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
            {list.map((it, i) => {
              const n = list.length;
              let d = i - cur;
              if (n > 2) {
                if (d > n / 2) d -= n;
                else if (d < -n / 2) d += n;
              } else if (n === 2) {
                d = i === cur ? 0 : 1;
              }
              const effWin = n >= 9 ? WINDOW : Math.min(WINDOW, Math.max(1, Math.floor((n - 1) / 2)));
              const maxRender = n >= 9 ? effWin + 1 : effWin;
              if (Math.abs(d) > maxRender) return null;
              const a = Math.abs(d), s = Math.sign(d);
              const x = d === 0 ? '0vw' : `${s * (39 + (a - 1) * 7.2)}vw`;
              const z = d === 0 ? '0vw' : `${-14 - (a - 1) * 4.5}vw`;
              const ry = d === 0 ? '0deg' : `${-s * (54 + (a - 1) * 4)}deg`;
              const sc = d === 0 ? 1 : Math.max(0.82, 0.94 - (a - 1) * 0.04);
              const dim = d === 0 ? 0 : Math.min(0.65, 0.22 + a * 0.14);
              const style: React.CSSProperties = {
                transform: `translate3d(${x}, 0, ${z}) rotateY(${ry}) scale(${sc})`,
                opacity: a > effWin ? 0 : 1,
                zIndex: d === 0 ? 110 : 90 - a,
              };
              const host = it.demoUrl ? it.demoUrl.replace(/^https?:\/\//i, '').replace(/\/.*$/, '') : '';
              return (
                <article className="sc-card" data-idx={i} data-cur={d === 0} key={it.teamId} style={style} aria-hidden={d !== 0}>
                  <div className="sc-face">
                    <div className="sc-visual">
                      <div className="sc-chrome">
                        <span className="sc-dots" aria-hidden="true"><i /><i /><i /></span>
                        <span className="sc-url mono">{host || `${t('screenshot')} // #${String(i + 1).padStart(2, '0')}`}</span>
                        {it.demoUrl && <span className="sc-live-tag mono">{t('liveDemo')}</span>}
                      </div>
                      <div className="sc-cover">
                        {it.coverUrl && <img src={it.coverUrl} alt="" draggable={false} loading="eager" decoding="async" />}
                      </div>
                    </div>

                    <div className="sc-info">
                      <div className="sc-meta">
                        <span className="sc-idx mono">#{String(i + 1).padStart(2, '0')}</span>
                        <span className="sc-team-name">{it.teamName}</span>
                        <span className="sc-members">{it.members.join(' · ')}</span>
                      </div>

                      <h2 className="sc-title">{it.title}</h2>
                      <p className="sc-desc">{it.description}</p>

                      <div className="sc-kws">
                        {CATEGORIES.map((c) => (
                          <div className="sc-kw" data-cat={c} key={c}>
                            <div className="sc-kw-head">
                              <span className="mono">{CAT_TAG[c]}</span>
                              <em>{tc(catKey(c))}</em>
                            </div>
                            <b>{kwText(it.keywords[c], lang)}</b>
                            {kwAlt(it.keywords[c], lang) && <small>{kwAlt(it.keywords[c], lang)}</small>}
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="sc-dim" style={{ opacity: dim }} />
                  </div>
                </article>
              );
            })}

            {/* Progressive optical DOF blur layers sandwiched BELOW the center card (z=110) and ABOVE side cards (z=86..89) */}
            <div className="sc-blur sc-blur-near sc-blur-l" aria-hidden="true" />
            <div className="sc-blur sc-blur-near sc-blur-r" aria-hidden="true" />
            <div className="sc-blur sc-blur-far sc-blur-l" aria-hidden="true" />
            <div className="sc-blur sc-blur-far sc-blur-r" aria-hidden="true" />
          </div>

          {/* Subtle navigation chevrons (circular loop) */}
          {list.length > 1 && (
            <>
              <button type="button" className="sc-nav sc-nav-l" onClick={() => step(-1)} aria-label={t('prev')}>
                <Icon name="chevronLeft" size={26} />
              </button>
              <button type="button" className="sc-nav sc-nav-r" onClick={() => step(1)} aria-label={t('next')}>
                <Icon name="chevronRight" size={26} />
              </button>
            </>
          )}

          {fresh && (
            <button type="button" className="sc-fresh" key={fresh.teamId} onClick={() => { setCurId(fresh.teamId); setFresh(null); setTickKey((k) => k + 1); }}>
              <span className="mono">{t('fresh')}</span><strong>{fresh.title}</strong><em>{fresh.teamName}</em>
            </button>
          )}

          <footer className="sc-foot">
            <div className="sc-pills" aria-hidden="true">
              {list.map((it, i) => (
                <button type="button" key={it.teamId} className="sc-pill" data-on={i === cur}
                  onClick={() => go(i)} aria-label={`${i + 1}`}>
                  {i === cur && active && playing && list.length > 1 && (
                    <span className="sc-pill-fill" key={`${cur}-${tickKey}`} style={{ animationDuration: `${AUTO_MS}ms` }} />
                  )}
                </button>
              ))}
            </div>
            <div className="sc-foot-r">
              {list.length > 1 && (
                <button type="button" className="sc-play-btn mono" data-on={playing} onClick={() => setPlaying((p) => !p)}>
                  <i />{playing ? t('playing') : t('paused')}
                </button>
              )}
              <span className="sc-keys mono">{t('keys')}</span>
            </div>
          </footer>
        </>
      )}
    </>
  );
}

export default function ScreenShowcase({ autoPlay = true }: { autoPlay?: boolean } = {}) {
  const [status, setStatus] = useState({ cur: 0, total: 0 });
  const onStatus = useCallback((cur: number, total: number) => {
    setStatus((prev) => (prev.cur === cur && prev.total === total ? prev : { cur, total }));
  }, []);

  return (
    <ScreenFrame className="sc"
      right={status.total > 0 && (
        <div className="sc-count mono">
          <b>{String(status.cur + 1).padStart(2, '0')}</b>
          <span> / {String(status.total).padStart(2, '0')}</span>
        </div>
      )}>
      <div className="scr-glow" />
      <div className="scr-calico" />
      <div className="sc-bottom-glow" aria-hidden="true" />
      <CoverFlowStage active autoPlay={autoPlay} onStatus={onStatus} />
    </ScreenFrame>
  );
}

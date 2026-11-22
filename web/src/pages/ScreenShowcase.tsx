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
    keys: '← → 翻页 · Home / End 首尾 · F 全屏',
    by: 'TEAM', fresh: '新作品到达', liveDemo: 'DEMO LIVE', screenshot: 'SHOWCASE',
    prev: '上一个作品', next: '下一个作品',
  },
  en: {
    title: 'Showcase', emptyTitle: 'The showcase starts soon', emptyLead: '{n} teams have submitted',
    keys: '← → browse · Home / End · F fullscreen',
    by: 'TEAM', fresh: 'New submission', liveDemo: 'DEMO LIVE', screenshot: 'SHOWCASE',
    prev: 'Previous project', next: 'Next project',
  },
});

const WINDOW = 3; // visible cards on each side of center
const CAT_TAG = { scene: '01', action: '02', twist: '03' } as const;

export default function ScreenShowcase() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const [items, setItems] = useState<ShowcaseItem[] | null>(null);
  const [submitted, setSubmitted] = useState(0);
  const [curId, setCurId] = useState<string | null>(null);
  const [moving, setMoving] = useState<'prev' | 'next' | null>(null);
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
  useEffect(load, [load]);
  useSSE({ submission: soon, settings: soon, teams: soon, reset: load, reconnect: load });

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

  const go = useCallback((to: number) => {
    const l = itemsRef.current;
    if (!l.length) return;
    const i = Math.max(0, Math.min(l.length - 1, to));
    if (i === curRef.current) return;
    const dir = i > curRef.current ? 'next' : 'prev';
    setCurId(l[i].teamId);
    setMoving(dir);
    window.clearTimeout(moveTimer.current);
    moveTimer.current = window.setTimeout(() => setMoving(null), 170);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const c = curRef.current;
      switch (e.key) {
        case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter': e.preventDefault(); go(c + 1); break;
        case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': e.preventDefault(); go(c - 1); break;
        case 'Home': e.preventDefault(); go(0); break;
        case 'End': e.preventDefault(); go(itemsRef.current.length - 1); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go]);

  // swipe / click on stage
  const down = useRef<{ x: number; t: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => { down.current = { x: e.clientX, t: Date.now() }; };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 50) { go(cur + (dx < 0 ? 1 : -1)); return; }
    if (Date.now() - d.t > 500) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-idx]');
    if (card) { const i = Number(card.dataset.idx); if (i !== cur) go(i); return; }
    const x = e.clientX / window.innerWidth;
    if (x < 0.22) go(cur - 1); else if (x > 0.78) go(cur + 1);
  };

  return (
    <ScreenFrame className="sc"
      right={list.length > 0 && (
        <div className="sc-count mono">
          <b>{String(cur + 1).padStart(2, '0')}</b>
          <span> / {String(list.length).padStart(2, '0')}</span>
        </div>
      )}>
      {/* directional X-only motion blur filter, applied briefly during peak flip velocity */}
      <svg className="sr" aria-hidden="true">
        <defs>
          <filter id="sc-mblur" x="-8%" y="0%" width="116%" height="100%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7 0" />
          </filter>
        </defs>
      </svg>

      <div className="scr-glow" />
      <div className="scr-calico" />

      {items && list.length === 0 && (
        <div className="sc-empty">
          <div className="eyebrow">TRAE SHOWCASE</div>
          <h1>{t('emptyTitle')}</h1>
          <p className="num">{t('emptyLead', { n: submitted })}</p>
        </div>
      )}

      {list.length > 0 && (
        <>
          <div className="sc-floor" aria-hidden="true" />

          <div className="sc-stage" data-moving={moving ?? undefined} onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
            {list.map((it, i) => {
              const d = i - cur;
              if (Math.abs(d) > WINDOW + 1) return null;
              const a = Math.abs(d), s = Math.sign(d);
              const x = d === 0 ? '0vw' : `${s * (39 + (a - 1) * 7.2)}vw`;
              const z = d === 0 ? '0vw' : `${-14 - (a - 1) * 4.5}vw`;
              const ry = d === 0 ? '0deg' : `${-s * (54 + (a - 1) * 4)}deg`;
              const sc = d === 0 ? 1 : Math.max(0.82, 0.94 - (a - 1) * 0.04);
              const dim = d === 0 ? 0 : Math.min(0.65, 0.22 + a * 0.14);
              const style: React.CSSProperties = {
                transform: `translate3d(${x}, 0, ${z}) rotateY(${ry}) scale(${sc})`,
                opacity: a > WINDOW ? 0 : 1,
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

          {/* Subtle navigation chevrons */}
          {cur > 0 && (
            <button type="button" className="sc-nav sc-nav-l" onClick={() => go(cur - 1)} aria-label={t('prev')}>
              <Icon name="chevronLeft" size={26} />
            </button>
          )}
          {cur < list.length - 1 && (
            <button type="button" className="sc-nav sc-nav-r" onClick={() => go(cur + 1)} aria-label={t('next')}>
              <Icon name="chevronRight" size={26} />
            </button>
          )}

          {fresh && (
            <button type="button" className="sc-fresh" key={fresh.teamId} onClick={() => { setCurId(fresh.teamId); setFresh(null); }}>
              <span className="mono">{t('fresh')}</span><strong>{fresh.title}</strong><em>{fresh.teamName}</em>
            </button>
          )}

          <footer className="sc-foot">
            <div className="sc-pills" aria-hidden="true">
              {list.map((it, i) => (
                <button type="button" key={it.teamId} className="sc-pill" data-on={i === cur}
                  onClick={() => go(i)} aria-label={`${i + 1}`} />
              ))}
            </div>
            <span className="sc-keys mono">{t('keys')}</span>
          </footer>
        </>
      )}
    </ScreenFrame>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { catKey, createT, kwAlt, kwText, useLang, useT } from '../i18n';
import { throttle, useSSE } from '../sse';
import { CATEGORIES, type ShowcaseItem } from '../types';
import { ScreenFrame } from '../components/screen';
import './screen-showcase.css';

const useL = createT({
  zh: {
    title: '作品展示', emptyTitle: '作品展示即将开始', emptyLead: '已有 {n} 支队伍提交作品',
    keys: '← → 翻页 · Home / End 首尾 · F 全屏',
    by: '团队', fresh: '新作品',
  },
  en: {
    title: 'Showcase', emptyTitle: 'The showcase starts soon', emptyLead: '{n} teams have submitted',
    keys: '← → to browse · Home / End · F for fullscreen',
    by: 'Team', fresh: 'New work',
  },
});

const WINDOW = 3; // cards visible on each side of the current one

export default function ScreenShowcase() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const [items, setItems] = useState<ShowcaseItem[] | null>(null);
  const [submitted, setSubmitted] = useState(0);
  const [curId, setCurId] = useState<string | null>(null);
  const itemsRef = useRef<ShowcaseItem[]>([]);
  const [fresh, setFresh] = useState<ShowcaseItem | null>(null);
  const known = useRef<Set<string> | null>(null);

  const load = useCallback(() => {
    api.showcase().then((list) => {
      // announce a submission that arrived while the screen was already showing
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
    setCurId(l[i].teamId);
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

  // swipe / click on the stage
  const down = useRef<{ x: number; t: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => { down.current = { x: e.clientX, t: Date.now() }; };
  const onPointerUp = (e: React.PointerEvent) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    const dx = e.clientX - d.x;
    if (Math.abs(dx) > 50) { go(cur + (dx < 0 ? 1 : -1)); return; }
    if (Date.now() - d.t > 500) return;
    const card = (e.target as HTMLElement).closest<HTMLElement>('[data-idx]');
    if (card) { const i = Number(card.dataset.idx); if (i !== cur) go(i); return; }
    const x = e.clientX / window.innerWidth;
    if (x < 0.25) go(cur - 1); else if (x > 0.75) go(cur + 1);
  };

  return (
    <ScreenFrame className="sc"
      right={list.length > 0 && <div className="sc-count num"><b>{String(cur + 1).padStart(2, '0')}</b><span> / {String(list.length).padStart(2, '0')}</span></div>}>
      <div className="scr-glow" />
      <div className="scr-calico" />
      {items && list.length === 0 && (
        <div className="sc-empty">
          <h1>{t('emptyTitle')}</h1>
          <p className="num">{t('emptyLead', { n: submitted })}</p>
        </div>
      )}
      {list.length > 0 && (
        <>
          <div className="sc-floor" aria-hidden="true" />
          <div className="sc-stage" onPointerDown={onPointerDown} onPointerUp={onPointerUp}>
            {list.map((it, i) => {
              const d = i - cur;
              if (Math.abs(d) > WINDOW + 1) return null;
              const a = Math.abs(d), s = Math.sign(d);
              const x = d === 0 ? '0vw' : `${s * (37.5 + (a - 1) * 6.5)}vw`;
              const z = d === 0 ? '0vw' : `${-16 - (a - 1) * 3.5}vw`;
              const ry = d === 0 ? '0deg' : `${-s * 62}deg`;
              const dim = d === 0 ? 0 : Math.min(0.72, 0.34 + a * 0.14);
              const style: React.CSSProperties = {
                transform: `translate3d(${x}, 0, ${z}) rotateY(${ry})`,
                opacity: a > WINDOW ? 0 : 1,
                zIndex: 100 - a,
              };
              return (
                <article className="sc-card" data-idx={i} data-cur={d === 0} key={it.teamId} style={style} aria-hidden={d !== 0}>
                  <div className="sc-face">
                    <div className="sc-cover">
                      {it.coverUrl && <img src={it.coverUrl} alt="" draggable={false} loading="eager" decoding="async" />}
                    </div>
                    <div className="sc-info">
                      <div className="sc-team">
                        <span>{t('by')}</span><strong>{it.teamName}</strong><em>{it.members.join(' · ')}</em>
                      </div>
                      <h2 className="sc-title">{it.title}</h2>
                      <p className="sc-desc">{it.description}</p>
                      <div className="sc-kws">
                        {CATEGORIES.map((c) => (
                          <div className="sc-kw" data-cat={c} key={c}>
                            <span>{tc(catKey(c))}</span>
                            <b>{kwText(it.keywords[c], lang)}</b>
                            <small>{kwAlt(it.keywords[c], lang)}</small>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="sc-dim" style={{ opacity: dim }} />
                  </div>
                </article>
              );
            })}
          </div>
          {fresh && (
            <button type="button" className="sc-fresh" key={fresh.teamId} onClick={() => { setCurId(fresh.teamId); setFresh(null); }}>
              <span>{t('fresh')}</span><strong>{fresh.title}</strong><em>{fresh.teamName}</em>
            </button>
          )}
          <footer className="sc-foot">
            <div className="sc-bar"><i style={{ transform: `scaleX(${(cur + 1) / list.length})` }} /></div>
            <span>{t('keys')}</span>
          </footer>
        </>
      )}
    </ScreenFrame>
  );
}

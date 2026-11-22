import { useEffect, useMemo, useRef, useState } from 'react';
import { catKey, kwAlt, kwText, useLang, useT } from '../i18n';
import { CATEGORIES, type Category, type DrawResult, type Keyword, type KeywordPool } from '../types';
import './ceremony.css';

/**
 * 3-Column Cyber Slot-Reel Draw Rig.
 * Three vertical kinetic reels (01 SCENE · 02 ACTION · 03 TWIST) blast off with vertical
 * motion-blur streaks and mechanically brake + lock 1 → 2 → 3 with a TRAE-green laser flash.
 * Frame loop writes translate3d directly to DOM — zero React re-renders while spinning.
 */

type Props = {
  pool: KeywordPool | null;
  result: DrawResult | null;
  instant?: boolean;
  variant?: 'phone' | 'screen';
  speed?: number;
  onDone?: () => void;
};

const STOP_AT = [2200, 3900, 6100]; // ms — scene, action, twist (longest suspense on twist)
const POWER = [3.1, 3.4, 4.3];
const IDLE_V = [24, -18, 28]; // px/sec gentle drift while waiting
const HOLD_MS = 950;
const CAT_NUM = { scene: '01', action: '02', twist: '03' } as const;

type Strip = { items: Keyword[]; targetIndex: number };

function buildStrip(list: Keyword[] | undefined, chosen: Keyword | undefined, loops: number): Strip {
  let base = (list ?? []).slice(0, 32);
  if (chosen && !base.some((k) => k.id === chosen.id)) base = [...base, chosen];
  if (!base.length) {
    const empty: Keyword = chosen ?? { id: '_', category: 'scene', zh: '· · ·', en: '· · ·', active: true };
    base = [empty];
  }
  // repeat enough items for smooth high-velocity travel + padding top/bottom
  const items: Keyword[] = [];
  const targetCycles = Math.max(2, loops);
  for (let r = 0; r < targetCycles + 2; r++) {
    for (let j = 0; j < base.length; j++) items.push(base[j]);
  }
  const chosenPosInBase = chosen ? Math.max(0, base.findIndex((k) => k.id === chosen.id)) : 0;
  // land cleanly near the end of `targetCycles` so there are always trailing items visible below
  const targetIndex = (targetCycles - 1) * base.length + chosenPosInBase;
  return { items, targetIndex };
}

export function Ceremony({ pool, result, instant = false, variant = 'phone', speed = 1, onDone }: Props) {
  const t = useT();
  const { lang } = useLang();
  const trackEls = useRef<(HTMLDivElement | null)[]>([]);
  const portEls = useRef<(HTMLDivElement | null)[]>([]);
  const [locked, setLocked] = useState<boolean[]>([false, false, false]);
  const [fast, setFast] = useState<boolean[]>([false, false, false]);
  const [stage, setStage] = useState(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const strips = useMemo<Strip[]>(() => [
    buildStrip(pool?.scene, result?.scene, 3),
    buildStrip(pool?.action, result?.action, 4),
    buildStrip(pool?.twist, result?.twist, 5),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [pool, result?.scene.id, result?.action.id, result?.twist.id]);

  const drawnAt = result?.drawnAt ?? 0;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const itemHeight = (i: number) => {
      const port = portEls.current[i];
      if (!port) return variant === 'screen' ? 110 : 72;
      const cell = port.querySelector<HTMLElement>('.reel-cell');
      return cell ? cell.getBoundingClientRect().height : port.getBoundingClientRect().height * 0.42;
    };
    const centerOffset = (i: number, idx: number) => {
      const port = portEls.current[i];
      const h = itemHeight(i);
      const ph = port ? port.getBoundingClientRect().height : h * 2.4;
      return ph / 2 - (idx + 0.5) * h;
    };
    const place = (i: number, y: number) => {
      const el = trackEls.current[i];
      if (el) el.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
    };

    const timers: number[] = [];
    let raf = 0;

    /* instant or reduced motion */
    if (result && (instant || reduced)) {
      [0, 1, 2].forEach((i) => place(i, centerOffset(i, strips[i].targetIndex)));
      setFast([false, false, false]);
      if (instant) { setLocked([true, true, true]); setStage(3); return; }
      setLocked([false, false, false]); setStage(0);
      [0, 1, 2].forEach((i) => timers.push(window.setTimeout(() => {
        setLocked((p) => p.map((v, k) => v || k === i));
        setStage(i + 1);
        if (i === 2) timers.push(window.setTimeout(() => doneRef.current?.(), HOLD_MS));
      }, 360 + i * 520)));
      return () => timers.forEach(clearTimeout);
    }

    setLocked([false, false, false]);
    setStage(0);

    /* idle drift */
    if (!result) {
      setFast([false, false, false]);
      const pos = [0, 1, 2].map((i) => centerOffset(i, 2 + i));
      [0, 1, 2].forEach((i) => place(i, pos[i]));
      if (reduced) return;
      let last = performance.now();
      const idle = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        for (let i = 0; i < 3; i++) {
          const h = itemHeight(i);
          const span = Math.max(1, Math.floor(strips[i].items.length / 3)) * h;
          pos[i] -= IDLE_V[i] * dt;
          const minY = centerOffset(i, Math.floor(strips[i].items.length * 0.65));
          const maxY = centerOffset(i, 2);
          if (pos[i] < minY) pos[i] += span;
          if (pos[i] > maxY) pos[i] -= span;
          place(i, pos[i]);
        }
        raf = requestAnimationFrame(idle);
      };
      const vis = () => {
        cancelAnimationFrame(raf);
        if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(idle); }
      };
      document.addEventListener('visibilitychange', vis);
      raf = requestAnimationFrame(idle);
      return () => { cancelAnimationFrame(raf); document.removeEventListener('visibilitychange', vis); };
    }

    /* high-velocity spin → mechanical brake → lock 1 → 2 → 3 */
    const from = [0, 1, 2].map((i) => centerOffset(i, 1));
    const to = [0, 1, 2].map((i) => centerOffset(i, strips[i].targetIndex));
    const stopped = [false, false, false];
    const fastState = [true, true, true];
    setFast([true, true, true]);
    const t0 = performance.now();

    const frame = (now: number) => {
      const el = now - t0;
      let fastChanged = false;
      for (let i = 0; i < 3; i++) {
        if (stopped[i]) continue;
        const u = Math.min(1, (el * speed) / STOP_AT[i]);
        const e = 1 - Math.pow(1 - u, POWER[i]);
        // subtle mechanical overshoot right before settling
        const bounce = u > 0.82 && u < 1 ? Math.sin(((u - 0.82) / 0.18) * Math.PI) * 5 : 0;
        place(i, from[i] + (to[i] - from[i]) * e - bounce);

        // release vertical motion blur as reel slows down
        if (fastState[i] && u > 0.52) {
          fastState[i] = false;
          fastChanged = true;
        }
        if (u >= 1) {
          stopped[i] = true;
          place(i, to[i]);
          setLocked((p) => p.map((v, k) => v || k === i));
          setStage(i + 1);
        }
      }
      if (fastChanged) setFast([...fastState]);
      if (stopped[2]) {
        timers.push(window.setTimeout(() => doneRef.current?.(), HOLD_MS / speed));
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strips, drawnAt, instant, variant, !!result]);

  const live: Category | null = !!result && !instant && stage < 3 ? CATEGORIES[stage] : null;

  return (
    <div className="reel-rig" data-variant={variant} data-state={!result ? 'idle' : locked[2] ? 'done' : 'spin'}>
      <div className="reel-grid">
        {CATEGORIES.map((c, i) => {
          const isLocked = locked[i];
          const isLive = live === c;
          const kw = result?.[c] ?? null;
          return (
            <section className="reel-col" data-cat={c} data-locked={isLocked} data-live={isLive} data-fast={fast[i]} key={c}>
              <header className="reel-head">
                <span className="reel-num mono">{CAT_NUM[c]}</span>
                <span className="reel-label">{t(catKey(c))}</span>
                <span className="reel-led" aria-hidden="true" />
              </header>

              <div className="reel-port" ref={(el) => { portEls.current[i] = el; }}>
                <div className="reel-reticle" aria-hidden="true">
                  <i className="reel-arrow-l" />
                  <i className="reel-arrow-r" />
                </div>
                <div className="reel-flash" aria-hidden="true" />
                <div className="reel-track" ref={(el) => { trackEls.current[i] = el; }}>
                  {strips[i].items.map((item, idx) => {
                    const hit = isLocked && idx === strips[i].targetIndex;
                    return (
                      <div className="reel-cell" data-hit={hit} key={`${item.id}-${idx}`}>
                        <strong>{kwText(item, lang)}</strong>
                        {kwAlt(item, lang) && <small>{kwAlt(item, lang)}</small>}
                      </div>
                    );
                  })}
                </div>
              </div>

              <footer className="reel-foot mono">
                {isLocked && kw ? (
                  <span className="reel-status-ok">LOCKED // {CAT_NUM[c]}</span>
                ) : result ? (
                  <span className="reel-status-spin">SCANNING…</span>
                ) : (
                  <span>READY</span>
                )}
              </footer>
            </section>
          );
        })}
      </div>
    </div>
  );
}

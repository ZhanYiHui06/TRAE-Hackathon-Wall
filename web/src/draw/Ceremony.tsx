import { useEffect, useMemo, useRef, useState } from 'react';
import { catKey, kwAlt, kwText, useLang, useT } from '../i18n';
import { CATEGORIES, type Category, type DrawResult, type Keyword, type KeywordPool } from '../types';
import './ceremony.css';

/**
 * The draw ceremony: three concentric star-rings (outer → inner: scene, action, twist).
 * Every star is one keyword of that category. The rings spin, then decelerate and lock one by one
 * under the meridian mark; the twist locks last, with the single warm accent of the page.
 *
 * Only `transform` and `opacity` are animated; the frame loop writes ring rotations and the ticker
 * text directly to the DOM (no React renders while spinning).
 */

type Props = {
  pool: KeywordPool | null;
  result: DrawResult | null;
  /** show the final state without playing */
  instant?: boolean;
  variant?: 'phone' | 'screen';
  /** >1 plays faster (the big screen uses it to drain a long queue) */
  speed?: number;
  onDone?: () => void;
};

const STOP_AT = [2700, 4900, 7700]; // ms — scene, action, twist
const TURNS = [2.5, 4, 6];
const DIR = [1, -1, 1];
const POWER = [3, 3.2, 4.2]; // higher = longer, slower tail (more suspense for the twist)
const IDLE_SPEED = [5, -3.5, 2.5]; // deg/s while waiting
const HOLD_MS = 1100;

function ringItems(list: Keyword[] | undefined, chosen: Keyword | undefined): { items: Keyword[]; idx: number } {
  let base = (list ?? []).slice(0, 48);
  if (chosen && !base.some((k) => k.id === chosen.id)) base = [...base, chosen];
  if (!base.length) return { items: [], idx: 0 };
  const items: Keyword[] = [];
  while (items.length < 12) items.push(...base); // keep rings populated even with a tiny pool
  if (items.length < base.length) items.push(...base);
  return { items, idx: chosen ? items.findIndex((k) => k.id === chosen.id) : 0 };
}

export function Ceremony({ pool, result, instant = false, variant = 'phone', speed = 1, onDone }: Props) {
  const t = useT();
  const { lang } = useLang();
  const langRef = useRef(lang);
  langRef.current = lang;
  const ringEls = useRef<(HTMLDivElement | null)[]>([]);
  const tickEls = useRef<(HTMLSpanElement | null)[]>([]);
  const angles = useRef([0, 0, 0]);
  const [locked, setLocked] = useState<boolean[]>([false, false, false]);
  const [stage, setStage] = useState(0); // which ring is "live" in the centre readout
  const [flash, setFlash] = useState(0);
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const rings = useMemo(
    () => CATEGORIES.map((c) => ringItems(pool?.[c], result?.[c])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pool, result?.scene.id, result?.action.id, result?.twist.id],
  );
  const drawnAt = result?.drawnAt ?? 0;
  const playing = !!result && !instant;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const apply = (i: number) => {
      const el = ringEls.current[i];
      if (el) el.style.transform = `rotate(${angles.current[i].toFixed(2)}deg)`;
    };
    const finalAngle = (i: number, from: number, turns: number) => {
      const n = rings[i].items.length || 1;
      const step = 360 / n;
      const base = from + DIR[i] * 360 * turns;
      let delta = (((-rings[i].idx * step - base) % 360) + 360) % 360;
      if (DIR[i] < 0) delta -= 360;
      return base + delta;
    };
    const timers: number[] = [];
    let raf = 0;

    /* final state, no motion */
    if (result && (instant || reduced)) {
      [0, 1, 2].forEach((i) => { angles.current[i] = finalAngle(i, 0, 0); apply(i); });
      if (instant) { setLocked([true, true, true]); setStage(3); return; }
      setLocked([false, false, false]); setStage(0);
      [0, 1, 2].forEach((i) => timers.push(window.setTimeout(() => {
        setLocked((p) => p.map((v, k) => v || k === i));
        setStage(i + 1);
        if (i === 2) timers.push(window.setTimeout(() => doneRef.current?.(), HOLD_MS));
      }, 500 + i * 700)));
      return () => timers.forEach(clearTimeout);
    }

    setLocked([false, false, false]);
    setStage(0);

    /* idle: slow drift while waiting for the button */
    if (!result) {
      tickEls.current.forEach((el) => { if (el) el.textContent = '· · ·'; });
      if (reduced) return;
      let last = performance.now();
      const idle = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        for (let i = 0; i < 3; i++) { angles.current[i] += IDLE_SPEED[i] * dt; apply(i); }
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

    /* the reveal */
    const from = [...angles.current];
    const to = [0, 1, 2].map((i) => finalAngle(i, from[i], TURNS[i]));
    const stopped = [false, false, false];
    const lastIdx = [-1, -1, -1];
    const lastTick = [0, 0, 0];
    const t0 = performance.now();
    const frame = (now: number) => {
      const el = now - t0;
      for (let i = 0; i < 3; i++) {
        if (stopped[i]) continue;
        const u = Math.min(1, (el * speed) / STOP_AT[i]);
        const e = 1 - Math.pow(1 - u, POWER[i]);
        angles.current[i] = from[i] + (to[i] - from[i]) * e;
        apply(i);
        const n = rings[i].items.length;
        if (n) {
          const step = 360 / n;
          const k = (((Math.round(-angles.current[i] / step) % n) + n) % n);
          // ticker: at most ~16 changes a second so it reads as a shimmer, not noise
          if (k !== lastIdx[i] && (now - lastTick[i] > 60 || u > 0.72)) {
            lastIdx[i] = k; lastTick[i] = now;
            const tick = tickEls.current[i];
            if (tick) tick.textContent = kwText(rings[i].items[k], langRef.current);
          }
        }
        if (u >= 1) {
          stopped[i] = true;
          setLocked((p) => p.map((v, k) => v || k === i));
          setStage(i + 1);
          if (i === 2) setFlash((f) => f + 1);
        }
      }
      if (stopped[2]) { timers.push(window.setTimeout(() => doneRef.current?.(), HOLD_MS / speed)); return; }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); timers.forEach(clearTimeout); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rings, drawnAt, instant, !!result]);

  const live: Category | null = playing && stage < 3 ? CATEGORIES[stage] : null;

  return (
    <div className="cer" data-variant={variant} data-state={!result ? 'idle' : locked[2] ? 'done' : 'spin'}>
      <div className="cer-stage">
        <div className="cer-meridian" aria-hidden="true"><i /></div>
        {CATEGORIES.map((c, i) => {
          const n = rings[i].items.length;
          return (
            <div className="cer-ring-box" data-ring={i} data-cat={c} data-locked={locked[i]} data-live={live === c} key={c}>
              <div className="cer-ring" ref={(el) => { ringEls.current[i] = el; }}>
                {rings[i].items.map((_k, j) => (
                  <span className="cer-spoke" key={j} style={{ transform: `rotate(${(j * 360) / n}deg)` }}>
                    <i className="cer-star" data-hit={locked[i] && j === rings[i].idx} data-big={j % 4 === 0} />
                  </span>
                ))}
              </div>
            </div>
          );
        })}
        <div className="cer-core">
          {flash > 0 && <span className="cer-flash" key={flash} />}
          <svg className="cer-blossom" viewBox="0 0 48 48" aria-hidden="true">
            <circle cx="24" cy="24" r="3" />
            {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
              <circle key={a} cx="24" cy="10.5" r={a % 90 === 0 ? 2.1 : 1.4} transform={`rotate(${a} 24 24)`} />
            ))}
          </svg>
          <span className="cer-core-step num">{result ? `${Math.min(stage + (live ? 1 : 0), 3)} / 3` : ''}</span>
        </div>
      </div>

      <div className="cer-rows" aria-live="polite">
        {CATEGORIES.map((c, i) => (
          <div className="cer-row" data-cat={c} data-locked={locked[i]} data-live={live === c} key={c}>
            <span className="cer-cat"><b className="num">{i + 1}</b>{t(catKey(c))}</span>
            <span className="cer-word">
              <span className="cer-tick" ref={(el) => { tickEls.current[i] = el; }} hidden={locked[i]} />
              {locked[i] && result && <span className="cer-final">{kwText(result[c], lang)}</span>}
            </span>
            <span className="cer-alt">{locked[i] && result ? kwAlt(result[c], lang) : ' '}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

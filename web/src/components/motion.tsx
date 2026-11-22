import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Tween a number towards `value` (ease-out). First render shows the value as is. */
export function useTween(value: number, ms = 480): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const start = from.current;
    if (start === value) return;
    if (reducedMotion() || document.hidden) { from.current = value; setShown(value); return; }
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const u = Math.min(1, (now - t0) / ms);
      const v = start + (value - start) * (1 - Math.pow(1 - u, 3));
      from.current = v;
      setShown(u >= 1 ? value : v);
      if (u < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return shown;
}

/** A number that counts to its new value. Wrap in an element with tabular-nums to avoid jitter. */
export function Num({ value, digits = 0, ms }: { value: number; digits?: number; ms?: number }) {
  const v = useTween(value, ms);
  return <>{digits ? v.toFixed(digits) : Math.round(v)}</>;
}

/**
 * FLIP for a list: children tagged `data-flip="<key>"` glide from their previous position when the
 * list changes; children that are new (after the first render) enter with emphasis.
 * Web Animations API, transform/opacity only.
 */
export function useFlip(ref: RefObject<HTMLElement>, dep: unknown) {
  const prev = useRef<Map<string, DOMRect> | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return; // keep the last rects: the list may remount (e.g. after a ceremony)
    const els = Array.from(root.querySelectorAll<HTMLElement>('[data-flip]'));
    const next = new Map<string, DOMRect>();
    els.forEach((el) => next.set(el.dataset.flip!, el.getBoundingClientRect()));
    const before = prev.current;
    prev.current = next;
    if (!before || reducedMotion() || !('animate' in root)) return;
    els.forEach((el) => {
      const now = next.get(el.dataset.flip!)!;
      const was = before.get(el.dataset.flip!);
      if (was) {
        const dx = was.left - now.left, dy = was.top - now.top;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        el.animate([{ transform: `translate3d(${dx}px, ${dy}px, 0)` }, { transform: 'none' }],
          { duration: 520, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      } else {
        el.animate(
          [{ opacity: 0, transform: 'translate3d(0, -18px, 0) scale(0.92)' }, { opacity: 1, transform: 'none' }],
          { duration: 620, delay: 120, easing: 'cubic-bezier(0.34, 1.36, 0.64, 1)', fill: 'backwards' });
      }
    });
  }, [ref, dep]);
}
